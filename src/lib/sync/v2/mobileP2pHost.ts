import {createMobileCredentialStore, type SyncCredentialStore} from './credentials';
import {
  bytesToBase64,
  bytesToHex,
  base64ToBytes,
  bytesToUtf8,
  createExpoAesGcmProvider,
  hexToBytes,
  utf8ToBytes,
  type AesGcmProvider,
} from './lanCrypto';
import {
  getEnabledCategories,
  readLanSyncSettings,
  resolveInternetSyncSettings,
  type LanSyncSettings,
} from './lanSettings';
import {createMobileP2pMetadataResponder} from './mobileP2pResponder';
import {
  decodeP2pFrame,
  deriveRoomId,
  deriveSignalKey,
  deriveSignalToken,
  encodeP2pFrame,
  filterDirectOnlyIceServers,
  P2P_CONTROL_CHANNEL_LABEL,
  P2pFrameReassembler,
  splitPayloadIntoFrames,
  validateSignalingUrl,
  type IceServerEntry,
} from './p2pCrypto';
import {
  createReactNativeWebRtcFactory,
  fetchTurnCredentialsIfNeeded,
} from './p2pRuntime';
import {
  waitForDataChannelDrain,
  type DataChannelLike,
  type PeerConnectionLike,
  type SignalingSocketLike,
  type WebRtcFactory,
} from './p2pTransport';
import {getMobileSyncRepository} from './sqliteRepository';
import type {SyncLibraryRepository} from './types';

export interface MobileP2pHostHandle {
  peerDeviceId: string;
  roomId: string;
  isInitiator: boolean;
  close(): void;
}

interface P2pRpcWireRequest {
  id: string;
  method: 'GET' | 'POST';
  path: string;
  headers?: Record<string, string>;
  bodyBase64?: string;
}

const activeMobileHosts = new Map<string, MobileP2pHostHandle>();
const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Deterministic offerer tie-breaker so two phones joining the same signaling
 * room never collide with simultaneous offers.
 */
export function selectMobileP2pOfferer(localDeviceId: string, peerDeviceId: string): boolean {
  return localDeviceId.trim() < peerDeviceId.trim();
}

function defaultWebSocket(url: string): SignalingSocketLike {
  return new WebSocket(url) as unknown as SignalingSocketLike;
}

async function sendChunkedControlResponse(
  channel: DataChannelLike,
  seq: number,
  responsePayload: Record<string, unknown>,
): Promise<void> {
  const frames = splitPayloadIntoFrames(
    `rpc-res-${seq}-${Date.now()}`,
    'rpc',
    seq,
    JSON.stringify(responsePayload),
  );
  for (const frame of frames) {
    await waitForDataChannelDrain(channel);
    channel.send(encodeP2pFrame(frame));
  }
}

export function listActiveMobileP2pPeers(): string[] {
  return [...activeMobileHosts.keys()];
}

export function stopMobileP2pHost(peerDeviceId?: string): void {
  if (peerDeviceId) {
    const timer = reconnectTimers.get(peerDeviceId);
    if (timer) {
      clearTimeout(timer);
      reconnectTimers.delete(peerDeviceId);
    }
    const existing = activeMobileHosts.get(peerDeviceId);
    if (existing) {
      activeMobileHosts.delete(peerDeviceId);
      existing.close();
    }
    return;
  }
  for (const timer of reconnectTimers.values()) {
    clearTimeout(timer);
  }
  reconnectTimers.clear();
  for (const handle of activeMobileHosts.values()) {
    handle.close();
  }
  activeMobileHosts.clear();
}

export async function startMobileP2pHost(
  peerDeviceId: string,
  options?: {
    repo?: SyncLibraryRepository;
    credentials?: SyncCredentialStore;
    cryptoProvider?: AesGcmProvider;
    getSettings?: () => LanSyncSettings;
    webrtcFactory?: WebRtcFactory;
    turnIceServers?: IceServerEntry[];
    displayName?: string;
    reconnectAttempt?: number;
    enableAutoReconnect?: boolean;
  },
): Promise<MobileP2pHostHandle> {
  const getSettings = options?.getSettings ?? readLanSyncSettings;
  const settings = getSettings();
  const internet = resolveInternetSyncSettings(settings.internet);
  if (settings.mode !== 'lan_and_internet' || !internet.signalingUrl) {
    throw new Error('Internet P2P sync is disabled or missing signaling URL');
  }
  const baseUrl = validateSignalingUrl(internet.signalingUrl);
  const repo = options?.repo ?? getMobileSyncRepository();
  const credentials = options?.credentials ?? createMobileCredentialStore();
  const cryptoProvider = options?.cryptoProvider ?? createExpoAesGcmProvider();
  const device = await repo.getDevice(peerDeviceId);
  if (!device || device.pairingState !== 'trusted') {
    throw new Error('Peer device is not trusted');
  }
  const pairKeyHex = await credentials.getPairKey(peerDeviceId);
  if (!pairKeyHex) {
    throw new Error('Missing pairing key for peer device');
  }
  const meta = await repo.getMeta();
  const pairKey = hexToBytes(pairKeyHex);
  const sigKey = deriveSignalKey(pairKey, meta.installationId, peerDeviceId);
  const roomId = deriveRoomId(sigKey);
  const signalToken = deriveSignalToken(sigKey);
  const isInitiator = selectMobileP2pOfferer(meta.installationId, peerDeviceId);

  stopMobileP2pHost(peerDeviceId);

  const responder = createMobileP2pMetadataResponder({
    repo,
    getPairKey: async id => {
      const hex = await credentials.getPairKey(id);
      return hex ? hexToBytes(hex) : null;
    },
    getEnabledCategories: () => getEnabledCategories(getSettings()),
    getDisplayName: () => options?.displayName || 'Vega Mobile',
    cryptoProvider,
  });

  const stunOnly = filterDirectOnlyIceServers(internet.stunUrls.map(urls => ({urls})));
  const turnServers =
    options?.turnIceServers !== undefined
      ? options.turnIceServers
      : internet.relayPolicy === 'library_only'
        ? await fetchTurnCredentialsIfNeeded(internet.signalingUrl, roomId, signalToken)
        : [];
  const controlIce =
    internet.relayPolicy === 'library_only' && turnServers.length > 0
      ? [...stunOnly, ...turnServers]
      : stunOnly;

  const factory = options?.webrtcFactory ?? createReactNativeWebRtcFactory();
  const ws = (factory.createWebSocket ?? defaultWebSocket)(`${baseUrl}/v2/rooms/${roomId}/ws`);

  let controlPc: PeerConnectionLike | null = null;
  const pendingIce: Array<{candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}> = [];
  let closed = false;
  const attempt = options?.reconnectAttempt ?? 0;

  const makeNonce = async () => bytesToHex(await cryptoProvider.randomBytes(12));
  const sendSignal = (payload: Record<string, unknown>) => {
    if (closed || ws.readyState !== 1) return;
    void makeNonce().then(nonce => {
      if (closed || ws.readyState !== 1) return;
      ws.send(
        JSON.stringify({
          ...payload,
          deviceId: meta.installationId,
          tsMs: Date.now(),
          nonce,
        }),
      );
    });
  };

  const closePc = () => {
    responder.clearSessions();
    try {
      controlPc?.close();
    } catch {}
    controlPc = null;
    pendingIce.length = 0;
  };

  const bindControlChannel = (dc: DataChannelLike) => {
    if (dc.label !== P2P_CONTROL_CHANNEL_LABEL) {
      try {
        dc.close();
      } catch {}
      return;
    }
    const reassembler = new P2pFrameReassembler();
    dc.addEventListener('message', (event: any) => {
      const frame = decodeP2pFrame(String(event?.data ?? ''));
      if (!frame) return;
      const full = reassembler.push(frame);
      if (!full) return;
      void (async () => {
        if (getSettings().mode !== 'lan_and_internet') {
          try {
            dc.close();
          } catch {}
          return;
        }
        let req: P2pRpcWireRequest;
        try {
          req = JSON.parse(full.payload) as P2pRpcWireRequest;
        } catch {
          return;
        }
        if (!req?.id || (req.method !== 'GET' && req.method !== 'POST') || typeof req.path !== 'string') {
          return;
        }
        const bodyText = req.bodyBase64 ? bytesToUtf8(base64ToBytes(req.bodyBase64)) : '';
        const res = await responder.dispatch({
          method: req.method,
          path: req.path,
          bodyText,
        });
        await sendChunkedControlResponse(dc, full.seq, {
          id: req.id,
          status: res.status,
          headers: res.headers,
          bodyBase64: bytesToBase64(utf8ToBytes(res.bodyText)),
        }).catch(() => undefined);
      })();
    });
    dc.addEventListener('close', () => {
      reassembler.clear();
    });
  };

  const ensurePc = () => {
    if (controlPc) return controlPc;
    const pc = factory.createPeerConnection({iceServers: controlIce});
    controlPc = pc;
    pc.addEventListener('datachannel', (ev: any) => {
      if (ev?.channel) bindControlChannel(ev.channel as DataChannelLike);
    });
    pc.addEventListener('icecandidate', (ev: any) => {
      const cand = ev?.candidate;
      if (cand?.candidate) {
        sendSignal({
          type: 'ice',
          channel: 'control',
          targetDeviceId: peerDeviceId,
          candidate: {
            candidate: cand.candidate,
            sdpMid: cand.sdpMid ?? null,
            sdpMLineIndex: cand.sdpMLineIndex ?? null,
          },
        });
      }
    });
    return pc;
  };

  const handle: MobileP2pHostHandle = {
    peerDeviceId,
    roomId,
    isInitiator,
    close() {
      if (closed) return;
      closed = true;
      const timer = reconnectTimers.get(peerDeviceId);
      if (timer) {
        clearTimeout(timer);
        reconnectTimers.delete(peerDeviceId);
      }
      closePc();
      try {
        ws.close();
      } catch {}
      if (activeMobileHosts.get(peerDeviceId) === handle) {
        activeMobileHosts.delete(peerDeviceId);
      }
    },
  };

  ws.addEventListener('open', () => {
    sendSignal({type: 'join', signalToken});
  });

  ws.addEventListener('message', (event: any) => {
    if (closed) return;
    let msg: any;
    try {
      msg = JSON.parse(String(event?.data ?? ''));
    } catch {
      return;
    }
    if (msg.type === 'peer_left') {
      closePc();
      return;
    }
    void (async () => {
      if (msg.type === 'offer' && msg.sdp && msg.channel === 'control') {
        const pc = ensurePc();
        await pc.setRemoteDescription(msg.sdp);
        while (pendingIce.length > 0) {
          await pc.addIceCandidate(pendingIce.shift()!).catch(() => undefined);
        }
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({
          type: 'answer',
          channel: 'control',
          targetDeviceId: peerDeviceId,
          sdp: answer,
        });
      } else if (msg.type === 'answer' && msg.sdp && msg.channel === 'control' && controlPc) {
        await controlPc.setRemoteDescription(msg.sdp);
        while (pendingIce.length > 0) {
          await controlPc.addIceCandidate(pendingIce.shift()!).catch(() => undefined);
        }
      } else if (msg.type === 'ice' && msg.candidate && msg.channel === 'control') {
        if (controlPc?.remoteDescription) {
          await controlPc.addIceCandidate(msg.candidate).catch(() => undefined);
        } else if (pendingIce.length < 64) {
          pendingIce.push(msg.candidate);
        }
      }
    })().catch(() => undefined);
  });

  ws.addEventListener('close', () => {
    if (!closed) {
      handle.close();
      const shouldReconnect = options?.enableAutoReconnect !== false;
      const live = getSettings();
      const liveNet = resolveInternetSyncSettings(live.internet);
      if (shouldReconnect && live.mode === 'lan_and_internet' && liveNet.signalingUrl) {
        const delayMs = Math.min(30_000, 1000 * Math.pow(2, Math.min(attempt, 5)));
        const timer = setTimeout(() => {
          reconnectTimers.delete(peerDeviceId);
          void startMobileP2pHost(peerDeviceId, {
            ...options,
            reconnectAttempt: attempt + 1,
          }).catch(() => undefined);
        }, delayMs);
        reconnectTimers.set(peerDeviceId, timer);
      }
    }
  });

  activeMobileHosts.set(peerDeviceId, handle);
  return handle;
}

export async function syncMobileP2pHosts(): Promise<string[]> {
  const settings = readLanSyncSettings();
  const internet = resolveInternetSyncSettings(settings.internet);
  if (settings.mode !== 'lan_and_internet' || !internet.signalingUrl) {
    stopMobileP2pHost();
    return [];
  }
  const repo = getMobileSyncRepository();
  const devices = await repo.listDevices();
  const trustedIds = new Set(
    devices.filter(d => d.pairingState === 'trusted').map(d => d.deviceId),
  );
  for (const activeId of listActiveMobileP2pPeers()) {
    if (!trustedIds.has(activeId)) {
      stopMobileP2pHost(activeId);
    }
  }
  for (const id of trustedIds) {
    if (!activeMobileHosts.has(id)) {
      await startMobileP2pHost(id).catch(() => undefined);
    }
  }
  return listActiveMobileP2pPeers();
}
