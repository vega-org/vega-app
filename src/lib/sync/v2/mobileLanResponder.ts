import type {SyncCredentialStore} from './credentials';
import {
  bytesToHex,
  deriveHelloKey,
  deriveSessionKey,
  helloC2sAad,
  helloS2cAad,
  hexToBytes,
  LAN_PROTOCOL_VERSION,
  openJson,
  rpcC2sAad,
  rpcS2cAad,
  sealJson,
  type AesGcmProvider,
  type EncryptedEnvelope,
} from './lanCrypto';
import type {SyncCategory} from './lanSettings';
import {createMobilePairingHost} from './mobilePairingHost';
import type {SyncLibraryRepository} from './types';

export interface MobileLanHttpRequest {
  method: 'GET' | 'POST';
  path: string;
  bodyText: string;
}

export interface MobileLanHttpResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
  /** Optional native hint for streaming file chunks directly from disk in Kotlin/Swift. */
  nativeSession?: {
    sessionId: string;
    sessionKeyHex: string;
  };
}

export interface MobileLanFileProvider {
  listAvailableFilesPage(
    afterKey?: string,
    limit?: number,
  ): Promise<{
    files: Array<{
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
      updatedAtMs: number;
    }>;
    maxChunkBytes: number;
    recommendedChunkBytes: number;
    hasMore?: boolean;
    nextCursor?: string | null;
  }>;
  resolveDownloadFile(mediaKey: string): Promise<{
    offer: Record<string, unknown>;
    filePath: string;
    digestSha256: string;
    totalBytes: number;
    relatedSubtitles: Array<Record<string, unknown>>;
    maxChunkBytes: number;
    recommendedChunkBytes: number;
  } | null>;
}

interface ActiveLanSession {
  sessionId: string;
  peerDeviceId: string;
  sessionKey: Uint8Array;
  categories: SyncCategory[];
  lastSeq: number;
}

const ALL_CATEGORIES = new Set<SyncCategory>([
  'history',
  'watchlist',
  'assets',
  'feed',
  'providers',
]);
const DEFAULT_MAX_CHUNK_BYTES = 1024 * 1024;

function jsonRes(status: number, body: unknown): MobileLanHttpResponse {
  return {
    status,
    headers: {'content-type': 'application/json'},
    bodyText: JSON.stringify(body),
  };
}

/**
 * Full LAN HTTPS responder for direct phone-to-phone sync (same Wi-Fi/hotspot,
 * zero desktop hub required). Handles pairing, encrypted metadata RPC, and
 * authorizes native pinned-TLS binary chunk streaming for local media files.
 */
export function createMobileLanResponder(params: {
  repo: SyncLibraryRepository;
  credentials: SyncCredentialStore;
  cryptoProvider: AesGcmProvider;
  getEnabledCategories: () => SyncCategory[];
  getDisplayName?: () => string;
  fileProvider?: MobileLanFileProvider;
  onSessionKeyIssued?: (sessionId: string, sessionKeyHex: string, peerDeviceId: string) => void;
  onSessionClosed?: (sessionId: string) => void;
  onFileAuthorized?: (entry: {
    sessionId: string;
    mediaKey: string;
    filePath: string;
    expectedDigestSha256: string;
    totalBytes: number;
  }) => void;
}) {
  const {repo, credentials, cryptoProvider} = params;
  const sessions = new Map<string, ActiveLanSession>();
  const pairingHost = createMobilePairingHost({
    repo,
    credentials,
    cryptoProvider,
    getDisplayName: params.getDisplayName,
  });

  const handleHello = async (rawBody: string): Promise<MobileLanHttpResponse> => {
    let body: {
      protocolVersion?: number;
      peerDeviceId?: string;
      clientNonce?: string;
      envelope?: EncryptedEnvelope;
    };
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonRes(400, {code: 'invalid_json', error: 'Malformed JSON'});
    }
    if (body.protocolVersion !== LAN_PROTOCOL_VERSION) {
      return jsonRes(426, {code: 'version_mismatch', error: 'Protocol version mismatch'});
    }
    if (!body.peerDeviceId || !body.clientNonce || !body.envelope) {
      return jsonRes(400, {code: 'bad_request', error: 'Missing hello fields'});
    }
    const device = await repo.getDevice(body.peerDeviceId);
    if (!device || device.pairingState !== 'trusted') {
      return jsonRes(401, {code: 'untrusted_device', error: 'Device is not trusted'});
    }
    const pairKeyHex = await credentials.getPairKey(body.peerDeviceId);
    if (!pairKeyHex) {
      return jsonRes(401, {code: 'missing_key', error: 'Pairing key not found'});
    }
    let pairKey: Uint8Array;
    try {
      pairKey = hexToBytes(pairKeyHex);
    } catch {
      return jsonRes(401, {code: 'missing_key', error: 'Invalid pairing key'});
    }
    if (pairKey.length !== 32) {
      return jsonRes(401, {code: 'missing_key', error: 'Invalid pairing key'});
    }
    const meta = await repo.getMeta();
    const helloKey = deriveHelloKey(
      pairKey,
      body.peerDeviceId,
      meta.installationId,
      body.clientNonce,
    );
    let clientPayload: {protocolVersion?: number; peerDeviceId?: string; categories?: string[]};
    try {
      clientPayload = await openJson(
        cryptoProvider,
        helloKey,
        helloC2sAad(body.peerDeviceId, body.clientNonce),
        body.envelope,
      );
    } catch {
      return jsonRes(401, {code: 'invalid_envelope', error: 'Hello authentication failed'});
    }
    if (
      clientPayload.protocolVersion !== LAN_PROTOCOL_VERSION ||
      clientPayload.peerDeviceId !== body.peerDeviceId
    ) {
      return jsonRes(401, {code: 'device_mismatch', error: 'Hello identity mismatch'});
    }
    const localEnabled = new Set(params.getEnabledCategories());
    const peerAllowed = new Set(device.allowedCategories);
    const negotiated = (clientPayload.categories ?? []).filter(
      (cat): cat is SyncCategory =>
        ALL_CATEGORIES.has(cat as SyncCategory) &&
        localEnabled.has(cat as SyncCategory) &&
        peerAllowed.has(cat),
    );
    if (negotiated.length === 0) {
      return jsonRes(403, {code: 'category_forbidden', error: 'No shared categories enabled'});
    }
    const sessionId = bytesToHex(await cryptoProvider.randomBytes(12));
    const serverNonce = bytesToHex(await cryptoProvider.randomBytes(12));
    const sessionKey = deriveSessionKey(
      pairKey,
      sessionId,
      body.peerDeviceId,
      meta.installationId,
      body.clientNonce,
      serverNonce,
    );
    sessions.set(sessionId, {
      sessionId,
      peerDeviceId: body.peerDeviceId,
      sessionKey,
      categories: negotiated,
      lastSeq: 0,
    });
    params.onSessionKeyIssued?.(sessionId, bytesToHex(sessionKey), body.peerDeviceId);
    const envelope = await sealJson(
      cryptoProvider,
      helloKey,
      helloS2cAad(body.peerDeviceId, body.clientNonce, serverNonce),
      {
        protocolVersion: LAN_PROTOCOL_VERSION,
        sessionId,
        serverNonce,
        dbGeneration: meta.dbGeneration,
        categories: negotiated,
        deviceAllowedCategories: device.allowedCategories.filter(c =>
          ALL_CATEGORIES.has(c as SyncCategory),
        ),
        maxBodyBytes: 512 * 1024,
        maxBatchBytes: 256 * 1024,
        capabilities: {binaryChunks: true, mobileHost: true},
      },
    );
    return jsonRes(200, {protocolVersion: LAN_PROTOCOL_VERSION, serverNonce, envelope});
  };

  const handleRpc = async (rawBody: string): Promise<MobileLanHttpResponse> => {
    let body: {sessionId?: string; seq?: number; envelope?: EncryptedEnvelope};
    try {
      body = JSON.parse(rawBody);
    } catch {
      return jsonRes(400, {code: 'invalid_json', error: 'Malformed JSON'});
    }
    if (!body.sessionId || typeof body.seq !== 'number' || !body.envelope) {
      return jsonRes(400, {code: 'bad_request', error: 'Missing RPC fields'});
    }
    const sess = sessions.get(body.sessionId);
    if (!sess) {
      return jsonRes(401, {code: 'invalid_session', error: 'Unknown session'});
    }
    if (body.seq <= sess.lastSeq) {
      return jsonRes(401, {code: 'replayed_seq', error: 'Replayed sequence number'});
    }
    const dev = await repo.getDevice(sess.peerDeviceId);
    if (!dev || dev.pairingState !== 'trusted') {
      sessions.delete(body.sessionId);
      params.onSessionClosed?.(body.sessionId);
      return jsonRes(401, {code: 'revoked', error: 'Peer device revoked'});
    }
    let rpc: Record<string, any>;
    try {
      rpc = await openJson(
        cryptoProvider,
        sess.sessionKey,
        rpcC2sAad(body.sessionId, body.seq),
        body.envelope,
      );
    } catch {
      return jsonRes(401, {code: 'invalid_envelope', error: 'RPC authentication failed'});
    }
    sess.lastSeq = body.seq;
    const reply = async (payload: unknown) => {
      const envelope = await sealJson(
        cryptoProvider,
        sess.sessionKey,
        rpcS2cAad(body.sessionId!, body.seq!),
        payload,
      );
      return jsonRes(200, {sessionId: body.sessionId, seq: body.seq, envelope});
    };

    if (rpc.type === 'closeSession') {
      sessions.delete(body.sessionId);
      params.onSessionClosed?.(body.sessionId);
      return reply({type: 'sessionClosed'});
    }

    if (rpc.type === 'listAvailableFiles' || rpc.type === 'listAvailableFilesPage') {
      if (!sess.categories.includes('assets')) {
        return jsonRes(403, {code: 'category_forbidden', error: 'File sync category disabled'});
      }
      if (!params.fileProvider) {
        return reply({
          type: 'availableFiles',
          files: [],
          maxChunkBytes: DEFAULT_MAX_CHUNK_BYTES,
          recommendedChunkBytes: DEFAULT_MAX_CHUNK_BYTES,
          hasMore: false,
          nextCursor: null,
        });
      }
      const page = await params.fileProvider.listAvailableFilesPage(rpc.afterKey, rpc.limit);
      return reply({type: 'availableFiles', ...page});
    }

    if (rpc.type === 'prepareDownload') {
      if (!sess.categories.includes('assets')) {
        return jsonRes(403, {code: 'category_forbidden', error: 'File sync category disabled'});
      }
      const mediaKey = String(rpc.mediaKey ?? '').trim();
      if (!mediaKey || !params.fileProvider) {
        return jsonRes(404, {code: 'not_found', error: 'File not available on this phone'});
      }
      const resolved = await params.fileProvider.resolveDownloadFile(mediaKey);
      if (!resolved) {
        return jsonRes(404, {code: 'not_found', error: 'File not available on this phone'});
      }
      params.onFileAuthorized?.({
        sessionId: sess.sessionId,
        mediaKey,
        filePath: resolved.filePath,
        expectedDigestSha256: resolved.digestSha256,
        totalBytes: resolved.totalBytes,
      });
      return reply({
        type: 'downloadPrepared',
        offer: resolved.offer,
        relatedSubtitles: resolved.relatedSubtitles,
        maxChunkBytes: resolved.maxChunkBytes,
        recommendedChunkBytes: resolved.recommendedChunkBytes,
      });
    }

    const category = rpc.category as SyncCategory;
    if (!ALL_CATEGORIES.has(category) || !sess.categories.includes(category)) {
      return jsonRes(403, {code: 'category_forbidden', error: 'Category is not allowed'});
    }
    if (rpc.type === 'getCategoryState') {
      const meta = await repo.getMeta();
      const snap = await repo.readSnapshotPage(category, '9:', 1);
      return reply({
        type: 'categoryState',
        category,
        dbGeneration: meta.dbGeneration,
        latestSeq: snap.watermarkSeq,
      });
    }
    if (rpc.type === 'snapshotPage') {
      const page = await repo.readSnapshotPage(category, rpc.afterKey, rpc.limit, rpc.maxBytes);
      return reply({type: 'snapshotPage', page});
    }
    if (rpc.type === 'pullChanges') {
      const page = repo.readChangesSinceForPeer
        ? await repo.readChangesSinceForPeer(
            sess.peerDeviceId,
            category,
            rpc.afterSeq ?? 0,
            rpc.limit,
            rpc.maxBytes,
          )
        : await repo.readChangesSince(category, rpc.afterSeq ?? 0, rpc.limit, rpc.maxBytes);
      return reply({type: 'changes', page});
    }
    if (rpc.type === 'pushChanges') {
      if (typeof rpc.prevCursor === 'number' && rpc.prevCursor > 0) {
        const peerState = await repo.getPeerState(sess.peerDeviceId, category);
        const cur = peerState?.receiveCursor ?? 0;
        if (rpc.prevCursor > cur) {
          return jsonRes(409, {code: 'cursor_gap', error: 'Missing prior batch'});
        }
      }
      const result = await repo.applyRemoteChanges(
        sess.peerDeviceId,
        category,
        Array.isArray(rpc.changes) ? rpc.changes : [],
        rpc.nextCursor,
      );
      return reply({type: 'pushResult', result});
    }
    if (rpc.type === 'ackChanges') {
      await repo.updatePeerAck(sess.peerDeviceId, category, rpc.ackedSeq ?? 0);
      await repo.compactChanges(category);
      return reply({type: 'acked', category, ackedSeq: rpc.ackedSeq ?? 0});
    }
    return jsonRes(400, {code: 'bad_rpc', error: 'Unsupported RPC operation'});
  };

  return {
    pairingHost,
    async dispatch(req: MobileLanHttpRequest): Promise<MobileLanHttpResponse> {
      if (req.method === 'GET' && req.path === '/vega-sync/v2/health') {
        const meta = await repo.getMeta();
        return jsonRes(200, {
          protocolVersion: LAN_PROTOCOL_VERSION,
          deviceId: meta.installationId,
          displayName: params.getDisplayName?.() || 'Vega Mobile',
          serverTimeMs: Date.now(),
        });
      }
      if (req.method === 'POST' && req.path.startsWith('/vega-sync/v2/pair/')) {
        let body: Record<string, any> = {};
        try {
          body = req.bodyText ? JSON.parse(req.bodyText) : {};
        } catch {
          return jsonRes(400, {code: 'invalid_json', error: 'Malformed JSON'});
        }
        const sub = req.path.slice('/vega-sync/v2/pair/'.length);
        const res =
          sub === 'request'
            ? await pairingHost.handlePairRequest(body)
            : sub === 'status'
              ? await pairingHost.handlePairStatus(body)
              : sub === 'confirm'
                ? await pairingHost.handlePairConfirm(body)
                : sub === 'cancel'
                  ? await pairingHost.handlePairCancel(body)
                  : {status: 404, body: {code: 'not_found', error: 'Unknown pairing route'}};
        return jsonRes(res.status, res.body);
      }
      if (req.method === 'POST' && req.path === '/vega-sync/v2/session/hello') {
        return handleHello(req.bodyText);
      }
      if (req.method === 'POST' && req.path === '/vega-sync/v2/rpc') {
        return handleRpc(req.bodyText);
      }
      return jsonRes(404, {code: 'not_found', error: 'Route not found'});
    },
    clearAll() {
      for (const id of sessions.keys()) {
        params.onSessionClosed?.(id);
      }
      sessions.clear();
      pairingHost.clearAll();
    },
  };
}
