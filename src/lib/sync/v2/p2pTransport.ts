import {
  bytesToHex,
  deriveHelloKey,
  deriveSessionKey,
  helloC2sAad,
  helloS2cAad,
  LAN_PROTOCOL_VERSION,
  openJson,
  rpcC2sAad,
  rpcS2cAad,
  sealJson,
  type AesGcmProvider,
  type EncryptedEnvelope,
} from './lanCrypto';
import type {RelayPolicy} from './lanSettings';
import {
  decodeP2pFrame,
  deriveRoomId,
  deriveSignalKey,
  deriveSignalToken,
  encodeP2pFrame,
  filterDirectOnlyIceServers,
  isRelayIceCandidate,
  P2P_CONTROL_CHANNEL_LABEL,
  P2P_FILES_CHANNEL_LABEL,
  P2P_HIGH_WATERMARK_BYTES,
  P2pFrameReassembler,
  splitPayloadIntoFrames,
  validateSignalingUrl,
  type IceServerEntry,
} from './p2pCrypto';
import type {ConnectionRoute} from './transferPolicy';

export interface SignalMessage {
  type: 'join' | 'offer' | 'answer' | 'ice' | 'ping' | 'pong' | 'bye' | 'peer_joined' | 'peer_left' | 'joined';
  channel?: 'control' | 'files';
  deviceId: string;
  targetDeviceId?: string;
  fromDeviceId?: string;
  signalToken?: string;
  sdp?: {type: 'offer' | 'answer'; sdp: string};
  candidate?: {candidate: string; sdpMid: string | null; sdpMLineIndex: number | null};
  tsMs: number;
  nonce: string;
}

export interface SignalingSocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  removeEventListener?(type: string, listener: (event: any) => void): void;
}

export interface DataChannelLike {
  label: string;
  readyState: string;
  bufferedAmount: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
}

export interface PeerConnectionLike {
  localDescription: {type: string; sdp: string} | null;
  remoteDescription: {type: string; sdp: string} | null;
  createDataChannel(label: string, opts?: {ordered?: boolean}): DataChannelLike;
  createOffer(): Promise<{type: 'offer'; sdp: string}>;
  createAnswer(): Promise<{type: 'answer'; sdp: string}>;
  setLocalDescription(desc: {type: string; sdp: string}): Promise<void>;
  setRemoteDescription(desc: {type: string; sdp: string}): Promise<void>;
  addIceCandidate(candidate: {candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}): Promise<void>;
  getStats?(): Promise<Iterable<any> | Map<string, any>>;
  close(): void;
  addEventListener(type: string, listener: (event: any) => void): void;
}

export interface WebRtcFactory {
  createPeerConnection(config: {iceServers: IceServerEntry[]}): PeerConnectionLike;
  createWebSocket?(url: string): SignalingSocketLike;
}

export function stripRelayLinesFromSdp(sdp: string): string {
  return sdp
    .split(/\r?\n/)
    .filter(line => !(/^a=candidate:/i.test(line) && isRelayIceCandidate(line)))
    .join('\r\n');
}

export async function waitForDataChannelDrain(
  channel: DataChannelLike,
  highWatermark = P2P_HIGH_WATERMARK_BYTES,
  timeoutMs = 10_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (channel.bufferedAmount > highWatermark) {
    if (channel.readyState !== 'open') {
      throw new Error('P2P data channel closed');
    }
    if (Date.now() > deadline) {
      throw new Error('P2P data channel backpressure timeout');
    }
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  if (channel.readyState !== 'open') {
    throw new Error('P2P data channel closed');
  }
}

export interface P2pTransportOptions {
  localDeviceId: string;
  peerDeviceId: string;
  pairKey: Uint8Array;
  signalingUrl: string;
  stunUrls: string[];
  relayPolicy: RelayPolicy;
  turnIceServers?: IceServerEntry[];
  cryptoProvider: AesGcmProvider;
  webrtcFactory: WebRtcFactory;
  now?: () => number;
}

export class P2pDualChannelConnection {
  readonly roomId: string;
  readonly signalToken: string;
  readonly controlIceServers: IceServerEntry[];
  readonly fileIceServers: IceServerEntry[];
  private readonly opts: P2pTransportOptions;
  private readonly now: () => number;
  private ws: SignalingSocketLike | null = null;
  private controlPc: PeerConnectionLike | null = null;
  private filePc: PeerConnectionLike | null = null;
  private controlDc: DataChannelLike | null = null;
  private fileDc: DataChannelLike | null = null;
  private controlReassembler = new P2pFrameReassembler();
  private fileReassembler = new P2pFrameReassembler();
  private route: ConnectionRoute = 'none';
  private fileRoute: 'direct' | 'relay' | 'unknown' = 'unknown';
  private closed = false;
  private onControlMessage?: (payload: string, seq: number) => void;
  private onFileMessage?: (payload: string, seq: number) => void;
  private droppedRelayCandidates = 0;
  private readonly pendingControlIce: Array<{candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}> = [];
  private readonly pendingFileIce: Array<{candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}> = [];
  private role: 'offerer' | 'answerer' | null = null;
  private rpcSeq = 0;
  private readonly pendingRequests = new Map<
    string,
    {
      resolve: (res: {status: number; headers: Record<string, string>; bodyBase64: string}) => void;
      reject: (err: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  private readonly controlOpenWaiters = new Set<() => void>();
  private readonly fileOpenWaiters = new Set<() => void>();

  constructor(opts: P2pTransportOptions) {
    this.opts = opts;
    this.now = opts.now ?? (() => Date.now());
    const signalKey = deriveSignalKey(opts.pairKey, opts.localDeviceId, opts.peerDeviceId);
    this.roomId = deriveRoomId(signalKey);
    this.signalToken = deriveSignalToken(signalKey);
    const stunEntries = filterDirectOnlyIceServers(
      opts.stunUrls.map(url => ({urls: url})),
    );
    this.fileIceServers = stunEntries;
    const turnEntries =
      opts.relayPolicy === 'library_only' && Array.isArray(opts.turnIceServers)
        ? opts.turnIceServers
        : [];
    this.controlIceServers = [...stunEntries, ...turnEntries];
  }

  getRoute(): ConnectionRoute {
    return this.route;
  }

  getDroppedRelayCandidateCount(): number {
    return this.droppedRelayCandidates;
  }

  setMessageHandlers(handlers: {
    onControlMessage?: (payload: string, seq: number) => void;
    onFileMessage?: (payload: string, seq: number) => void;
  }): void {
    this.onControlMessage = handlers.onControlMessage;
    this.onFileMessage = handlers.onFileMessage;
  }

  private async nextNonce(): Promise<string> {
    return bytesToHex(await this.opts.cryptoProvider.randomBytes(12));
  }

  private async sendSignal(msg: Omit<SignalMessage, 'deviceId' | 'tsMs' | 'nonce'>): Promise<void> {
    if (!this.ws || this.closed) {
      throw new Error('Signaling connection is closed');
    }
    const envelope: SignalMessage = {
      ...msg,
      deviceId: this.opts.localDeviceId,
      tsMs: this.now(),
      nonce: await this.nextNonce(),
    };
    this.ws.send(JSON.stringify(envelope));
  }

  async connectSignaling(): Promise<void> {
    const base = validateSignalingUrl(this.opts.signalingUrl);
    const wsUrl = `${base}/v2/rooms/${this.roomId}/ws`;
    const ws = this.opts.webrtcFactory.createWebSocket
      ? this.opts.webrtcFactory.createWebSocket(wsUrl)
      : new WebSocket(wsUrl) as unknown as SignalingSocketLike;
    this.ws = ws;
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        fn();
      };
      const onOpen = () => {
        void this.sendSignal({
          type: 'join',
          signalToken: this.signalToken,
        }).catch(err => settle(() => reject(err instanceof Error ? err : new Error(String(err)))));
      };
      const onErr = () => settle(() => reject(new Error('Signaling WebSocket error')));
      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onErr);
      ws.addEventListener('message', (event: any) => {
        const raw = String(event?.data ?? '');
        try {
          const parsed = JSON.parse(raw) as {type?: string; code?: string; error?: string};
          if (parsed.type === 'joined') {
            settle(resolve);
            return;
          }
          if (parsed.type === 'error' && !settled) {
            settle(() => reject(new Error(parsed.error || parsed.code || 'Signaling join rejected')));
            return;
          }
        } catch {
          // Ignore malformed envelope in join waiter.
        }
        void this.handleSignalRaw(raw);
      });
      ws.addEventListener('close', () => {
        if (!settled) {
          settle(() => reject(new Error('Signaling WebSocket closed before join')));
        }
        if (!this.closed) {
          this.route = 'none';
          this.fileRoute = 'unknown';
        }
      });
      if (ws.readyState === 1) {
        onOpen();
      }
    });
  }

  initPeerConnections(role: 'offerer' | 'answerer'): void {
    if (this.closed) throw new Error('Connection is closed');
    this.role = role;
    this.controlPc = this.opts.webrtcFactory.createPeerConnection({
      iceServers: this.controlIceServers,
    });
    // Direct-only invariant: file peer connection never receives TURN servers.
    this.filePc = this.opts.webrtcFactory.createPeerConnection({
      iceServers: this.fileIceServers,
    });
    this.wireIceCandidateEmitter(this.controlPc, 'control');
    this.wireIceCandidateEmitter(this.filePc, 'files');

    if (role === 'offerer') {
      this.bindChannel(
        this.controlPc.createDataChannel(P2P_CONTROL_CHANNEL_LABEL, {ordered: true}),
        'control',
      );
      this.bindChannel(
        this.filePc.createDataChannel(P2P_FILES_CHANNEL_LABEL, {ordered: true}),
        'files',
      );
    } else {
      this.controlPc.addEventListener('datachannel', (ev: any) => {
        if (ev?.channel?.label === P2P_CONTROL_CHANNEL_LABEL) {
          this.bindChannel(ev.channel, 'control');
        } else {
          ev?.channel?.close?.();
        }
      });
      this.filePc.addEventListener('datachannel', (ev: any) => {
        if (ev?.channel?.label === P2P_FILES_CHANNEL_LABEL) {
          this.bindChannel(ev.channel, 'files');
        } else {
          ev?.channel?.close?.();
        }
      });
    }
  }

  private wireIceCandidateEmitter(pc: PeerConnectionLike, channel: 'control' | 'files'): void {
    pc.addEventListener('icecandidate', (event: any) => {
      const cand = event?.candidate;
      if (!cand || this.closed) return;
      const candStr = String(cand.candidate ?? '');
      if (channel === 'files' && isRelayIceCandidate(candStr)) {
        this.droppedRelayCandidates += 1;
        return;
      }
      void this.sendSignal({
        type: 'ice',
        channel,
        targetDeviceId: this.opts.peerDeviceId,
        candidate: {
          candidate: candStr,
          sdpMid: cand.sdpMid ?? null,
          sdpMLineIndex: typeof cand.sdpMLineIndex === 'number' ? cand.sdpMLineIndex : null,
        },
      }).catch(() => undefined);
    });
  }

  private bindChannel(dc: DataChannelLike, kind: 'control' | 'files'): void {
    if (kind === 'control') this.controlDc = dc;
    else this.fileDc = dc;
    const notifyOpen = () => {
      const waiters = kind === 'control' ? this.controlOpenWaiters : this.fileOpenWaiters;
      for (const fn of [...waiters]) {
        waiters.delete(fn);
        fn();
      }
    };
    if (dc.readyState === 'open') notifyOpen();
    dc.addEventListener('open', notifyOpen);
    dc.addEventListener('message', (event: any) => {
      const frame = decodeP2pFrame(String(event?.data ?? ''));
      if (!frame) return;
      const full =
        kind === 'control'
          ? this.controlReassembler.push(frame)
          : this.fileReassembler.push(frame);
      if (!full) return;
      try {
        const parsed = JSON.parse(full.payload) as {
          id?: string;
          status?: number;
          headers?: Record<string, string>;
          bodyBase64?: string;
        };
        if (parsed && typeof parsed.id === 'string' && typeof parsed.status === 'number') {
          const waiter = this.pendingRequests.get(parsed.id);
          if (waiter) {
            this.pendingRequests.delete(parsed.id);
            clearTimeout(waiter.timer);
            waiter.resolve({
              status: parsed.status,
              headers: parsed.headers ?? {},
              bodyBase64: typeof parsed.bodyBase64 === 'string' ? parsed.bodyBase64 : '',
            });
          }
        }
      } catch {
        // Non-JSON payload passes through to raw listeners.
      }
      if (kind === 'control') this.onControlMessage?.(full.payload, full.seq);
      else this.onFileMessage?.(full.payload, full.seq);
    });
  }

  async waitForChannelOpen(channel: 'control' | 'files', timeoutMs = 15_000): Promise<void> {
    if (this.closed) throw new Error('P2P connection closed');
    const dc = channel === 'control' ? this.controlDc : this.fileDc;
    if (dc?.readyState === 'open') return;
    const waiters = channel === 'control' ? this.controlOpenWaiters : this.fileOpenWaiters;
    await new Promise<void>((resolve, reject) => {
      const onOpen = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        waiters.delete(onOpen);
        reject(new Error(`Timed out waiting for P2P ${channel} channel`));
      }, timeoutMs);
      waiters.add(onOpen);
    });
  }

  async request(params: {
    channel: 'control' | 'files';
    method: 'GET' | 'POST';
    path: string;
    headers?: Record<string, string>;
    bodyBase64?: string;
    timeoutMs?: number;
  }): Promise<{status: number; headers: Record<string, string>; bodyBase64: string}> {
    if (params.channel === 'files') {
      this.assertFileChannelIsDirect();
    } else if (!this.controlDc || this.controlDc.readyState !== 'open') {
      throw new Error('Control P2P channel is not open');
    }
    this.rpcSeq += 1;
    const seq = this.rpcSeq;
    const id = `${params.channel}-${seq}-${this.now()}`;
    const timeoutMs = params.timeoutMs ?? 20_000;
    const responsePromise = new Promise<{status: number; headers: Record<string, string>; bodyBase64: string}>(
      (resolve, reject) => {
        const timer = setTimeout(() => {
          this.pendingRequests.delete(id);
          reject(new Error(`P2P request timed out: ${params.path}`));
        }, timeoutMs);
        this.pendingRequests.set(id, {resolve, reject, timer});
      },
    );
    const wire = JSON.stringify({
      id,
      method: params.method,
      path: params.path,
      headers: params.headers,
      bodyBase64: params.bodyBase64,
    });
    try {
      if (params.channel === 'files') {
        await this.sendFilePayload(seq, wire);
      } else {
        await this.sendControlPayload(seq, wire);
      }
    } catch (err) {
      const waiter = this.pendingRequests.get(id);
      if (waiter) {
        this.pendingRequests.delete(id);
        clearTimeout(waiter.timer);
      }
      throw err;
    }
    return responsePromise;
  }

  async sendOffer(channel: 'control' | 'files'): Promise<void> {
    const pc = channel === 'control' ? this.controlPc : this.filePc;
    if (!pc) throw new Error('Peer connection not initialized');
    const offer = await pc.createOffer();
    const safeSdp =
      channel === 'files'
        ? {type: 'offer' as const, sdp: stripRelayLinesFromSdp(offer.sdp)}
        : offer;
    await pc.setLocalDescription(safeSdp);
    await this.sendSignal({
      type: 'offer',
      channel,
      targetDeviceId: this.opts.peerDeviceId,
      sdp: safeSdp,
    });
  }

  async handleSignalRaw(rawText: string): Promise<void> {
    let msg: Partial<SignalMessage>;
    try {
      msg = JSON.parse(rawText) as Partial<SignalMessage>;
    } catch {
      return;
    }
    if (msg.type === 'peer_joined' && this.role === 'offerer' && !this.closed) {
      void this.sendOffer('control').catch(() => undefined);
      void this.sendOffer('files').catch(() => undefined);
      return;
    }
    if (msg.type === 'ice' && msg.candidate && (msg.channel === 'control' || msg.channel === 'files')) {
      if (msg.channel === 'files' && isRelayIceCandidate(msg.candidate.candidate)) {
        this.droppedRelayCandidates += 1;
        return;
      }
      const pc = msg.channel === 'control' ? this.controlPc : this.filePc;
      const queue = msg.channel === 'control' ? this.pendingControlIce : this.pendingFileIce;
      if (pc?.remoteDescription) {
        await pc.addIceCandidate(msg.candidate);
      } else if (queue.length < 64) {
        queue.push(msg.candidate);
      }
      return;
    }
    if (msg.type === 'offer' && msg.sdp && (msg.channel === 'control' || msg.channel === 'files')) {
      const pc = msg.channel === 'control' ? this.controlPc : this.filePc;
      if (!pc) return;
      const safeSdp =
        msg.channel === 'files'
          ? {type: 'offer' as const, sdp: stripRelayLinesFromSdp(msg.sdp.sdp)}
          : msg.sdp;
      await pc.setRemoteDescription(safeSdp);
      const queue = msg.channel === 'control' ? this.pendingControlIce : this.pendingFileIce;
      while (queue.length > 0) {
        const cand = queue.shift()!;
        await pc.addIceCandidate(cand).catch(() => undefined);
      }
      const answer = await pc.createAnswer();
      const safeAnswer =
        msg.channel === 'files'
          ? {type: 'answer' as const, sdp: stripRelayLinesFromSdp(answer.sdp)}
          : answer;
      await pc.setLocalDescription(safeAnswer);
      await this.sendSignal({
        type: 'answer',
        channel: msg.channel,
        targetDeviceId: this.opts.peerDeviceId,
        sdp: safeAnswer,
      });
      return;
    }
    if (msg.type === 'answer' && msg.sdp && (msg.channel === 'control' || msg.channel === 'files')) {
      const pc = msg.channel === 'control' ? this.controlPc : this.filePc;
      if (!pc) return;
      const safeSdp =
        msg.channel === 'files'
          ? {type: 'answer' as const, sdp: stripRelayLinesFromSdp(msg.sdp.sdp)}
          : msg.sdp;
      await pc.setRemoteDescription(safeSdp);
      const queue = msg.channel === 'control' ? this.pendingControlIce : this.pendingFileIce;
      while (queue.length > 0) {
        const cand = queue.shift()!;
        await pc.addIceCandidate(cand).catch(() => undefined);
      }
    }
  }

  async refreshSelectedRoute(): Promise<ConnectionRoute> {
    if (this.closed) {
      this.fileRoute = 'unknown';
      return 'none';
    }
    const isDirectType = (t: unknown) => t === 'host' || t === 'srflx' || t === 'prflx';
    const checkPc = async (pc: PeerConnectionLike | null): Promise<'direct' | 'relay' | 'unknown'> => {
      if (!pc?.getStats) return 'unknown';
      const stats = await pc.getStats();
      const list: any[] = [];
      for (const item of stats as Iterable<any>) {
        list.push(Array.isArray(item) ? item[1] : item);
      }
      const byId = new Map<string, any>();
      for (const s of list) {
        if (s?.id) byId.set(s.id, s);
      }
      const selectedPair = list.find(
        s => s?.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded')),
      );
      if (!selectedPair) return 'unknown';
      const local = byId.get(selectedPair.localCandidateId);
      const remote = byId.get(selectedPair.remoteCandidateId);
      if (local?.candidateType === 'relay' || remote?.candidateType === 'relay') {
        return 'relay';
      }
      // Require positive direct candidate evidence on BOTH ends independently of control.
      if (isDirectType(local?.candidateType) && isDirectType(remote?.candidateType)) {
        return 'direct';
      }
      return 'unknown';
    };
    this.fileRoute = await checkPc(this.filePc);
    const ctrlState = await checkPc(this.controlPc);
    if (ctrlState === 'direct') {
      this.route = 'p2p_direct';
    } else if (ctrlState === 'relay' || this.opts.turnIceServers?.length) {
      this.route = 'p2p_relayed';
    } else if (this.fileRoute === 'direct') {
      this.route = 'p2p_direct';
    } else if (this.fileRoute === 'relay') {
      this.route = 'p2p_relayed';
    } else {
      this.route = 'none';
    }
    return this.route;
  }

  assertFileChannelIsDirect(): void {
    // File transfers over internet P2P / cellular data are disabled; keep Wi-Fi/LAN only.
    throw new Error('waiting_direct_connection');
  }

  async sendControlPayload(seq: number, payload: string): Promise<number> {
    if (!this.controlDc || this.controlDc.readyState !== 'open') {
      throw new Error('Control P2P channel is not open');
    }
    const streamId = `c-${seq}`;
    const frames = splitPayloadIntoFrames(streamId, 'rpc', seq, payload);
    let sentBytes = 0;
    for (const frame of frames) {
      await waitForDataChannelDrain(this.controlDc);
      const encoded = encodeP2pFrame(frame);
      this.controlDc.send(encoded);
      sentBytes += encoded.length;
    }
    return sentBytes;
  }

  async sendFilePayload(seq: number, payload: string): Promise<number> {
    // Fail closed: bulk file bytes can never use the control channel or any TURN relay.
    this.assertFileChannelIsDirect();
    const streamId = `f-${seq}`;
    const frames = splitPayloadIntoFrames(streamId, 'file', seq, payload);
    let sentBytes = 0;
    for (const frame of frames) {
      await waitForDataChannelDrain(this.fileDc!);
      const encoded = encodeP2pFrame(frame);
      this.fileDc!.send(encoded);
      sentBytes += encoded.length;
    }
    return sentBytes;
  }

  async sealAuthenticatedHello(categories: string[]): Promise<{
    clientNonce: string;
    helloKey: Uint8Array;
    envelope: EncryptedEnvelope;
  }> {
    const clientNonce = bytesToHex(await this.opts.cryptoProvider.randomBytes(16));
    const helloKey = deriveHelloKey(
      this.opts.pairKey,
      this.opts.localDeviceId,
      this.opts.peerDeviceId,
      clientNonce,
    );
    const envelope = await sealJson(
      this.opts.cryptoProvider,
      helloKey,
      helloC2sAad(this.opts.localDeviceId, clientNonce),
      {
        protocolVersion: LAN_PROTOCOL_VERSION,
        peerDeviceId: this.opts.localDeviceId,
        categories,
      },
    );
    return {clientNonce, helloKey, envelope};
  }

  async verifyAuthenticatedServerHello(
    helloKey: Uint8Array,
    clientNonce: string,
    serverNonce: string,
    envelope: EncryptedEnvelope,
  ): Promise<{sessionId: string; sessionKey: Uint8Array; categories: string[]; dbGeneration: string}> {
    const payload = await openJson<{
      protocolVersion: number;
      sessionId: string;
      categories: string[];
      dbGeneration: string;
    }>(
      this.opts.cryptoProvider,
      helloKey,
      helloS2cAad(this.opts.localDeviceId, clientNonce, serverNonce),
      envelope,
    );
    if (payload.protocolVersion !== LAN_PROTOCOL_VERSION) {
      throw new Error('Peer P2P protocol version mismatch');
    }
    const sessionKey = deriveSessionKey(
      this.opts.pairKey,
      payload.sessionId,
      this.opts.localDeviceId,
      this.opts.peerDeviceId,
      clientNonce,
      serverNonce,
    );
    return {
      sessionId: payload.sessionId,
      sessionKey,
      categories: payload.categories,
      dbGeneration: payload.dbGeneration,
    };
  }

  async sealRpcEnvelope(sessionId: string, sessionKey: Uint8Array, seq: number, payload: unknown): Promise<EncryptedEnvelope> {
    return sealJson(this.opts.cryptoProvider, sessionKey, rpcC2sAad(sessionId, seq), payload);
  }

  async openRpcEnvelope<T>(sessionId: string, sessionKey: Uint8Array, seq: number, envelope: EncryptedEnvelope): Promise<T> {
    return openJson<T>(this.opts.cryptoProvider, sessionKey, rpcS2cAad(sessionId, seq), envelope);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.route = 'none';
    this.fileRoute = 'unknown';
    this.pendingControlIce.length = 0;
    this.pendingFileIce.length = 0;
    for (const [id, waiter] of this.pendingRequests) {
      this.pendingRequests.delete(id);
      clearTimeout(waiter.timer);
      waiter.reject(new Error('P2P connection closed'));
    }
    this.controlOpenWaiters.clear();
    this.fileOpenWaiters.clear();
    this.controlReassembler.clear();
    this.fileReassembler.clear();
    try { this.controlDc?.close(); } catch {}
    try { this.fileDc?.close(); } catch {}
    try { this.controlPc?.close(); } catch {}
    try { this.filePc?.close(); } catch {}
    try { this.ws?.close(); } catch {}
    this.controlDc = null;
    this.fileDc = null;
    this.controlPc = null;
    this.filePc = null;
    this.ws = null;
  }
}

function isNonFallbackPolicyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /pin|certificate|tls|forbidden|unpair|disabled|permission|policy|unauthorized|\b401\b|\b403\b/i.test(msg);
}

export class LanFirstRouteCoordinator<TSession extends {close(): Promise<void> | void}> {
  private readonly activeP2pSessions = new Map<string, Set<TSession>>();
  private generation = 0;

  private trackSession(peerDeviceId: string, session: TSession): void {
    let set = this.activeP2pSessions.get(peerDeviceId);
    if (!set) {
      set = new Set();
      this.activeP2pSessions.set(peerDeviceId, set);
    }
    set.add(session);
    const origClose = session.close.bind(session);
    session.close = () => {
      const current = this.activeP2pSessions.get(peerDeviceId);
      if (current) {
        current.delete(session);
        if (current.size === 0) this.activeP2pSessions.delete(peerDeviceId);
      }
      return origClose();
    };
  }

  async selectSession(params: {
    peerDeviceId: string;
    internetEnabled: boolean;
    tryLan: () => Promise<TSession>;
    tryP2p?: () => Promise<{session: TSession; route: 'p2p_direct' | 'p2p_relayed'}>;
  }): Promise<{session: TSession; route: ConnectionRoute}> {
    try {
      const lanSession = await params.tryLan();
      await this.closePeerInternetSessions(params.peerDeviceId);
      return {session: lanSession, route: 'lan'};
    } catch (lanErr) {
      if (!params.internetEnabled || !params.tryP2p || isNonFallbackPolicyError(lanErr)) {
        throw lanErr;
      }
      const openGen = this.generation;
      const p2p = await params.tryP2p();
      if (openGen !== this.generation) {
        await Promise.resolve(p2p.session.close()).catch(() => undefined);
        throw new Error('Internet P2P sync was disabled while connecting');
      }
      this.trackSession(params.peerDeviceId, p2p.session);
      return {session: p2p.session, route: p2p.route};
    }
  }

  async closePeerInternetSessions(peerDeviceId: string): Promise<void> {
    const existing = this.activeP2pSessions.get(peerDeviceId);
    if (!existing) return;
    const list = [...existing];
    this.activeP2pSessions.delete(peerDeviceId);
    await Promise.all(list.map(s => Promise.resolve(s.close()).catch(() => undefined)));
  }

  async closeAllInternetSessions(): Promise<void> {
    this.generation += 1;
    const list: TSession[] = [];
    for (const set of this.activeP2pSessions.values()) {
      for (const s of set) list.push(s);
    }
    this.activeP2pSessions.clear();
    await Promise.all(list.map(s => Promise.resolve(s.close()).catch(() => undefined)));
  }

  hasActiveInternetSession(peerDeviceId: string): boolean {
    const set = this.activeP2pSessions.get(peerDeviceId);
    return Boolean(set && set.size > 0);
  }
}
