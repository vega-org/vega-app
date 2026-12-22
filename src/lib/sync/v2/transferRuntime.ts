import {
  createMobileSyncFileIO,
  readMobileDevicePowerState,
  readMobileNetworkTransportState,
} from './fileIo';
import {bytesToHex, sha256, utf8ToBytes} from './lanCrypto';
import {openMobileSyncSessionWithFallback} from './lanRuntime';
import {readLanSyncSettings} from './lanSettings';
import {getMobileSyncRepository} from './sqliteRepository';
import {
  createLanTransferEngine,
  type CompletedDownloadRegistration,
  type LanTransferEngine,
  type TransferProgressEvent,
} from './transferEngine';

export interface LiveTransferProgress extends TransferProgressEvent {
  bytesPerSecond: number;
  updatedAtMs: number;
}

const liveProgress = new Map<string, LiveTransferProgress>();
const progressListeners = new Set<(snapshot: Map<string, LiveTransferProgress>) => void>();

export function subscribeMobileTransferProgress(
  listener: (snapshot: Map<string, LiveTransferProgress>) => void,
): () => void {
  progressListeners.add(listener);
  listener(new Map(liveProgress));
  return () => {
    progressListeners.delete(listener);
  };
}

export function getMobileLiveTransferProgress(): Map<string, LiveTransferProgress> {
  return new Map(liveProgress);
}

function recordLiveProgress(event: TransferProgressEvent): void {
  const nowMs = Date.now();
  const prev = liveProgress.get(event.transferId);
  let bytesPerSecond = prev?.bytesPerSecond ?? 0;
  if (prev && event.verifiedBytes > prev.verifiedBytes && nowMs > prev.updatedAtMs) {
    const dt = (nowMs - prev.updatedAtMs) / 1000;
    const instant = (event.verifiedBytes - prev.verifiedBytes) / Math.max(dt, 0.1);
    bytesPerSecond = prev.bytesPerSecond > 0 ? prev.bytesPerSecond * 0.6 + instant * 0.4 : instant;
  }
  if (event.state === 'completed' || event.state === 'cancelled' || event.state === 'paused' || event.state === 'failed') {
    bytesPerSecond = 0;
  }
  liveProgress.set(event.transferId, {
    ...event,
    bytesPerSecond: Math.max(0, Math.round(bytesPerSecond)),
    updatedAtMs: nowMs,
  });
  const snap = new Map(liveProgress);
  for (const listener of progressListeners) {
    try {
      listener(snap);
    } catch {
      // Ignore UI subscriber errors.
    }
  }
}

let sharedTransferEngine: LanTransferEngine | null = null;

async function registerMobileCompletedDownload(item: CompletedDownloadRegistration): Promise<void> {
  const syncService = require('../syncService') as typeof import('../syncService');
  const {settingsStorage} = require('../../storage/SettingsStorage') as typeof import('../../storage/SettingsStorage');
  const {useDownloadsStore} = require('../../zustand/downloadsStore') as typeof import('../../zustand/downloadsStore');
  const location = settingsStorage.getDownloadLocationConfig();
  const ts = Date.now();
  const repo = getMobileSyncRepository();
  const existingAsset = repo.getAssetWithLocalFile
    ? await repo.getAssetWithLocalFile(item.mediaKey).catch(() => null)
    : null;
  const localHash = bytesToHex(sha256(utf8ToBytes(`${item.mediaKey}:${item.localUri}`))).slice(0, 16);
  const id = `sync-v2-${localHash}`;
  await syncService.runWithoutSyncV2Echo(async () => {
    const store = useDownloadsStore.getState();
    const isSubtitle = Boolean(item.offer.isSubtitle);
    const mediaType = item.offer.mediaType === 'series' ? 'series' : 'movie';
    store.enqueueDownload({
      id,
      title: item.offer.title || item.displayFileName,
      showName: item.offer.showName ?? undefined,
      episodeName: item.offer.episodeName ?? undefined,
      seasonTitle: item.offer.seasonTitle ?? undefined,
      type: mediaType,
      isSubtitle,
      imdbId: existingAsset?.asset.imdbId ?? undefined,
      syncMediaKey: item.mediaKey,
      syncVariant: item.offer.variant ?? undefined,
      syncSubtitleParentKey: item.offer.subtitleParentKey ?? undefined,
      provider: existingAsset?.asset.provider ?? undefined,
      infoUrl: existingAsset?.asset.infoUrl ?? undefined,
      sourceLink: existingAsset?.asset.sourceLink ?? undefined,
      url: '',
      filePath: item.localUri,
      finalDocumentUri: item.localUri,
      displayFileName: item.displayFileName,
      downloadLocation: location ?? undefined,
      sourceType: 'http',
      isTorrent: false,
      totalBytes: item.totalBytes,
      downloadedBytes: item.totalBytes,
      speed: 0,
      status: 'completed',
      canPause: false,
      canResume: false,
      createdAt: ts,
      updatedAt: ts,
      completedAt: ts,
    });
  });
}

export function getMobileTransferEngine(): LanTransferEngine {
  if (!sharedTransferEngine) {
    sharedTransferEngine = createLanTransferEngine({
      repo: getMobileSyncRepository(),
      openSession: (peerDeviceId, options) =>
        openMobileSyncSessionWithFallback(peerDeviceId, {...options, forFileTransfer: true}),
      fileIo: createMobileSyncFileIO(),
      getSettings: readLanSyncSettings,
      getNetworkState: readMobileNetworkTransportState,
      getPowerState: readMobileDevicePowerState,
      onProgress: recordLiveProgress,
      getManagedStorageBytes: async () => {
        try {
          const items = await getMobileSyncRepository().listAvailableLocalAssets();
          return items.reduce((sum, entry) => sum + Math.max(0, entry.asset.totalBytes || 0), 0);
        } catch {
          return 0;
        }
      },
      registerCompletedDownload: registerMobileCompletedDownload,
    });
  }
  return sharedTransferEngine;
}
