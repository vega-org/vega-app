import {
  bytesToHex,
  constantTimeEqual,
  deriveHelloKey,
  deriveSessionKey,
  fileC2sAad,
  fileS2cAad,
  helloC2sAad,
  helloS2cAad,
  LAN_PROTOCOL_VERSION,
  openBinaryFrame,
  openJson,
  rpcC2sAad,
  rpcS2cAad,
  sealBinaryFrame,
  sealJson,
  sha256,
  type AesGcmProvider,
  type EncryptedEnvelope,
} from './lanCrypto';
import type {SyncCategory} from './lanSettings';
import type {ApplyBatchResult, AssetInput, ChangePage, SnapshotPage, SyncChange} from './types';

export interface ByteRange {
  startByte: number;
  endByte: number;
}

export interface RemoteFileOffer {
  mediaKey: string;
  assetId: string;
  title: string;
  showName: string | null;
  episodeName: string | null;
  seasonTitle: string | null;
  mediaType: string;
  isSubtitle: boolean;
  subtitleParentKey: string | null;
  suggestedFileName: string | null;
  digestSha256: string | null;
  totalBytes: number;
  variant: string | null;
  completedAtMs?: number;
  updatedAtMs: number;
}

export interface AvailableFilesResponse {
  files: RemoteFileOffer[];
  maxChunkBytes: number;
  recommendedChunkBytes: number;
  hasMore?: boolean;
  nextCursor?: string | null;
}

export interface DownloadPreparedResponse {
  offer: RemoteFileOffer;
  relatedSubtitles: RemoteFileOffer[];
  missingSubtitles?: string[];
  maxChunkBytes: number;
  recommendedChunkBytes: number;
}

export interface UploadSessionResponse {
  transferId: string;
  status: string;
  alreadyPresent: boolean;
  verifiedRanges: ByteRange[];
  verifiedBytes: number;
  maxChunkBytes: number;
}

export interface UploadFinalizedResponse {
  transferId: string;
  mediaKey: string;
  digestSha256: string;
  totalBytes: number;
  displayFileName: string;
}

export interface UploadChunkAck {
  transferId: string;
  offset: number;
  length: number;
  verifiedBytes: number;
}

export interface DownloadChunkResult {
  offset: number;
  length: number;
  chunkSha256: string;
  bytes: Uint8Array;
}

export interface NativeDownloadChunkResult {
  offset: number;
  length: number;
  chunkSha256: string;
  wireBytesReceived: number;
}

export interface NativeUploadChunkResult {
  ack: UploadChunkAck;
  chunkSha256: string;
  wireBytesSent: number;
}

export interface PinnedHttpResponse {
  status: number;
  body: string;
  headers?: Record<string, string>;
}

export interface PinnedHttpsTransport {
  request(params: {
    url: string;
    pinnedCertSha256: string;
    method: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<PinnedHttpResponse>;
}

export interface NativeChunkTransferBridge {
  downloadChunkToStaging(params: {
    url: string;
    pinnedCertSha256: string;
    transferId: string;
    sessionId: string;
    seq: number;
    sessionKeyHex: string;
    mediaKey: string;
    expectedDigestSha256: string;
    offset: number;
    length: number;
    requestEnvelopeJson: string;
    stagingPath: string;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<{
    ok: boolean;
    status?: number;
    bodyText?: string;
    offset?: number;
    length?: number;
    chunkSha256?: string;
    wireBytesReceived?: number;
  }>;
  uploadChunkFromFile(params: {
    url: string;
    pinnedCertSha256: string;
    transferId: string;
    sessionId: string;
    seq: number;
    sessionKeyHex: string;
    sourceUriOrPath: string;
    offset: number;
    length: number;
    timeoutMs: number;
    signal?: AbortSignal;
  }): Promise<{
    ok: boolean;
    status: number;
    bodyText: string;
    chunkSha256: string;
    wireBytesSent: number;
    length: number;
  }>;
  abortTransfer(transferId: string): void;
}

interface RawNativeTlsModule {
  pinnedHttpsRequest?: (
    url: string,
    pinnedCertSha256: string,
    method: string,
    headersJson: string,
    bodyText: string | null,
    timeoutMs: number,
  ) => Promise<PinnedHttpResponse>;
  downloadChunkToStaging?: (
    url: string,
    pinnedCertSha256: string,
    transferId: string,
    sessionId: string,
    seq: number,
    sessionKeyHex: string,
    mediaKey: string,
    expectedDigestSha256: string,
    offset: number,
    length: number,
    requestEnvelopeJson: string,
    stagingPath: string,
    timeoutMs: number,
  ) => Promise<{
    ok: boolean;
    status?: number;
    bodyText?: string;
    offset?: number;
    length?: number;
    chunkSha256?: string;
    wireBytesReceived?: number;
  }>;
  uploadChunkFromFile?: (
    url: string,
    pinnedCertSha256: string,
    transferId: string,
    sessionId: string,
    seq: number,
    sessionKeyHex: string,
    sourceUriOrPath: string,
    offset: number,
    length: number,
    timeoutMs: number,
  ) => Promise<{
    ok: boolean;
    status: number;
    bodyText: string;
    chunkSha256: string;
    wireBytesSent: number;
    length: number;
  }>;
  abortTransfer?: (transferId: string) => void;
}

function getNativeTlsModule(): RawNativeTlsModule | undefined {
  try {
    const {NativeModules, Platform} = require('react-native') as typeof import('react-native');
    if (Platform.OS === 'android') {
      const mod = NativeModules.VegaSyncStorage as RawNativeTlsModule | undefined;
      if (mod?.pinnedHttpsRequest) return mod;
    }
    if (Platform.OS === 'ios') {
      const mod = NativeModules.VegaIOS as RawNativeTlsModule | undefined;
      if (mod?.pinnedHttpsRequest) return mod;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function getNativePinnedTransport(): PinnedHttpsTransport | undefined {
  const mod = getNativeTlsModule();
  if (!mod?.pinnedHttpsRequest) return undefined;
  const reqFn = mod.pinnedHttpsRequest.bind(mod);
  return {
    async request(params) {
      if (params.signal?.aborted) {
        throw new Error('Request aborted');
      }
      return reqFn(
        params.url,
        params.pinnedCertSha256,
        params.method,
        JSON.stringify(params.headers ?? {}),
        params.body ?? null,
        params.timeoutMs,
      );
    },
  };
}

export function getNativeChunkTransferBridge(): NativeChunkTransferBridge | undefined {
  const mod = getNativeTlsModule();
  if (!mod?.downloadChunkToStaging || !mod?.uploadChunkFromFile || !mod?.abortTransfer) {
    return undefined;
  }
  const downloadFn = mod.downloadChunkToStaging.bind(mod);
  const uploadFn = mod.uploadChunkFromFile.bind(mod);
  const abortFn = mod.abortTransfer.bind(mod);
  return {
    async downloadChunkToStaging(params) {
      if (params.signal?.aborted) {
        throw new Error('Transfer aborted');
      }
      const onAbort = () => abortFn(params.transferId);
      params.signal?.addEventListener('abort', onAbort, {once: true});
      try {
        return await downloadFn(
          params.url,
          params.pinnedCertSha256,
          params.transferId,
          params.sessionId,
          params.seq,
          params.sessionKeyHex,
          params.mediaKey,
          params.expectedDigestSha256,
          params.offset,
          params.length,
          params.requestEnvelopeJson,
          params.stagingPath,
          params.timeoutMs,
        );
      } finally {
        params.signal?.removeEventListener('abort', onAbort);
      }
    },
    async uploadChunkFromFile(params) {
      if (params.signal?.aborted) {
        throw new Error('Transfer aborted');
      }
      const onAbort = () => abortFn(params.transferId);
      params.signal?.addEventListener('abort', onAbort, {once: true});
      try {
        return await uploadFn(
          params.url,
          params.pinnedCertSha256,
          params.transferId,
          params.sessionId,
          params.seq,
          params.sessionKeyHex,
          params.sourceUriOrPath,
          params.offset,
          params.length,
          params.timeoutMs,
        );
      } finally {
        params.signal?.removeEventListener('abort', onAbort);
      }
    },
    abortTransfer: abortFn,
  };
}

export function isValidTlsPin(value: string | undefined | null): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/i.test(value.trim());
}

export interface HealthResponse {
  protocolVersion: number;
  deviceId: string;
  displayName: string;
  serverTimeMs: number;
}

export interface PairRequestBody {
  inviteId: string;
  phoneDeviceId: string;
  phoneName: string;
  phoneNonce: string;
  pairProof: string;
  requestedCategories: SyncCategory[];
}

export interface PairRequestResponse {
  requestId: string;
  status: string;
  confirmationCode: string;
  expiresAtMs: number;
}

export interface PairStatusRequest {
  inviteId: string;
  requestId: string;
  phoneDeviceId: string;
  phoneNonce: string;
  pairProof: string;
}

export interface PairStatusResponse {
  status: 'pending' | 'approved' | 'confirmed' | 'rejected' | 'expired';
  desktopDeviceId: string;
  desktopName: string;
  keyFingerprint: string | null;
  allowedCategories: SyncCategory[];
}

export interface CategoryStateResponse {
  type: 'categoryState';
  category: SyncCategory;
  dbGeneration: string;
  latestSeq: number;
}

interface ServerHelloPayload {
  protocolVersion: number;
  sessionId: string;
  serverNonce: string;
  dbGeneration: string;
  categories: SyncCategory[];
  deviceAllowedCategories?: SyncCategory[];
  maxBodyBytes?: number;
  maxBatchBytes?: number;
  capabilities?: string[];
}

interface SessionHelloResponse {
  protocolVersion: number;
  serverNonce: string;
  envelope: EncryptedEnvelope;
}

interface RpcEnvelopeResponse {
  sessionId: string;
  seq: number;
  envelope: EncryptedEnvelope;
}

type RpcResponse =
  | CategoryStateResponse
  | {type: 'snapshotPage'; page: SnapshotPage}
  | {type: 'changes'; page: ChangePage}
  | {type: 'pushResult'; result: ApplyBatchResult}
  | {type: 'acked'; category: SyncCategory; ackedSeq: number}
  | {type: 'sessionClosed'}
  | {type: 'snapshotPushStarted'; generation: string}
  | {type: 'snapshotPageStaged'; staged: number}
  | {type: 'snapshotPushCommitted'; result: ApplyBatchResult}
  | ({type: 'availableFiles'} & AvailableFilesResponse)
  | ({type: 'downloadPrepared'} & DownloadPreparedResponse)
  | ({type: 'uploadSession'} & UploadSessionResponse)
  | ({type: 'uploadFinalized'} & UploadFinalizedResponse)
  | {type: 'uploadCancelled'; transferId: string}
  | ({type: 'uploadChunkAck'} & UploadChunkAck);

export class LanHttpError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isPrivateOrLoopbackIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) return false;
  const octets = match.slice(1).map(Number);
  if (octets.some(o => o < 0 || o > 255)) return false;
  const [a, b] = octets;
  if (a === 127) return true;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

function isAllowedIpv6Literal(host: string): boolean {
  if (!host.startsWith('[') || !host.endsWith(']')) return false;
  const rawInner = host.slice(1, -1).toLowerCase();
  const zoneIdx = rawInner.indexOf('%');
  const inner = zoneIdx === -1 ? rawInner : rawInner.slice(0, zoneIdx);
  if (inner === '::1') return true;
  if (/^f[cd][0-9a-f]{2}:/.test(inner)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(inner)) return true;
  return false;
}

function isAllowedMdnsHost(host: string): boolean {
  const lower = host.toLowerCase();
  return lower.endsWith('.local') && /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.local$/.test(lower);
}

export function validateLanEndpointUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const match = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]+)([^?#]*)(\?[^#]*)?(#.*)?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid LAN endpoint URL: ${trimmed}`);
  }
  const [, scheme, authority, pathPart, query, fragment] = match;
  if (scheme.toLowerCase() !== 'https') {
    throw new Error(`LAN sync requires pinned https:// endpoints, got ${scheme}://`);
  }
  if (authority.includes('@')) {
    throw new Error('LAN endpoint must not include credentials');
  }
  if ((pathPart && pathPart !== '/') || query || fragment) {
    throw new Error('LAN endpoint must be a bare origin without path, query, or fragment');
  }

  let host: string;
  let portStr: string | undefined;
  if (authority.startsWith('[')) {
    const closeIdx = authority.indexOf(']');
    if (closeIdx === -1) throw new Error('Malformed IPv6 LAN endpoint');
    host = authority.slice(0, closeIdx + 1);
    const rest = authority.slice(closeIdx + 1);
    if (rest.startsWith(':')) {
      portStr = rest.slice(1);
    } else if (rest.length > 0) {
      throw new Error('Malformed IPv6 LAN endpoint authority');
    }
  } else {
    const colonIdx = authority.lastIndexOf(':');
    if (colonIdx !== -1) {
      host = authority.slice(0, colonIdx);
      portStr = authority.slice(colonIdx + 1);
    } else {
      host = authority;
    }
  }

  if (portStr !== undefined) {
    if (!/^\d{1,5}$/.test(portStr)) throw new Error('Invalid LAN endpoint port');
    const port = Number(portStr);
    if (port < 1 || port > 65535) throw new Error('LAN endpoint port out of range');
  }

  const allowedHost =
    isPrivateOrLoopbackIpv4(host) || isAllowedIpv6Literal(host) || isAllowedMdnsHost(host);
  if (!allowedHost) {
    throw new Error(`Host is not permitted for LAN sync: ${host}`);
  }

  return `https://${host.toLowerCase()}${portStr ? `:${Number(portStr)}` : ''}`;
}

export class LanHttpClient {
  readonly baseUrl: string;
  readonly pinnedCertSha256: string;
  readonly nativeTransfer?: NativeChunkTransferBridge;
  private readonly pinnedTransport?: PinnedHttpsTransport;
  private readonly fetchFn?: typeof fetch;
  private readonly timeoutMs: number;
  private readonly onWireBytes?: (direction: 'send' | 'receive', bytes: number) => void;

  constructor(
    endpointUrl: string,
    options?: {
      pinnedCertSha256?: string;
      pinnedTransport?: PinnedHttpsTransport;
      nativeTransfer?: NativeChunkTransferBridge;
      fetchFn?: typeof fetch;
      timeoutMs?: number;
      onWireBytes?: (direction: 'send' | 'receive', bytes: number) => void;
    },
  ) {
    this.baseUrl = validateLanEndpointUrl(endpointUrl);
    const nativePinned = options?.pinnedTransport ?? (options?.fetchFn ? undefined : getNativePinnedTransport());
    this.pinnedTransport = nativePinned;
    this.nativeTransfer = options?.nativeTransfer ?? (options?.fetchFn ? undefined : getNativeChunkTransferBridge());
    this.fetchFn = options?.fetchFn;
    const rawPin = options?.pinnedCertSha256?.trim().toLowerCase() ?? '';
    if (this.pinnedTransport && !isValidTlsPin(rawPin)) {
      throw new Error('A 64-character hex TLS certificate pin is required for LAN sync');
    }
    if (rawPin && !isValidTlsPin(rawPin)) {
      throw new Error('Invalid TLS certificate pin format');
    }
    this.pinnedCertSha256 = rawPin;
    this.timeoutMs = options?.timeoutMs ?? 10_000;
    this.onWireBytes = options?.onWireBytes;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    timeoutOverrideMs?: number,
  ): Promise<T> {
    const serialized = body === undefined ? undefined : JSON.stringify(body);
    if (serialized) {
      this.onWireBytes?.('send', serialized.length);
    }
    const timeoutMs = timeoutOverrideMs ?? this.timeoutMs;
    let status: number;
    let text: string;
    if (this.pinnedTransport) {
      const resp = await this.pinnedTransport.request({
        url: `${this.baseUrl}${path}`,
        pinnedCertSha256: this.pinnedCertSha256,
        method,
        headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
        body: serialized,
        timeoutMs,
      });
      status = resp.status;
      text = resp.body ?? '';
    } else if (this.fetchFn) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await this.fetchFn(`${this.baseUrl}${path}`, {
          method,
          headers: body === undefined ? undefined : {'Content-Type': 'application/json'},
          body: serialized,
          signal: controller.signal,
        });
        status = response.status;
        text = await response.text();
      } finally {
        clearTimeout(timer);
      }
    } else {
      throw new Error('Pinned native TLS transport is required for LAN sync');
    }
    if (text) {
      this.onWireBytes?.('receive', text.length);
    }
    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : undefined;
    } catch {
      parsed = undefined;
    }
    if (status < 200 || status >= 300) {
      const errObj = (parsed ?? {}) as {code?: string; error?: string};
      throw new LanHttpError(
        status,
        errObj.code ?? 'http_error',
        errObj.error ?? `HTTP ${status}`,
      );
    }
    return parsed as T;
  }

  recordWireBytes(direction: 'send' | 'receive', bytes: number): void {
    this.onWireBytes?.(direction, bytes);
  }

  getTimeoutMs(): number {
    return this.timeoutMs;
  }

  health(): Promise<HealthResponse> {
    return this.requestJson('GET', '/vega-sync/v2/health');
  }

  pairRequest(body: PairRequestBody): Promise<PairRequestResponse> {
    return this.requestJson('POST', '/vega-sync/v2/pair/request', body);
  }

  pairStatus(body: PairStatusRequest): Promise<PairStatusResponse> {
    return this.requestJson('POST', '/vega-sync/v2/pair/status', body);
  }

  pairConfirm(body: PairStatusRequest): Promise<PairStatusResponse> {
    return this.requestJson('POST', '/vega-sync/v2/pair/confirm', body);
  }

  pairCancel(body: PairStatusRequest): Promise<{status: string}> {
    return this.requestJson('POST', '/vega-sync/v2/pair/cancel', body);
  }

  async openSession(params: {
    cryptoProvider: AesGcmProvider;
    peerDeviceId: string;
    desktopDeviceId: string;
    pairKey: Uint8Array;
    categories: SyncCategory[];
  }): Promise<LanSyncSession> {
    const clientNonce = bytesToHex(await params.cryptoProvider.randomBytes(16));
    const helloKey = deriveHelloKey(
      params.pairKey,
      params.peerDeviceId,
      params.desktopDeviceId,
      clientNonce,
    );
    const envelope = await sealJson(
      params.cryptoProvider,
      helloKey,
      helloC2sAad(params.peerDeviceId, clientNonce),
      {
        protocolVersion: LAN_PROTOCOL_VERSION,
        peerDeviceId: params.peerDeviceId,
        categories: params.categories,
      },
    );
    const resp = await this.requestJson<SessionHelloResponse>('POST', '/vega-sync/v2/session/hello', {
      protocolVersion: LAN_PROTOCOL_VERSION,
      peerDeviceId: params.peerDeviceId,
      clientNonce,
      envelope,
    });
    if (resp.protocolVersion !== LAN_PROTOCOL_VERSION) {
      throw new LanHttpError(426, 'version_mismatch', 'Server protocol version mismatch');
    }
    const serverPayload = await openJson<ServerHelloPayload>(
      params.cryptoProvider,
      helloKey,
      helloS2cAad(params.peerDeviceId, clientNonce, resp.serverNonce),
      resp.envelope,
    );
    if (serverPayload.protocolVersion !== LAN_PROTOCOL_VERSION) {
      throw new LanHttpError(426, 'version_mismatch', 'Server hello protocol mismatch');
    }
    const sessionKey = deriveSessionKey(
      params.pairKey,
      serverPayload.sessionId,
      params.peerDeviceId,
      params.desktopDeviceId,
      clientNonce,
      resp.serverNonce,
    );
    return new LanSyncSession({
      client: this,
      cryptoProvider: params.cryptoProvider,
      sessionId: serverPayload.sessionId,
      sessionKey,
      dbGeneration: serverPayload.dbGeneration,
      categories: serverPayload.categories,
      deviceAllowedCategories: serverPayload.deviceAllowedCategories,
      maxBodyBytes: serverPayload.maxBodyBytes,
      maxBatchBytes: serverPayload.maxBatchBytes,
      capabilities: serverPayload.capabilities,
    });
  }

  rawRpc(
    body: {sessionId: string; seq: number; envelope: EncryptedEnvelope},
    timeoutOverrideMs?: number,
  ): Promise<RpcEnvelopeResponse> {
    return this.requestJson('POST', '/vega-sync/v2/rpc', body, timeoutOverrideMs);
  }

  private mergeAbortSignal(external?: AbortSignal, timeoutMs = 30_000): {
    signal: AbortSignal;
    cleanup: () => void;
  } {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (external) {
      if (external.aborted) {
        controller.abort();
      } else {
        external.addEventListener('abort', onExternalAbort, {once: true});
      }
    }
    return {
      signal: controller.signal,
      cleanup: () => {
        clearTimeout(timer);
        external?.removeEventListener('abort', onExternalAbort);
      },
    };
  }

  async rawDownloadChunk(
    body: {sessionId: string; seq: number; envelope: EncryptedEnvelope},
    signal?: AbortSignal,
  ): Promise<{headers: Headers; bytes: Uint8Array}> {
    if (!this.fetchFn) {
      throw new Error('Native chunk streaming transport is required on this platform');
    }
    const merged = this.mergeAbortSignal(signal, Math.max(this.timeoutMs, 45_000));
    try {
      const response = await this.fetchFn(`${this.baseUrl}/vega-sync/v2/files/download-chunk`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
        signal: merged.signal,
      });
      if (!response.ok) {
        const text = await response.text().catch(() => '');
        let errObj: {code?: string; error?: string} = {};
        try {
          errObj = text ? JSON.parse(text) : {};
        } catch {
          errObj = {};
        }
        throw new LanHttpError(
          response.status,
          errObj.code ?? 'http_error',
          errObj.error ?? `HTTP ${response.status}`,
        );
      }
      const buf = await response.arrayBuffer();
      const bytes = new Uint8Array(buf);
      this.onWireBytes?.('receive', bytes.length);
      return {headers: response.headers, bytes};
    } finally {
      merged.cleanup();
    }
  }

  async rawUploadChunk(
    headers: Record<string, string>,
    frameBytes: Uint8Array,
    signal?: AbortSignal,
  ): Promise<RpcEnvelopeResponse> {
    if (!this.fetchFn) {
      throw new Error('Native chunk streaming transport is required on this platform');
    }
    const merged = this.mergeAbortSignal(signal, Math.max(this.timeoutMs, 45_000));
    try {
      this.onWireBytes?.('send', frameBytes.length);
      const response = await this.fetchFn(`${this.baseUrl}/vega-sync/v2/files/upload-chunk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          ...headers,
        },
        body: frameBytes as unknown as RequestInit['body'],
        signal: merged.signal,
      });
      const text = await response.text();
      let parsed: unknown;
      try {
        parsed = text ? JSON.parse(text) : undefined;
      } catch {
        parsed = undefined;
      }
      if (!response.ok) {
        const errObj = (parsed ?? {}) as {code?: string; error?: string};
        throw new LanHttpError(
          response.status,
          errObj.code ?? 'http_error',
          errObj.error ?? `HTTP ${response.status}`,
        );
      }
      return parsed as RpcEnvelopeResponse;
    } finally {
      merged.cleanup();
    }
  }
}

export class LanSyncSession {
  readonly sessionId: string;
  readonly dbGeneration: string;
  readonly categories: SyncCategory[];
  readonly deviceAllowedCategories?: SyncCategory[];
  readonly maxBodyBytes?: number;
  readonly maxBatchBytes?: number;
  readonly capabilities: string[];
  private readonly client: LanHttpClient;
  private readonly cryptoProvider: AesGcmProvider;
  private readonly sessionKey: Uint8Array;
  private seq = 0;

  constructor(params: {
    client: LanHttpClient;
    cryptoProvider: AesGcmProvider;
    sessionId: string;
    sessionKey: Uint8Array;
    dbGeneration: string;
    categories: SyncCategory[];
    deviceAllowedCategories?: SyncCategory[];
    maxBodyBytes?: number;
    maxBatchBytes?: number;
    capabilities?: string[];
  }) {
    this.client = params.client;
    this.cryptoProvider = params.cryptoProvider;
    this.sessionId = params.sessionId;
    this.sessionKey = params.sessionKey;
    this.dbGeneration = params.dbGeneration;
    this.categories = params.categories;
    this.deviceAllowedCategories = params.deviceAllowedCategories;
    this.maxBodyBytes = params.maxBodyBytes;
    this.maxBatchBytes = params.maxBatchBytes;
    this.capabilities = params.capabilities ?? [];
  }

  private async call(payload: unknown, timeoutOverrideMs?: number): Promise<RpcResponse> {
    this.seq += 1;
    const seq = this.seq;
    const envelope = await sealJson(
      this.cryptoProvider,
      this.sessionKey,
      rpcC2sAad(this.sessionId, seq),
      payload,
    );
    const resp = await this.client.rawRpc(
      {
        sessionId: this.sessionId,
        seq,
        envelope,
      },
      timeoutOverrideMs,
    );
    if (resp.sessionId !== this.sessionId || resp.seq !== seq) {
      throw new Error('RPC response envelope metadata mismatch');
    }
    return openJson<RpcResponse>(
      this.cryptoProvider,
      this.sessionKey,
      rpcS2cAad(this.sessionId, seq),
      resp.envelope,
    );
  }

  async getCategoryState(category: SyncCategory): Promise<CategoryStateResponse> {
    const res = await this.call({type: 'getCategoryState', category});
    if (res.type !== 'categoryState') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res;
  }

  async snapshotPage(
    category: SyncCategory,
    afterKey?: string,
    limit?: number,
    maxBytes?: number,
  ): Promise<SnapshotPage> {
    const res = await this.call({type: 'snapshotPage', category, afterKey, limit, maxBytes});
    if (res.type !== 'snapshotPage') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res.page;
  }

  async pullChanges(
    category: SyncCategory,
    afterSeq: number,
    limit?: number,
    maxBytes?: number,
  ): Promise<ChangePage> {
    const res = await this.call({type: 'pullChanges', category, afterSeq, limit, maxBytes});
    if (res.type !== 'changes') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res.page;
  }

  async pushChanges(
    category: SyncCategory,
    changes: SyncChange[],
    nextCursor?: number,
    prevCursor?: number,
  ): Promise<ApplyBatchResult> {
    const res = await this.call({type: 'pushChanges', category, changes, nextCursor, prevCursor});
    if (res.type !== 'pushResult') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res.result;
  }

  async ackChanges(category: SyncCategory, ackedSeq: number): Promise<void> {
    const res = await this.call({type: 'ackChanges', category, ackedSeq});
    if (res.type !== 'acked') throw new Error(`Unexpected RPC response: ${res.type}`);
  }

  async close(): Promise<void> {
    const res = await this.call({type: 'closeSession'});
    if (res.type !== 'sessionClosed') throw new Error(`Unexpected RPC response: ${res.type}`);
  }

  async beginSnapshotPush(category: SyncCategory, generation: string): Promise<void> {
    const res = await this.call({type: 'beginSnapshotPush', category, generation});
    if (res.type !== 'snapshotPushStarted') throw new Error(`Unexpected RPC response: ${res.type}`);
  }

  async pushSnapshotPage(
    category: SyncCategory,
    generation: string,
    changes: SyncChange[],
  ): Promise<number> {
    const res = await this.call({type: 'pushSnapshotPage', category, generation, changes});
    if (res.type !== 'snapshotPageStaged') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res.staged;
  }

  async commitSnapshotPush(
    category: SyncCategory,
    generation: string,
    watermarkSeq: number,
  ): Promise<ApplyBatchResult> {
    const res = await this.call({type: 'commitSnapshotPush', category, generation, watermarkSeq}, 60_000);
    if (res.type !== 'snapshotPushCommitted') throw new Error(`Unexpected RPC response: ${res.type}`);
    return res.result;
  }

  async listAvailableFiles(): Promise<AvailableFilesResponse> {
    const res = await this.call({type: 'listAvailableFiles'});
    if (res.type !== 'availableFiles') throw new Error(`Unexpected RPC response: ${res.type}`);
    return {
      files: res.files,
      maxChunkBytes: res.maxChunkBytes,
      recommendedChunkBytes: res.recommendedChunkBytes,
      hasMore: res.hasMore,
      nextCursor: res.nextCursor,
    };
  }

  async listAvailableFilesPage(afterKey?: string, limit?: number): Promise<AvailableFilesResponse> {
    const res = await this.call({type: 'listAvailableFilesPage', afterKey, limit});
    if (res.type !== 'availableFiles') throw new Error(`Unexpected RPC response: ${res.type}`);
    return {
      files: res.files,
      maxChunkBytes: res.maxChunkBytes,
      recommendedChunkBytes: res.recommendedChunkBytes,
      hasMore: res.hasMore,
      nextCursor: res.nextCursor,
    };
  }

  async prepareDownload(mediaKey: string): Promise<DownloadPreparedResponse> {
    const res = await this.call({type: 'prepareDownload', mediaKey}, 60_000);
    if (res.type !== 'downloadPrepared') throw new Error(`Unexpected RPC response: ${res.type}`);
    return {
      offer: res.offer,
      relatedSubtitles: res.relatedSubtitles,
      missingSubtitles: res.missingSubtitles,
      maxChunkBytes: res.maxChunkBytes,
      recommendedChunkBytes: res.recommendedChunkBytes,
    };
  }

  async downloadChunk(params: {
    mediaKey: string;
    expectedDigestSha256: string;
    offset: number;
    length: number;
    signal?: AbortSignal;
  }): Promise<DownloadChunkResult> {
    this.seq += 1;
    const seq = this.seq;
    const envelope = await sealJson(
      this.cryptoProvider,
      this.sessionKey,
      rpcC2sAad(this.sessionId, seq),
      {
        mediaKey: params.mediaKey,
        expectedDigestSha256: params.expectedDigestSha256,
        offset: params.offset,
        length: params.length,
      },
    );
    const {headers, bytes} = await this.client.rawDownloadChunk(
      {sessionId: this.sessionId, seq, envelope},
      params.signal,
    );
    const respSession = headers.get('x-vega-session-id');
    const respSeq = Number(headers.get('x-vega-seq'));
    const respOffset = Number(headers.get('x-vega-offset'));
    const respLength = Number(headers.get('x-vega-length'));
    const chunkSha256 = (headers.get('x-vega-chunk-sha256') || '').trim().toLowerCase();
    const rawMediaKey = headers.get('x-vega-media-key') || '';
    const decodedMediaKey = rawMediaKey ? decodeURIComponent(rawMediaKey) : '';
    if (
      respSession !== this.sessionId ||
      respSeq !== seq ||
      respOffset !== params.offset ||
      respLength !== params.length ||
      decodedMediaKey !== params.mediaKey ||
      !/^[0-9a-f]{64}$/.test(chunkSha256)
    ) {
      throw new Error('Download chunk response metadata mismatch');
    }
    const plaintext = await openBinaryFrame(
      this.cryptoProvider,
      this.sessionKey,
      fileS2cAad(this.sessionId, seq, params.mediaKey, respOffset, respLength, chunkSha256),
      bytes,
    );
    if (plaintext.length !== params.length) {
      throw new Error('Download chunk length mismatch');
    }
    const actualSha = bytesToHex(sha256(plaintext));
    if (!constantTimeEqual(actualSha, chunkSha256)) {
      throw new LanHttpError(422, 'checksum_mismatch', 'Downloaded chunk SHA-256 mismatch');
    }
    return {
      offset: respOffset,
      length: respLength,
      chunkSha256,
      bytes: plaintext,
    };
  }

  async initUpload(params: {
    asset: AssetInput;
    digestSha256: string;
    totalBytes: number;
    suggestedFileName: string;
    transferId?: string;
  }): Promise<UploadSessionResponse> {
    const res = await this.call({
      type: 'initUpload',
      asset: params.asset,
      digestSha256: params.digestSha256,
      totalBytes: params.totalBytes,
      suggestedFileName: params.suggestedFileName,
      transferId: params.transferId,
    });
    if (res.type !== 'uploadSession') throw new Error(`Unexpected RPC response: ${res.type}`);
    return {
      transferId: res.transferId,
      status: res.status,
      alreadyPresent: res.alreadyPresent,
      verifiedRanges: res.verifiedRanges,
      verifiedBytes: res.verifiedBytes,
      maxChunkBytes: res.maxChunkBytes,
    };
  }

  async uploadChunk(params: {
    transferId: string;
    offset: number;
    chunkBytes: Uint8Array;
    chunkSha256?: string;
    signal?: AbortSignal;
  }): Promise<UploadChunkAck> {
    const chunkSha = (params.chunkSha256 || bytesToHex(sha256(params.chunkBytes))).toLowerCase();
    this.seq += 1;
    const seq = this.seq;
    const frame = await sealBinaryFrame(
      this.cryptoProvider,
      this.sessionKey,
      fileC2sAad(
        this.sessionId,
        seq,
        params.transferId,
        params.offset,
        params.chunkBytes.length,
        chunkSha,
      ),
      params.chunkBytes,
    );
    const resp = await this.client.rawUploadChunk(
      {
        'x-vega-session-id': this.sessionId,
        'x-vega-seq': String(seq),
        'x-vega-transfer-id': params.transferId,
        'x-vega-offset': String(params.offset),
        'x-vega-length': String(params.chunkBytes.length),
        'x-vega-chunk-sha256': chunkSha,
      },
      frame,
      params.signal,
    );
    if (resp.sessionId !== this.sessionId || resp.seq !== seq) {
      throw new Error('Upload chunk ack envelope mismatch');
    }
    const decoded = await openJson<RpcResponse>(
      this.cryptoProvider,
      this.sessionKey,
      rpcS2cAad(this.sessionId, seq),
      resp.envelope,
    );
    if (decoded.type !== 'uploadChunkAck') {
      throw new Error(`Unexpected upload chunk ack: ${decoded.type}`);
    }
    return {
      transferId: decoded.transferId,
      offset: decoded.offset,
      length: decoded.length,
      verifiedBytes: decoded.verifiedBytes,
    };
  }

  hasNativeChunkStreaming(): boolean {
    return Boolean(this.client.nativeTransfer && isValidTlsPin(this.client.pinnedCertSha256));
  }

  abortNativeTransfer(transferId: string): void {
    this.client.nativeTransfer?.abortTransfer(transferId);
  }

  async downloadChunkNative(params: {
    transferId: string;
    mediaKey: string;
    expectedDigestSha256: string;
    offset: number;
    length: number;
    stagingPath: string;
    signal?: AbortSignal;
  }): Promise<NativeDownloadChunkResult> {
    const bridge = this.client.nativeTransfer;
    if (!bridge || !isValidTlsPin(this.client.pinnedCertSha256)) {
      throw new Error('Native pinned chunk streaming is not available');
    }
    this.seq += 1;
    const seq = this.seq;
    const envelope = await sealJson(
      this.cryptoProvider,
      this.sessionKey,
      rpcC2sAad(this.sessionId, seq),
      {
        mediaKey: params.mediaKey,
        expectedDigestSha256: params.expectedDigestSha256,
        offset: params.offset,
        length: params.length,
      },
    );
    const requestEnvelopeJson = JSON.stringify({
      sessionId: this.sessionId,
      seq,
      envelope,
    });
    const res = await bridge.downloadChunkToStaging({
      url: `${this.client.baseUrl}/vega-sync/v2/files/download-chunk`,
      pinnedCertSha256: this.client.pinnedCertSha256,
      transferId: params.transferId,
      sessionId: this.sessionId,
      seq,
      sessionKeyHex: bytesToHex(this.sessionKey),
      mediaKey: params.mediaKey,
      expectedDigestSha256: params.expectedDigestSha256,
      offset: params.offset,
      length: params.length,
      requestEnvelopeJson,
      stagingPath: params.stagingPath,
      timeoutMs: Math.max(this.client.getTimeoutMs(), 45_000),
      signal: params.signal,
    });
    if (!res.ok) {
      let errObj: {code?: string; error?: string} = {};
      try {
        errObj = res.bodyText ? (JSON.parse(res.bodyText) as {code?: string; error?: string}) : {};
      } catch {
        errObj = {};
      }
      const status = res.status ?? 500;
      throw new LanHttpError(
        status,
        errObj.code ?? 'http_error',
        errObj.error ?? `HTTP ${status}`,
      );
    }
    const wireBytes = res.wireBytesReceived ?? params.length + 28;
    this.client.recordWireBytes('receive', wireBytes);
    const chunkSha = (res.chunkSha256 ?? '').trim().toLowerCase();
    if (
      res.offset !== params.offset ||
      res.length !== params.length ||
      !/^[0-9a-f]{64}$/.test(chunkSha)
    ) {
      throw new Error('Native download chunk response metadata mismatch');
    }
    return {
      offset: res.offset,
      length: res.length,
      chunkSha256: chunkSha,
      wireBytesReceived: wireBytes,
    };
  }

  async uploadChunkNative(params: {
    transferId: string;
    sourceUriOrPath: string;
    offset: number;
    length: number;
    signal?: AbortSignal;
  }): Promise<NativeUploadChunkResult> {
    const bridge = this.client.nativeTransfer;
    if (!bridge || !isValidTlsPin(this.client.pinnedCertSha256)) {
      throw new Error('Native pinned chunk streaming is not available');
    }
    this.seq += 1;
    const seq = this.seq;
    const res = await bridge.uploadChunkFromFile({
      url: `${this.client.baseUrl}/vega-sync/v2/files/upload-chunk`,
      pinnedCertSha256: this.client.pinnedCertSha256,
      transferId: params.transferId,
      sessionId: this.sessionId,
      seq,
      sessionKeyHex: bytesToHex(this.sessionKey),
      sourceUriOrPath: params.sourceUriOrPath,
      offset: params.offset,
      length: params.length,
      timeoutMs: Math.max(this.client.getTimeoutMs(), 45_000),
      signal: params.signal,
    });
    if (res.wireBytesSent > 0) {
      this.client.recordWireBytes('send', res.wireBytesSent);
    }
    let parsed: unknown;
    try {
      parsed = res.bodyText ? JSON.parse(res.bodyText) : undefined;
    } catch {
      parsed = undefined;
    }
    if (!res.ok || res.status < 200 || res.status >= 300) {
      const errObj = (parsed ?? {}) as {code?: string; error?: string};
      throw new LanHttpError(
        res.status,
        errObj.code ?? 'http_error',
        errObj.error ?? `HTTP ${res.status}`,
      );
    }
    const resp = parsed as RpcEnvelopeResponse;
    if (resp.sessionId !== this.sessionId || resp.seq !== seq) {
      throw new Error('Upload chunk ack envelope mismatch');
    }
    const decoded = await openJson<RpcResponse>(
      this.cryptoProvider,
      this.sessionKey,
      rpcS2cAad(this.sessionId, seq),
      resp.envelope,
    );
    if (decoded.type !== 'uploadChunkAck') {
      throw new Error(`Unexpected upload chunk ack: ${decoded.type}`);
    }
    return {
      ack: {
        transferId: decoded.transferId,
        offset: decoded.offset,
        length: decoded.length,
        verifiedBytes: decoded.verifiedBytes,
      },
      chunkSha256: res.chunkSha256,
      wireBytesSent: res.wireBytesSent,
    };
  }

  async finalizeUpload(transferId: string): Promise<UploadFinalizedResponse> {
    const res = await this.call({type: 'finalizeUpload', transferId}, 120_000);
    if (res.type !== 'uploadFinalized') throw new Error(`Unexpected RPC response: ${res.type}`);
    return {
      transferId: res.transferId,
      mediaKey: res.mediaKey,
      digestSha256: res.digestSha256,
      totalBytes: res.totalBytes,
      displayFileName: res.displayFileName,
    };
  }

  async cancelUpload(transferId: string): Promise<void> {
    const res = await this.call({type: 'cancelUpload', transferId});
    if (res.type !== 'uploadCancelled') throw new Error(`Unexpected RPC response: ${res.type}`);
  }
}
