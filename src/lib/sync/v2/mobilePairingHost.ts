import type {SyncCredentialStore} from './credentials';
import {
  buildPairingUri,
  bytesToBase64Url,
  bytesToHex,
  computeConfirmationCode,
  computeDesktopFingerprint,
  computeKeyFingerprint,
  computePairProof,
  constantTimeEqual,
  derivePairKey,
  type AesGcmProvider,
} from './lanCrypto';
import type {SyncCategory} from './lanSettings';
import type {SyncLibraryRepository} from './types';

export const MOBILE_PAIR_INVITE_TTL_MS = 120_000;
const MAX_PAIR_FAILURES_PER_MINUTE = 5;
const VALID_CATEGORIES = new Set<SyncCategory>([
  'history',
  'watchlist',
  'assets',
  'feed',
  'providers',
]);

export interface MobilePairingInviteView {
  inviteId: string;
  inviteSecret: string;
  hostDeviceId: string;
  hostName: string;
  hostFingerprint: string;
  tlsFingerprint: string;
  endpoints: string[];
  expiresAtMs: number;
  qrUri: string;
}

export interface MobilePendingPairingView {
  requestId: string;
  inviteId: string;
  peerDeviceId: string;
  peerName: string;
  confirmationCode: string;
  requestedCategories: SyncCategory[];
  expiresAtMs: number;
}

interface ActiveInvite {
  inviteId: string;
  inviteSecret: string;
  hostDeviceId: string;
  expiresAtMs: number;
  consumed: boolean;
}

type RequestStatus =
  | {kind: 'pending'}
  | {
      kind: 'approved_awaiting_confirm';
      pairKey: Uint8Array;
      keyFingerprint: string;
      allowedCategories: SyncCategory[];
    }
  | {
      kind: 'approved';
      keyFingerprint: string;
      allowedCategories: SyncCategory[];
    }
  | {kind: 'rejected'};

interface PendingRequest {
  requestId: string;
  inviteId: string;
  inviteSecret: string;
  peerDeviceId: string;
  peerName: string;
  peerNonce: string;
  requestedCategories: SyncCategory[];
  confirmationCode: string;
  pairKey: Uint8Array;
  expiresAtMs: number;
  status: RequestStatus;
}

export interface PairingHttpResult {
  status: number;
  body: unknown;
}

function normalizeCategories(raw: unknown): SyncCategory[] {
  if (!Array.isArray(raw)) return [];
  const out: SyncCategory[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cat = item.trim() as SyncCategory;
    if (VALID_CATEGORIES.has(cat) && !out.includes(cat)) {
      out.push(cat);
    }
  }
  return out;
}

export function createMobilePairingHost(params: {
  repo: SyncLibraryRepository;
  credentials: SyncCredentialStore;
  cryptoProvider: AesGcmProvider;
  getDisplayName?: () => string;
  now?: () => number;
}) {
  const {repo, credentials, cryptoProvider} = params;
  const now = params.now ?? (() => Date.now());
  const getDisplayName = params.getDisplayName ?? (() => 'Vega Mobile');
  const invites = new Map<string, ActiveInvite>();
  const requests = new Map<string, PendingRequest>();
  const failures: number[] = [];

  const prune = (nowMs: number) => {
    const cutoff = nowMs - 60_000;
    while (failures.length > 0 && failures[0] <= cutoff) {
      failures.shift();
    }
    for (const [id, inv] of invites) {
      if (inv.expiresAtMs + 60_000 <= nowMs) {
        invites.delete(id);
      }
    }
    for (const [id, req] of requests) {
      if (req.expiresAtMs <= nowMs) {
        req.pairKey.fill(0);
        if (req.status.kind === 'approved_awaiting_confirm') {
          req.status.pairKey.fill(0);
        }
      }
      if (req.expiresAtMs + 60_000 <= nowMs) {
        requests.delete(id);
      }
    }
  };

  const isRateLimited = (nowMs: number): boolean => {
    prune(nowMs);
    return failures.length >= MAX_PAIR_FAILURES_PER_MINUTE;
  };

  const verifyProof = (
    secret: string,
    inviteId: string,
    peerDeviceId: string,
    peerNonce: string,
    proof: string,
  ): boolean => {
    try {
      const expected = computePairProof(secret, inviteId, peerDeviceId, peerNonce);
      return constantTimeEqual(expected, proof.trim().toLowerCase());
    } catch {
      return false;
    }
  };

  return {
    async createInvite(opts: {
      endpoints: string[];
      tlsFingerprint: string;
    }): Promise<MobilePairingInviteView> {
      const nowMs = now();
      prune(nowMs);
      const endpoints = opts.endpoints.filter(e => /^https:\/\//i.test(e));
      if (endpoints.length === 0) {
        throw new Error('No local Wi-Fi https:// endpoint available for pairing');
      }
      const tlsFingerprint = opts.tlsFingerprint.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(tlsFingerprint)) {
        throw new Error('Missing valid TLS certificate fingerprint');
      }
      const meta = await repo.getMeta();
      const inviteId = bytesToHex(await cryptoProvider.randomBytes(12));
      const inviteSecret = bytesToBase64Url(await cryptoProvider.randomBytes(32));
      const hostFingerprint = computeDesktopFingerprint(meta.installationId, inviteSecret);
      const hostName = getDisplayName();
      const expiresAtMs = nowMs + MOBILE_PAIR_INVITE_TTL_MS;
      const qrUri = buildPairingUri({
        inviteId,
        inviteSecret,
        desktopDeviceId: meta.installationId,
        desktopFingerprint: hostFingerprint,
        desktopName: hostName,
        endpoints,
        expiresAtMs,
        tlsFingerprint,
      });
      invites.set(inviteId, {
        inviteId,
        inviteSecret,
        hostDeviceId: meta.installationId,
        expiresAtMs,
        consumed: false,
      });
      return {
        inviteId,
        inviteSecret,
        hostDeviceId: meta.installationId,
        hostName,
        hostFingerprint,
        tlsFingerprint,
        endpoints,
        expiresAtMs,
        qrUri,
      };
    },

    listPendingPairings(): MobilePendingPairingView[] {
      const nowMs = now();
      prune(nowMs);
      const out: MobilePendingPairingView[] = [];
      for (const req of requests.values()) {
        if (req.status.kind === 'pending' && req.expiresAtMs > nowMs) {
          out.push({
            requestId: req.requestId,
            inviteId: req.inviteId,
            peerDeviceId: req.peerDeviceId,
            peerName: req.peerName,
            confirmationCode: req.confirmationCode,
            requestedCategories: [...req.requestedCategories],
            expiresAtMs: req.expiresAtMs,
          });
        }
      }
      return out;
    },

    async handlePairRequest(body: Record<string, any>): Promise<PairingHttpResult> {
      const nowMs = now();
      if (isRateLimited(nowMs)) {
        return {status: 429, body: {code: 'rate_limited', error: 'Too many pairing attempts'}};
      }
      const inviteId = String(body?.inviteId ?? '').trim();
      const peerDeviceId = String(body?.phoneDeviceId ?? '').trim();
      const peerNonce = String(body?.phoneNonce ?? '').trim();
      const pairProof = String(body?.pairProof ?? '').trim();
      if (!inviteId || !peerDeviceId || !peerNonce || !pairProof) {
        failures.push(nowMs);
        return {status: 400, body: {code: 'bad_request', error: 'Missing pairing fields'}};
      }
      const invite = invites.get(inviteId);
      if (!invite) {
        failures.push(nowMs);
        return {status: 401, body: {code: 'invalid_invite', error: 'Invalid pairing invite'}};
      }
      if (invite.expiresAtMs <= nowMs) {
        failures.push(nowMs);
        return {status: 410, body: {code: 'expired', error: 'Pairing invite expired'}};
      }
      if (invite.consumed) {
        failures.push(nowMs);
        return {status: 409, body: {code: 'already_used', error: 'Pairing invite already used'}};
      }
      if (!verifyProof(invite.inviteSecret, invite.inviteId, peerDeviceId, peerNonce, pairProof)) {
        failures.push(nowMs);
        return {status: 401, body: {code: 'invalid_proof', error: 'Invalid pairing proof'}};
      }
      const requestedCategories = normalizeCategories(body?.requestedCategories);
      if (requestedCategories.length === 0) {
        return {
          status: 400,
          body: {code: 'bad_request', error: 'At least one valid category is required'},
        };
      }
      const meta = await repo.getMeta();
      if (peerDeviceId === meta.installationId) {
        return {status: 400, body: {code: 'self_pair', error: 'Cannot pair a device with itself'}};
      }
      const pairKey = derivePairKey(
        invite.inviteSecret,
        invite.hostDeviceId,
        peerDeviceId,
        invite.inviteId,
        peerNonce,
      );
      const confirmationCode = computeConfirmationCode(
        pairKey,
        invite.hostDeviceId,
        peerDeviceId,
        invite.inviteId,
      );
      const requestId = bytesToHex(await cryptoProvider.randomBytes(12));
      invite.consumed = true;
      const peerName = String(body?.phoneName ?? '').trim().slice(0, 80) || 'Vega Mobile';
      requests.set(requestId, {
        requestId,
        inviteId: invite.inviteId,
        inviteSecret: invite.inviteSecret,
        peerDeviceId,
        peerName,
        peerNonce,
        requestedCategories,
        confirmationCode,
        pairKey,
        expiresAtMs: invite.expiresAtMs,
        status: {kind: 'pending'},
      });
      return {
        status: 200,
        body: {
          requestId,
          status: 'pending',
          confirmationCode,
          expiresAtMs: invite.expiresAtMs,
        },
      };
    },

    async handlePairStatus(body: Record<string, any>): Promise<PairingHttpResult> {
      const nowMs = now();
      if (isRateLimited(nowMs)) {
        return {status: 429, body: {code: 'rate_limited', error: 'Too many pairing attempts'}};
      }
      const req = requests.get(String(body?.requestId ?? '').trim());
      if (!req) {
        failures.push(nowMs);
        return {status: 404, body: {code: 'not_found', error: 'Pairing request not found'}};
      }
      if (
        req.inviteId !== String(body?.inviteId ?? '').trim() ||
        req.peerDeviceId !== String(body?.phoneDeviceId ?? '').trim() ||
        req.peerNonce !== String(body?.phoneNonce ?? '').trim() ||
        !verifyProof(
          req.inviteSecret,
          req.inviteId,
          req.peerDeviceId,
          req.peerNonce,
          String(body?.pairProof ?? ''),
        )
      ) {
        failures.push(nowMs);
        return {status: 401, body: {code: 'invalid_proof', error: 'Invalid pairing proof'}};
      }
      const meta = await repo.getMeta();
      const hostName = getDisplayName();
      if (
        (req.status.kind === 'pending' || req.status.kind === 'approved_awaiting_confirm') &&
        req.expiresAtMs <= nowMs
      ) {
        return {
          status: 200,
          body: {
            status: 'expired',
            desktopDeviceId: meta.installationId,
            desktopName: hostName,
            keyFingerprint: null,
            allowedCategories: [],
          },
        };
      }
      if (req.status.kind === 'approved_awaiting_confirm' || req.status.kind === 'approved') {
        return {
          status: 200,
          body: {
            status: 'approved',
            desktopDeviceId: meta.installationId,
            desktopName: hostName,
            keyFingerprint: req.status.keyFingerprint,
            allowedCategories: req.status.allowedCategories,
          },
        };
      }
      return {
        status: 200,
        body: {
          status: req.status.kind === 'rejected' ? 'rejected' : 'pending',
          desktopDeviceId: meta.installationId,
          desktopName: hostName,
          keyFingerprint: null,
          allowedCategories: [],
        },
      };
    },

    approvePairing(requestId: string, approvedCategories: SyncCategory[]): MobilePendingPairingView {
      const nowMs = now();
      prune(nowMs);
      const req = requests.get(requestId);
      if (!req || req.status.kind !== 'pending' || req.expiresAtMs <= nowMs) {
        throw new Error('Pairing request is no longer pending');
      }
      const allowed = approvedCategories.filter(
        cat => VALID_CATEGORIES.has(cat) && req.requestedCategories.includes(cat),
      );
      if (allowed.length === 0) {
        throw new Error('Select at least one shared category');
      }
      const keyFingerprint = computeKeyFingerprint(req.pairKey);
      req.status = {
        kind: 'approved_awaiting_confirm',
        pairKey: req.pairKey.slice(),
        keyFingerprint,
        allowedCategories: allowed,
      };
      return {
        requestId: req.requestId,
        inviteId: req.inviteId,
        peerDeviceId: req.peerDeviceId,
        peerName: req.peerName,
        confirmationCode: req.confirmationCode,
        requestedCategories: [...allowed],
        expiresAtMs: req.expiresAtMs,
      };
    },

    rejectPairing(requestId: string): void {
      const req = requests.get(requestId);
      if (!req) return;
      req.pairKey.fill(0);
      if (req.status.kind === 'approved_awaiting_confirm') {
        req.status.pairKey.fill(0);
      }
      req.status = {kind: 'rejected'};
    },

    async handlePairConfirm(body: Record<string, any>): Promise<PairingHttpResult> {
      const nowMs = now();
      if (isRateLimited(nowMs)) {
        return {status: 429, body: {code: 'rate_limited', error: 'Too many pairing attempts'}};
      }
      const req = requests.get(String(body?.requestId ?? '').trim());
      if (!req) {
        failures.push(nowMs);
        return {status: 404, body: {code: 'not_found', error: 'Pairing request not found'}};
      }
      if (
        req.inviteId !== String(body?.inviteId ?? '').trim() ||
        req.peerDeviceId !== String(body?.phoneDeviceId ?? '').trim() ||
        req.peerNonce !== String(body?.phoneNonce ?? '').trim() ||
        !verifyProof(
          req.inviteSecret,
          req.inviteId,
          req.peerDeviceId,
          req.peerNonce,
          String(body?.pairProof ?? ''),
        )
      ) {
        failures.push(nowMs);
        return {status: 401, body: {code: 'invalid_proof', error: 'Invalid pairing proof'}};
      }
      const meta = await repo.getMeta();
      const hostName = getDisplayName();
      if (req.expiresAtMs <= nowMs) {
        return {
          status: 200,
          body: {
            status: 'expired',
            desktopDeviceId: meta.installationId,
            desktopName: hostName,
            keyFingerprint: null,
            allowedCategories: [],
          },
        };
      }
      if (req.status.kind === 'approved') {
        return {
          status: 200,
          body: {
            status: 'confirmed',
            desktopDeviceId: meta.installationId,
            desktopName: hostName,
            keyFingerprint: req.status.keyFingerprint,
            allowedCategories: req.status.allowedCategories,
          },
        };
      }
      if (req.status.kind !== 'approved_awaiting_confirm') {
        return {
          status: 200,
          body: {
            status: 'rejected',
            desktopDeviceId: meta.installationId,
            desktopName: hostName,
            keyFingerprint: null,
            allowedCategories: [],
          },
        };
      }
      const {pairKey, keyFingerprint, allowedCategories} = req.status;
      await credentials.setPairKey(req.peerDeviceId, bytesToHex(pairKey));
      await repo.upsertDevice({
        deviceId: req.peerDeviceId,
        displayName: req.peerName,
        publicIdentity: keyFingerprint,
        pairingState: 'trusted',
        allowedCategories,
        lastContactMs: nowMs,
        lastSyncMs: null,
        createdAtMs: nowMs,
      });
      pairKey.fill(0);
      req.pairKey.fill(0);
      req.status = {kind: 'approved', keyFingerprint, allowedCategories};
      return {
        status: 200,
        body: {
          status: 'confirmed',
          desktopDeviceId: meta.installationId,
          desktopName: hostName,
          keyFingerprint,
          allowedCategories,
        },
      };
    },

    async handlePairCancel(body: Record<string, any>): Promise<PairingHttpResult> {
      const nowMs = now();
      if (isRateLimited(nowMs)) {
        return {status: 429, body: {code: 'rate_limited', error: 'Too many pairing attempts'}};
      }
      const req = requests.get(String(body?.requestId ?? '').trim());
      if (!req) {
        return {status: 200, body: {status: 'cancelled'}};
      }
      if (
        req.inviteId !== String(body?.inviteId ?? '').trim() ||
        req.peerDeviceId !== String(body?.phoneDeviceId ?? '').trim() ||
        req.peerNonce !== String(body?.phoneNonce ?? '').trim() ||
        !verifyProof(
          req.inviteSecret,
          req.inviteId,
          req.peerDeviceId,
          req.peerNonce,
          String(body?.pairProof ?? ''),
        )
      ) {
        failures.push(nowMs);
        return {status: 401, body: {code: 'invalid_proof', error: 'Invalid pairing proof'}};
      }
      this.rejectPairing(req.requestId);
      return {status: 200, body: {status: 'cancelled'}};
    },

    clearAll(): void {
      for (const req of requests.values()) {
        req.pairKey.fill(0);
        if (req.status.kind === 'approved_awaiting_confirm') {
          req.status.pairKey.fill(0);
        }
      }
      invites.clear();
      requests.clear();
    },
  };
}
