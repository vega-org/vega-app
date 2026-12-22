import * as Crypto from 'expo-crypto';
import {NativeModules} from 'react-native';
import {settingsStorage, watchProgressStorage} from '../storage';
import {
  WatchListKeys,
  watchListStorage,
  type LibraryCollection,
  type WatchListItem,
} from '../storage/WatchListStorage';
import {mainStorage} from '../storage/StorageService';
import useDownloadsStore, {type DownloadItem} from '../zustand/downloadsStore';
import {
  createDownloadDirectoryName,
  createDownloadSeasonDirectoryName,
  isSubtitleDownloadItem,
} from '../downloadId';
import {latestHistoryTitles, sameHistoryItem} from '../player/historyTitles';
import {episodeId, sameTitleLink} from '../utils/providerLinks';
import useContinueWatchingStore, {
  type ContinueWatchingItem,
} from '../zustand/continueWatchingStore';
import useWatchListStore from '../zustand/watchListStore';
import {projectHistoryBaseline, replaceHistoryBaseline} from './historyBaseline';
import {
  buildMobileV1ImportPlan,
  clearAllPeerEndpointHints,
  createMobileCredentialStore,
  createMobileSyncBridge,
  DEFAULT_MIGRATION_ID,
  getMobileSyncRepository,
  isCapacityEviction,
  MOBILE_CONTINUE_WATCHING_CAPACITY,
  readLanSyncSettings,
  runV1Migration,
  type LibraryCounts,
  type MigrationStateRecord,
  type MobileSyncBridge,
  type StoreMeta,
  type SyncLibraryRepository,
  type V1MigrationReport,
} from './v2';
import {portable} from './v2/wirePrivacy';
import {
  getSafEntryName,
  isSafDownloadLocation,
  type DownloadLocationConfig,
} from '../downloadLocation';
import {
  getTombstoneKey,
  getDownloadMediaKey,
  MAX_SYNC_HISTORY_ITEMS,
  mergeSyncManifests,
  VEGA_SYNC_SCHEMA_VERSION,
  type SyncTombstone,
  type SyncedDownload,
  type SyncedHistory,
  type SyncedLibraryCollection,
  type SyncedWatchListItem,
  type VegaSyncManifest,
} from './manifest';
import {
  isSupportedSyncLocation,
  readMobileSyncManifests,
  resolveMobileSyncFileWithLegacyFallback,
  writeMobileSyncManifest,
  type MobileSyncLocation,
} from './mobileManifestStorage';

const canSyncToLocation = (
  location: DownloadLocationConfig | null | undefined,
): location is MobileSyncLocation =>
  typeof isSupportedSyncLocation === 'function'
    ? isSupportedSyncLocation(location)
    : Boolean(location && isSafDownloadLocation(location));

const DEVICE_ID_KEY = 'vega-sync-device-id';
const REVISION_KEY = 'vega-sync-revision';
const TOMBSTONES_KEY = 'vega-sync-tombstones';
const HISTORY_KEY = 'vega-sync-history';
const PROGRESS_CLEARED_KEY = 'vega-sync-progress-cleared-at';
const PRECUTOVER_BACKUP_KEY = 'vega-sync-v1-precutover-backup';
const PUBLISH_DELAY_MS = 1000;
const FOCUS_SYNC_COOLDOWN_MS = 60 * 1000;

const getProgressClearedAt = () =>
  mainStorage.getNumber(PROGRESS_CLEARED_KEY) || 0;

export const isLegacySharedFolderActive = (): boolean => {
  try {
    return readLanSyncSettings().syncWriterMode !== 'builtin_lan';
  } catch {
    return true;
  }
};

const isSyncActive = () =>
  (typeof settingsStorage?.isSyncEnabled === 'function'
    ? settingsStorage.isSyncEnabled()
    : true) && isLegacySharedFolderActive();

let initialized = false;
let applyingRemoteState = false;
let publishTimer: ReturnType<typeof setTimeout> | undefined;
let syncRequest: Promise<void> | undefined;
let lastSharedFolderSyncAt = 0;
let previousDownloads: Record<string, DownloadItem> = {};
let previousHistory: ContinueWatchingItem[] = [];
let previousWatchList: WatchListItem[] = [];
let previousCollections: LibraryCollection[] = [];
let previousFeedCatalogs: unknown[] = [];
let previousFeedSettings = {showHero: false, showSearch: false};
let previousProviderSources: unknown[] = [];
let previousInstalledProviders: unknown[] = [];
let feedProvidersSubscribed = false;
let injectedSyncV2Repo: SyncLibraryRepository | null = null;
let mobileSyncBridge: MobileSyncBridge | null = null;
let v2InitPromise: Promise<void> | undefined;
let lastV2ValidationError: string | null = null;

export const getSyncV2InitError = (): string | null => lastV2ValidationError;

const snapshotLocalStoreHeads = (): void => {
  previousDownloads = useDownloadsStore.getState().downloads;
  previousHistory = useContinueWatchingStore.getState().items;
  previousWatchList = watchListStorage.getWatchList();
  previousCollections = watchListStorage.getCollections();
  if (feedProvidersSubscribed && !isJestEnv()) {
    try {
      const useFeedStore = (
        require('../zustand/feedStore') as typeof import('../zustand/feedStore')
      ).default;
      const feedState = useFeedStore.getState();
      previousFeedCatalogs = feedState.catalogs;
      previousFeedSettings = {
        showHero: feedState.showHero,
        showSearch: feedState.showSearch,
      };
      const {extensionStorage} = require('../storage/extensionStorage') as typeof import('../storage/extensionStorage');
      previousProviderSources = extensionStorage.getProviderSources();
      previousInstalledProviders = extensionStorage.getInstalledProviders();
    } catch {
      // Optional stores may not be initialized in isolated tests.
    }
  }
};

const isJestEnv = (): boolean =>
  typeof process !== 'undefined' && Boolean(process.env?.JEST_WORKER_ID);

const getActiveSyncV2Repo = (): SyncLibraryRepository | null => {
  if (injectedSyncV2Repo) return injectedSyncV2Repo;
  if (isJestEnv()) return null;
  return getMobileSyncRepository();
};

const getMobileSyncBridge = (): MobileSyncBridge | null => {
  const repo = getActiveSyncV2Repo();
  if (!repo) return null;
  if (!mobileSyncBridge) {
    mobileSyncBridge = createMobileSyncBridge(repo, {
      providersSyncEnabled: () =>
        !isJestEnv() && readLanSyncSettings().categories.providers,
    });
  }
  return mobileSyncBridge;
};

export const runWithoutSyncV2EchoSync = <T>(fn: () => T): T => {
  const wasApplying = applyingRemoteState;
  applyingRemoteState = true;
  try {
    return fn();
  } finally {
    snapshotLocalStoreHeads();
    applyingRemoteState = wasApplying;
  }
};

export const runWithoutSyncV2Echo = async <T>(fn: () => Promise<T>): Promise<T> => {
  const wasApplying = applyingRemoteState;
  applyingRemoteState = true;
  try {
    return await fn();
  } finally {
    snapshotLocalStoreHeads();
    applyingRemoteState = wasApplying;
  }
};

export const startSyncV2PlaybackSession = (playableKey: string): string => {
  const bridge = getMobileSyncBridge();
  if (!bridge || !playableKey) return '';
  return bridge.startPlaybackSession(playableKey);
};

export const exportV1CompatibilityManifest = async (): Promise<{
  manifest: VegaSyncManifest;
  truncatedHistoryCount: number;
  totalHistoryCount: number;
  warning: string | null;
}> => {
  const allHistory = Object.values(getLocalHistory());
  const totalHistoryCount = allHistory.length;
  const manifest = buildManifest();
  const truncatedHistoryCount = Math.max(
    0,
    totalHistoryCount - Object.keys(manifest.history || {}).length,
  );
  return {
    manifest,
    truncatedHistoryCount,
    totalHistoryCount,
    warning:
      truncatedHistoryCount > 0
        ? `Legacy V1 manifests cap history at ${MAX_SYNC_HISTORY_ITEMS} episodes (${truncatedHistoryCount} older entries omitted from this export; SQLite retains full history).`
        : null,
  };
};

export const ensureSyncV2Initialized = (): Promise<void> => {
  const repo = getActiveSyncV2Repo();
  if (!repo) return Promise.resolve();
  if (!v2InitPromise) {
    v2InitPromise = (async () => {
      const state = await repo.getMigrationState(DEFAULT_MIGRATION_ID);
      if (state?.status !== 'completed') {
        const report = await migrateLocalLibraryToSyncV2({
          includeSharedFolderManifests: isLegacySharedFolderActive(),
          resume: true,
        });
        if (!report.validation.passed) {
          lastV2ValidationError =
            report.validation.mismatches.join('; ') || 'Sync V2 migration validation failed';
          throw new Error(lastV2ValidationError);
        }
        lastV2ValidationError = null;
      } else {
        lastV2ValidationError = null;
      }
    })().catch(error => {
      lastV2ValidationError = error instanceof Error ? error.message : String(error);
      console.warn('[VegaSyncV2] Initial migration blocked:', error);
      v2InitPromise = undefined;
    });
  }
  return v2InitPromise;
};

export const retrySyncV2Migration = async (): Promise<V1MigrationReport | null> => {
  const repo = getActiveSyncV2Repo();
  if (!repo) return null;
  const report = await migrateLocalLibraryToSyncV2({
    includeSharedFolderManifests: isLegacySharedFolderActive(),
    resume: true,
  });
  if (!report.validation.passed) {
    lastV2ValidationError =
      report.validation.mismatches.join('; ') || 'Sync V2 migration validation failed';
    throw new Error(lastV2ValidationError);
  }
  lastV2ValidationError = null;
  v2InitPromise = Promise.resolve();
  return report;
};

export const setSyncV2RepositoryForTests = (
  repo: SyncLibraryRepository | null,
): void => {
  injectedSyncV2Repo = repo;
  mobileSyncBridge = null;
  v2InitPromise = undefined;
};

export const flushSyncV2BridgeForTests = async (): Promise<void> => {
  if (v2InitPromise) {
    await v2InitPromise;
  }
  if (mobileSyncBridge) {
    await mobileSyncBridge.flush();
  }
};

const DEVICE_OWNER_KEY = 'vega-sync-device-owner';
const getDeviceId = () => {
  const owner = NativeModules.VegaSyncStorage?.deviceId as string | undefined;
  const existing = mainStorage.getString(DEVICE_ID_KEY);
  const previousOwner = mainStorage.getString(DEVICE_OWNER_KEY);
  // Bind existing installations without renaming their file on this update.
  // Restoring a bound backup to another phone gets a separate identity.
  if (existing && (!owner || !previousOwner || owner === previousOwner)) {
    if (owner) mainStorage.setString(DEVICE_OWNER_KEY, owner);
    return existing;
  }
  const created = owner || Crypto.randomUUID();
  mainStorage.setString(DEVICE_ID_KEY, created);
  if (owner) mainStorage.setString(DEVICE_OWNER_KEY, owner);
  return created;
};

const getTombstones = (): Record<string, SyncTombstone> =>
  mainStorage.getObject<Record<string, SyncTombstone>>(TOMBSTONES_KEY) || {};

const saveTombstones = (tombstones: Record<string, SyncTombstone>) =>
  mainStorage.setObject(TOMBSTONES_KEY, tombstones);

const addTombstone = (
  kind: SyncTombstone['kind'],
  id: string,
  mediaKey?: string,
) => {
  const tombstones = getTombstones();
  const key = getTombstoneKey(kind, id);
  tombstones[key] = {kind, id, mediaKey, deletedAt: Date.now()};
  saveTombstones(tombstones);
};

const getRelativePath = (item: DownloadItem) => {
  const dirs =
    item.showName || item.seasonTitle
      ? [
          createDownloadDirectoryName(item.showName || item.title),
          ...(item.seasonTitle
            ? [
                createDownloadSeasonDirectoryName(item.seasonTitle)!,
              ].filter(Boolean)
            : []),
        ]
      : [];
  const fileName =
    getSafEntryName(item.finalDocumentUri || item.filePath) ||
    item.displayFileName ||
    item.id;
  return [...dirs, fileName].join('/');
};

const toSyncedDownload = (item: DownloadItem): SyncedDownload => {
  const isSubtitle = Boolean(
    item.isSubtitle ||
      item.id.includes('_subtitle_') ||
      isSubtitleDownloadItem(item),
  );
  const download: SyncedDownload = {
    id: item.id,
    title: item.title,
    showName: item.showName,
    episodeName: item.episodeName,
    seasonTitle: item.seasonTitle,
    type: item.type,
    isSubtitle,
    imdbId: item.imdbId,
    poster: item.poster,
    background: item.background,
    synopsis: item.synopsis,
    provider: item.provider,
    infoUrl: item.infoUrl,
    sourceLink: item.sourceLink,
    relativePath: getRelativePath(item),
    totalBytes: item.totalBytes,
    completedAt: item.completedAt || item.updatedAt,
    updatedAt: item.updatedAt,
    skip: item.skip,
  };
  download.mediaKey = getDownloadMediaKey(download);
  return download;
};

// Download items are immutable store entries, so a key computed once per item
// object stays valid. Sync compares every remote download against every local
// one; without the cache that rebuilt the synced form for each pair.
const downloadMediaKeyCache = new WeakMap<DownloadItem, string>();

const getLocalDownloadMediaKey = (item: DownloadItem): string => {
  let key = downloadMediaKeyCache.get(item);
  if (key === undefined) {
    key = getDownloadMediaKey(toSyncedDownload(item));
    downloadMediaKeyCache.set(item, key);
  }
  return key;
};

// The manifest lists completed downloads only. Progress updates of running
// downloads change nothing in it, so they need no publish.
const hasCompletedDownloadChanges = (
  previous: Record<string, DownloadItem>,
  next: Record<string, DownloadItem>,
): boolean => {
  for (const id in next) {
    const nextItem = next[id];
    const previousItem = previous[id];
    if (
      nextItem !== previousItem &&
      (nextItem.status === 'completed' || previousItem?.status === 'completed')
    ) {
      return true;
    }
  }
  for (const id in previous) {
    if (previous[id].status === 'completed' && !next[id]) {
      return true;
    }
  }
  return false;
};

const toSyncedWatchListItem = (item: WatchListItem): SyncedWatchListItem => ({
  ...item,
  updatedAt: item.updatedAt || 0,
});

const getHistoryId = (item: ContinueWatchingItem): string =>
  item.episode.sourceLink || item.episode.id || item.episode.link || item.id;

const toSyncedHistory = (item: ContinueWatchingItem): SyncedHistory => ({
  id: getHistoryId(item),
  title: item.title,
  poster: item.poster,
  background: item.background,
  provider: item.providerValue,
  link: item.infoUrl,
  duration: item.duration,
  progress: item.position,
  currentTime: item.position,
  isSeries: item.type === 'series',
  lastPlayed: item.updatedAt,
  episodeTitle: item.episodeTitle || item.episode.title,
  seasonTitle: item.seasonTitle,
  episode: item.episode,
  type: item.type,
  updatedAt: item.updatedAt,
});

const getLocalHistory = (): Record<string, SyncedHistory> =>
  mainStorage.getObject<Record<string, SyncedHistory>>(HISTORY_KEY) || {};

const saveLocalHistory = (history: Record<string, SyncedHistory>) => {
  const limited = Object.fromEntries(
    Object.entries(history)
      .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_SYNC_HISTORY_ITEMS),
  );
  mainStorage.setObject(HISTORY_KEY, limited);
  return limited;
};

const mergeContinueWatchingIntoHistory = (items: ContinueWatchingItem[]) => {
  const history = getLocalHistory();
  items.forEach(item => {
    const synced = toSyncedHistory(item);
    const existing = history[synced.id];
    if (!existing || synced.updatedAt >= existing.updatedAt) {
      history[synced.id] = synced;
    }
  });
  return saveLocalHistory(history);
};

/** Stage local history for migration checks without publishing a manifest. */
export const stageLocalSyncHistory = async (): Promise<number> => {
  const history = [
    ...Object.values(getLocalHistory()),
    ...useContinueWatchingStore.getState().items.map(toSyncedHistory),
  ];
  return replaceHistoryBaseline(projectHistoryBaseline(history, getProgressClearedAt()));
};

/**
 * Migrate retained mobile V1 stores (and optionally raw V1 folder manifests)
 * into the private SQLite Sync V2 database without altering V1 sync state.
 */
export const migrateLocalLibraryToSyncV2 = async (options?: {
  includeSharedFolderManifests?: boolean;
  resume?: boolean;
}): Promise<V1MigrationReport> => {
  const repo = getActiveSyncV2Repo();
  if (!repo) {
    throw new Error('Sync V2 repository unavailable');
  }
  const location = settingsStorage.getDownloadLocationConfig();
  const manifests =
    options?.includeSharedFolderManifests && canSyncToLocation(location)
      ? await readMobileSyncManifests(location)
      : [];
  const completedDownloads = Object.values(useDownloadsStore.getState().downloads).filter(
    item => item.status === 'completed',
  );
  const standaloneProgress =
    typeof watchProgressStorage?.getAllProgress === 'function'
      ? watchProgressStorage.getAllProgress()
      : {};
  const localHistory = getLocalHistory();
  const continueWatching = useContinueWatchingStore.getState().items;
  const watchlist = watchListStorage.getWatchList();
  const collections = watchListStorage.getCollections();
  const existingMig = await repo.getMigrationState(DEFAULT_MIGRATION_ID);
  if (
    (!existingMig || existingMig.status !== 'completed') &&
    !mainStorage.getString(PRECUTOVER_BACKUP_KEY)
  ) {
    try {
      mainStorage.setString(
        PRECUTOVER_BACKUP_KEY,
        JSON.stringify({
          savedAt: Date.now(),
          historyCount: Object.keys(localHistory).length,
          continueWatchingCount: continueWatching.length,
          watchlistCount: watchlist.length,
          collectionsCount: collections.length,
          progressClearedAt: getProgressClearedAt(),
          localHistory,
          continueWatching,
          watchlist,
          collections,
          tombstones: getTombstones(),
        }),
      );
    } catch {
      // Storage quota errors should not block migration.
    }
  }
  const plan = buildMobileV1ImportPlan({
    sourceDeviceId: getDeviceId(),
    localHistory,
    continueWatching,
    standaloneProgress,
    watchlist,
    collections,
    completedDownloads,
    tombstones: getTombstones(),
    progressClearedAt: getProgressClearedAt(),
    manifests,
  });
  const report = await runV1Migration(repo, plan, {
    resume: options?.resume,
  });
  if (report.validation.passed && repo.upsertLocalLocators) {
    const locators: Array<{portableKey: string; kind: string; provider: string; localValue: string; updatedAtMs: number}> = [];
    const nowMs = Date.now();
    for (const item of [...Object.values(localHistory)]) {
      const provider = item.provider || '';
      const rawEntry = provider ? `${provider}:${item.id}` : item.id;
      const pEntry = portable(rawEntry);
      if (pEntry !== rawEntry) {
        locators.push({portableKey: pEntry, kind: 'playable', provider, localValue: rawEntry, updatedAtMs: item.updatedAt || nowMs});
      }
      if (item.link) {
        const pLink = portable(item.link);
        if (pLink !== item.link) {
          locators.push({portableKey: pLink, kind: 'link', provider, localValue: item.link, updatedAtMs: item.updatedAt || nowMs});
        }
      }
    }
    if (locators.length > 0) {
      await repo.upsertLocalLocators(locators).catch(() => undefined);
    }
  }
  return report;
};

export const getSyncV2Status = async (): Promise<{
  meta: StoreMeta;
  counts: LibraryCounts;
  migration: MigrationStateRecord | null;
}> => {
  const repo = getActiveSyncV2Repo();
  if (!repo) {
    throw new Error('Sync V2 repository unavailable');
  }
  const [meta, counts, migration] = await Promise.all([
    repo.getMeta(),
    repo.getLibraryCounts(),
    repo.getMigrationState(DEFAULT_MIGRATION_ID),
  ]);
  return {meta, counts, migration};
};

export const exportSyncV2Backup = async (tables: string[]) => {
  const repo = getActiveSyncV2Repo();
  if (!repo) return undefined;
  await ensureSyncV2Initialized();
  await mobileSyncBridge?.flush();
  return repo.exportBackupRows(tables);
};

const stopMobileSyncWorkForReset = async (reason: string): Promise<void> => {
  if (isJestEnv()) return;
  try {
    const {getMobileTransferEngine} = require('./v2/transferRuntime') as typeof import('./v2/transferRuntime');
    await getMobileTransferEngine().pauseAllActive(reason);
  } catch {
    // Transfer engine may not be initialized.
  }
  try {
    const {mobileBackgroundScheduler} = require('./v2/fileIo') as typeof import('./v2/fileIo');
    await mobileBackgroundScheduler.cancelBackgroundSync();
  } catch {
    // Scheduler may be unavailable.
  }
};

const ALL_DURABLE_BACKUP_TABLES = [
  'titles',
  'title_aliases',
  'episodes',
  'collections',
  'watchlist',
  'memberships',
  'history',
  'progress',
  'assets',
  'clear_markers',
  'deletions',
  'feed_catalogs',
  'feed_settings',
  'provider_states',
];

const captureMobileLegacySnapshot = () => {
  const progressKeys =
    typeof watchProgressStorage?.getAllProgress === 'function'
      ? watchProgressStorage.getAllProgress()
      : {};
  return {
    history: getLocalHistory(),
    continueWatching: useContinueWatchingStore.getState().items,
    watchlist: watchListStorage.getWatchList(),
    collections: watchListStorage.getCollections(),
    progress: progressKeys,
    tombstones: getTombstones(),
  };
};

const restoreMobileLegacySnapshot = (
  snap: ReturnType<typeof captureMobileLegacySnapshot>,
): void => {
  mainStorage.setObject(HISTORY_KEY, snap.history);
  useContinueWatchingStore.setState({items: snap.continueWatching});
  mainStorage.setArray(WatchListKeys.WATCH_LIST, snap.watchlist);
  mainStorage.setArray(WatchListKeys.COLLECTIONS, snap.collections);
  useWatchListStore.setState({
    watchList: snap.watchlist,
    collections: snap.collections,
  });
  saveTombstones(snap.tombstones);
};

export const reconcileSyncV2AfterBackupRestore = async (
  backup: import('../backup').VegaBackup,
  restoreLegacy: () => void,
  replace: string[] = [],
): Promise<void> => {
  const full = Boolean(
    backup.library !== undefined &&
    backup.history !== undefined &&
    backup.progress !== undefined,
  );
  const partialLegacy =
    !full &&
    !backup.durableLibrary &&
    Boolean(backup.library !== undefined || backup.history !== undefined || backup.progress !== undefined);
  const repo = getActiveSyncV2Repo();
  if (!repo || (!full && !backup.durableLibrary && !partialLegacy)) {
    restoreLegacy();
    return;
  }
  await v2InitPromise;
  await mobileSyncBridge?.flush();
  await stopMobileSyncWorkForReset('backup_restore');
  if (partialLegacy) {
    const beforeHistory = useContinueWatchingStore.getState().items;
    const beforeWl = watchListStorage.getWatchList();
    const beforeCols = watchListStorage.getCollections();
    const legacySnap = captureMobileLegacySnapshot();
    try {
      restoreLegacy();
      const bridge = getMobileSyncBridge();
      if (bridge) {
        if (backup.history !== undefined) {
          bridge.onContinueWatchingChanged(beforeHistory, useContinueWatchingStore.getState().items);
        }
        if (backup.library !== undefined) {
          bridge.onWatchListChanged(
            beforeWl,
            watchListStorage.getWatchList(),
            beforeCols,
            watchListStorage.getCollections(),
          );
        }
        await bridge.flush();
      }
      if (backup.progress !== undefined) {
        const nowMs = Date.now();
        for (const [rawKey, entry] of Object.entries(backup.progress)) {
          if (!rawKey || !entry || typeof entry.position !== 'number' || typeof entry.duration !== 'number') {
            continue;
          }
          const durationMs = entry.duration > 0 ? Math.round(entry.duration * 1000) : null;
          const positionMs = Math.max(0, Math.round(entry.position * 1000));
          const completed = durationMs !== null && durationMs > 0 && positionMs / durationMs >= 0.9;
          await repo.upsertProgress({
            playableKey: portable(rawKey),
            titleKey: portable(rawKey),
            provider: '',
            positionMs,
            durationMs,
            completed,
            lastPlayedMs: nowMs,
          });
        }
      }
    } catch (error) {
      restoreMobileLegacySnapshot(legacySnap);
      throw error;
    }
    return;
  }
  // Never proceed without a readable rollback snapshot of durable SQLite state.
  const rollbackRows = await repo.exportBackupRows(ALL_DURABLE_BACKUP_TABLES);
  const legacySnap = captureMobileLegacySnapshot();
  const effectiveReplace = backup.durableLibrary
    ? replace.filter(t => Object.prototype.hasOwnProperty.call(backup.durableLibrary, t))
    : replace;
  const rowsToApply = backup.durableLibrary
    ? backup.durableLibrary
    : Object.fromEntries(
        effectiveReplace.map(t => [t, [] as Array<Record<string, string | number | null>>]),
      );
  applyingRemoteState = true;
  try {
    await repo.resetForBackupRestore(rowsToApply, full, effectiveReplace);
    restoreLegacy();
    if (!backup.durableLibrary) {
      const report = await migrateLocalLibraryToSyncV2({
        includeSharedFolderManifests: false,
        resume: false,
      });
      if (!report.validation.passed) {
        throw new Error(
          report.validation.mismatches.join('; ') || 'Backup migration validation failed',
        );
      }
    }
    if (full && !isJestEnv()) {
      await createMobileCredentialStore().clearAll();
      clearAllPeerEndpointHints();
    }
  } catch (error) {
    const rollbackErrors: string[] = [];
    try {
      await repo.resetForBackupRestore(rollbackRows, false, ALL_DURABLE_BACKUP_TABLES);
    } catch (rbErr) {
      rollbackErrors.push(`SQLite rollback failed: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`);
    }
    try {
      restoreMobileLegacySnapshot(legacySnap);
    } catch (rbErr) {
      rollbackErrors.push(`Legacy store rollback failed: ${rbErr instanceof Error ? rbErr.message : String(rbErr)}`);
    }
    if (rollbackErrors.length > 0) {
      throw new Error(
        `Restore failed (${error instanceof Error ? error.message : String(error)}). Automatic rollback was incomplete (${rollbackErrors.join('; ')}). Repair or re-import the backup before syncing.`,
      );
    }
    throw error;
  } finally {
    snapshotLocalStoreHeads();
    applyingRemoteState = false;
  }
};

export const eraseSyncV2LocalData = async (): Promise<void> => {
  const repo = getActiveSyncV2Repo();
  if (!repo) return;
  await v2InitPromise;
  await mobileSyncBridge?.flush();
  await stopMobileSyncWorkForReset('data_erase');
  if (!isJestEnv()) {
    await createMobileCredentialStore().clearAll();
    clearAllPeerEndpointHints();
  }
  await repo.eraseAllData();
  v2InitPromise = undefined;
  lastV2ValidationError = null;
};

const buildManifest = (): VegaSyncManifest => {
  const revision = (mainStorage.getNumber(REVISION_KEY) || 0) + 1;
  mainStorage.setNumber(REVISION_KEY, revision);
  const downloads = Object.fromEntries(
    Object.values(useDownloadsStore.getState().downloads)
      .filter(item => item.status === 'completed')
      .map(item => [item.id, toSyncedDownload(item)]),
  );
  const watchlist = Object.fromEntries(
    watchListStorage
      .getWatchList()
      .map(item => [item.link, toSyncedWatchListItem(item)]),
  );
  const collections = Object.fromEntries(
    watchListStorage
      .getCollections()
      .map(collection => [collection.id, collection]),
  );
  const history = mergeContinueWatchingIntoHistory(
    useContinueWatchingStore.getState().items,
  );
  return {
    schemaVersion: VEGA_SYNC_SCHEMA_VERSION,
    deviceId: getDeviceId(),
    revision,
    generatedAt: Date.now(),
    downloads,
    history,
    watchlist,
    collections,
    tombstones: getTombstones(),
    progressClearedAt: getProgressClearedAt(),
  };
};

/**
 * Clears watch progress here and, through the published clear time, on every
 * synced device. History recorded before the clear no longer restores
 * progress; Continue watching is left as it is.
 */
export const clearSyncedWatchProgress = () => {
  const clearedAt = Date.now();
  mainStorage.setNumber(PROGRESS_CLEARED_KEY, clearedAt);
  watchProgressStorage.clearAllProgress();
  getMobileSyncBridge()?.onProgressCleared();
  if (isSyncActive()) {
    schedulePublish();
  }
};

/** Applies a newer clear made on another device. */
const applyRemoteProgressClear = (clearedAt: number) => {
  if (clearedAt > getProgressClearedAt()) {
    mainStorage.setNumber(PROGRESS_CLEARED_KEY, clearedAt);
    // Progress has no timestamps, so a newer remote clear removes it all.
    watchProgressStorage.clearAllProgress();
  }
};

const applyRemoteHistory = (history: Record<string, SyncedHistory>) => {
  const limitedHistory = saveLocalHistory(history);
  const progressClearedAt = getProgressClearedAt();
  const latestByInfoUrl = new Map<string, SyncedHistory>();
  const progressUpdates: Record<string, {position: number; duration: number}> = {};
  // saveLocalHistory returns newest first. Keep that episode's position
  // when an older entry used a different serialization of the same video.
  const seenProgress = new Set<string>();
  Object.values(limitedHistory).forEach(item => {
    const episode = item.episode;
    const position = item.progress ?? item.currentTime ?? 0;
    const duration = item.duration ?? 0;
    if (episode?.link && duration > 0 && item.updatedAt > progressClearedAt) {
      // Desktop plays downloads from a file path; sourceLink is the provider
      // link the episode list here uses.
      [episode.link, episode.sourceLink]
        .filter((key): key is string => Boolean(key))
        .forEach(key => {
          const id = episodeId(key, item.provider);
          const identity = id ? JSON.stringify([item.provider, id]) : key;
          if (seenProgress.has(identity)) return;
          seenProgress.add(identity);
          const storageKey = watchProgressStorage?.resolveKey?.(key, item.provider) ?? key;
          progressUpdates[storageKey] = {position, duration};
        });
    }
    // Mark watched/unwatched saves a 1/1 or 0/1 entry. It sets episode
    // progress only and is not playback, so it must not add a show here.
    if (!item.link || !item.provider || duration === 1) {
      return;
    }
    const existing = latestByInfoUrl.get(item.link);
    if (!existing || item.updatedAt > existing.updatedAt) {
      latestByInfoUrl.set(item.link, item);
    }
  });
  if (Object.keys(progressUpdates).length > 0) {
    if (typeof watchProgressStorage?.setAllProgress === 'function') {
      watchProgressStorage.setAllProgress(progressUpdates);
    } else {
      Object.entries(progressUpdates).forEach(([key, progress]) =>
        watchProgressStorage?.setProgress?.(
          key,
          progress.position,
          progress.duration,
        ),
      );
    }
  }

  const currentItems = useContinueWatchingStore.getState().items;
  const itemsById = new Map(currentItems.map(item => [item.id, item]));
  [...latestByInfoUrl.values()]
    .map((item): ContinueWatchingItem => {
      const episode = item.episode || {
        id: item.id,
        title: item.episodeTitle || item.title,
        link: item.id,
        sourceLink: item.id,
      };
      const position = item.progress ?? item.currentTime ?? 0;
      const duration = item.duration ?? 0;
      return {
        id: item.link,
        title: item.title,
        episodeTitle:
          item.episodeTitle ||
          (episode.title !== item.title ? episode.title : undefined),
        seasonTitle: item.seasonTitle,
        episode,
        type: item.type || (item.isSeries ? 'series' : 'movie'),
        poster: item.poster,
        background: item.background,
        providerValue: item.provider!,
        infoUrl: item.link,
        position,
        duration,
        updatedAt: item.updatedAt,
      };
    })
    .forEach(item => {
      const existing = itemsById.get(item.id);
      if (!existing || item.updatedAt > existing.updatedAt) {
        itemsById.set(item.id, item);
      }
    });
  // Synced history holds only the latest 50 episodes. Merge it into the list
  // instead of replacing it, so older shows are not dropped. Removed shows
  // were already filtered out by their tombstones.
  const items = latestHistoryTitles([...itemsById.values()]);

  // Periodic sync usually finds nothing new. Skip the store update then, so
  // screens do not re-render and the store is not persisted again.
  if (JSON.stringify(items) !== JSON.stringify(currentItems)) {
    useContinueWatchingStore.setState({items});
  }
};

// Keep one device file across updates and folder-sync rollbacks. Revision changes
// are normal when Syncthing restores an older snapshot, not proof of a new device.
let publishQueue: Promise<void> = Promise.resolve();
export const publishSyncManifest = (): Promise<void> => {
  if (!isSyncActive()) {
    return Promise.resolve();
  }
  const publish = publishQueue.then(async () => {
    if (!isSyncActive()) return;
    const location = settingsStorage.getDownloadLocationConfig();
    if (!canSyncToLocation(location)) return;
    await writeMobileSyncManifest(location, buildManifest());
  });
  publishQueue = publish.catch(() => undefined);
  return publish;
};

const schedulePublish = () => {
  if (!isSyncActive()) {
    return;
  }
  if (applyingRemoteState || publishTimer) {
    return;
  }
  publishTimer = setTimeout(() => {
    publishTimer = undefined;
    publishSyncManifest().catch(error =>
      console.warn('[VegaSync] Failed to publish manifest:', error),
    );
  }, PUBLISH_DELAY_MS);
};

export const setSyncedEpisodeProgress = ({
  episode,
  title,
  poster,
  background,
  provider,
  infoUrl,
  type,
  position,
  duration,
  seasonTitle,
}: {
  episode: ContinueWatchingItem['episode'];
  title: string;
  poster?: string;
  background?: string;
  provider: string;
  infoUrl: string;
  type: string;
  position: number;
  duration: number;
  seasonTitle?: string;
}) => {
  const id = episode.sourceLink || episode.id || episode.link;
  if (!id) {
    return;
  }
  const updatedAt = Date.now();
  const history = getLocalHistory();
  history[id] = {
    id,
    title,
    poster,
    background,
    provider,
    link: infoUrl,
    duration,
    progress: position,
    currentTime: position,
    isSeries: type === 'series',
    lastPlayed: updatedAt,
    episodeTitle: episode.title,
    seasonTitle,
    episode,
    type,
    updatedAt,
  };
  saveLocalHistory(history);
  const storageKey = watchProgressStorage?.resolveKey?.(episode.link, provider) ?? episode.link;
  watchProgressStorage?.setProgress?.(storageKey, position, duration);
  getMobileSyncBridge()?.onEpisodeProgressSaved({
    episode,
    title,
    poster,
    background,
    provider,
    infoUrl,
    type,
    position,
    duration,
    seasonTitle,
    updatedAt,
  });
  if (isSyncActive()) {
    schedulePublish();
  }
};

const findLocalDownloads = (item: SyncedDownload) => {
  const store = useDownloadsStore.getState();
  const isItemSubtitle = Boolean(
    item.isSubtitle || item.id.includes('_subtitle_'),
  );
  const equivalentEntries = Object.entries(store.downloads).filter(
    ([, candidate]) =>
      candidate.status === 'completed' &&
      Boolean(
        candidate.isSubtitle ||
          candidate.id.includes('_subtitle_') ||
          isSubtitleDownloadItem(candidate),
      ) === isItemSubtitle &&
      getLocalDownloadMediaKey(candidate) === item.mediaKey,
  );
  const existing = equivalentEntries
    .map(([, candidate]) => candidate)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const isLocalNewer =
    existing?.status === 'completed' && existing.updatedAt >= item.updatedAt;
  return {store, isItemSubtitle, equivalentEntries, existing, isLocalNewer};
};

// Finds the files of remote downloads. This is the slow SAF part, so it runs
// before any store is touched and local edits made meanwhile stay intact.
const resolveRemoteDownloadPaths = async (
  downloads: Record<string, SyncedDownload>,
): Promise<Map<string, string | null>> => {
  const paths = new Map<string, string | null>();
  const location = settingsStorage.getDownloadLocationConfig();
  if (!canSyncToLocation(location)) {
    return paths;
  }
  for (const item of Object.values(downloads)) {
    if (paths.has(item.relativePath) || findLocalDownloads(item).isLocalNewer) {
      continue;
    }
    paths.set(
      item.relativePath,
      await resolveMobileSyncFileWithLegacyFallback(
        location,
        item.relativePath,
      ),
    );
  }
  return paths;
};

const applyRemoteDownloads = (
  downloads: Record<string, SyncedDownload>,
  filePaths: Map<string, string | null>,
) => {
  const location = settingsStorage.getDownloadLocationConfig();
  if (!canSyncToLocation(location)) {
    return;
  }
  for (const item of Object.values(downloads)) {
    const {store, isItemSubtitle, equivalentEntries, existing, isLocalNewer} =
      findLocalDownloads(item);
    if (isLocalNewer) {
      equivalentEntries
        .filter(([id]) => id !== existing.id)
        .forEach(([id]) => store.removeDownload(id));
      continue;
    }
    // A path missing here was not resolved yet; the next sync picks it up.
    const filePath = filePaths.get(item.relativePath);
    if (!filePath) {
      continue;
    }
    store.enqueueDownload({
      ...item,
      isSubtitle: isItemSubtitle,
      url: '',
      filePath,
      finalDocumentUri: filePath,
      displayFileName: item.relativePath.split('/').pop(),
      status: 'completed',
      sourceType: 'http',
      isTorrent: false,
      downloadedBytes: item.totalBytes,
      canPause: false,
      canResume: false,
      createdAt: item.completedAt,
      updatedAt: item.updatedAt,
      completedAt: item.completedAt,
      downloadLocation: location,
    });
    equivalentEntries
      .filter(([id]) => id !== item.id)
      .forEach(([id]) => store.removeDownload(id));
  }
};

const applyRemoteWatchList = (
  watchlist: Record<string, SyncedWatchListItem>,
) => {
  const items = Object.values(watchlist).sort(
    (a, b) => a.updatedAt - b.updatedAt,
  );
  // Write and notify only on a real change; periodic sync usually has none.
  const serialized = JSON.stringify(items);
  if (
    JSON.stringify(mainStorage.getArray(WatchListKeys.WATCH_LIST) || []) !==
    serialized
  ) {
    mainStorage.setArray(WatchListKeys.WATCH_LIST, items);
  }
  if (JSON.stringify(useWatchListStore.getState().watchList) !== serialized) {
    useWatchListStore.setState({watchList: items});
  }
};

const applyRemoteCollections = (
  collections: Record<string, SyncedLibraryCollection>,
) => {
  const items = Object.values(collections).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  const serialized = JSON.stringify(items);
  if (JSON.stringify(watchListStorage.getCollections()) !== serialized) {
    watchListStorage.saveCollections(items);
  }
  if (JSON.stringify(useWatchListStore.getState().collections) !== serialized) {
    useWatchListStore.setState({collections: items});
  }
};

const applyTombstones = (tombstones: Record<string, SyncTombstone>) => {
  const store = useDownloadsStore.getState();
  const currentHistory = useContinueWatchingStore.getState().items;
  let history = currentHistory;
  const localHistory = getLocalHistory();
  for (const tombstone of Object.values(tombstones)) {
    if (tombstone.kind === 'download') {
      for (const item of Object.values(store.downloads)) {
        const isItemSub = Boolean(
          item.isSubtitle ||
            item.id.includes('_subtitle_') ||
            isSubtitleDownloadItem(item),
        );
        const matches =
          item.id === tombstone.id ||
          (tombstone.mediaKey &&
            item.status === 'completed' &&
            Boolean(tombstone.mediaKey.includes(':subtitle:')) === isItemSub &&
            getLocalDownloadMediaKey(item) === tombstone.mediaKey);
        if (matches && tombstone.deletedAt >= item.updatedAt) {
          store.removeDownload(item.id);
        }
      }
    } else if (tombstone.kind === 'history') {
      const syncedItem = localHistory[tombstone.id];
      if (syncedItem && tombstone.deletedAt >= syncedItem.updatedAt) {
        delete localHistory[tombstone.id];
      }
      history = history.filter(
        item =>
          getHistoryId(item) !== tombstone.id ||
          item.updatedAt > tombstone.deletedAt,
      );
    }
  }
  saveLocalHistory(localHistory);
  // The filter only removes items, so an unchanged length means no change.
  if (history.length !== currentHistory.length) {
    useContinueWatchingStore.setState({items: history});
  }
};

const runSharedFolderSync = async (): Promise<void> => {
  if (!isSyncActive()) {
    return;
  }
  if (publishTimer) {
    clearTimeout(publishTimer);
    publishTimer = undefined;
  }
  const location = settingsStorage.getDownloadLocationConfig();
  if (!canSyncToLocation(location)) {
    return;
  }
  const manifests = await readMobileSyncManifests(location);
  const filePaths = await resolveRemoteDownloadPaths(
    mergeSyncManifests(manifests).downloads,
  );
  // Snapshot local state only after all awaits, so edits made while the
  // folder was read are merged instead of overwritten.
  const localManifest = buildManifest();
  const merged = mergeSyncManifests([...manifests, localManifest]);
  const beforeDownloads = useDownloadsStore.getState().downloads;
  const beforeHistory = useContinueWatchingStore.getState().items;
  const beforeWatchList = watchListStorage.getWatchList();
  const beforeCollections = watchListStorage.getCollections();
  applyingRemoteState = true;
  try {
    saveTombstones(merged.tombstones);
    applyTombstones(merged.tombstones);
    applyRemoteDownloads(merged.downloads, filePaths);
    applyRemoteProgressClear(merged.progressClearedAt);
    applyRemoteHistory(merged.history);
    applyRemoteCollections(merged.collections);
    applyRemoteWatchList(merged.watchlist);
  } finally {
    applyingRemoteState = false;
  }
  previousDownloads = useDownloadsStore.getState().downloads;
  previousHistory = useContinueWatchingStore.getState().items;
  previousWatchList = watchListStorage.getWatchList();
  previousCollections = watchListStorage.getCollections();
  const activeRepo = getActiveSyncV2Repo();
  if (activeRepo) {
    const migState = await activeRepo.getMigrationState(DEFAULT_MIGRATION_ID);
    if (migState?.status === 'completed') {
      const bridge = getMobileSyncBridge();
      bridge?.onDownloadsChanged(beforeDownloads, previousDownloads);
      bridge?.onContinueWatchingChanged(beforeHistory, previousHistory);
      bridge?.onWatchListChanged(
        beforeWatchList,
        previousWatchList,
        beforeCollections,
        previousCollections,
      );
    } else {
      await ensureSyncV2Initialized();
    }
  }
  await publishSyncManifest();
  lastSharedFolderSyncAt = Date.now();
};

export const syncFromSharedFolder = (): Promise<void> => {
  if (!isSyncActive()) {
    return Promise.resolve();
  }
  if (!syncRequest) {
    syncRequest = runSharedFolderSync().finally(() => {
      syncRequest = undefined;
    });
  }
  return syncRequest;
};

export const syncFromSharedFolderIfDue = (
  minIntervalMs = FOCUS_SYNC_COOLDOWN_MS,
): Promise<void> => {
  if (!isSyncActive()) {
    return Promise.resolve();
  }
  if (
    lastSharedFolderSyncAt > 0 &&
    Date.now() - lastSharedFolderSyncAt < minIntervalMs
  ) {
    return Promise.resolve();
  }
  return syncFromSharedFolder();
};

export const initializeSyncService = async (): Promise<void> => {
  await ensureSyncV2Initialized();
  if (!initialized) {
    initialized = true;
    previousDownloads = useDownloadsStore.getState().downloads;
    previousHistory = useContinueWatchingStore.getState().items;
    mergeContinueWatchingIntoHistory(previousHistory);
    previousWatchList = watchListStorage.getWatchList();
    previousCollections = watchListStorage.getCollections();
    if (!isJestEnv()) {
      try {
        const {hydrateDirtyMobileCategories} = require('./v2/lanRuntime') as typeof import('./v2/lanRuntime');
        await hydrateDirtyMobileCategories();
        snapshotLocalStoreHeads();
      } catch (err) {
        console.warn('[VegaSyncV2] Startup hydration failed:', err);
      }
    }
    useDownloadsStore.subscribe(state => {
      if (applyingRemoteState) {
        previousDownloads = state.downloads;
        return;
      }
      const prevSnapshot = previousDownloads;
      for (const [id, item] of Object.entries(prevSnapshot)) {
        if (item.status === 'completed' && !state.downloads[id]) {
          addTombstone(
            'download',
            id,
            getLocalDownloadMediaKey(item),
          );
        }
      }
      const shouldPublish = hasCompletedDownloadChanges(
        prevSnapshot,
        state.downloads,
      );
      previousDownloads = state.downloads;
      getMobileSyncBridge()?.onDownloadsChanged(prevSnapshot, state.downloads);
      if (shouldPublish && isSyncActive()) {
        schedulePublish();
      }
    });
    useContinueWatchingStore.subscribe(state => {
      if (applyingRemoteState) {
        previousHistory = state.items;
        return;
      }
      const prevSnapshot = previousHistory;
      mergeContinueWatchingIntoHistory(state.items);
      const currentContentIds = new Set(state.items.map(item => item.id));
      const trimmedAtCapacity = isCapacityEviction(
        prevSnapshot,
        state.items,
        MOBILE_CONTINUE_WATCHING_CAPACITY,
        item => item.id,
      );
      for (const item of prevSnapshot) {
        if (currentContentIds.has(item.id) || trimmedAtCapacity) continue;
        // Opening the same show through another catalog isn't a deletion.
        if (!state.items.some(other => sameHistoryItem(other, item))) {
          const history = getLocalHistory();
          for (const [id, historyItem] of Object.entries(history)) {
            if (historyItem.link === item.infoUrl ||
                (historyItem.provider === item.providerValue && sameTitleLink(
                  historyItem.link, item.infoUrl, item.providerValue,
                  historyItem.episode?.sourceLink || historyItem.episode?.link,
                  item.episode.sourceLink || item.episode.link,
                ))) {
              delete history[id];
              addTombstone('history', id);
            }
          }
          saveLocalHistory(history);
        }
      }
      previousHistory = state.items;
      getMobileSyncBridge()?.onContinueWatchingChanged(prevSnapshot, state.items);
      if (isSyncActive()) {
        schedulePublish();
      }
    });
    useWatchListStore.subscribe(state => {
      if (applyingRemoteState) {
        previousWatchList = watchListStorage.getWatchList();
        previousCollections = state.collections;
        return;
      }
      const prevWlSnapshot = previousWatchList;
      const prevColSnapshot = previousCollections;
      const nextWl = watchListStorage.getWatchList();
      const currentLinks = new Set(state.watchList.map(item => item.link));
      for (const item of prevWlSnapshot) {
        if (!currentLinks.has(item.link)) {
          addTombstone('watchlist', item.link);
        }
      }
      const currentCollectionIds = new Set(
        state.collections.map(collection => collection.id),
      );
      for (const collection of prevColSnapshot) {
        if (!currentCollectionIds.has(collection.id)) {
          addTombstone('collection', collection.id);
        }
      }
      previousWatchList = nextWl;
      previousCollections = state.collections;
      getMobileSyncBridge()?.onWatchListChanged(
        prevWlSnapshot,
        nextWl,
        prevColSnapshot,
        state.collections,
      );
      if (isSyncActive()) {
        schedulePublish();
      }
    });
    if (!isJestEnv()) {
      feedProvidersSubscribed = true;
      const useFeedStore = (
        require('../zustand/feedStore') as typeof import('../zustand/feedStore')
      ).default;
      const initialFeed = useFeedStore.getState();
      previousFeedCatalogs = initialFeed.catalogs;
      previousFeedSettings = {
        showHero: initialFeed.showHero,
        showSearch: initialFeed.showSearch,
      };
      useFeedStore.subscribe(state => {
        const nextSettings = {
          showHero: state.showHero,
          showSearch: state.showSearch,
        };
        if (applyingRemoteState) {
          previousFeedCatalogs = state.catalogs;
          previousFeedSettings = nextSettings;
          return;
        }
        const prevCat = previousFeedCatalogs as typeof state.catalogs;
        const prevSet = previousFeedSettings;
        previousFeedCatalogs = state.catalogs;
        previousFeedSettings = nextSettings;
        if (readLanSyncSettings().categories.feed) {
          getMobileSyncBridge()?.onFeedChanged(prevCat, state.catalogs, prevSet, nextSettings);
        }
      });

      const {extensionStorage} = require('../storage/extensionStorage') as typeof import('../storage/extensionStorage');
      const useContentStore = (
        require('../zustand/contentStore') as typeof import('../zustand/contentStore')
      ).default;
      previousProviderSources = extensionStorage.getProviderSources();
      previousInstalledProviders = extensionStorage.getInstalledProviders();
      useContentStore.subscribe(() => {
        if (applyingRemoteState) {
          previousProviderSources = extensionStorage.getProviderSources();
          previousInstalledProviders = extensionStorage.getInstalledProviders();
          return;
        }
        const oldSrc = previousProviderSources as ReturnType<typeof extensionStorage.getProviderSources>;
        const oldInst = previousInstalledProviders as ReturnType<typeof extensionStorage.getInstalledProviders>;
        const nextSrc = extensionStorage.getProviderSources();
        const nextInst = extensionStorage.getInstalledProviders();
        previousProviderSources = nextSrc;
        previousInstalledProviders = nextInst;
        if (readLanSyncSettings().categories.providers) {
          getMobileSyncBridge()?.onProvidersChanged(oldSrc, nextSrc, oldInst, nextInst);
        }
      });
    }
  }
  if (isSyncActive()) {
    await syncFromSharedFolder();
  }
};
