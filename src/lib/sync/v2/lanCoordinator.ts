import type {SyncCredentialStore} from './credentials';
import {
  getNativeChunkTransferBridge,
  getNativePinnedTransport,
  isValidTlsPin,
  LanHttpClient,
  LanHttpError,
  validateLanEndpointUrl,
  type LanSyncSession,
  type NativeChunkTransferBridge,
  type PinnedHttpsTransport,
} from './lanClient';
import {
  bytesToHex,
  computeConfirmationCode,
  computeKeyFingerprint,
  computePairProof,
  constantTimeEqual,
  derivePairKey,
  LAN_PROTOCOL_VERSION,
  parsePairingUri,
  type AesGcmProvider,
  type ParsedPairingUri,
} from './lanCrypto';
import {
  clearPeerEndpointHints,
  getEnabledCategories,
  readLanSyncSettings,
  resolveFileTransferSettings,
  updatePeerEndpointHints,
  type LanSyncSettings,
  type SyncCategory,
} from './lanSettings';
import type {DeviceRecord, SyncLibraryRepository} from './types';

export interface PairingAttempt {
  requestId: string;
  confirmationCode: string;
  desktopDeviceId: string;
  desktopName: string;
  endpoints: string[];
  expiresAtMs: number;
  waitForApproval(options?: {
    pollIntervalMs?: number;
    maxWaitMs?: number;
    localConfirm?: Promise<boolean>;
  }): Promise<{status: 'approved'; device: DeviceRecord; keyFingerprint: string} | {status: 'rejected' | 'expired'}>;
  cancel(): Promise<void>;
}

export interface CategorySyncReport {
  category: SyncCategory;
  usedSnapshot: boolean;
  pulledApplied: number;
  pulledSkipped: number;
  pulledRejected: number;
  pushedApplied: number;
  pushedSkipped: number;
  pushedRejected: number;
}

export interface PeerSyncReport {
  peerDeviceId: string;
  endpoint: string;
  route?: 'lan' | 'p2p_direct' | 'p2p_relayed';
  categories: CategorySyncReport[];
}

export interface LanSyncCoordinatorOptions {
  repo: SyncLibraryRepository;
  credentials: SyncCredentialStore;
  cryptoProvider: AesGcmProvider;
  getDeviceName?: () => string;
  getSettings?: () => LanSyncSettings;
  saveEndpointHints?: (peerDeviceId: string, endpoints: string[]) => void;
  clearEndpointHints?: (peerDeviceId: string) => void;
  onBeforeUnpair?: (peerDeviceId: string) => Promise<void> | void;
  discoverPeerEndpoints?: (peerDeviceId: string) => Promise<string[]>;
  pinnedTransport?: PinnedHttpsTransport;
  nativeTransfer?: NativeChunkTransferBridge;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  now?: () => number;
}

export interface LanSyncCoordinator {
  inspectPairingUri(uri: string): ParsedPairingUri;
  startPairing(uri: string, requestedCategories?: SyncCategory[]): Promise<PairingAttempt>;
  syncWithPeer(
    peerDeviceId: string,
    options?: {
      endpoints?: string[];
      categories?: SyncCategory[];
      openSessionOverride?: () => Promise<{
        session: LanSyncSession;
        endpoint: string;
        route?: 'lan' | 'p2p_direct' | 'p2p_relayed';
      }>;
    },
  ): Promise<PeerSyncReport>;
  openSessionForPeer(
    peerDeviceId: string,
    options?: {endpoints?: string[]; categories?: SyncCategory[]; forFileTransfer?: boolean},
  ): Promise<{session: LanSyncSession; endpoint: string}>;
  repairPeerEndpoint(
    peerDeviceId: string,
    endpointUrl: string,
  ): Promise<{deviceId: string; endpoint: string}>;
  unpairPeer(peerDeviceId: string): Promise<void>;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function sanitizeEndpoints(endpoints: string[]): string[] {
  const valid: string[] = [];
  for (const raw of endpoints) {
    try {
      const normalized = validateLanEndpointUrl(raw);
      if (!valid.includes(normalized)) {
        valid.push(normalized);
      }
    } catch {
      // Skip disallowed endpoints.
    }
  }
  return valid;
}

export function createLanSyncCoordinator(options: LanSyncCoordinatorOptions): LanSyncCoordinator {
  const {repo, credentials, cryptoProvider} = options;
  const now = options.now ?? (() => Date.now());
  const getDeviceName = options.getDeviceName ?? (() => 'Vega Mobile');
  const getSettings = options.getSettings ?? readLanSyncSettings;
  const saveHints = options.saveEndpointHints ?? updatePeerEndpointHints;
  const clearHints = options.clearEndpointHints ?? clearPeerEndpointHints;
  const inFlight = new Map<string, Promise<PeerSyncReport>>();

  const peerEpoch = new Map<string, number>();
  const assertEnabled = (categories: SyncCategory[]) => {
    const settings = getSettings();
    if (settings.mode === 'off' || !categories.length ||
        categories.some(cat => !settings.categories[cat])) {
      throw new Error('Sync or the requested category is disabled');
    }
  };

  const makeClient = (url: string, pinnedCertSha256?: string) =>
    new LanHttpClient(url, {
      pinnedCertSha256,
      pinnedTransport: options.pinnedTransport,
      nativeTransfer: options.nativeTransfer,
      fetchFn: options.fetchFn,
      timeoutMs: options.timeoutMs,
    });

  const pickReachableClient = async (
    endpoints: string[],
    expectedDeviceId?: string,
    pinnedCertSha256?: string,
  ): Promise<LanHttpClient> => {
    const valid = sanitizeEndpoints(endpoints);
    let lastError: unknown;
    for (const url of valid) {
      const client = makeClient(url, pinnedCertSha256);
      try {
        const health = await client.health();
        if (health.protocolVersion !== LAN_PROTOCOL_VERSION) {
          throw new Error(`Unsupported server protocol version: ${health.protocolVersion}`);
        }
        if (expectedDeviceId && health.deviceId !== expectedDeviceId) {
          lastError = new Error('Endpoint belongs to a different Vega device');
          continue;
        }
        return client;
      } catch (err) {
        lastError = err;
      }
    }
    if (expectedDeviceId && options.discoverPeerEndpoints) {
      const discovered = sanitizeEndpoints(await options.discoverPeerEndpoints(expectedDeviceId));
      for (const url of discovered) {
        if (valid.includes(url)) continue;
        const client = makeClient(url, pinnedCertSha256);
        try {
          const health = await client.health();
          if (health.protocolVersion !== LAN_PROTOCOL_VERSION) continue;
          if (health.deviceId !== expectedDeviceId) continue;
          saveHints(expectedDeviceId, [url, ...valid.filter(e => e !== url)]);
          return client;
        } catch (err) {
          lastError = err;
        }
      }
    }
    if (valid.length === 0) {
      throw new Error('No valid LAN endpoints available');
    }
    throw lastError instanceof Error ? lastError : new Error('Unable to reach desktop LAN sync server');
  };

  const repairPeerEndpoint: LanSyncCoordinator['repairPeerEndpoint'] = async (
    peerDeviceId,
    endpointUrl,
  ) => {
    const normalized = validateLanEndpointUrl(endpointUrl);
    const tlsPin = await credentials.getTlsPin?.(peerDeviceId);
    if ((options.pinnedTransport || !options.fetchFn) && !isValidTlsPin(tlsPin)) {
      throw new Error('Missing TLS certificate pin for paired desktop. Pair again.');
    }
    const client = makeClient(normalized, tlsPin ?? undefined);
    const health = await client.health();
    if (health.protocolVersion !== LAN_PROTOCOL_VERSION) {
      throw new Error(`Unsupported server protocol version: ${health.protocolVersion}`);
    }
    if (health.deviceId !== peerDeviceId) {
      throw new Error('That address belongs to a different Vega desktop');
    }
    const existingHints = getSettings().endpointHints[peerDeviceId] ?? [];
    saveHints(peerDeviceId, [normalized, ...existingHints.filter(e => e !== normalized)]);
    return {deviceId: health.deviceId, endpoint: normalized};
  };

  const inspectPairingUri = (uri: string): ParsedPairingUri => {
    const parsed = parsePairingUri(uri);
    if (parsed.expiresAtMs <= now()) {
      throw new Error('Pairing invite has expired');
    }
    const validEndpoints = sanitizeEndpoints(parsed.endpoints);
    if (validEndpoints.length === 0) {
      throw new Error('Pairing invite contains no valid https:// LAN endpoints');
    }
    if (!isValidTlsPin(parsed.tlsFingerprint)) {
      throw new Error('Pairing invite is missing a valid TLS certificate pin');
    }
    return {...parsed, endpoints: validEndpoints};
  };

  const startPairing = async (
    uri: string,
    requestedCategories?: SyncCategory[],
  ): Promise<PairingAttempt> => {
    const parsed = inspectPairingUri(uri);
    const categories =
      requestedCategories && requestedCategories.length > 0
        ? requestedCategories
        : getEnabledCategories(getSettings());
    if (categories.length === 0) {
      throw new Error('Select at least one category to sync');
    }

    const client = await pickReachableClient(parsed.endpoints, undefined, parsed.tlsFingerprint);
    const meta = await repo.getMeta();
    const phoneNonce = bytesToHex(await cryptoProvider.randomBytes(16));
    const pairProof = computePairProof(
      parsed.inviteSecret,
      parsed.inviteId,
      meta.installationId,
      phoneNonce,
    );
    const pairKey = derivePairKey(
      parsed.inviteSecret,
      parsed.desktopDeviceId,
      meta.installationId,
      parsed.inviteId,
      phoneNonce,
    );
    const expectedCode = computeConfirmationCode(
      pairKey,
      parsed.desktopDeviceId,
      meta.installationId,
      parsed.inviteId,
    );
    const expectedKeyFp = computeKeyFingerprint(pairKey);

    const reqResp = await client.pairRequest({
      inviteId: parsed.inviteId,
      phoneDeviceId: meta.installationId,
      phoneName: getDeviceName(),
      phoneNonce,
      pairProof,
      requestedCategories: categories,
    });
    if (!constantTimeEqual(reqResp.confirmationCode, expectedCode)) {
      throw new Error('Pairing confirmation code mismatch');
    }

    const cancelBody = {
      inviteId: parsed.inviteId,
      requestId: reqResp.requestId,
      phoneDeviceId: meta.installationId,
      phoneNonce,
      pairProof,
    };
    let cancelled = false;
    const cancel = async (): Promise<void> => {
      if (cancelled) return;
      cancelled = true;
      await client.pairCancel(cancelBody).catch(() => undefined);
    };

    const waitForApproval: PairingAttempt['waitForApproval'] = async pollOptions => {
      const pollIntervalMs = pollOptions?.pollIntervalMs ?? 500;
      const maxWaitMs = pollOptions?.maxWaitMs ?? 120_000;
      const deadline = now() + maxWaitMs;
      let localConfirmed = pollOptions?.localConfirm ? false : true;
      let localRejected = false;
      if (pollOptions?.localConfirm) {
        pollOptions.localConfirm
          .then(ok => {
            if (ok) localConfirmed = true;
            else localRejected = true;
          })
          .catch(() => {
            localRejected = true;
          });
      }
      while (now() <= deadline) {
        if (cancelled || localRejected) {
          await cancel();
          return {status: 'rejected'};
        }
        const status = await client.pairStatus(cancelBody);
        if (status.status === 'rejected' || status.status === 'expired') {
          return {status: status.status};
        }
        if (status.status === 'approved') {
          if (localRejected || cancelled) {
            await cancel();
            return {status: 'rejected'};
          }
          if (!localConfirmed && pollOptions?.localConfirm) {
            const remainingMs = Math.max(0, deadline - now());
            if (remainingMs <= 0) {
              await cancel();
              return {status: 'expired'};
            }
            const ok = await new Promise<boolean>(resolve => {
              const timer = setTimeout(() => resolve(false), remainingMs);
              pollOptions.localConfirm!
                .then(val => {
                  clearTimeout(timer);
                  resolve(Boolean(val));
                })
                .catch(() => {
                  clearTimeout(timer);
                  resolve(false);
                });
            });
            if (!ok || cancelled) {
              await cancel();
              return {status: now() > deadline ? 'expired' : 'rejected'};
            }
            localConfirmed = true;
          }
          if (
            !status.keyFingerprint ||
            !constantTimeEqual(status.keyFingerprint.toLowerCase(), expectedKeyFp)
          ) {
            await cancel();
            throw new Error('Approved pairing key fingerprint mismatch');
          }
          if (!status.allowedCategories.length || status.allowedCategories.some(cat => !categories.includes(cat))) {
            await cancel();
            throw new Error('Unexpected pairing permissions');
          }
          if (typeof client.pairConfirm === 'function') {
            const confirmed = await client.pairConfirm(cancelBody);
            if (confirmed.status !== 'confirmed') {
              await cancel();
              return {status: confirmed.status === 'expired' ? 'expired' : 'rejected'};
            }
          }
          await credentials.setPairKey(parsed.desktopDeviceId, bytesToHex(pairKey));
          if (parsed.tlsFingerprint) {
            await credentials.setTlsPin?.(parsed.desktopDeviceId, parsed.tlsFingerprint);
          }
          const createdAtMs = now();
          await repo.upsertDevice({
            deviceId: parsed.desktopDeviceId,
            displayName: status.desktopName || parsed.desktopName,
            publicIdentity: expectedKeyFp,
            pairingState: 'trusted',
            allowedCategories: status.allowedCategories,
            lastContactMs: createdAtMs,
            lastSyncMs: null,
            createdAtMs,
          });
          saveHints(parsed.desktopDeviceId, parsed.endpoints);
          const device = await repo.getDevice(parsed.desktopDeviceId);
          if (!device) {
            throw new Error('Paired device missing after save');
          }
          return {status: 'approved', device, keyFingerprint: expectedKeyFp};
        }
        await sleep(pollIntervalMs);
      }
      await cancel();
      return {status: 'expired'};
    };

    return {
      requestId: reqResp.requestId,
      confirmationCode: expectedCode,
      desktopDeviceId: parsed.desktopDeviceId,
      desktopName: parsed.desktopName,
      endpoints: parsed.endpoints,
      expiresAtMs: reqResp.expiresAtMs,
      waitForApproval,
      cancel,
    };
  };

  const pushSplitOn413 = async (
    sendBatch: (
      batch: import('./types').SyncChange[],
      batchCursor?: number,
    ) => Promise<import('./types').ApplyBatchResult>,
    batch: import('./types').SyncChange[],
    catReport: CategorySyncReport,
    nextCursor?: number,
  ): Promise<void> => {
    if (batch.length === 0) return;
    try {
      const res = await sendBatch(batch, nextCursor);
      catReport.pushedApplied += res.applied;
      catReport.pushedSkipped += res.skippedDuplicate + res.skippedStale;
      const retryable = res.rejected.filter(r => r.retryable === true || r.reason === 'clock_skew');
      const permanent = res.rejected.filter(r => !(r.retryable === true || r.reason === 'clock_skew'));
      catReport.pushedRejected += permanent.length;
      if (retryable.length > 0) {
        throw new Error('Peer rejected retryable changes. Sync will retry.');
      }
    } catch (err) {
      if (err instanceof LanHttpError && err.status === 413) {
        if (batch.length === 1) {
          throw new Error(
            `Sync record too large (HTTP 413) in ${catReport.category}; cursor was not advanced.`,
          );
        }
        const mid = Math.ceil(batch.length / 2);
        await pushSplitOn413(sendBatch, batch.slice(0, mid), catReport, undefined);
        await pushSplitOn413(sendBatch, batch.slice(mid), catReport, nextCursor);
        return;
      }
      throw err;
    }
  };

  const runSync = async (
    peerDeviceId: string,
    syncOptions?: {
      endpoints?: string[];
      categories?: SyncCategory[];
      openSessionOverride?: () => Promise<{
        session: LanSyncSession;
        endpoint: string;
        route?: 'lan' | 'p2p_direct' | 'p2p_relayed';
      }>;
    },
  ): Promise<PeerSyncReport> => {
    const opened: {
      session: LanSyncSession;
      endpoint: string;
      route?: 'lan' | 'p2p_direct' | 'p2p_relayed';
    } = syncOptions?.openSessionOverride
      ? await syncOptions.openSessionOverride()
      : await openSessionForPeer(peerDeviceId, syncOptions);
    const {session, endpoint} = opened;
    const route: 'lan' | 'p2p_direct' | 'p2p_relayed' = opened.route ?? 'lan';
    const localGeneration = (await repo.getMeta()).dbGeneration;
    const reports: CategorySyncReport[] = [];
    const useStagedPush = session.capabilities.includes('staged_snapshot_push');

    try {
      for (const category of session.categories) {
        const catReport: CategorySyncReport = {
          category,
          usedSnapshot: false,
          pulledApplied: 0,
          pulledSkipped: 0,
          pulledRejected: 0,
          pushedApplied: 0,
          pushedSkipped: 0,
          pushedRejected: 0,
        };

        const peerState = await repo.getPeerState(peerDeviceId, category);
        const remoteState = await session.getCategoryState(category);
        let receiveCursor = peerState?.receiveCursor ?? 0;
        let ackedSendCursor = peerState?.ackedSendCursor ?? 0;
        const generation = remoteState.dbGeneration;
        if (remoteState.category !== category || generation !== session.dbGeneration) {
          throw new Error('Peer library changed. Retry sync.');
        }

        const pullInboundSnapshot = async () => {
          const res = await repo.receiveSnapshot(
            peerDeviceId, category, generation,
            cursor => session.snapshotPage(category, cursor),
            () => assertEnabled([category]),
          );
          catReport.usedSnapshot = true;
          catReport.pulledApplied += res.applied;
          catReport.pulledSkipped += res.skippedDuplicate + res.skippedStale;
          catReport.pulledRejected += res.rejected.filter(r => !(r.retryable === true || r.reason === 'clock_skew')).length;
          receiveCursor = res.watermarkSeq;
          ackedSendCursor = 0;
          await session.ackChanges(category, receiveCursor);
        };

        if (peerState?.dbGeneration !== generation || receiveCursor > remoteState.latestSeq) {
          await pullInboundSnapshot();
        }

        let didFallbackSnapshot = false;
        while (true) {
          const pulled = await session.pullChanges(category, receiveCursor);
          if (pulled.baselineRequired) {
            if (didFallbackSnapshot) {
              throw new Error('Peer baseline changed repeatedly. Retry sync.');
            }
            didFallbackSnapshot = true;
            await pullInboundSnapshot();
            continue;
          }
          if (pulled.changes.length === 0) {
            break;
          }
          if (pulled.nextCursor <= receiveCursor) {
            if (didFallbackSnapshot) {
              throw new Error('Invalid non-advancing cursor from peer');
            }
            didFallbackSnapshot = true;
            await pullInboundSnapshot();
            continue;
          }
          const res = await repo.applyRemoteChanges(
            peerDeviceId,
            category,
            pulled.changes,
            pulled.nextCursor,
          );
          catReport.pulledApplied += res.applied;
          catReport.pulledSkipped += res.skippedDuplicate + res.skippedStale;
          const retryable = res.rejected.filter(r => r.retryable === true || r.reason === 'clock_skew');
          const permanent = res.rejected.filter(r => !(r.retryable === true || r.reason === 'clock_skew'));
          catReport.pulledRejected += permanent.length;
          if (retryable.length > 0) {
            throw new Error('Retryable incoming rejection (e.g., clock skew). Sync will retry.');
          }
          receiveCursor = pulled.nextCursor;
          await session.ackChanges(category, receiveCursor);
          if (!pulled.hasMore) {
            break;
          }
        }

        if (!(await repo.hasPushedSnapshot(peerDeviceId, category, generation))) {
          catReport.usedSnapshot = true;
          let localSnapCursor: string | undefined;
          let localWatermark = ackedSendCursor;
          let firstLocalPage = true;
          if (useStagedPush) {
            await session.beginSnapshotPush(category, localGeneration);
          }
          while (true) {
            const localSnap = await repo.readSnapshotPage(category, localSnapCursor);
            if (localSnap.dbGeneration !== localGeneration || localSnap.category !== category) {
              throw new Error('Local library changed. Retry sync.');
            }
            if (firstLocalPage) {
              localWatermark = localSnap.watermarkSeq;
              firstLocalPage = false;
            } else if (localSnap.watermarkSeq !== localWatermark) {
              throw new Error('Local snapshot changed during push. Retry sync.');
            }
            if (localSnap.items.length > 0) {
              if (useStagedPush) {
                const stageSplit = async (batch: import('./types').SyncChange[]): Promise<void> => {
                  if (batch.length === 0) return;
                  try {
                    await session.pushSnapshotPage(category, localGeneration, batch);
                  } catch (err) {
                    if (err instanceof LanHttpError && err.status === 413) {
                      if (batch.length === 1) {
                        throw new Error(
                          `Snapshot record too large (HTTP 413) in ${category}; snapshot was not committed.`,
                        );
                      }
                      const mid = Math.ceil(batch.length / 2);
                      await stageSplit(batch.slice(0, mid));
                      await stageSplit(batch.slice(mid));
                      return;
                    }
                    throw err;
                  }
                };
                await stageSplit(localSnap.items);
              } else {
                await pushSplitOn413(
                  batch => session.pushChanges(category, batch),
                  localSnap.items,
                  catReport,
                );
              }
            }
            if (!localSnap.hasMore) break;
            if (!localSnap.nextCursor || localSnap.nextCursor === localSnapCursor) {
              throw new Error('Invalid local snapshot cursor');
            }
            localSnapCursor = localSnap.nextCursor;
          }
          if (useStagedPush) {
            const commitRes = await session.commitSnapshotPush(category, localGeneration, localWatermark);
            catReport.pushedApplied += commitRes.applied;
            catReport.pushedSkipped += commitRes.skippedDuplicate + commitRes.skippedStale;
            const retryable = commitRes.rejected.filter(r => r.retryable === true || r.reason === 'clock_skew');
            const permanent = commitRes.rejected.filter(r => !(r.retryable === true || r.reason === 'clock_skew'));
            catReport.pushedRejected += permanent.length;
            if (retryable.length > 0) {
              throw new Error('Peer rejected retryable snapshot changes. Sync will retry.');
            }
          }
          assertEnabled([category]);
          ackedSendCursor = localWatermark;
          await repo.finishSnapshotPush(peerDeviceId, category, generation, ackedSendCursor);
        }

        while (true) {
          const outgoing = repo.readChangesSinceForPeer
            ? await repo.readChangesSinceForPeer(peerDeviceId, category, ackedSendCursor)
            : await repo.readChangesSince(category, ackedSendCursor);
          if (outgoing.baselineRequired) {
            throw new Error(
              `Outbound baseline required for ${category}; a fresh snapshot reset is needed before syncing.`,
            );
          }
          if (outgoing.changes.length === 0) {
            break;
          }
          const prevSendCursor = ackedSendCursor;
          await pushSplitOn413(
            (batch, cursor) => session.pushChanges(category, batch, cursor, prevSendCursor),
            outgoing.changes,
            catReport,
            outgoing.nextCursor,
          );
          ackedSendCursor = outgoing.nextCursor;
          await repo.updatePeerAck(peerDeviceId, category, ackedSendCursor);
          await repo.compactChanges(category);
          if (!outgoing.hasMore) {
            break;
          }
        }

        reports.push(catReport);
      }

      if (repo.touchDeviceSync) {
        await repo.touchDeviceSync(peerDeviceId);
      } else {
        await repo.touchDeviceContact(peerDeviceId);
      }
      return {
        peerDeviceId,
        endpoint,
        route,
        categories: reports,
      };
    } finally {
      await session.close().catch(() => undefined);
    }
  };

  const syncWithPeer: LanSyncCoordinator['syncWithPeer'] = (peerDeviceId, syncOptions) => {
    const existing = inFlight.get(peerDeviceId);
    if (existing) return existing;
    const promise = runSync(peerDeviceId, syncOptions).finally(() => {
      inFlight.delete(peerDeviceId);
    });
    inFlight.set(peerDeviceId, promise);
    return promise;
  };

  const openSessionForPeer: LanSyncCoordinator['openSessionForPeer'] = async (
    peerDeviceId,
    syncOptions,
  ) => {
    const device = await repo.getDevice(peerDeviceId);
    if (!device || device.pairingState !== 'trusted') {
      throw new Error('Peer device is not paired');
    }
    const pairKeyHex = await credentials.getPairKey(peerDeviceId);
    if (!pairKeyHex) {
      throw new Error('Missing pairing key for peer device');
    }
    const tlsPin = await credentials.getTlsPin?.(peerDeviceId);
    const basePinned = options.pinnedTransport ?? (options.fetchFn ? undefined : getNativePinnedTransport());
    const baseNativeTransfer = options.nativeTransfer ?? (options.fetchFn ? undefined : getNativeChunkTransferBridge());
    if ((basePinned || !options.fetchFn) && !isValidTlsPin(tlsPin)) {
      throw new Error('Missing TLS certificate pin for paired desktop. Pair again.');
    }
    const pairKey = new Uint8Array(pairKeyHex.length / 2);
    for (let i = 0; i < pairKey.length; i += 1) {
      pairKey[i] = parseInt(pairKeyHex.slice(i * 2, i * 2 + 2), 16);
    }
    const settings = getSettings();
    const enabled = getEnabledCategories(settings);
    const categories = (syncOptions?.categories ?? enabled).filter(cat => enabled.includes(cat));
    const epoch = peerEpoch.get(peerDeviceId) ?? 0;
    const check = () => {
      if ((peerEpoch.get(peerDeviceId) ?? 0) !== epoch) throw new Error('Peer unpaired');
      assertEnabled(categories);
      if (syncOptions?.forFileTransfer &&
          resolveFileTransferSettings(getSettings().fileTransfer).selectionMode === 'off') {
        throw new Error('File transfers are turned off');
      }
    };
    check();
    const candidateEndpoints = syncOptions?.endpoints?.length
      ? syncOptions.endpoints : settings.endpointHints[peerDeviceId] ?? [];
    const reachable = await pickReachableClient(candidateEndpoints, peerDeviceId, tlsPin ?? undefined);
    const guardedPinned: PinnedHttpsTransport | undefined = basePinned
      ? {
          async request(params) {
            check();
            const response = await basePinned.request(params);
            check();
            return response;
          },
        }
      : undefined;
    const guardedNativeTransfer: NativeChunkTransferBridge | undefined = baseNativeTransfer
      ? {
          async downloadChunkToStaging(params) {
            check();
            const result = await baseNativeTransfer.downloadChunkToStaging(params);
            check();
            return result;
          },
          async uploadChunkFromFile(params) {
            check();
            const result = await baseNativeTransfer.uploadChunkFromFile(params);
            check();
            return result;
          },
          abortTransfer: id => baseNativeTransfer.abortTransfer(id),
        }
      : undefined;
    const client = new LanHttpClient(reachable.baseUrl, {
      pinnedCertSha256: tlsPin ?? undefined,
      pinnedTransport: guardedPinned,
      nativeTransfer: guardedNativeTransfer,
      timeoutMs: options.timeoutMs,
      onWireBytes: repo.addNetworkUsage
        ? (direction, bytes) => {
            if (bytes <= 0) return;
            const nowMs = now();
            const d = new Date(nowMs);
            const periodKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
            void repo
              .addNetworkUsage?.({
                periodKey,
                interfaceKind: 'lan',
                category: 'library',
                direction,
                bytes,
                updatedAtMs: nowMs,
              })
              .catch(() => undefined);
          }
        : undefined,
      fetchFn: options.fetchFn
        ? async (url, init) => {
            check();
            const response = await options.fetchFn!(url, init);
            check();
            return response;
          }
        : undefined,
    });
    const meta = await repo.getMeta();
    const session = await client.openSession({
      cryptoProvider,
      peerDeviceId: meta.installationId,
      desktopDeviceId: peerDeviceId,
      pairKey,
      categories,
    });
    check();
    if (!session.categories.length || session.categories.some(cat => !categories.includes(cat))) {
      throw new Error('Peer returned unexpected sync categories');
    }
    if (session.deviceAllowedCategories && session.deviceAllowedCategories.length > 0) {
      const sortedNew = [...session.deviceAllowedCategories].sort().join(',');
      const sortedOld = [...device.allowedCategories].sort().join(',');
      if (sortedNew !== sortedOld) {
        await repo.upsertDevice({
          deviceId: device.deviceId,
          displayName: device.displayName,
          publicIdentity: device.publicIdentity,
          pairingState: device.pairingState,
          allowedCategories: session.deviceAllowedCategories,
          lastContactMs: device.lastContactMs,
          lastSyncMs: device.lastSyncMs,
          assetShareMode: device.assetShareMode,
          createdAtMs: device.createdAtMs,
        });
      }
    }
    return {session, endpoint: client.baseUrl};
  };

  const unpairPeer = async (peerDeviceId: string): Promise<void> => {
    peerEpoch.set(peerDeviceId, (peerEpoch.get(peerDeviceId) ?? 0) + 1);
    await options.onBeforeUnpair?.(peerDeviceId);
    const active = inFlight.get(peerDeviceId);
    if (active) {
      await active.catch(() => undefined);
    }
    await credentials.deletePairKey(peerDeviceId);
    await credentials.deleteTlsPin?.(peerDeviceId);
    clearHints(peerDeviceId);
    await repo.removeDevice(peerDeviceId);
  };

  return {
    inspectPairingUri,
    startPairing,
    syncWithPeer,
    openSessionForPeer,
    repairPeerEndpoint,
    unpairPeer,
  };
}
