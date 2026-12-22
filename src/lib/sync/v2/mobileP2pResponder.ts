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
import type {SyncCategory} from './lanSettings';
import type {SyncLibraryRepository} from './types';

export interface MobileP2pRpcRequest {
  method: 'GET' | 'POST';
  path: string;
  bodyText: string;
}

export interface MobileP2pRpcResponse {
  status: number;
  headers: Record<string, string>;
  bodyText: string;
}

interface ActiveMobileSession {
  peerDeviceId: string;
  sessionKey: Uint8Array;
  categories: SyncCategory[];
  lastSeq: number;
}

const ALLOWED_METADATA_CATEGORIES = new Set<SyncCategory>([
  'history',
  'watchlist',
  'feed',
  'providers',
]);

function jsonRes(status: number, body: unknown): MobileP2pRpcResponse {
  return {
    status,
    headers: {'content-type': 'application/json'},
    bodyText: JSON.stringify(body),
  };
}

/**
 * In-process encrypted metadata responder for cross-device / mobile-to-mobile
 * WebRTC P2P sync. Strictly excludes file transfers and the `assets` category.
 */
export function createMobileP2pMetadataResponder(params: {
  repo: SyncLibraryRepository;
  getPairKey: (peerDeviceId: string) => Promise<Uint8Array | null>;
  getEnabledCategories: () => SyncCategory[];
  getDisplayName?: () => string;
  cryptoProvider: AesGcmProvider;
}) {
  const sessions = new Map<string, ActiveMobileSession>();
  const {repo, cryptoProvider} = params;

  const handleHello = async (rawBody: string): Promise<MobileP2pRpcResponse> => {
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
    const pairKey = await params.getPairKey(body.peerDeviceId);
    if (!pairKey) {
      return jsonRes(401, {code: 'missing_key', error: 'Pairing key not found'});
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
        ALLOWED_METADATA_CATEGORIES.has(cat as SyncCategory) &&
        localEnabled.has(cat as SyncCategory) &&
        peerAllowed.has(cat),
    );
    if (negotiated.length === 0) {
      return jsonRes(403, {
        code: 'category_forbidden',
        error: 'No allowed metadata sync categories negotiated',
      });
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
      peerDeviceId: body.peerDeviceId,
      sessionKey,
      categories: negotiated,
      lastSeq: 0,
    });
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
          ALLOWED_METADATA_CATEGORIES.has(c as SyncCategory),
        ),
      },
    );
    return jsonRes(200, {
      protocolVersion: LAN_PROTOCOL_VERSION,
      serverNonce,
      envelope,
    });
  };

  const handleRpc = async (rawBody: string): Promise<MobileP2pRpcResponse> => {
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
      return reply({type: 'sessionClosed'});
    }
    const category = rpc.category as SyncCategory;
    if (
      !ALLOWED_METADATA_CATEGORIES.has(category) ||
      !sess.categories.includes(category)
    ) {
      return jsonRes(403, {
        code: 'category_forbidden',
        error: 'Category is not allowed over mobile P2P',
      });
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
    async dispatch(req: MobileP2pRpcRequest): Promise<MobileP2pRpcResponse> {
      if (req.path.startsWith('/vega-sync/v2/files/')) {
        return jsonRes(403, {
          code: 'wifi_only_transfers',
          error: 'File transfers run over local Wi-Fi only',
        });
      }
      if (req.method === 'GET' && req.path === '/vega-sync/v2/health') {
        const meta = await repo.getMeta();
        return jsonRes(200, {
          protocolVersion: LAN_PROTOCOL_VERSION,
          deviceId: meta.installationId,
          displayName: params.getDisplayName?.() || 'Vega Mobile',
          serverTimeMs: Date.now(),
        });
      }
      if (req.method === 'POST' && req.path === '/vega-sync/v2/session/hello') {
        return handleHello(req.bodyText);
      }
      if (req.method === 'POST' && req.path === '/vega-sync/v2/rpc') {
        return handleRpc(req.bodyText);
      }
      return jsonRes(403, {code: 'route_forbidden', error: 'Disallowed P2P route'});
    },
    clearSessions() {
      sessions.clear();
    },
  };
}
