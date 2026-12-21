import {AppState, DevSettings, NativeModules, Platform} from 'react-native';
import {Toast} from '../platform/feedback';
import * as Updates from 'expo-updates';
import {
  BACKUP_SETTING_KEYS,
  createBackup,
  getBackupSectionLabels,
  parseBackup,
  restoreBackup,
  type VegaBackup,
} from './backup';
import {DEFAULT_FEED_CATALOG_IDS} from './feed/feedDefaults';
import {
  FEED_CATALOGS_KEY,
  FEED_DEFAULTS_SEEDED_KEY,
  FEED_SETTINGS_KEY,
} from './feed/feedTypes';
import {ExtensionKeys} from './storage/extensionStorage';
import {
  FollowedShowsKeys,
  followedShowsStorage,
} from './storage/FollowedShowsStorage';
import {ProvidersKeys} from './storage/ProvidersStorage';
import {mainStorage} from './storage/StorageService';
import {
  DEFAULT_COLLECTION_ID,
  WatchListKeys,
  watchListStorage,
  type LibraryCollection,
} from './storage/WatchListStorage';
import {watchProgressStorage} from './storage/WatchProgressStorage';
import useAppDialogStore, {showAppDialog} from './zustand/appDialogStore';
import useContentStore from './zustand/contentStore';
import useContinueWatchingStore, {
  type ContinueWatchingItem,
} from './zustand/continueWatchingStore';

export const LEGACY_MIGRATION_HANDLED_KEY = 'legacy-package-migration-handled';
export const MAX_MIGRATION_SNAPSHOT_BYTES = 50 * 1024 * 1024;
const DEFAULT_LEGACY_PACKAGE = 'com.vega';

const MIGRATION_MAIN_STORAGE_KEYS: readonly string[] = [
  ...BACKUP_SETTING_KEYS,
  WatchListKeys.WATCH_LIST,
  WatchListKeys.COLLECTIONS,
  WatchListKeys.DEFAULT_COLLECTION_ADDED,
  ExtensionKeys.INSTALLED_PROVIDERS,
  ExtensionKeys.PROVIDER_SOURCES,
  ExtensionKeys.PROVIDER_MODULES,
  ProvidersKeys.DISABLED_PROVIDERS,
  FollowedShowsKeys.SHOWS,
  FollowedShowsKeys.UPDATE_INTERVAL,
  FollowedShowsKeys.CUSTOM_SCHEDULE,
  FollowedShowsKeys.WIFI_ONLY,
  FollowedShowsKeys.UNFOLLOW_ON_LIBRARY_REMOVAL,
  FollowedShowsKeys.UNFOLLOW_ON_CONTINUE_WATCHING_REMOVAL,
  FollowedShowsKeys.AUTO_DOWNLOAD,
  FEED_CATALOGS_KEY,
  FEED_DEFAULTS_SEEDED_KEY,
  FEED_SETTINGS_KEY,
  'continue-watching-storage',
];

interface NativeDataMigrationModule {
  packageName?: string;
  legacyPackageName?: string;
  maxSnapshotBytes?: number;
  getConstants?: () => {
    packageName?: string;
    legacyPackageName?: string;
    maxSnapshotBytes?: number;
  };
  writeMigrationSnapshot?: (content: string) => Promise<boolean>;
  clearMigrationSnapshot?: () => Promise<boolean>;
  hasLegacyMigrationSnapshot?: () => Promise<boolean>;
  readLegacyMigrationSnapshot?: () => Promise<string | null>;
}

interface MigrationRevisionState {
  token: string;
  historyRef: ContinueWatchingItem[];
}

let lastSyncedDigest: string | null = null;
let lastSyncedRevisionToken: string | null = null;
let lastSyncedHistoryRef: ContinueWatchingItem[] | null = null;
let syncDebounceTimer: ReturnType<typeof setTimeout> | undefined;
let syncInFlight: Promise<boolean> | null = null;
let pendingFollowUpSync: {force: boolean} | null = null;
let migrationCheckInFlight = false;
let promptShownThisSession = false;
let cancelDialogSlotWait: (() => void) | null = null;

export const cancelScheduledMigrationSnapshotSync = (): void => {
  if (syncDebounceTimer !== undefined) {
    clearTimeout(syncDebounceTimer);
    syncDebounceTimer = undefined;
  }
};

export const cancelPendingMigrationRetry = (): void => {
  if (cancelDialogSlotWait) {
    cancelDialogSlotWait();
    cancelDialogSlotWait = null;
  }
};

export const resetMigrationStateForTests = (): void => {
  cancelScheduledMigrationSnapshotSync();
  cancelPendingMigrationRetry();
  lastSyncedDigest = null;
  lastSyncedRevisionToken = null;
  lastSyncedHistoryRef = null;
  syncInFlight = null;
  pendingFollowUpSync = null;
  migrationCheckInFlight = false;
  promptShownThisSession = false;
};

const getNativeModule = (): NativeDataMigrationModule | undefined => {
  if (Platform.OS !== 'android') {
    return undefined;
  }
  return (NativeModules as {VegaDataMigration?: NativeDataMigrationModule})
    .VegaDataMigration;
};

const getPackageInfo = (): {
  packageName?: string;
  legacyPackageName: string;
  maxSnapshotBytes: number;
} => {
  const native = getNativeModule();
  if (!native) {
    return {
      legacyPackageName: DEFAULT_LEGACY_PACKAGE,
      maxSnapshotBytes: MAX_MIGRATION_SNAPSHOT_BYTES,
    };
  }
  const constants =
    native.packageName !== undefined ? native : native.getConstants?.();
  const maxBytes = constants?.maxSnapshotBytes ?? native.maxSnapshotBytes;
  return {
    packageName: constants?.packageName ?? native.packageName,
    legacyPackageName:
      constants?.legacyPackageName ??
      native.legacyPackageName ??
      DEFAULT_LEGACY_PACKAGE,
    maxSnapshotBytes:
      typeof maxBytes === 'number' && Number.isFinite(maxBytes) && maxBytes > 0
        ? maxBytes
        : MAX_MIGRATION_SNAPSHOT_BYTES,
  };
};

const getMaxSnapshotBytes = (): number => getPackageInfo().maxSnapshotBytes;

export const isMigrationProducer = (): boolean => {
  const {packageName, legacyPackageName} = getPackageInfo();
  return Boolean(packageName && packageName === legacyPackageName);
};

export const isMigrationConsumer = (): boolean => {
  const {packageName, legacyPackageName} = getPackageInfo();
  return Boolean(packageName && packageName !== legacyPackageName);
};

const hasNonDefaultCollections = (collections?: LibraryCollection[]): boolean =>
  Boolean(collections?.some(collection => collection.id !== DEFAULT_COLLECTION_ID));

// Feed initializes the built-in catalogs even on an untouched installation.
const defaultCatalogIds = new Set<string>(DEFAULT_FEED_CATALOG_IDS);
const hasFeedData = ({feed}: VegaBackup): boolean =>
  Boolean(feed?.settings || feed?.catalogs.some(catalog => !defaultCatalogIds.has(catalog.id)));

export const hasUserDataToMigrate = (backup: VegaBackup): boolean =>
  hasFeedData(backup) ||
  Object.keys(backup.settings ?? {}).length > 0 ||
  (backup.library?.items?.length ?? 0) > 0 ||
  hasNonDefaultCollections(backup.library?.collections) ||
  (backup.providers?.installed?.length ?? 0) > 0 ||
  (backup.providers?.sources?.length ?? 0) > 0 ||
  (backup.history?.length ?? 0) > 0 ||
  Object.keys(backup.progress ?? {}).length > 0 ||
  (backup.followedShows?.shows?.length ?? 0) > 0;

export const hasLocalUserData = (): boolean =>
  (mainStorage.getArray(ExtensionKeys.INSTALLED_PROVIDERS) || []).length > 0 ||
  (mainStorage.getArray(ExtensionKeys.PROVIDER_SOURCES) || []).length > 0 ||
  watchListStorage.getWatchList().length > 0 ||
  hasNonDefaultCollections(watchListStorage.getCollections()) ||
  useContinueWatchingStore.getState().items.length > 0 ||
  Object.keys(watchProgressStorage.getAllProgress()).length > 0 ||
  followedShowsStorage.getFollowedShows().length > 0;

const getPopulatedMigrationLabels = (backup: VegaBackup): string[] => {
  const labels = [
    hasFeedData(backup) && 'feed',
    Object.keys(backup.settings ?? {}).length > 0 && 'settings',
    ((backup.library?.items?.length ?? 0) > 0 ||
      hasNonDefaultCollections(backup.library?.collections)) &&
      'library',
    ((backup.providers?.installed?.length ?? 0) > 0 ||
      (backup.providers?.sources?.length ?? 0) > 0) &&
      'providers',
    (backup.history?.length ?? 0) > 0 && 'watch history',
    Object.keys(backup.progress ?? {}).length > 0 && 'watch progress',
    (backup.followedShows?.shows?.length ?? 0) > 0 && 'followed shows',
  ].filter((label): label is string => Boolean(label));
  return labels.length > 0 ? labels : getBackupSectionLabels(backup);
};

const reloadAfterMigration = async (): Promise<void> => {
  if (Updates.isEnabled) {
    await Updates.reloadAsync();
    return;
  }
  DevSettings.reload('Legacy data migrated');
};

const hashStringRange = (value: string, start: number): string => {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = start; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193);
    h2 = Math.imul(h2 ^ ((code << 5) | (code >>> 11)), 0x85ebca6b);
  }
  const len = value.length - start;
  return `${(h1 >>> 0).toString(36)}:${(h2 >>> 0).toString(36)}:${len.toString(36)}`;
};

const getUtf8ByteLength = (value: string): number => {
  let bytes = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff) {
      const next = value.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
};

const getMigrationRevisionState = (): MigrationRevisionState | null => {
  if (
    typeof mainStorage.getRevision !== 'function' ||
    typeof watchProgressStorage.getVersion !== 'function'
  ) {
    return null;
  }
  let maxMainRev = 0;
  for (const key of MIGRATION_MAIN_STORAGE_KEYS) {
    const rev = mainStorage.getRevision(key);
    if (rev > maxMainRev) {
      maxMainRev = rev;
    }
  }
  const progressVersion = watchProgressStorage.getVersion();
  const selected = useContentStore.getState().provider;
  const selectedKey = selected?.value ? JSON.stringify(selected) : '';
  const historyRef = useContinueWatchingStore.getState().items;
  return {
    token: `${maxMainRev}:${progressVersion}:${selectedKey}:${historyRef.length}`,
    historyRef,
  };
};

const serializeBackupForMigration = (
  backup: VegaBackup,
): {serialized: string; digest: string} => {
  const {createdAt, ...rest} = backup;
  // Serialize createdAt first so we can hash everything after it in-place
  // without retaining or rebuilding a second full backup string.
  const serialized = JSON.stringify({createdAt, ...rest});
  const prefix = `{"createdAt":${JSON.stringify(createdAt)},`;
  const start = serialized.startsWith(prefix) ? prefix.length : 0;
  return {
    serialized,
    digest: hashStringRange(serialized, start),
  };
};

export async function clearMigrationSnapshot(): Promise<void> {
  lastSyncedDigest = null;
  lastSyncedRevisionToken = null;
  lastSyncedHistoryRef = null;
  const native = getNativeModule();
  if (native?.clearMigrationSnapshot) {
    await native.clearMigrationSnapshot();
  }
}

const runMigrationSnapshotSync = async (force: boolean): Promise<boolean> => {
  if (!isMigrationProducer()) {
    return false;
  }
  const native = getNativeModule();
  if (!native?.writeMigrationSnapshot) {
    return false;
  }
  const revState = getMigrationRevisionState();
  if (
    !force &&
    revState !== null &&
    revState.token === lastSyncedRevisionToken &&
    revState.historyRef === lastSyncedHistoryRef
  ) {
    return false;
  }

  const backup = createBackup();
  // createLibraryBackup() -> getCollections() can lazily seed DEFAULT_COLLECTION
  // on first read, so snapshot the revision after createBackup() (before awaiting).
  const postBackupRev = getMigrationRevisionState();
  if (!hasUserDataToMigrate(backup)) {
    if (lastSyncedDigest !== '' || force) {
      await clearMigrationSnapshot();
      lastSyncedDigest = '';
    }
    if (postBackupRev !== null) {
      lastSyncedRevisionToken = postBackupRev.token;
      lastSyncedHistoryRef = postBackupRev.historyRef;
    }
    return false;
  }

  const maxBytes = getMaxSnapshotBytes();
  let {serialized, digest} = serializeBackupForMigration(backup);
  if (getUtf8ByteLength(serialized) > maxBytes) {
    if (backup.providers && (backup.providers.modules?.length ?? 0) > 0) {
      const trimmedBackup: VegaBackup = {
        ...backup,
        providers: {
          ...backup.providers,
          modules: [],
        },
      };
      ({serialized, digest} = serializeBackupForMigration(trimmedBackup));
    }
    const byteLength = getUtf8ByteLength(serialized);
    if (byteLength > maxBytes) {
      console.warn(
        `[Migration] Snapshot (${byteLength} bytes) exceeds ${maxBytes}-byte limit; skipping write`,
      );
      if (postBackupRev !== null) {
        lastSyncedRevisionToken = postBackupRev.token;
        lastSyncedHistoryRef = postBackupRev.historyRef;
      }
      return false;
    }
  }

  if (!force && digest === lastSyncedDigest) {
    if (postBackupRev !== null) {
      lastSyncedRevisionToken = postBackupRev.token;
      lastSyncedHistoryRef = postBackupRev.historyRef;
    }
    return false;
  }

  await native.writeMigrationSnapshot(serialized);
  lastSyncedDigest = digest;
  lastSyncedRevisionToken = postBackupRev?.token ?? null;
  lastSyncedHistoryRef = postBackupRev?.historyRef ?? null;
  return true;
};

export async function syncMigrationSnapshot(force = false): Promise<boolean> {
  cancelScheduledMigrationSnapshotSync();
  if (!isMigrationProducer()) {
    return false;
  }
  if (syncInFlight) {
    pendingFollowUpSync = {
      force: Boolean(pendingFollowUpSync?.force || force),
    };
    return syncInFlight;
  }

  const run = async (): Promise<boolean> => {
    let wrote = await runMigrationSnapshotSync(force);
    while (pendingFollowUpSync) {
      const next = pendingFollowUpSync;
      pendingFollowUpSync = null;
      if (await runMigrationSnapshotSync(next.force)) {
        wrote = true;
      }
    }
    return wrote;
  };

  syncInFlight = run().finally(() => {
    syncInFlight = null;
    pendingFollowUpSync = null;
  });
  return syncInFlight;
}

export const scheduleMigrationSnapshotSync = (delayMs = 350): (() => void) => {
  cancelScheduledMigrationSnapshotSync();
  if (!isMigrationProducer()) {
    return () => {};
  }
  const timer = setTimeout(() => {
    if (syncDebounceTimer === timer) {
      syncDebounceTimer = undefined;
    }
    syncMigrationSnapshot().catch(error =>
      console.warn('[Migration] Debounced snapshot sync failed:', error),
    );
  }, delayMs);
  syncDebounceTimer = timer;
  return () => {
    if (syncDebounceTimer === timer) {
      clearTimeout(timer);
      syncDebounceTimer = undefined;
    }
  };
};

export async function hasLegacyMigrationData(): Promise<boolean> {
  if (!isMigrationConsumer()) {
    return false;
  }
  const native = getNativeModule();
  if (!native?.hasLegacyMigrationSnapshot) {
    return false;
  }
  return Boolean(await native.hasLegacyMigrationSnapshot());
}

export async function readLegacyMigrationBackup(): Promise<VegaBackup | null> {
  if (!isMigrationConsumer()) {
    return null;
  }
  const native = getNativeModule();
  if (!native?.readLegacyMigrationSnapshot) {
    return null;
  }
  const raw = await native.readLegacyMigrationSnapshot();
  if (!raw) {
    return null;
  }
  const backup = parseBackup(raw);
  return hasUserDataToMigrate(backup) ? backup : null;
}

const isAppInactive = (): boolean =>
  AppState?.currentState === 'background' ||
  AppState?.currentState === 'inactive';

const waitForDialogSlotAndRetry = (): void => {
  if (
    cancelDialogSlotWait ||
    promptShownThisSession ||
    mainStorage.getBool(LEGACY_MIGRATION_HANDLED_KEY, false) ||
    !isMigrationConsumer()
  ) {
    return;
  }
  let cancelled = false;
  let unsubscribeStore: (() => void) | undefined;
  let appStateSub: {remove?: () => void} | undefined;

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    unsubscribeStore?.();
    appStateSub?.remove?.();
    if (cancelDialogSlotWait === stop) {
      cancelDialogSlotWait = null;
    }
  };

  const retryIfReady = () => {
    if (cancelled) return;
    if (
      promptShownThisSession ||
      mainStorage.getBool(LEGACY_MIGRATION_HANDLED_KEY, false) ||
      !isMigrationConsumer()
    ) {
      stop();
      return;
    }
    if (useAppDialogStore.getState().dialog !== undefined || isAppInactive()) {
      return;
    }
    stop();
    checkLegacyPackageMigration().catch(error =>
      console.warn('[Migration] Retry migration check failed:', error),
    );
  };

  cancelDialogSlotWait = stop;
  if (typeof useAppDialogStore.subscribe === 'function') {
    unsubscribeStore = useAppDialogStore.subscribe(retryIfReady);
  }
  if (typeof AppState?.addEventListener === 'function') {
    appStateSub = AppState.addEventListener('change', retryIfReady);
  }
  if (!unsubscribeStore && !appStateSub) {
    stop();
  }
};

export async function promptLegacyPackageMigration(options?: {
  manual?: boolean;
}): Promise<boolean> {
  const manual = Boolean(options?.manual);
  if (manual) {
    cancelPendingMigrationRetry();
  }
  if (migrationCheckInFlight || !isMigrationConsumer()) {
    return false;
  }
  migrationCheckInFlight = true;
  try {
    if (!manual) {
      if (mainStorage.getBool(LEGACY_MIGRATION_HANDLED_KEY, false)) {
        return false;
      }
      if (hasLocalUserData()) {
        mainStorage.setBool(LEGACY_MIGRATION_HANDLED_KEY, true);
        return false;
      }
      if (promptShownThisSession) {
        return false;
      }
      if (
        useAppDialogStore.getState().dialog !== undefined ||
        isAppInactive()
      ) {
        waitForDialogSlotAndRetry();
        return false;
      }
      if (!(await hasLegacyMigrationData())) {
        return false;
      }
    }

    let backup: VegaBackup | null = null;
    try {
      backup = await readLegacyMigrationBackup();
    } catch (error) {
      if (manual) {
        showAppDialog({
          title: 'Could not import data',
          message:
            error instanceof Error
              ? error.message
              : 'Failed to read data from the previous Vega app.',
          variant: 'error',
          actions: [{label: 'OK'}],
        });
      }
      return false;
    }

    if (!backup) {
      if (manual) {
        showAppDialog({
          title: 'No data found to import',
          message:
            'Open your previous Vega app once on this device so it can prepare your data, or import a backup file instead.',
          actions: [{label: 'OK'}],
        });
      }
      return false;
    }

    if (!manual) {
      if (
        mainStorage.getBool(LEGACY_MIGRATION_HANDLED_KEY, false) ||
        promptShownThisSession
      ) {
        return false;
      }
      if (hasLocalUserData()) {
        mainStorage.setBool(LEGACY_MIGRATION_HANDLED_KEY, true);
        return false;
      }
      if (
        useAppDialogStore.getState().dialog !== undefined ||
        isAppInactive()
      ) {
        waitForDialogSlotAndRetry();
        return false;
      }
    }

    cancelPendingMigrationRetry();
    promptShownThisSession = true;
    const labels = getPopulatedMigrationLabels(backup).join(', ');
    const isMergeContext = manual || hasLocalUserData();
    const message = isMergeContext
      ? `Found saved data from your previous Vega installation (${labels}). Merge it into this app? Existing settings, providers, and library items here will be kept.`
      : `Found saved data from your previous Vega installation (${labels}). Import it into this app?`;
    showAppDialog({
      title: 'Import data from Vega?',
      message,
      actions: [
        {
          label: manual ? 'Cancel' : 'Start fresh',
          onPress: () => {
            if (!manual) {
              mainStorage.setBool(LEGACY_MIGRATION_HANDLED_KEY, true);
            }
          },
        },
        {
          label: 'Import data',
          variant: 'primary',
          onPress: async () => {
            try {
              restoreBackup(backup, {mode: 'merge'});
              mainStorage.setBool(LEGACY_MIGRATION_HANDLED_KEY, true);
              Toast.show('Data imported', Toast.SHORT);
              await reloadAfterMigration();
            } catch (error) {
              await Promise.resolve();
              showAppDialog({
                title: 'Could not import data',
                message:
                  error instanceof Error
                    ? error.message
                    : 'Failed to restore migrated data.',
                variant: 'error',
                actions: [{label: 'OK'}],
              });
            }
          },
        },
      ],
    });
    return true;
  } finally {
    migrationCheckInFlight = false;
  }
}

export const checkLegacyPackageMigration = (): Promise<boolean> =>
  promptLegacyPackageMigration({manual: false});
