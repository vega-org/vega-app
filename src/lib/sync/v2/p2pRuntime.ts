import {createMobileCredentialStore} from './credentials';
import {readMobileNetworkTransportState} from './fileIo';
import {LanHttpClient, type LanSyncSession} from './lanClient';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  createExpoAesGcmProvider,
  hexToBytes,
  utf8ToBytes,
} from './lanCrypto';
import {getEnabledCategories, readLanSyncSettings, resolveFileTransferSettings, resolveInternetSyncSettings, type SyncCategory} from './lanSettings';
import {deriveRoomId, deriveSignalKey, deriveSignalToken, validateSignalingUrl, type IceServerEntry} from './p2pCrypto';
import {
  LanFirstRouteCoordinator,
  P2pDualChannelConnection,
  type PeerConnectionLike,
  type WebRtcFactory,
} from './p2pTransport';
import {getMobileSyncRepository} from './sqliteRepository';
import {evaluateLibraryCategoryPolicy, formatUsagePeriodKey} from './transferPolicy';

const routeCoordinator = new LanFirstRouteCoordinator<{close(): Promise<void> | void}>();

export function getMobileRouteCoordinator() {
  return routeCoordinator;
}

export function createReactNativeWebRtcFactory(): WebRtcFactory {
  const webrtc = require('react-native-webrtc') as {
    RTCPeerConnection: new (config: {iceServers: unknown[]}) => PeerConnectionLike;
  };
  return {
    createPeerConnection(config) {
      return new webrtc.RTCPeerConnection({iceServers: config.iceServers});
    },
  };
}

function pathFromUrl(rawUrl: string): string {
  const match = /^https?:\/\/[^/]+(\/.*)$/i.exec(rawUrl);
  return match ? match[1] : rawUrl;
}

function headersToRecord(raw?: RequestInit['headers']): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw) return out;
  if (raw instanceof Headers) {
    raw.forEach((v, k) => {
      out[k] = v;
    });
    return out;
  }
  if (Array.isArray(raw)) {
    for (const [k, v] of raw) out[k] = v;
    return out;
  }
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined) out[k] = String(v);
  }
  return out;
}

function encodeRequestBody(body: RequestInit['body']): string | undefined {
  if (body == null) return undefined;
  if (typeof body === 'string') return bytesToBase64(utf8ToBytes(body));
  if (body instanceof Uint8Array) return bytesToBase64(body);
  if (body instanceof ArrayBuffer) return bytesToBase64(new Uint8Array(body));
  if (ArrayBuffer.isView(body)) {
    return bytesToBase64(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
  }
  return undefined;
}

export function createP2pFetch(
  conn: P2pDualChannelConnection,
  checkRequestAllowed?: (path: string) => Promise<void> | void,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (init?.signal?.aborted) {
      throw new Error('Request aborted');
    }
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const path = pathFromUrl(rawUrl);
    if (path.startsWith('/vega-sync/v2/files/')) {
      throw new Error('File transfers run over local Wi-Fi only');
    }
    if (checkRequestAllowed) {
      await checkRequestAllowed(path);
    }
    const method = (init?.method ?? 'GET').toUpperCase() === 'POST' ? 'POST' : 'GET';
    const reqPromise = conn.request({
      channel: 'control',
      method,
      path,
      headers: headersToRecord(init?.headers),
      bodyBase64: encodeRequestBody(init?.body),
    });
    const res = init?.signal
      ? await new Promise<Awaited<typeof reqPromise>>((resolve, reject) => {
          const onAbort = () => reject(new Error('Request aborted'));
          init.signal!.addEventListener('abort', onAbort, {once: true});
          reqPromise.then(
            val => {
              init.signal!.removeEventListener('abort', onAbort);
              resolve(val);
            },
            err => {
              init.signal!.removeEventListener('abort', onAbort);
              reject(err);
            },
          );
        })
      : await reqPromise;
    const bytes = res.bodyBase64 ? base64ToBytes(res.bodyBase64) : new Uint8Array(0);
    const lowerHeaders = new Map<string, string>();
    for (const [k, v] of Object.entries(res.headers ?? {})) {
      lowerHeaders.set(k.toLowerCase(), v);
    }
    const headerShim = {
      get: (name: string) => lowerHeaders.get(name.toLowerCase()) ?? null,
      has: (name: string) => lowerHeaders.has(name.toLowerCase()),
      forEach: (cb: (val: string, key: string) => void) => lowerHeaders.forEach((v, k) => cb(v, k)),
    };
    return {
      ok: res.status >= 200 && res.status < 300,
      status: res.status,
      headers: headerShim,
      text: async () => bytesToUtf8(bytes),
      json: async () => JSON.parse(bytesToUtf8(bytes)),
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as unknown as Response;
  }) as typeof fetch;
}

export async function fetchTurnCredentialsIfNeeded(
  signalingUrl: string,
  roomId: string,
  signalToken: string,
): Promise<IceServerEntry[]> {
  try {
    const httpBase = validateSignalingUrl(signalingUrl)
      .replace(/^wss:/i, 'https:')
      .replace(/^ws:/i, 'http:');
    const resp = await fetch(`${httpBase}/v2/rooms/${roomId}/turn`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({signalToken}),
    });
    if (!resp.ok) return [];
    const data = (await resp.json()) as {iceServers?: IceServerEntry[]};
    return Array.isArray(data.iceServers) ? data.iceServers : [];
  } catch {
    return [];
  }
}

export async function openMobileP2pConnection(
  peerDeviceId: string,
  options?: {
    webrtcFactory?: WebRtcFactory;
    turnIceServers?: Array<{urls: string | string[]; username?: string; credential?: string}>;
  },
): Promise<P2pDualChannelConnection> {
  const settings = readLanSyncSettings();
  if (settings.mode !== 'lan_and_internet') {
    throw new Error('Internet P2P sync is disabled');
  }
  const internet = resolveInternetSyncSettings(settings.internet);
  if (!internet.signalingUrl) {
    throw new Error('Configure a signaling server URL before using internet P2P sync');
  }
  const repo = getMobileSyncRepository();
  const device = await repo.getDevice(peerDeviceId);
  if (!device || device.pairingState !== 'trusted') {
    throw new Error('Peer device is not paired');
  }
  const pairKeyHex = await createMobileCredentialStore().getPairKey(peerDeviceId);
  if (!pairKeyHex) {
    throw new Error('Missing pairing key for peer device');
  }
  const meta = await repo.getMeta();
  const pairKey = hexToBytes(pairKeyHex);
  const sigKey = deriveSignalKey(pairKey, meta.installationId, peerDeviceId);
  const roomId = deriveRoomId(sigKey);
  const signalToken = deriveSignalToken(sigKey);
  const turnServers =
    options?.turnIceServers !== undefined
      ? options.turnIceServers
      : internet.relayPolicy === 'library_only'
        ? await fetchTurnCredentialsIfNeeded(internet.signalingUrl, roomId, signalToken)
        : [];
  const conn = new P2pDualChannelConnection({
    localDeviceId: meta.installationId,
    peerDeviceId,
    pairKey,
    signalingUrl: internet.signalingUrl,
    stunUrls: internet.stunUrls,
    relayPolicy: internet.relayPolicy,
    turnIceServers: turnServers,
    cryptoProvider: createExpoAesGcmProvider(),
    webrtcFactory: options?.webrtcFactory ?? createReactNativeWebRtcFactory(),
  });
  await conn.connectSignaling();
  conn.initPeerConnections('offerer');
  await conn.sendOffer('control');
  return conn;
}

export async function openMobileP2pSession(
  peerDeviceId: string,
  options?: {
    categories?: SyncCategory[];
    forFileTransfer?: boolean;
    webrtcFactory?: WebRtcFactory;
    turnIceServers?: Array<{urls: string | string[]; username?: string; credential?: string}>;
  },
): Promise<{
  session: LanSyncSession;
  endpoint: string;
  route: 'p2p_direct' | 'p2p_relayed';
  connection: P2pDualChannelConnection;
}> {
  if (options?.forFileTransfer) {
    throw new Error('File transfers run over local Wi-Fi only');
  }
  const conn = await openMobileP2pConnection(peerDeviceId, options);
  try {
    await conn.waitForChannelOpen('control', 15_000);
    const route = await conn.refreshSelectedRoute();
    const repo = getMobileSyncRepository();
    const meta = await repo.getMeta();
    const pairKeyHex = await createMobileCredentialStore().getPairKey(peerDeviceId);
    if (!pairKeyHex) throw new Error('Missing pairing key for peer device');
    const settings = readLanSyncSettings();
    const ftSettings = resolveFileTransferSettings(settings.fileTransfer);
    const network = await readMobileNetworkTransportState();
    const usageRows = repo.listNetworkUsage
      ? await repo.listNetworkUsage(formatUsagePeriodKey(Date.now()))
      : [];
    const usedCellular = usageRows
      .filter(row => row.interfaceKind === 'cellular')
      .reduce((sum, row) => sum + Math.max(0, row.bytes || 0), 0);
    const enabled = getEnabledCategories(settings);
    const requested = (options?.categories ?? enabled).filter(
      cat => cat !== 'assets' && enabled.includes(cat),
    );
    const allowed: SyncCategory[] = [];
    let lastReason: string | null = null;
    for (const cat of requested) {
      const decision = evaluateLibraryCategoryPolicy(settings.internet, cat, network, route, {
        allowRoaming: ftSettings.allowRoaming,
        allowMeteredWifi: ftSettings.allowMeteredWifi,
        budgetBytesUsed: usedCellular,
      });
      if (decision.allowed) {
        allowed.push(cat);
      } else {
        lastReason = decision.pauseReason;
      }
    }
    if (allowed.length === 0) {
      throw new Error(lastReason || 'internet_disabled');
    }
    const client = new LanHttpClient('https://127.0.0.1', {
      fetchFn: createP2pFetch(conn, async path => {
        const liveSettings = readLanSyncSettings();
        if (liveSettings.mode !== 'lan_and_internet') {
          throw new Error('internet_disabled');
        }
        if (path.startsWith('/vega-sync/v2/files/')) {
          throw new Error('File transfers run over local Wi-Fi only');
        }
        const liveNet = await readMobileNetworkTransportState();
        const liveFt = resolveFileTransferSettings(liveSettings.fileTransfer);
        const liveDecision = evaluateLibraryCategoryPolicy(
          liveSettings.internet,
          allowed[0],
          liveNet,
          conn.getRoute(),
          {
            allowRoaming: liveFt.allowRoaming,
            allowMeteredWifi: liveFt.allowMeteredWifi,
          },
        );
        if (!liveDecision.allowed) {
          throw new Error(liveDecision.pauseReason);
        }
      }),
      timeoutMs: 20_000,
    });
    const session = await client.openSession({
      cryptoProvider: createExpoAesGcmProvider(),
      peerDeviceId: meta.installationId,
      desktopDeviceId: peerDeviceId,
      pairKey: hexToBytes(pairKeyHex),
      categories: allowed,
    });
    const originalClose = session.close.bind(session);
    session.close = async () => {
      try {
        await originalClose();
      } finally {
        conn.close();
      }
    };
    return {
      session,
      endpoint: `p2p://${conn.roomId.slice(0, 12)}`,
      route: route === 'p2p_direct' ? 'p2p_direct' : 'p2p_relayed',
      connection: conn,
    };
  } catch (err) {
    conn.close();
    throw err;
  }
}

export async function enforceInternetSyncModeChange(nextMode: string): Promise<void> {
  if (nextMode !== 'lan_and_internet') {
    await routeCoordinator.closeAllInternetSessions();
    try {
      const {stopMobileP2pHost} = require('./mobileP2pHost') as typeof import('./mobileP2pHost');
      stopMobileP2pHost();
    } catch {
      // Optional host loop may not be loaded.
    }
  }
}
