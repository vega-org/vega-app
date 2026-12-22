import {portable, sanitizeSuggestedFileName, wireRecord} from './wirePrivacy';
import type {SyncFileIO} from './fileIo';
import type {LanSyncSession, RemoteFileOffer} from './lanClient';
import {LanHttpError} from './lanClient';
import {bytesToHex, constantTimeEqual, sha256, utf8ToBytes} from './lanCrypto';
import {resolveFileTransferSettings, resolveInternetSyncSettings, type LanSyncSettings} from './lanSettings';
import {
  computeMissingChunks,
  evaluateTransferPolicy,
  filterAutoTransferCandidates,
  formatUsagePeriodKey,
  MobileDataBudgetTracker,
  type ConnectionRoute,
  type DevicePowerState,
  type NetworkTransportState,
} from './transferPolicy';
import type {AssetInput, SyncLibraryRepository, TransferRecord} from './types';

export const DEFAULT_CLIENT_CHUNK_BYTES = 1024 * 1024;

export interface RemoteFileListingItem extends RemoteFileOffer {
  localStatus: 'available' | 'downloaded' | 'suppressed';
}

export interface TransferProgressEvent {
  transferId: string;
  mediaKey: string;
  direction: 'download' | 'upload';
  state: string;
  verifiedBytes: number;
  totalBytes: number;
  pauseReason: string | null;
}

export interface CompletedDownloadRegistration {
  mediaKey: string;
  offer: RemoteFileOffer;
  localUri: string;
  displayFileName: string;
  totalBytes: number;
  digestSha256: string;
}

export interface FailedSubtitleInfo {
  mediaKey: string;
  reason: string;
}

export interface TransferRunResult {
  transfer: TransferRecord;
  deduplicated: boolean;
  localUri?: string;
  displayFileName?: string;
  subtitlesTransferred: number;
  failedSubtitles?: FailedSubtitleInfo[];
}

export interface AutomaticTransferCycleReport {
  downloaded: number;
  uploaded: number;
  skippedSuppressed: number;
  skippedScope: number;
  pausedReason: string | null;
  errors: string[];
}

export interface LanTransferEngineOptions {
  repo: SyncLibraryRepository;
  openSession: (
    peerDeviceId: string,
    options?: {categories?: Array<'assets'>},
  ) => Promise<{session: LanSyncSession; endpoint: string; route?: ConnectionRoute}>;
  fileIo: SyncFileIO;
  getSettings: () => LanSyncSettings;
  getNetworkState: () => Promise<NetworkTransportState>;
  getPowerState?: () => Promise<DevicePowerState>;
  getManagedStorageBytes?: () => Promise<number>;
  registerCompletedDownload: (item: CompletedDownloadRegistration) => Promise<void> | void;
  onProgress?: (event: TransferProgressEvent) => void;
  chunkSizeBytes?: number;
  maxChunkRetries?: number;
  retryDelaysMs?: number[];
  now?: () => number;
}

export interface LanTransferEngine {
  listRemoteFiles(peerDeviceId: string): Promise<RemoteFileListingItem[]>;
  listEligibleAutoDownloads(peerDeviceId: string): Promise<RemoteFileListingItem[]>;
  downloadFromPeer(
    peerDeviceId: string,
    mediaKey: string,
    options?: {includeSubtitles?: boolean; mode?: 'manual' | 'automatic'; isBackground?: boolean},
  ): Promise<TransferRunResult>;
  uploadToPeer(
    peerDeviceId: string,
    mediaKey: string,
    options?: {includeSubtitles?: boolean; mode?: 'manual' | 'automatic'; isBackground?: boolean},
  ): Promise<TransferRunResult>;
  pauseTransfer(transferId: string, reason?: string): Promise<void>;
  pauseAllActive(reason: string): Promise<number>;
  resumeTransfer(
    transferId: string,
    options?: {mode?: 'manual' | 'automatic'; isBackground?: boolean},
  ): Promise<TransferRunResult>;
  cancelTransfer(transferId: string): Promise<void>;
  cancelAllForPeer?(peerDeviceId: string): Promise<number>;
  reconcileFinalizingTransfers?(): Promise<number>;
  runAutomaticTransferCycle(
    peerDeviceId: string,
    options?: {isBackground?: boolean},
  ): Promise<AutomaticTransferCycleReport>;
}

const TRANSIENT_RETRY_DELAYS_MS = [500, 1500, 3500];

function sleepMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

function isDiskFullMessage(msg: string): boolean {
  return /ENOSPC|no space left|disk (?:is )?full|storage_full|insufficient_storage/i.test(msg);
}

function isTransientNetworkError(err: unknown): boolean {
  if (err instanceof LanHttpError) {
    return err.status >= 500 && err.status !== 507;
  }
  const msg = err instanceof Error ? err.message : String(err);
  return !isDiskFullMessage(msg) && /abort|timeout|network|fetch|reset|econn|enotfound|offline/i.test(msg);
}

function guessMimeType(fileName: string, isSubtitle: boolean): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.m4v') || lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.ts')) return 'video/mp2t';
  if (lower.endsWith('.vtt')) return 'text/vtt';
  if (lower.endsWith('.srt')) return 'application/x-subrip';
  if (lower.endsWith('.ass')) return 'text/plain';
  return isSubtitle ? 'text/plain' : 'application/octet-stream';
}

function safeIdToken(input: string): string {
  const cleaned = input.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
  return cleaned || 'asset';
}

function sanitizeDirSegment(raw: string, fallback: string): string {
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  return !cleaned || cleaned === '.' || cleaned === '..' ? fallback : cleaned.slice(0, 64);
}

function makeTransferId(prefix: 'dl' | 'up', mediaKey: string, nowMs: number): string {
  const keyHash = bytesToHex(sha256(utf8ToBytes(mediaKey))).slice(0, 12);
  const rand = Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0');
  const timePart = (nowMs >>> 0).toString(36);
  return `${prefix}_${safeIdToken(keyHash)}_${timePart}_${rand}`.slice(0, 48);
}

function joinPath(dir: string, name: string): string {
  return `${dir.replace(/[\\/]+$/, '')}/${name}`;
}

export function createLanTransferEngine(options: LanTransferEngineOptions): LanTransferEngine {
  const {
    repo,
    openSession,
    fileIo,
    getSettings,
    getNetworkState,
    registerCompletedDownload,
    onProgress,
  } = options;
  const now = options.now ?? (() => Date.now());
  const defaultChunkSize = options.chunkSizeBytes ?? DEFAULT_CLIENT_CHUNK_BYTES;
  const maxChunkRetries = options.maxChunkRetries ?? 3;
  const retryDelaysMs = options.retryDelaysMs ?? TRANSIENT_RETRY_DELAYS_MS;
  const getPowerState =
    options.getPowerState ??
    (async (): Promise<DevicePowerState> => ({
      isCharging: false,
      batteryLevel: null,
      isPowerSaveMode: false,
    }));
  const getManagedStorageBytes =
    options.getManagedStorageBytes ?? (async () => 0);
  const activeControllers = new Map<string, AbortController>();
  const transferPeers = new Map<string, string>();
  const activePromises = new Map<string, Promise<unknown>>();
  const postExitCleanups = new Map<string, () => Promise<void>>();
  const inFlightTransfers = new Map<string, Promise<TransferRunResult>>();
  const budgetTracker = new MobileDataBudgetTracker();

  const readMobileBudgetState = async (ts: number): Promise<{
    limitBytes: number | null;
    usedBytes: number;
    reservedBytes: number;
  }> => {
    const internet = resolveInternetSyncSettings(getSettings().internet);
    const limitBytes =
      internet.mobileDataBudgetMb !== null ? internet.mobileDataBudgetMb * 1024 * 1024 : null;
    if (limitBytes === null || !repo.listNetworkUsage) {
      return {limitBytes, usedBytes: 0, reservedBytes: budgetTracker.totalReserved()};
    }
    const periodKey = formatUsagePeriodKey(ts);
    const rows = await repo.listNetworkUsage(periodKey);
    const usedBytes = rows
      .filter(row => row.interfaceKind === 'cellular')
      .reduce((sum, row) => sum + Math.max(0, row.bytes || 0), 0);
    return {limitBytes, usedBytes, reservedBytes: budgetTracker.totalReserved()};
  };

  const requireTransferRepo = () => {
    if (
      !repo.getAssetWithLocalFile ||
      !repo.findLocalFileByDigest ||
      !repo.updateAssetLocalDigest ||
      !repo.upsertTransfer ||
      !repo.getTransfer ||
      !repo.findActiveTransfer ||
      !repo.deleteTransfer ||
      !repo.recordVerifiedRange ||
      !repo.listVerifiedRanges ||
      !repo.clearVerifiedRanges ||
      !repo.addNetworkUsage
    ) {
      throw new Error('Sync repository does not support transfer persistence');
    }
    return repo as Required<
      Pick<
        SyncLibraryRepository,
        | 'getAssetWithLocalFile'
        | 'listSubtitlesForAsset'
        | 'findLocalFileByDigest'
        | 'updateAssetLocalDigest'
        | 'upsertTransfer'
        | 'getTransfer'
        | 'findActiveTransfer'
        | 'deleteTransfer'
        | 'recordVerifiedRange'
        | 'listVerifiedRanges'
        | 'clearVerifiedRanges'
        | 'addNetworkUsage'
      >
    >;
  };

  const emit = (t: TransferRecord) => {
    onProgress?.({
      transferId: t.transferId,
      mediaKey: t.mediaKey,
      direction: t.direction,
      state: t.state,
      verifiedBytes: t.verifiedBytes,
      totalBytes: t.totalBytes,
      pauseReason: t.pauseReason,
    });
  };

  const interruptedResult = async (transfer: TransferRecord) => ({
    transfer: (await requireTransferRepo().getTransfer(transfer.transferId)) ??
      {...transfer, state: 'cancelled', pauseReason: null},
    deduplicated: false,
  });

  const isAbortedOrCancelled = async (transferId: string, controller: AbortController): Promise<boolean> => {
    if (controller.signal.aborted) return true;
    const latest = await requireTransferRepo().getTransfer(transferId);
    return !latest || latest.state === 'cancelled';
  };

  const trackActive = <T>(transferId: string, peerDeviceId: string, controller: AbortController, run: () => Promise<T>): Promise<T> => {
    activeControllers.set(transferId, controller);
    transferPeers.set(transferId, peerDeviceId);
    const promise = run().finally(async () => {
      budgetTracker.release(transferId);
      if (activeControllers.get(transferId) === controller) {
        activeControllers.delete(transferId);
      }
      transferPeers.delete(transferId);
      activePromises.delete(transferId);
      const cleanup = postExitCleanups.get(transferId);
      if (cleanup) {
        postExitCleanups.delete(transferId);
        await cleanup().catch(() => undefined);
      }
    });
    activePromises.set(transferId, promise);
    return promise;
  };

  const listRemoteFiles = async (peerDeviceId: string): Promise<RemoteFileListingItem[]> => {
    const r = requireTransferRepo();
    const {session} = await openSession(peerDeviceId, {categories: ['assets']});
    try {
      const allOffers: RemoteFileOffer[] = [];
      if (typeof session.listAvailableFilesPage === 'function') {
        let afterKey: string | undefined;
        while (true) {
          const page = await session.listAvailableFilesPage(afterKey, 50);
          allOffers.push(...page.files);
          if (!page.hasMore || !page.nextCursor || page.nextCursor === afterKey) break;
          afterKey = page.nextCursor;
        }
      } else {
        const listing = await session.listAvailableFiles();
        allOffers.push(...listing.files);
      }
      const out: RemoteFileListingItem[] = [];
      for (const offer of allOffers) {
        const localByKey = await r.getAssetWithLocalFile(offer.mediaKey);
        const localFile =
          localByKey?.localFile ?? (await repo.getLocalFile?.(offer.mediaKey)) ?? null;
        let localStatus: RemoteFileListingItem['localStatus'] = 'available';
        if (localFile?.availability === 'available' && localFile.localUri) {
          const stat = await fileIo.statFile(localFile.localUri);
          const cachedDigest = localByKey?.asset.digestSha256?.toLowerCase();
          const offerDigest = offer.digestSha256?.toLowerCase();
          const sizeMatch = offer.totalBytes === 0 || stat.size === offer.totalBytes;
          const verifiedAt = localFile.verifiedAtMs ?? 0;
          const mtimeUnchanged = verifiedAt > 0 && stat.modifiedMs > 0 && stat.modifiedMs <= verifiedAt;
          if (stat.exists && sizeMatch) {
            if (mtimeUnchanged && (!offerDigest || !cachedDigest || cachedDigest === offerDigest)) {
              localStatus = 'downloaded';
            } else if (offerDigest) {
              const hash = await fileIo.sha256File(localFile.localUri).catch(() => null);
              if (hash?.size === offer.totalBytes && hash.sha256.toLowerCase() === offerDigest) {
                localStatus = 'downloaded';
              }
            } else if (!cachedDigest) {
              localStatus = 'downloaded';
            }
          }
        } else if (localFile?.suppressedAutoDownload) {
          localStatus = 'suppressed';
        }
        out.push({...offer, localStatus});
      }
      return out;
    } finally {
      await session.close?.().catch(() => undefined);
    }
  };

  const listEligibleAutoDownloads = async (peerDeviceId: string): Promise<RemoteFileListingItem[]> => {
    const files = await listRemoteFiles(peerDeviceId);
    return files.filter(f => !f.isSubtitle && f.localStatus === 'available');
  };

  const downloadSingle = async (
    peerDeviceId: string,
    session: LanSyncSession,
    offer: RemoteFileOffer,
    recommendedChunkBytes: number,
    maxChunkBytes: number,
    mode: 'manual' | 'automatic' = 'manual',
    isBackground = false,
    route: ConnectionRoute = 'lan',
  ): Promise<{transfer: TransferRecord; deduplicated: boolean; localUri?: string; displayFileName?: string}> => {
    const r = requireTransferRepo();
    const settings = getSettings();
    const transferSettings = resolveFileTransferSettings(settings.fileTransfer);
    const [network, power, managedBytes] = await Promise.all([
      getNetworkState(),
      getPowerState(),
      getManagedStorageBytes(),
    ]);
    const policy = evaluateTransferPolicy(transferSettings, network, power, {
      isSubtitle: offer.isSubtitle,
      incomingBytes: 0,
      currentManagedBytes: managedBytes,
      availableDiskBytes: null,
      isSafDestination: fileIo.isSafDestination(),
      mode,
      isBackground,
      route,
    });

    let transfer = await r.findActiveTransfer(peerDeviceId, offer.mediaKey, 'download');
    if (
      mode === 'automatic' &&
      (transfer?.pauseReason === 'user_paused' ||
        transfer?.userIntent === 'user_paused' ||
        transfer?.userIntent === 'user_cancelled')
    ) {
      return {transfer, deduplicated: false};
    }
    const stagingDir = await fileIo.getStagingDir();
    const expectedDigestLower = offer.digestSha256?.toLowerCase() ?? null;
    const sourceFingerprint = expectedDigestLower ? `${expectedDigestLower}:${offer.totalBytes}` : null;

    if (!policy.allowed) {
      const ts = now();
      const id = transfer?.transferId ?? makeTransferId('dl', offer.mediaKey, ts);
      if (
        transfer &&
        expectedDigestLower &&
        transfer.digestSha256 &&
        transfer.digestSha256.toLowerCase() !== expectedDigestLower
      ) {
        await fileIo.deleteStagingFile(transfer.tempUri || joinPath(stagingDir, `${id}.part`)).catch(() => undefined);
        await r.clearVerifiedRanges(id);
      }
      const saved = await r.upsertTransfer({
        transferId: id,
        peerDeviceId,
        mediaKey: offer.mediaKey,
        digestSha256: expectedDigestLower,
        direction: 'download',
        destinationUri: transfer?.destinationUri ?? null,
        tempUri: transfer?.tempUri ?? joinPath(stagingDir, `${id}.part`),
        totalBytes: offer.totalBytes,
        verifiedBytes:
          transfer && expectedDigestLower && transfer.digestSha256?.toLowerCase() === expectedDigestLower
            ? transfer.verifiedBytes
            : 0,
        state: 'paused',
        pauseReason: policy.pauseReason,
        attempts: transfer?.attempts ?? 0,
        initiationMode: mode,
        userIntent: transfer?.userIntent ?? 'active',
        sourceFingerprint,
        receiptJson: transfer?.receiptJson ?? null,
        updatedAtMs: ts,
      });
      emit(saved);
      return {transfer: saved, deduplicated: false};
    }

    if (!offer.digestSha256) {
      throw new Error('Remote file offer is missing its SHA-256 digest');
    }
    const expectedDigest = offer.digestSha256.toLowerCase();
    const registerVerifiedFile = async (finalized: {uri: string; displayFileName: string; size: number}) => {
      const doneTs = now();
      await repo.upsertAsset({
        mediaKey: offer.mediaKey,
        assetId: offer.assetId,
        title: offer.title,
        showName: offer.showName,
        episodeName: offer.episodeName,
        seasonTitle: offer.seasonTitle,
        mediaType: offer.mediaType,
        isSubtitle: offer.isSubtitle,
        suggestedFileName: finalized.displayFileName,
        digestSha256: expectedDigest,
        totalBytes: offer.totalBytes,
        variant: offer.variant,
        subtitleParentKey: offer.subtitleParentKey,
        completedAtMs: doneTs,
        updatedAtMs: doneTs,
      });
      await repo.upsertLocalFile({
        mediaKey: offer.mediaKey,
        localUri: finalized.uri,
        displayFileName: finalized.displayFileName,
        availability: 'available',
        suppressedAutoDownload: false,
        verifiedAtMs: doneTs,
        updatedAtMs: doneTs,
      });
      await registerCompletedDownload({
        mediaKey: offer.mediaKey,
        offer,
        localUri: finalized.uri,
        displayFileName: finalized.displayFileName,
        totalBytes: finalized.size,
        digestSha256: expectedDigest,
      });
      return doneTs;
    };

    if (offer.digestSha256) {
      const dup = await r.findLocalFileByDigest(expectedDigest);
      if (dup?.localFile?.localUri && dup.localFile.availability === 'available') {
        const stat = await fileIo.statFile(dup.localFile.localUri);
        const hash = stat.exists && stat.size === offer.totalBytes
          ? await fileIo.sha256File(dup.localFile.localUri).catch(() => null)
          : null;
        if (hash?.size === offer.totalBytes && hash.sha256.toLowerCase() === expectedDigest) {
          if (dup.asset.mediaKey !== offer.mediaKey) {
            await registerVerifiedFile({
              uri: dup.localFile.localUri,
              displayFileName: dup.localFile.displayFileName ?? offer.suggestedFileName ?? offer.title,
              size: hash.size,
            });
          }
          const ts = now();
          const id = transfer?.transferId ?? makeTransferId('dl', offer.mediaKey, ts);
          const done = await r.upsertTransfer({
            transferId: id,
            peerDeviceId,
            mediaKey: offer.mediaKey,
            digestSha256: offer.digestSha256,
            direction: 'download',
            destinationUri: dup.localFile.localUri,
            tempUri: null,
            totalBytes: offer.totalBytes,
            verifiedBytes: offer.totalBytes,
            state: 'completed',
            pauseReason: null,
            attempts: transfer?.attempts ?? 0,
            updatedAtMs: ts,
          });
          emit(done);
          return {
            transfer: done,
            deduplicated: true,
            localUri: dup.localFile.localUri,
            displayFileName: dup.localFile.displayFileName ?? offer.suggestedFileName ?? offer.title,
          };
        }
      }
    }

    const tsStart = now();
    const transferId = transfer?.transferId ?? makeTransferId('dl', offer.mediaKey, tsStart);
    const partPath = transfer?.tempUri || joinPath(stagingDir, `${transferId}.part`);
    const partStat = await fileIo.statFile(partPath);
    let canResume = Boolean(
      transfer &&
        transfer.digestSha256 === expectedDigest &&
        transfer.totalBytes === offer.totalBytes &&
        partStat.exists &&
        partStat.size <= offer.totalBytes,
    );

    let existingRanges = canResume ? await r.listVerifiedRanges(transferId) : [];
    if (canResume && existingRanges.length > 0) {
      const maxEnd = Math.max(...existingRanges.map(rng => rng.endByte));
      if (maxEnd > partStat.size) {
        canResume = false;
      } else {
        const last = existingRanges.reduce((a, b) => (b.endByte >= a.endByte ? b : a));
        const len = Math.max(0, last.endByte - last.startByte);
        if (last.chunkSha256 && len > 0) {
          try {
            const bytes = await fileIo.readChunk(partPath, last.startByte, len);
            if (!constantTimeEqual(bytesToHex(sha256(bytes)), last.chunkSha256.toLowerCase())) {
              canResume = false;
            }
          } catch {
            canResume = false;
          }
        }
      }
    }

    const initialVerified = canResume
      ? existingRanges.reduce((sum, rng) => sum + Math.max(0, rng.endByte - rng.startByte), 0)
      : 0;
    const remainingBytes = Math.max(0, offer.totalBytes - initialVerified);
    const avail = await fileIo.getAvailableStorageBytes();
    const spaceDecision = evaluateTransferPolicy(transferSettings, network, power, {
      isSubtitle: offer.isSubtitle,
      incomingBytes: remainingBytes,
      currentManagedBytes: managedBytes,
      availableDiskBytes: avail,
      isSafDestination: fileIo.isSafDestination(),
      mode,
      isBackground,
    });
    if (!spaceDecision.allowed) {
      const paused = await r.upsertTransfer({
        transferId,
        peerDeviceId,
        mediaKey: offer.mediaKey,
        digestSha256: expectedDigest,
        direction: 'download',
        destinationUri: null,
        tempUri: partPath,
        totalBytes: offer.totalBytes,
        verifiedBytes: canResume ? initialVerified : 0,
        state: 'paused',
        pauseReason: spaceDecision.pauseReason,
        attempts: (transfer?.attempts ?? 0) + 1,
        initiationMode: mode,
        userIntent: 'active',
        sourceFingerprint,
        receiptJson: null,
        updatedAtMs: tsStart,
      });
      emit(paused);
      return {transfer: paused, deduplicated: false};
    }

    if (!canResume) {
      await fileIo.deleteStagingFile(partPath).catch(() => undefined);
      await r.clearVerifiedRanges(transferId);
      existingRanges = [];
    }

    const chunkSize = Math.min(
      Math.max(1, defaultChunkSize),
      Math.max(1, recommendedChunkBytes || defaultChunkSize),
      Math.max(1, maxChunkBytes || defaultChunkSize),
    );
    const missing = computeMissingChunks(
      offer.totalBytes,
      existingRanges.map(x => ({startByte: x.startByte, endByte: x.endByte})),
      chunkSize,
    );

    transfer = await r.upsertTransfer({
      transferId,
      peerDeviceId,
      mediaKey: offer.mediaKey,
      digestSha256: expectedDigest,
      direction: 'download',
      destinationUri: null,
      tempUri: partPath,
      totalBytes: offer.totalBytes,
      verifiedBytes: initialVerified,
      state: 'transferring',
      pauseReason: null,
      attempts: (transfer?.attempts ?? 0) + 1,
      initiationMode: mode,
      userIntent: 'active',
      sourceFingerprint,
      receiptJson: null,
      updatedAtMs: tsStart,
    });
    emit(transfer);

    const controller = new AbortController();
    return trackActive(transferId, peerDeviceId, controller, async () => {
      for (const slice of missing) {
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const liveSettings = resolveFileTransferSettings(getSettings().fileTransfer);
        const [curNet, curPower, budget] = await Promise.all([
          getNetworkState(),
          getPowerState(),
          readMobileBudgetState(now()),
        ]);
        const curPolicy = evaluateTransferPolicy(liveSettings, curNet, curPower, {
          isSubtitle: offer.isSubtitle,
          incomingBytes: slice.length,
          currentManagedBytes: managedBytes,
          availableDiskBytes: null,
          isSafDestination: fileIo.isSafDestination(),
          mode,
          isBackground,
          route,
          budgetBytesLimit: budget.limitBytes,
          budgetBytesUsed: budget.usedBytes,
          budgetBytesReserved: budget.reservedBytes,
        });
        if (!curPolicy.allowed) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: curPolicy.pauseReason,
            updatedAtMs: now(),
          });
          emit(paused);
          return {transfer: paused, deduplicated: false};
        }
        if (
          curPolicy.usageInterfaceKind === 'cellular' &&
          !budgetTracker.reserve(transferId, slice.length, budget.usedBytes, budget.limitBytes)
        ) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: 'budget_exhausted',
            updatedAtMs: now(),
          });
          emit(paused);
          return {transfer: paused, deduplicated: false};
        }

        const useNativeStreaming = Boolean(session.hasNativeChunkStreaming?.());
        let attemptPolicy = curPolicy;
        let lastErr: unknown;
        let receivedChunk: Awaited<ReturnType<LanSyncSession['downloadChunk']>> | null = null;
        let nativeChunk: {offset: number; length: number; chunkSha256: string; wireBytesReceived: number} | null = null;
        for (let attempt = 0; attempt <= maxChunkRetries; attempt += 1) {
          if (attempt > 0) {
            await sleepMs(
              retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)] ?? 0,
              controller.signal,
            );
            if (await isAbortedOrCancelled(transferId, controller)) {
              return interruptedResult(transfer!);
            }
            const [rNet, rPower, rBudget] = await Promise.all([
              getNetworkState(),
              getPowerState(),
              readMobileBudgetState(now()),
            ]);
            const rPolicy = evaluateTransferPolicy(
              resolveFileTransferSettings(getSettings().fileTransfer),
              rNet,
              rPower,
              {
                isSubtitle: offer.isSubtitle,
                incomingBytes: slice.length,
                currentManagedBytes: managedBytes,
                availableDiskBytes: null,
                isSafDestination: fileIo.isSafDestination(),
                mode,
                isBackground,
                route,
                budgetBytesLimit: rBudget.limitBytes,
                budgetBytesUsed: rBudget.usedBytes,
                budgetBytesReserved: rBudget.reservedBytes,
              },
            );
            if (!rPolicy.allowed) {
              const paused = await r.upsertTransfer({
                ...transfer!,
                state: 'paused',
                pauseReason: rPolicy.pauseReason,
                updatedAtMs: now(),
              });
              emit(paused);
              return {transfer: paused, deduplicated: false};
            }
            if (rPolicy.usageInterfaceKind === 'cellular') {
              budgetTracker.release(transferId);
              if (!budgetTracker.reserve(transferId, slice.length, rBudget.usedBytes, rBudget.limitBytes)) {
                const paused = await r.upsertTransfer({
                  ...transfer!,
                  state: 'paused',
                  pauseReason: 'budget_exhausted',
                  updatedAtMs: now(),
                });
                emit(paused);
                return {transfer: paused, deduplicated: false};
              }
            } else {
              budgetTracker.release(transferId);
            }
            attemptPolicy = rPolicy;
          }
          try {
            if (useNativeStreaming) {
              nativeChunk = await session.downloadChunkNative({
                transferId,
                mediaKey: offer.mediaKey,
                expectedDigestSha256: expectedDigest,
                offset: slice.start,
                length: slice.length,
                stagingPath: partPath,
                signal: controller.signal,
              });
            } else {
              receivedChunk = await session.downloadChunk({
                mediaKey: offer.mediaKey,
                expectedDigestSha256: expectedDigest,
                offset: slice.start,
                length: slice.length,
                signal: controller.signal,
              });
            }
            break;
          } catch (err) {
            lastErr = err;
            if (await isAbortedOrCancelled(transferId, controller)) {
              return interruptedResult(transfer!);
            }
            if (err instanceof LanHttpError && (err.status === 401 || err.status === 403 || err.status === 409)) {
              if (err.status === 409) {
                await fileIo.deleteStagingFile(partPath).catch(() => undefined);
                await r.clearVerifiedRanges(transferId);
              }
              const failed = await r.upsertTransfer({
                ...transfer!,
                state: 'failed',
                pauseReason: err.code,
                updatedAtMs: now(),
              });
              emit(failed);
              throw err;
            }
            if (err instanceof LanHttpError && err.code === 'checksum_mismatch') {
              await r.addNetworkUsage({
                periodKey: formatUsagePeriodKey(now()),
                interfaceKind: curPolicy.usageInterfaceKind,
                category: offer.isSubtitle ? 'subtitle' : 'video',
                direction: 'receive',
                bytes: slice.length,
                updatedAtMs: now(),
              }).catch(() => undefined);
              if (attempt === maxChunkRetries) {
                const failed = await r.upsertTransfer({
                  ...transfer!,
                  state: 'failed',
                  pauseReason: 'checksum_mismatch',
                  updatedAtMs: now(),
                });
                emit(failed);
                throw err;
              }
              continue;
            }
            if (isDiskFullMessage(err instanceof Error ? err.message : String(err))) {
              const paused = await r.upsertTransfer({
                ...transfer!,
                state: 'paused',
                pauseReason: 'waiting_space',
                updatedAtMs: now(),
              });
              emit(paused);
              return {transfer: paused, deduplicated: false};
            }
            if (!isTransientNetworkError(err)) {
              const stopped = await r.upsertTransfer({
                ...transfer!,
                state: 'failed',
                pauseReason: 'connection_lost',
                updatedAtMs: now(),
              });
              emit(stopped);
              throw err;
            }
          }
        }
        if (!receivedChunk && !nativeChunk) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: 'connection_lost',
            updatedAtMs: now(),
          });
          emit(paused);
          throw lastErr instanceof Error ? lastErr : new Error('Chunk download failed');
        }
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        if (receivedChunk) {
          try {
            await fileIo.writeStagingChunk(partPath, receivedChunk.offset, receivedChunk.bytes);
          } catch (error) {
            if (await isAbortedOrCancelled(transferId, controller)) {
              return interruptedResult(transfer!);
            }
            const message = error instanceof Error ? error.message : String(error);
            const diskFull = isDiskFullMessage(message);
            const stopped = await r.upsertTransfer({
              ...transfer!,
              state: diskFull ? 'paused' : 'failed',
              pauseReason: diskFull ? 'waiting_space' : 'storage_write_failed',
              updatedAtMs: now(),
            });
            emit(stopped);
            return {transfer: stopped, deduplicated: false};
          }
        }
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const chunkOffset = nativeChunk ? nativeChunk.offset : receivedChunk!.offset;
        const chunkLength = nativeChunk ? nativeChunk.length : receivedChunk!.length;
        const chunkSha = nativeChunk ? nativeChunk.chunkSha256 : receivedChunk!.chunkSha256;
        const usageBytes = nativeChunk ? nativeChunk.wireBytesReceived : chunkLength;
        const verifiedBytes = await r.recordVerifiedRange({
          transferId,
          startByte: chunkOffset,
          endByte: chunkOffset + chunkLength,
          chunkSha256: chunkSha,
          verifiedAtMs: now(),
        });
        await r.addNetworkUsage({
          periodKey: formatUsagePeriodKey(now()),
          interfaceKind: attemptPolicy.usageInterfaceKind,
          category: offer.isSubtitle ? 'subtitle' : 'video',
          direction: 'receive',
          bytes: usageBytes,
          updatedAtMs: now(),
        }).catch(err => {
          if (attemptPolicy.usageInterfaceKind === 'cellular') throw err;
        });
        budgetTracker.release(transferId);
        transfer = {
          ...transfer!,
          verifiedBytes,
          state: 'transferring',
          updatedAtMs: now(),
        };
        emit(transfer);
      }

      if (await isAbortedOrCancelled(transferId, controller)) {
        return interruptedResult(transfer!);
      }
      transfer = await r.upsertTransfer({
        ...transfer!,
        state: 'verifying',
        updatedAtMs: now(),
      });
      emit(transfer);

      let stagedHash: Awaited<ReturnType<SyncFileIO['sha256File']>>;
      try {
        stagedHash = await fileIo.sha256File(partPath);
      } catch (err) {
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const paused = await r.upsertTransfer({
          ...transfer!,
          state: 'paused',
          pauseReason: 'storage_write_failed',
          updatedAtMs: now(),
        });
        emit(paused);
        throw err;
      }
      if (await isAbortedOrCancelled(transferId, controller)) {
        return interruptedResult(transfer!);
      }
      if (stagedHash.size !== offer.totalBytes || !constantTimeEqual(stagedHash.sha256.toLowerCase(), expectedDigest)) {
        await fileIo.deleteStagingFile(partPath).catch(() => undefined);
        await r.clearVerifiedRanges(transferId);
        const failed = await r.upsertTransfer({
          ...transfer!,
          verifiedBytes: 0,
          state: 'failed',
          pauseReason: 'checksum_mismatch',
          updatedAtMs: now(),
        });
        emit(failed);
        throw new Error('Final file SHA-256 verification failed');
      }

      const relDirs = [sanitizeDirSegment(offer.showName || offer.title, 'Vega')];
      if (offer.seasonTitle?.trim()) {
        relDirs.push(sanitizeDirSegment(offer.seasonTitle, 'Season'));
      }
      const fallbackExt = offer.isSubtitle ? 'srt' : 'mp4';
      const fileName = sanitizeSuggestedFileName(
        offer.suggestedFileName || `${offer.title}.${fallbackExt}`,
        fallbackExt,
      );
      if (await isAbortedOrCancelled(transferId, controller)) {
        return interruptedResult(transfer!);
      }
      // Persist recoverable finalizing intent before promoting the staged file.
      await r.upsertTransfer({
        ...transfer!,
        tempUri: partPath,
        verifiedBytes: offer.totalBytes,
        state: 'finalizing',
        pauseReason: null,
        receiptJson: JSON.stringify({
          phase: 'pre_finalize',
          offer,
          stagingPath: partPath,
          localUri: '',
          displayFileName: fileName,
          totalBytes: offer.totalBytes,
          digestSha256: expectedDigest,
        }),
        updatedAtMs: now(),
      });
      let finalized: Awaited<ReturnType<SyncFileIO['finalizeStagedFile']>>;
      try {
        finalized = await fileIo.finalizeStagedFile({
          stagingPath: partPath,
          relativeDirs: relDirs,
          fileName,
          mimeType: guessMimeType(fileName, offer.isSubtitle),
          expectedSha256: expectedDigest,
          expectedSize: offer.totalBytes,
        });
      } catch (err) {
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const msg = err instanceof Error ? err.message : String(err);
        const diskFull = isDiskFullMessage(msg);
        const stopped = await r.upsertTransfer({
          ...transfer!,
          state: diskFull ? 'paused' : 'failed',
          pauseReason: diskFull ? 'waiting_space' : 'storage_write_failed',
          updatedAtMs: now(),
        });
        emit(stopped);
        throw err;
      }

      const receiptJson = JSON.stringify({
        phase: 'post_finalize',
        offer,
        localUri: finalized.uri,
        displayFileName: finalized.displayFileName,
        totalBytes: finalized.size,
        digestSha256: expectedDigest,
      });
      await r.upsertTransfer({
        ...transfer!,
        destinationUri: finalized.uri,
        tempUri: null,
        verifiedBytes: finalized.size,
        state: 'finalizing',
        pauseReason: null,
        receiptJson,
        updatedAtMs: now(),
      });
      if (await isAbortedOrCancelled(transferId, controller)) {
        return interruptedResult(transfer!);
      }
      const doneTs = await registerVerifiedFile(finalized);
      const completed = await r.upsertTransfer({
        ...transfer!,
        destinationUri: finalized.uri,
        tempUri: null,
        verifiedBytes: finalized.size,
        state: 'completed',
        pauseReason: null,
        receiptJson,
        updatedAtMs: doneTs,
      });
      emit(completed);
      return {
        transfer: completed,
        deduplicated: false,
        localUri: finalized.uri,
        displayFileName: finalized.displayFileName,
      };
    });
  };

  const downloadFromPeer: LanTransferEngine['downloadFromPeer'] = async (
    peerDeviceId,
    mediaKey,
    downloadOptions,
  ) => {
    const mutexKey = `dl:${peerDeviceId}:${mediaKey}`;
    const existing = inFlightTransfers.get(mutexKey);
    if (existing) return existing;
    const promise = (async (): Promise<TransferRunResult> => {
      const mode = downloadOptions?.mode ?? 'manual';
      const isBackground = downloadOptions?.isBackground ?? false;
      const r = requireTransferRepo();
      const [network, power, managedBytes] = await Promise.all([
        getNetworkState(),
        getPowerState(),
        getManagedStorageBytes(),
      ]);
      const knownAsset = repo.getAssetWithLocalFile
        ? await repo.getAssetWithLocalFile(portable(mediaKey)).catch(() => null)
        : null;
      const ftSettings = resolveFileTransferSettings(getSettings().fileTransfer);
      const evalPolicyFor = (isSub: boolean) =>
        evaluateTransferPolicy(ftSettings, network, power, {
          isSubtitle: isSub,
          incomingBytes: 0,
          currentManagedBytes: managedBytes,
          availableDiskBytes: null,
          isSafDestination: fileIo.isSafDestination(),
          mode,
          isBackground,
        });
      let prePolicy = evalPolicyFor(Boolean(knownAsset?.asset.isSubtitle));
      if (!knownAsset && !prePolicy.allowed) {
        const subPolicy = evalPolicyFor(true);
        if (subPolicy.allowed) {
          prePolicy = subPolicy;
        }
      }
      if (!prePolicy.allowed) {
        const ts = now();
        const existingTransfer = await r.findActiveTransfer(peerDeviceId, mediaKey, 'download');
        const id = existingTransfer?.transferId ?? makeTransferId('dl', mediaKey, ts);
        const paused = await r.upsertTransfer({
          transferId: id,
          peerDeviceId,
          mediaKey,
          digestSha256: existingTransfer?.digestSha256 ?? null,
          direction: 'download',
          destinationUri: existingTransfer?.destinationUri ?? null,
          tempUri: existingTransfer?.tempUri ?? null,
          totalBytes: existingTransfer?.totalBytes ?? 0,
          verifiedBytes: existingTransfer?.verifiedBytes ?? 0,
          state: 'paused',
          pauseReason: prePolicy.pauseReason,
          attempts: existingTransfer?.attempts ?? 0,
          initiationMode: mode,
          userIntent: existingTransfer?.userIntent ?? 'active',
          updatedAtMs: ts,
        });
        emit(paused);
        return {transfer: paused, deduplicated: false, subtitlesTransferred: 0, failedSubtitles: []};
      }
      const {session, route = 'lan'} = await openSession(peerDeviceId, {categories: ['assets']});
      try {
        const prepared = await session.prepareDownload(portable(mediaKey));
        const mainResult = await downloadSingle(
          peerDeviceId,
          session,
          prepared.offer,
          prepared.recommendedChunkBytes,
          prepared.maxChunkBytes,
          mode,
          isBackground,
          route,
        );
        let subtitlesTransferred = 0;
        const failedSubtitles: FailedSubtitleInfo[] = (prepared.missingSubtitles ?? []).map(mk => ({
          mediaKey: mk,
          reason: 'missing_on_peer',
        }));
        const shouldIncludeSubs =
          downloadOptions?.includeSubtitles ??
          resolveFileTransferSettings(getSettings().fileTransfer).includeSubtitlesWithVideo;
        if (
          shouldIncludeSubs &&
          mainResult.transfer.state === 'completed' &&
          prepared.relatedSubtitles.length > 0
        ) {
          for (const sub of prepared.relatedSubtitles) {
            try {
              const subRes = await downloadSingle(
                peerDeviceId,
                session,
                sub,
                prepared.recommendedChunkBytes,
                prepared.maxChunkBytes,
                mode,
                isBackground,
                route,
              );
              if (subRes.transfer.state === 'completed') {
                subtitlesTransferred += 1;
              } else {
                failedSubtitles.push({
                  mediaKey: sub.mediaKey,
                  reason: subRes.transfer.pauseReason ?? subRes.transfer.state,
                });
              }
            } catch (err) {
              failedSubtitles.push({
                mediaKey: sub.mediaKey,
                reason: err instanceof Error ? err.message : String(err),
              });
            }
          }
        }
        return {...mainResult, subtitlesTransferred, failedSubtitles};
      } finally {
        await session.close?.().catch(() => undefined);
      }
    })().finally(() => {
      inFlightTransfers.delete(mutexKey);
    });
    inFlightTransfers.set(mutexKey, promise);
    return promise;
  };

  const uploadSingle = async (
    peerDeviceId: string,
    session: LanSyncSession,
    mediaKey: string,
    mode: 'manual' | 'automatic' = 'manual',
    isBackground = false,
    route: ConnectionRoute = 'lan',
  ): Promise<{transfer: TransferRecord; deduplicated: boolean}> => {
    const r = requireTransferRepo();
    const entry = await r.getAssetWithLocalFile(mediaKey);
    if (!entry || !entry.localFile?.localUri || entry.localFile.availability !== 'available') {
      throw new Error('Local file is not available for upload');
    }
    const {asset, localFile} = entry;
    const transferSettings = resolveFileTransferSettings(getSettings().fileTransfer);
    const [network, power] = await Promise.all([getNetworkState(), getPowerState()]);
    const policy = evaluateTransferPolicy(transferSettings, network, power, {
      isSubtitle: asset.isSubtitle,
      incomingBytes: 0,
      currentManagedBytes: 0,
      availableDiskBytes: null,
      isSafDestination: false,
      mode,
      isBackground,
      route,
    });

    let transfer = await r.findActiveTransfer(peerDeviceId, mediaKey, 'upload');
    if (
      mode === 'automatic' &&
      (transfer?.pauseReason === 'user_paused' ||
        transfer?.userIntent === 'user_paused' ||
        transfer?.userIntent === 'user_cancelled')
    ) {
      return {transfer, deduplicated: false};
    }
    if (!policy.allowed) {
      const ts = now();
      const id = transfer?.transferId ?? makeTransferId('up', mediaKey, ts);
      const saved = await r.upsertTransfer({
        transferId: id,
        peerDeviceId,
        mediaKey,
        digestSha256: asset.digestSha256,
        direction: 'upload',
        destinationUri: null,
        tempUri: null,
        totalBytes: asset.totalBytes,
        verifiedBytes: transfer?.verifiedBytes ?? 0,
        state: 'paused',
        pauseReason: policy.pauseReason,
        attempts: transfer?.attempts ?? 0,
        initiationMode: mode,
        userIntent: transfer?.userIntent ?? 'active',
        updatedAtMs: ts,
      });
      emit(saved);
      return {transfer: saved, deduplicated: false};
    }

    const stat = await fileIo.statFile(localFile.localUri);
    if (!stat.exists || stat.size <= 0) {
      throw new Error('Local file could not be read for upload');
    }
    const hashed = await fileIo.sha256File(localFile.localUri);
    if (hashed.size !== stat.size) throw new Error('Local file changed during upload preparation');
    const expectedDigest = hashed.sha256.toLowerCase();
    await r.updateAssetLocalDigest(mediaKey, expectedDigest, hashed.size, now());
    const suggestedFileName =
      asset.suggestedFileName ||
      localFile.displayFileName ||
      (asset.isSubtitle ? `${asset.title}.srt` : `${asset.title}.mp4`);

    const assetInput: AssetInput = {
      mediaKey: asset.mediaKey,
      assetId: asset.assetId,
      title: asset.title,
      showName: asset.showName,
      episodeName: asset.episodeName,
      seasonTitle: asset.seasonTitle,
      mediaType: asset.mediaType,
      isSubtitle: asset.isSubtitle,
      imdbId: asset.imdbId,
      poster: asset.poster,
      background: asset.background,
      synopsis: asset.synopsis,
      provider: asset.provider,
      infoUrl: asset.infoUrl,
      sourceLink: asset.sourceLink,
      suggestedFileName,
      digestSha256: expectedDigest,
      totalBytes: stat.size,
      variant: asset.variant,
      subtitleParentKey: asset.subtitleParentKey,
      skipJson: asset.skipJson,
      completedAtMs: asset.completedAtMs,
      updatedAtMs: asset.updatedAtMs,
    };

    const init = await session.initUpload({
      asset: wireRecord(assetInput),
      digestSha256: expectedDigest,
      totalBytes: stat.size,
      suggestedFileName: portable(suggestedFileName),
      transferId: transfer?.transferId,
    });
    const transferId = init.transferId;
    if (init.alreadyPresent) {
      const done = await r.upsertTransfer({
        transferId,
        peerDeviceId,
        mediaKey,
        digestSha256: expectedDigest,
        direction: 'upload',
        destinationUri: null,
        tempUri: null,
        totalBytes: stat.size,
        verifiedBytes: stat.size,
        state: 'completed',
        pauseReason: null,
        attempts: (transfer?.attempts ?? 0) + 1,
        updatedAtMs: now(),
      });
      emit(done);
      return {transfer: done, deduplicated: true};
    }

    const chunkSize = Math.min(Math.max(1, defaultChunkSize), Math.max(1, init.maxChunkBytes));
    const missing = computeMissingChunks(stat.size, init.verifiedRanges, chunkSize);
    transfer = await r.upsertTransfer({
      transferId,
      peerDeviceId,
      mediaKey,
      digestSha256: expectedDigest,
      direction: 'upload',
      destinationUri: null,
      tempUri: null,
      totalBytes: stat.size,
      verifiedBytes: init.verifiedBytes,
      state: 'transferring',
      pauseReason: null,
      attempts: (transfer?.attempts ?? 0) + 1,
      initiationMode: mode,
      userIntent: 'active',
      updatedAtMs: now(),
    });
    emit(transfer);

    const controller = new AbortController();
    return trackActive(transferId, peerDeviceId, controller, async () => {
      for (const slice of missing) {
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const liveSettings = resolveFileTransferSettings(getSettings().fileTransfer);
        const [curNet, curPower, budget] = await Promise.all([
          getNetworkState(),
          getPowerState(),
          readMobileBudgetState(now()),
        ]);
        const curPolicy = evaluateTransferPolicy(liveSettings, curNet, curPower, {
          isSubtitle: asset.isSubtitle,
          incomingBytes: slice.length,
          currentManagedBytes: 0,
          availableDiskBytes: null,
          isSafDestination: false,
          mode,
          isBackground,
          route,
          budgetBytesLimit: budget.limitBytes,
          budgetBytesUsed: budget.usedBytes,
          budgetBytesReserved: budget.reservedBytes,
        });
        if (!curPolicy.allowed) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: curPolicy.pauseReason,
            updatedAtMs: now(),
          });
          emit(paused);
          return {transfer: paused, deduplicated: false};
        }
        if (
          curPolicy.usageInterfaceKind === 'cellular' &&
          !budgetTracker.reserve(transferId, slice.length, budget.usedBytes, budget.limitBytes)
        ) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: 'budget_exhausted',
            updatedAtMs: now(),
          });
          emit(paused);
          return {transfer: paused, deduplicated: false};
        }

        const useNativeStreaming = Boolean(session.hasNativeChunkStreaming?.());
        let chunkBytes: Uint8Array | null = null;
        let chunkSha = '';
        if (!useNativeStreaming) {
          try {
            chunkBytes = await fileIo.readChunk(localFile.localUri, slice.start, slice.length);
          } catch (err) {
            const failed = await r.upsertTransfer({
              ...transfer!,
              state: 'failed',
              pauseReason: 'storage_write_failed',
              updatedAtMs: now(),
            });
            emit(failed);
            throw err;
          }
          chunkSha = bytesToHex(sha256(chunkBytes));
        }
        let attemptPolicy = curPolicy;
        let lastErr: unknown;
        let ack: Awaited<ReturnType<LanSyncSession['uploadChunk']>> | null = null;
        let sentBytes = slice.length;
        for (let attempt = 0; attempt <= maxChunkRetries; attempt += 1) {
          if (attempt > 0) {
            await sleepMs(
              retryDelaysMs[Math.min(attempt - 1, retryDelaysMs.length - 1)] ?? 0,
              controller.signal,
            );
            if (await isAbortedOrCancelled(transferId, controller)) {
              return interruptedResult(transfer!);
            }
            const [rNet, rPower, rBudget] = await Promise.all([
              getNetworkState(),
              getPowerState(),
              readMobileBudgetState(now()),
            ]);
            const rPolicy = evaluateTransferPolicy(
              resolveFileTransferSettings(getSettings().fileTransfer),
              rNet,
              rPower,
              {
                isSubtitle: asset.isSubtitle,
                incomingBytes: slice.length,
                currentManagedBytes: 0,
                availableDiskBytes: null,
                isSafDestination: false,
                mode,
                isBackground,
                route,
                budgetBytesLimit: rBudget.limitBytes,
                budgetBytesUsed: rBudget.usedBytes,
                budgetBytesReserved: rBudget.reservedBytes,
              },
            );
            if (!rPolicy.allowed) {
              const paused = await r.upsertTransfer({
                ...transfer!,
                state: 'paused',
                pauseReason: rPolicy.pauseReason,
                updatedAtMs: now(),
              });
              emit(paused);
              return {transfer: paused, deduplicated: false};
            }
            if (rPolicy.usageInterfaceKind === 'cellular') {
              budgetTracker.release(transferId);
              if (!budgetTracker.reserve(transferId, slice.length, rBudget.usedBytes, rBudget.limitBytes)) {
                const paused = await r.upsertTransfer({
                  ...transfer!,
                  state: 'paused',
                  pauseReason: 'budget_exhausted',
                  updatedAtMs: now(),
                });
                emit(paused);
                return {transfer: paused, deduplicated: false};
              }
            } else {
              budgetTracker.release(transferId);
            }
            attemptPolicy = rPolicy;
          }
          try {
            if (useNativeStreaming) {
              const nativeRes = await session.uploadChunkNative({
                transferId,
                sourceUriOrPath: localFile.localUri,
                offset: slice.start,
                length: slice.length,
                signal: controller.signal,
              });
              ack = nativeRes.ack;
              chunkSha = nativeRes.chunkSha256;
              sentBytes = nativeRes.wireBytesSent || slice.length;
            } else {
              ack = await session.uploadChunk({
                transferId,
                offset: slice.start,
                chunkBytes: chunkBytes!,
                chunkSha256: chunkSha,
                signal: controller.signal,
              });
            }
            break;
          } catch (err) {
            lastErr = err;
            if (await isAbortedOrCancelled(transferId, controller)) {
              return interruptedResult(transfer!);
            }
            if (err instanceof LanHttpError && (err.status === 401 || err.status === 403)) {
              const failed = await r.upsertTransfer({
                ...transfer!,
                state: 'failed',
                pauseReason: err.code,
                updatedAtMs: now(),
              });
              emit(failed);
              throw err;
            }
            if (err instanceof LanHttpError && err.status === 507) {
              const paused = await r.upsertTransfer({
                ...transfer!,
                state: 'paused',
                pauseReason: 'waiting_space',
                updatedAtMs: now(),
              });
              emit(paused);
              return {transfer: paused, deduplicated: false};
            }
            if (!isTransientNetworkError(err)) {
              const failed = await r.upsertTransfer({
                ...transfer!,
                state: 'failed',
                pauseReason: 'connection_lost',
                updatedAtMs: now(),
              });
              emit(failed);
              throw err;
            }
          }
        }
        if (!ack) {
          const paused = await r.upsertTransfer({
            ...transfer!,
            state: 'paused',
            pauseReason: 'connection_lost',
            updatedAtMs: now(),
          });
          emit(paused);
          throw lastErr instanceof Error ? lastErr : new Error('Chunk upload failed');
        }
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        await r.recordVerifiedRange({
          transferId,
          startByte: slice.start,
          endByte: slice.start + slice.length,
          chunkSha256: chunkSha,
          verifiedAtMs: now(),
        });
        await r.addNetworkUsage({
          periodKey: formatUsagePeriodKey(now()),
          interfaceKind: attemptPolicy.usageInterfaceKind,
          category: asset.isSubtitle ? 'subtitle' : 'video',
          direction: 'send',
          bytes: sentBytes,
          updatedAtMs: now(),
        }).catch(err => {
          if (attemptPolicy.usageInterfaceKind === 'cellular') throw err;
        });
        budgetTracker.release(transferId);
        transfer = {
          ...transfer!,
          verifiedBytes: ack.verifiedBytes,
          state: 'transferring',
          updatedAtMs: now(),
        };
        emit(transfer);
      }

      if (await isAbortedOrCancelled(transferId, controller)) {
        return interruptedResult(transfer!);
      }
      transfer = await r.upsertTransfer({
        ...transfer!,
        state: 'finalizing',
        updatedAtMs: now(),
      });
      emit(transfer);
      let finalized: Awaited<ReturnType<LanSyncSession['finalizeUpload']>>;
      try {
        finalized = await session.finalizeUpload(transferId);
      } catch (err) {
        if (await isAbortedOrCancelled(transferId, controller)) {
          return interruptedResult(transfer!);
        }
        const msg = err instanceof Error ? err.message : String(err);
        const diskFull = isDiskFullMessage(msg) || (err instanceof LanHttpError && err.status === 507);
        const stopped = await r.upsertTransfer({
          ...transfer!,
          state: diskFull ? 'paused' : 'failed',
          pauseReason: diskFull ? 'waiting_space' : err instanceof LanHttpError ? err.code : 'connection_lost',
          updatedAtMs: now(),
        });
        emit(stopped);
        throw err;
      }
      const completed = await r.upsertTransfer({
        ...transfer!,
        verifiedBytes: finalized.totalBytes,
        state: 'completed',
        pauseReason: null,
        updatedAtMs: now(),
      });
      emit(completed);
      return {transfer: completed, deduplicated: false};
    });
  };

  const uploadToPeer: LanTransferEngine['uploadToPeer'] = async (
    peerDeviceId,
    mediaKey,
    uploadOptions,
  ) => {
    const mutexKey = `up:${peerDeviceId}:${mediaKey}`;
    const existing = inFlightTransfers.get(mutexKey);
    if (existing) return existing;
    const promise = (async (): Promise<TransferRunResult> => {
      const mode = uploadOptions?.mode ?? 'manual';
      const isBackground = uploadOptions?.isBackground ?? false;
      const r = requireTransferRepo();
      const [network, power] = await Promise.all([getNetworkState(), getPowerState()]);
      const prePolicy = evaluateTransferPolicy(
        resolveFileTransferSettings(getSettings().fileTransfer),
        network,
        power,
        {
          isSubtitle: false,
          incomingBytes: 0,
          currentManagedBytes: 0,
          availableDiskBytes: null,
          isSafDestination: false,
          mode,
          isBackground,
        },
      );
      if (!prePolicy.allowed) {
        const ts = now();
        const existingTransfer = await r.findActiveTransfer(peerDeviceId, mediaKey, 'upload');
        const id = existingTransfer?.transferId ?? makeTransferId('up', mediaKey, ts);
        const paused = await r.upsertTransfer({
          transferId: id,
          peerDeviceId,
          mediaKey,
          digestSha256: existingTransfer?.digestSha256 ?? null,
          direction: 'upload',
          destinationUri: null,
          tempUri: null,
          totalBytes: existingTransfer?.totalBytes ?? 0,
          verifiedBytes: existingTransfer?.verifiedBytes ?? 0,
          state: 'paused',
          pauseReason: prePolicy.pauseReason,
          attempts: existingTransfer?.attempts ?? 0,
          initiationMode: mode,
          userIntent: existingTransfer?.userIntent ?? 'active',
          updatedAtMs: ts,
        });
        emit(paused);
        return {transfer: paused, deduplicated: false, subtitlesTransferred: 0, failedSubtitles: []};
      }
      const {session, route = 'lan'} = await openSession(peerDeviceId, {categories: ['assets']});
      try {
        const main = await uploadSingle(peerDeviceId, session, mediaKey, mode, isBackground, route);
        let subtitlesTransferred = 0;
        const failedSubtitles: FailedSubtitleInfo[] = [];
        const shouldIncludeSubs =
          uploadOptions?.includeSubtitles ??
          resolveFileTransferSettings(getSettings().fileTransfer).includeSubtitlesWithVideo;
        if (shouldIncludeSubs && main.transfer.state === 'completed') {
          const subs = await r.listSubtitlesForAsset(mediaKey);
          for (const sub of subs) {
            if (sub.localFile?.availability === 'available' && sub.localFile.localUri) {
              try {
                const subRes = await uploadSingle(
                  peerDeviceId,
                  session,
                  sub.asset.mediaKey,
                  mode,
                  isBackground,
                  route,
                );
                if (subRes.transfer.state === 'completed') {
                  subtitlesTransferred += 1;
                } else {
                  failedSubtitles.push({
                    mediaKey: sub.asset.mediaKey,
                    reason: subRes.transfer.pauseReason ?? subRes.transfer.state,
                  });
                }
              } catch (err) {
                failedSubtitles.push({
                  mediaKey: sub.asset.mediaKey,
                  reason: err instanceof Error ? err.message : String(err),
                });
              }
            }
          }
        }
        return {...main, subtitlesTransferred, failedSubtitles};
      } finally {
        await session.close?.().catch(() => undefined);
      }
    })().finally(() => {
      inFlightTransfers.delete(mutexKey);
    });
    inFlightTransfers.set(mutexKey, promise);
    return promise;
  };

  const pauseTransfer: LanTransferEngine['pauseTransfer'] = async (
    transferId,
    reason = 'user_paused',
  ) => {
    const r = requireTransferRepo();
    const controller = activeControllers.get(transferId);
    if (controller) {
      controller.abort();
      activeControllers.delete(transferId);
    }
    const existing = await r.getTransfer(transferId);
    if (existing && existing.state !== 'completed' && existing.state !== 'cancelled') {
      const paused = await r.upsertTransfer({
        ...existing,
        state: 'paused',
        pauseReason: reason,
        userIntent: reason === 'user_paused' ? 'user_paused' : existing.userIntent,
        updatedAtMs: now(),
      });
      emit(paused);
    }
  };

  const pauseAllActive: LanTransferEngine['pauseAllActive'] = async reason => {
    const ids = [...activeControllers.keys()];
    for (const id of ids) {
      await pauseTransfer(id, reason);
    }
    return ids.length;
  };

  const cancelAllForPeer = async (peerDeviceId: string): Promise<number> => {
    const matching = [...transferPeers.entries()]
      .filter(([, pid]) => pid === peerDeviceId)
      .map(([tid]) => tid);
    for (const tid of matching) {
      activeControllers.get(tid)?.abort();
    }
    for (const tid of matching) {
      const p = activePromises.get(tid);
      if (p) await p.catch(() => undefined);
    }
    const r = requireTransferRepo();
    if (repo.listTransfers) {
      const persisted = await repo.listTransfers(peerDeviceId);
      for (const rec of persisted) {
        if (rec.state === 'completed' || rec.state === 'cancelled') continue;
        if (rec.tempUri) {
          await fileIo.deleteStagingFile(rec.tempUri).catch(() => undefined);
        }
        await r.upsertTransfer({
          ...rec,
          state: 'cancelled',
          pauseReason: 'unpaired',
          userIntent: 'user_cancelled',
          updatedAtMs: now(),
        });
      }
    }
    return matching.length;
  };

  const reconcileFinalizingTransfers = async (): Promise<number> => {
    const r = requireTransferRepo();
    if (!repo.listTransfers) return 0;
    const all = await repo.listTransfers(undefined, ['finalizing']);
    let recovered = 0;
    for (const rec of all) {
      if (!rec.receiptJson || rec.direction !== 'download') continue;
      try {
        const receipt = JSON.parse(rec.receiptJson) as {
          phase?: 'pre_finalize' | 'post_finalize';
          offer: RemoteFileOffer;
          stagingPath?: string;
          localUri: string;
          displayFileName: string;
          totalBytes: number;
          digestSha256: string;
        };
        const expectedDigest = (receipt.digestSha256 || rec.digestSha256 || '').trim().toLowerCase();
        const expectedBytes = receipt.totalBytes;
        if (
          !expectedDigest ||
          !/^[0-9a-f]{64}$/.test(expectedDigest) ||
          !Number.isSafeInteger(expectedBytes) ||
          expectedBytes <= 0
        ) {
          await r.upsertTransfer({
            ...rec,
            state: 'failed',
            pauseReason: 'checksum_mismatch',
            updatedAtMs: now(),
          });
          continue;
        }
        if (!receipt.localUri) {
          // Pre-finalize crash: leave paused so next run can re-verify staging and finalize.
          await r.upsertTransfer({
            ...rec,
            state: 'paused',
            pauseReason: 'app_restarted',
            updatedAtMs: now(),
          });
          continue;
        }
        const st = await fileIo.statFile(receipt.localUri);
        if (!st.exists || st.size !== expectedBytes) {
          await r.upsertTransfer({
            ...rec,
            state: 'failed',
            pauseReason: 'checksum_mismatch',
            verifiedBytes: 0,
            updatedAtMs: now(),
          });
          continue;
        }
        const verified = await fileIo.sha256File(receipt.localUri);
        if (
          verified.size !== expectedBytes ||
          !constantTimeEqual(verified.sha256.toLowerCase(), expectedDigest)
        ) {
          await r.upsertTransfer({
            ...rec,
            state: 'failed',
            pauseReason: 'checksum_mismatch',
            verifiedBytes: 0,
            updatedAtMs: now(),
          });
          continue;
        }
        const doneTs = now();
        await repo.upsertAsset({
          mediaKey: rec.mediaKey,
          assetId: receipt.offer.assetId || rec.mediaKey,
          title: receipt.offer.title,
          showName: receipt.offer.showName,
          episodeName: receipt.offer.episodeName,
          seasonTitle: receipt.offer.seasonTitle,
          mediaType: receipt.offer.mediaType || 'movie',
          isSubtitle: Boolean(receipt.offer.isSubtitle),
          suggestedFileName: receipt.displayFileName,
          digestSha256: expectedDigest,
          totalBytes: expectedBytes,
          variant: receipt.offer.variant,
          subtitleParentKey: receipt.offer.subtitleParentKey,
          completedAtMs: doneTs,
          updatedAtMs: doneTs,
        });
        await repo.upsertLocalFile({
          mediaKey: rec.mediaKey,
          localUri: receipt.localUri,
          displayFileName: receipt.displayFileName,
          availability: 'available',
          suppressedAutoDownload: false,
          verifiedAtMs: doneTs,
          updatedAtMs: doneTs,
        });
        await registerCompletedDownload({
          mediaKey: rec.mediaKey,
          offer: receipt.offer,
          localUri: receipt.localUri,
          displayFileName: receipt.displayFileName,
          totalBytes: expectedBytes,
          digestSha256: expectedDigest,
        });
        await r.upsertTransfer({
          ...rec,
          destinationUri: receipt.localUri,
          tempUri: null,
          verifiedBytes: expectedBytes,
          state: 'completed',
          pauseReason: null,
          updatedAtMs: doneTs,
        });
        recovered += 1;
      } catch {
        // Leave for manual inspection or next retry.
      }
    }
    return recovered;
  };

  const runAutomaticTransferCycle: LanTransferEngine['runAutomaticTransferCycle'] = async (
    peerDeviceId,
    cycleOptions,
  ) => {
    const settings = resolveFileTransferSettings(getSettings().fileTransfer);
    const report: AutomaticTransferCycleReport = {
      downloaded: 0,
      uploaded: 0,
      skippedSuppressed: 0,
      skippedScope: 0,
      pausedReason: null,
      errors: [],
    };
    if (settings.selectionMode !== 'automatic') {
      report.pausedReason = 'manual_only';
      return report;
    }
    const isBackground = cycleOptions?.isBackground ?? false;
    const existingTransfers = repo.listTransfers ? await repo.listTransfers(peerDeviceId) : [];

    // Fetch peer inventory for BOTH directions so upload-only mode skips peer-present files too.
    const remoteFiles = await listRemoteFiles(peerDeviceId);
    const remoteKeys = new Set(remoteFiles.map(offer => offer.mediaKey));
    const remoteDigests = new Set(
      remoteFiles.map(o => o.digestSha256?.toLowerCase()).filter((d): d is string => Boolean(d)),
    );

    if (settings.autoDirection === 'to_phone' || settings.autoDirection === 'both') {
      const filtered = filterAutoTransferCandidates(remoteFiles, settings, existingTransfers);
      report.skippedSuppressed += filtered.skippedSuppressed;
      report.skippedScope += filtered.skippedScope;
      for (const offer of filtered.eligible) {
        try {
          const res = await downloadFromPeer(peerDeviceId, offer.mediaKey, {
            mode: 'automatic',
            isBackground,
          });
          if (res.transfer.pauseReason === 'user_paused' || res.transfer.userIntent === 'user_paused') continue;
          if (res.transfer.state === 'completed' && !res.deduplicated) {
            report.downloaded += 1;
          } else if (res.transfer.state === 'paused' && res.transfer.pauseReason) {
            report.pausedReason = res.transfer.pauseReason;
            break;
          }
        } catch (err) {
          report.errors.push(portable(err instanceof Error ? err.message : String(err)));
        }
      }
    }

    if (
      !report.pausedReason &&
      (settings.autoDirection === 'to_desktop' || settings.autoDirection === 'both') &&
      repo.listAvailableLocalAssets
    ) {
      const localAssets = await repo.listAvailableLocalAssets();
      const missingOnPeer = localAssets.filter(item => {
        if (remoteKeys.has(item.asset.mediaKey)) return false;
        const localDigest = item.asset.digestSha256?.toLowerCase();
        if (localDigest && remoteDigests.has(localDigest)) return false;
        return true;
      });
      const filtered = filterAutoTransferCandidates(
        missingOnPeer.map(item => ({
          ...item.asset,
          localStatus: 'available' as const,
          suppressedAutoDownload: Boolean(item.localFile?.suppressedAutoDownload),
        })),
        settings,
        existingTransfers,
      );
      report.skippedSuppressed += filtered.skippedSuppressed;
      report.skippedScope += filtered.skippedScope;
      for (const asset of filtered.eligible) {
        try {
          const res = await uploadToPeer(peerDeviceId, asset.mediaKey, {
            mode: 'automatic',
            isBackground,
          });
          if (res.transfer.pauseReason === 'user_paused' || res.transfer.userIntent === 'user_paused') continue;
          if (res.transfer.state === 'completed' && !res.deduplicated) {
            report.uploaded += 1;
          } else if (res.transfer.state === 'paused' && res.transfer.pauseReason) {
            report.pausedReason = res.transfer.pauseReason;
            break;
          }
        } catch (err) {
          report.errors.push(portable(err instanceof Error ? err.message : String(err)));
        }
      }
    }

    return report;
  };

  const resumeTransfer: LanTransferEngine['resumeTransfer'] = async (transferId, resumeOptions) => {
    const r = requireTransferRepo();
    const existing = await r.getTransfer(transferId);
    if (!existing) {
      throw new Error('Transfer not found');
    }
    const mode = resumeOptions?.mode ?? (existing.initiationMode === 'automatic' ? 'automatic' : 'manual');
    const opts = {...resumeOptions, mode};
    if (existing.direction === 'download') {
      return downloadFromPeer(existing.peerDeviceId, existing.mediaKey, opts);
    }
    return uploadToPeer(existing.peerDeviceId, existing.mediaKey, opts);
  };

  const cancelTransfer: LanTransferEngine['cancelTransfer'] = async transferId => {
    const r = requireTransferRepo();
    const controller = activeControllers.get(transferId);
    if (controller) {
      controller.abort();
      activeControllers.delete(transferId);
    }
    const isRunning = activePromises.has(transferId);
    const existing = await r.getTransfer(transferId);
    if (!existing || existing.state === 'completed') return;
    if (existing.initiationMode === 'automatic' && existing.direction === 'download' && repo.upsertLocalFile) {
      const existingLocal = await repo.getLocalFile?.(existing.mediaKey);
      if (!existingLocal || existingLocal.availability !== 'available') {
        await repo.upsertLocalFile({
          mediaKey: existing.mediaKey,
          localUri: existingLocal?.localUri ?? '',
          displayFileName: existingLocal?.displayFileName ?? null,
          availability: 'missing',
          suppressedAutoDownload: true,
          updatedAtMs: now(),
        }).catch(() => undefined);
      }
    }
    const cancelled = await r.upsertTransfer({
      ...existing,
      tempUri: null,
      verifiedBytes: 0,
      state: 'cancelled',
      pauseReason: 'user_cancelled',
      userIntent: 'user_cancelled',
      updatedAtMs: now(),
    });
    emit(cancelled);
    const cleanup = async () => {
      if (existing.direction === 'upload') {
        try {
          const {session} = await openSession(existing.peerDeviceId, {categories: ['assets']});
          try {
            await session.cancelUpload(transferId);
          } finally {
            await session.close?.().catch(() => undefined);
          }
        } catch {
          // Local cleanup proceeds even when peer is offline.
        }
      }
      if (existing.tempUri) {
        await fileIo.deleteStagingFile(existing.tempUri).catch(() => undefined);
      }
    };
    if (isRunning) {
      postExitCleanups.set(transferId, cleanup);
    } else {
      await cleanup();
    }
  };

  return {
    listRemoteFiles,
    listEligibleAutoDownloads,
    downloadFromPeer,
    uploadToPeer,
    pauseTransfer,
    pauseAllActive,
    resumeTransfer,
    cancelTransfer,
    cancelAllForPeer,
    reconcileFinalizingTransfers,
    runAutomaticTransferCycle,
  };
}
