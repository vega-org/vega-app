import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const rawMockValues = new Map<string, unknown>();
let mockRevisionCounter = 0;
let mockClearedAt = 0;
const mockKeyRevisions = new Map<string, number>();
const mockValues = {
  has: (key: string) => rawMockValues.has(key),
  get: (key: string) => rawMockValues.get(key),
  set: (key: string, value: unknown) => {
    rawMockValues.set(key, value);
    mockKeyRevisions.set(key, ++mockRevisionCounter);
    return mockValues;
  },
  delete: (key: string) => {
    const deleted = rawMockValues.delete(key);
    mockKeyRevisions.set(key, ++mockRevisionCounter);
    return deleted;
  },
  clear: () => {
    rawMockValues.clear();
    mockKeyRevisions.clear();
    mockClearedAt = ++mockRevisionCounter;
  },
};
const mockProgress = new Map<string, {position: number; duration: number}>();
let mockProgressVersion = 0;
const mockHistoryState = {items: [] as any[]};
const mockContentState = {
  provider: {value: ''} as any,
  setProvider: jest.fn((provider: any) => {
    mockContentState.provider = provider;
  }),
  setInstalledProviders: jest.fn(),
};
const mockLibraryState = {watchList: [] as any[], collections: [] as any[]};
const mockDialogState: {dialog?: any} = {dialog: undefined};
const mockDialogListeners = new Set<() => void>();
const setMockDialog = (dialog: any) => {
  mockDialogState.dialog = dialog;
  mockDialogListeners.forEach(listener => listener());
};

const mockWriteMigrationSnapshot = jest.fn(async (_json: string) => true);
const mockClearMigrationSnapshot = jest.fn(async () => true);
const mockHasLegacyMigrationSnapshot = jest.fn(async () => false);
const mockReadLegacyMigrationSnapshot = jest.fn<() => Promise<string | null>>(
  async () => null,
);

const mockNativeModule: {
  packageName: string;
  legacyPackageName: string;
  maxSnapshotBytes?: number;
  writeMigrationSnapshot: typeof mockWriteMigrationSnapshot;
  clearMigrationSnapshot: typeof mockClearMigrationSnapshot;
  hasLegacyMigrationSnapshot: typeof mockHasLegacyMigrationSnapshot;
  readLegacyMigrationSnapshot: typeof mockReadLegacyMigrationSnapshot;
} = {
  packageName: 'com.vega',
  legacyPackageName: 'com.vega',
  maxSnapshotBytes: undefined,
  writeMigrationSnapshot: mockWriteMigrationSnapshot,
  clearMigrationSnapshot: mockClearMigrationSnapshot,
  hasLegacyMigrationSnapshot: mockHasLegacyMigrationSnapshot,
  readLegacyMigrationSnapshot: mockReadLegacyMigrationSnapshot,
};

const mockDevReload = jest.fn();
const mockUpdatesReloadAsync = jest.fn(async () => {});
const mockToastShow = jest.fn();
const mockUpdates = {
  isEnabled: false,
  reloadAsync: () => mockUpdatesReloadAsync(),
};

const RN = require('react-native');
RN.Platform.OS = 'android';
RN.NativeModules.VegaDataMigration = mockNativeModule;

jest.mock('../src/platform/feedback', () => ({
  Toast: {
    show: (...args: unknown[]) => mockToastShow(...args),
    SHORT: 0,
    LONG: 1,
  },
}));
jest.mock('expo-updates', () => ({
  __esModule: true,
  get isEnabled() {
    return mockUpdates.isEnabled;
  },
  reloadAsync: () => mockUpdatesReloadAsync(),
}));
jest.mock('expo-document-picker', () => ({getDocumentAsync: jest.fn()}));
jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {},
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));

jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {
    getRevision: (key: string) => mockKeyRevisions.get(key) ?? mockClearedAt,
    hasKey: (key: string) => mockValues.has(key),
    getBool: (key: string, defaultValue = false) =>
      mockValues.has(key) ? Boolean(mockValues.get(key)) : defaultValue,
    setBool: (key: string, value: boolean) => mockValues.set(key, value),
    getString: (key: string) => mockValues.get(key),
    setString: (key: string, value: string) => mockValues.set(key, value),
    getNumber: (key: string) => mockValues.get(key),
    setNumber: (key: string, value: number) => mockValues.set(key, value),
    getObject: (key: string) => mockValues.get(key),
    setObject: (key: string, value: unknown) => mockValues.set(key, value),
    getArray: (key: string) => mockValues.get(key),
    setArray: (key: string, value: unknown[]) => mockValues.set(key, value),
    delete: (key: string) => mockValues.delete(key),
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('../src/lib/storage/WatchProgressStorage', () => ({
  watchProgressStorage: {
    getVersion: () => mockProgressVersion,
    getProgress: (key: string) => mockProgress.get(key) ?? null,
    getAllProgress: () => Object.fromEntries(mockProgress),
    setAllProgress: (
      entries: Record<string, {position: number; duration: number}>,
    ) => {
      Object.entries(entries).forEach(([key, value]) =>
        mockProgress.set(key, value),
      );
      mockProgressVersion += 1;
    },
  },
}));

jest.mock('../src/lib/zustand/contentStore', () => ({
  __esModule: true,
  default: {getState: () => mockContentState},
}));

jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: {setState: jest.fn()},
}));

jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true,
  default: {
    setState: (state: {watchList: any[]; collections: any[]}) => {
      mockLibraryState.watchList = state.watchList;
      mockLibraryState.collections = state.collections;
    },
  },
}));

jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {
    getState: () => mockHistoryState,
    setState: (state: {items: any[]}) => {
      mockHistoryState.items = state.items;
    },
  },
}));

jest.mock('../src/lib/zustand/followedShowsStore', () => ({
  __esModule: true,
  default: {getState: () => ({reloadFromStorage: jest.fn()})},
  syncEpisodeCheckSchedule: jest.fn(async () => {}),
}));

const mockShowAppDialog = jest.fn((dialog: any) => {
  setMockDialog(dialog);
});
jest.mock('../src/lib/zustand/appDialogStore', () => ({
  __esModule: true,
  default: {
    getState: () => mockDialogState,
    subscribe: (listener: () => void) => {
      mockDialogListeners.add(listener);
      return () => mockDialogListeners.delete(listener);
    },
  },
  showAppDialog: (dialog: any) => mockShowAppDialog(dialog),
}));

import * as backupModule from '../src/lib/backup';
import {BACKUP_VERSION, parseBackup} from '../src/lib/backup';
import {createDefaultFeedCatalogs} from '../src/lib/feed/feedDefaults';
import {FEED_CATALOGS_KEY, FEED_DEFAULTS_SEEDED_KEY, FEED_SETTINGS_KEY} from '../src/lib/feed/feedTypes';
import {
  FollowedShowsKeys,
  followedShowsStorage,
} from '../src/lib/storage/FollowedShowsStorage';
import {
  cancelPendingMigrationRetry,
  cancelScheduledMigrationSnapshotSync,
  checkLegacyPackageMigration,
  clearMigrationSnapshot,
  isMigrationConsumer,
  isMigrationProducer,
  LEGACY_MIGRATION_HANDLED_KEY,
  promptLegacyPackageMigration,
  resetMigrationStateForTests,
  scheduleMigrationSnapshotSync,
  syncMigrationSnapshot,
} from '../src/lib/packageMigration';

const sampleProvider = {
  value: 'vega',
  display_name: 'Vega',
  type: 'global',
  installed: true,
  disabled: false,
  version: '1.0.0',
  icon: '',
  source: {author: 'vega', url: 'https://example.com'},
};

const sampleSnapshot = JSON.stringify({
  app: 'vega',
  version: BACKUP_VERSION,
  createdAt: '2026-11-26T00:00:00.000Z',
  settings: {hapticFeedback: false},
  providers: {
    installed: [sampleProvider],
    sources: [{author: 'vega', url: 'https://example.com'}],
    modules: [],
  },
  library: {
    items: [
      {
        title: 'Saved Title',
        poster: '',
        link: 'https://example.com/title',
        provider: 'vega',
      },
    ],
    collections: [],
  },
  followedShows: {
    shows: [
      {
        id: 'vega::https://example.com/show',
        link: 'https://example.com/show',
        provider: 'vega',
        providerName: 'Vega',
        title: 'Followed Series',
        poster: '',
        seasonTitle: 'Season 1',
        seasonIndex: 0,
        knownEpisodeKeys: ['ep1'],
        knownEpisodeTitles: ['Episode 1'],
        knownEpisodeCount: 1,
        createdAt: 100,
        updatedAt: 200,
      },
    ],
  },
});

describe('packageMigration', () => {
  beforeEach(() => {
    RN.Platform.OS = 'android';
    RN.NativeModules.VegaDataMigration = mockNativeModule;
    mockNativeModule.packageName = 'com.vega';
    mockNativeModule.legacyPackageName = 'com.vega';
    mockNativeModule.maxSnapshotBytes = undefined;
    mockValues.clear();
    mockProgress.clear();
    mockProgressVersion = 0;
    mockHistoryState.items = [];
    mockLibraryState.watchList = [];
    mockLibraryState.collections = [];
    mockContentState.provider = {value: ''};
    mockDialogListeners.clear();
    mockDialogState.dialog = undefined;
    mockUpdates.isEnabled = false;
    jest.useRealTimers();
    resetMigrationStateForTests();
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(RN.DevSettings, 'reload').mockImplementation(mockDevReload);
  });

  describe('producer (com.vega)', () => {
    it('writes, deduplicates across createdAt changes, updates on changes, and clears when empty', async () => {
      expect(isMigrationProducer()).toBe(true);
      expect(isMigrationConsumer()).toBe(false);

      // Default collection alone counts as empty (clears any stale snapshot once)
      mockValues.set('library-collections', [
        {id: 'watchlist', name: 'Watchlist', icon: 'bookmark', createdAt: 0, updatedAt: 0},
      ]);
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockWriteMigrationSnapshot).not.toHaveBeenCalled();
      expect(mockClearMigrationSnapshot).toHaveBeenCalledTimes(1);

      // Subsequent empty sync is skipped once already cleared
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockClearMigrationSnapshot).toHaveBeenCalledTimes(1);

      // Populating user data writes snapshot
      mockValues.set('hapticFeedback', false);
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);
      const written = parseBackup(mockWriteMigrationSnapshot.mock.calls[0][0]);
      expect(written.settings).toEqual({hapticFeedback: false});

      // Repeat sync without data changes is deduplicated (ignores createdAt)
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);

      // Changing data triggers a fresh snapshot write
      mockValues.set('installedProviders', [sampleProvider]);
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(2);

      // Clearing all data deletes the stale snapshot
      mockValues.clear();
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockClearMigrationSnapshot).toHaveBeenCalledTimes(2);
    });

    it('skips createBackup via revision checks and updates when tracked state changes', async () => {
      mockValues.set('hapticFeedback', false);
      const createBackupSpy = jest.spyOn(backupModule, 'createBackup');

      expect(await syncMigrationSnapshot()).toBe(true);
      expect(createBackupSpy).toHaveBeenCalledTimes(1);

      // Unchanged revisions skip createBackup entirely.
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(createBackupSpy).toHaveBeenCalledTimes(1);

      // Writing an untracked key does not trigger createBackup.
      mockValues.set('manifestCache', [{value: 'ignored'}]);
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(createBackupSpy).toHaveBeenCalledTimes(1);

      // Updating watchProgressStorage version triggers a sync.
      mockProgress.set('ep1', {position: 12, duration: 100});
      mockProgressVersion += 1;
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(createBackupSpy).toHaveBeenCalledTimes(2);

      // Changing selected provider in contentStore triggers a sync.
      mockContentState.provider = sampleProvider;
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(createBackupSpy).toHaveBeenCalledTimes(3);
    });

    it('ignores built-in catalogs alone but snapshots standalone Feed changes', async () => {
      const defaults = createDefaultFeedCatalogs();
      mockValues.set(FEED_CATALOGS_KEY, defaults);
      mockValues.set(FEED_DEFAULTS_SEEDED_KEY, true);
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockWriteMigrationSnapshot).not.toHaveBeenCalled();

      const settings = {showHero: true, showSearch: false};
      mockValues.set(FEED_SETTINGS_KEY, settings);
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(parseBackup(mockWriteMigrationSnapshot.mock.calls[0][0]).feed?.settings).toEqual(settings);
      expect(await syncMigrationSnapshot()).toBe(false);

      mockValues.delete(FEED_SETTINGS_KEY);
      expect(await syncMigrationSnapshot()).toBe(false);
      const custom = {...defaults[0], id: 'custom'};
      mockValues.set(FEED_CATALOGS_KEY, [...defaults, custom]);
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(parseBackup(mockWriteMigrationSnapshot.mock.calls[1][0]).feed?.catalogs).toContainEqual(custom);
    });

    it('updates the snapshot when auto download or feed settings change', async () => {
      const show = JSON.parse(sampleSnapshot).followedShows.shows[0];
      mockValues.set(FollowedShowsKeys.SHOWS, [show]);
      expect(await syncMigrationSnapshot()).toBe(true);
      const lastWritten = () =>
        parseBackup(mockWriteMigrationSnapshot.mock.calls.at(-1)![0]);

      followedShowsStorage.setAutoDownload(show.id, true);
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(lastWritten().followedShows?.autoDownloadIds).toEqual([show.id]);

      mockValues.set(FEED_SETTINGS_KEY, {showHero: true, showSearch: false});
      expect(await syncMigrationSnapshot()).toBe(true);
      expect(lastWritten().feed?.settings).toEqual({
        showHero: true,
        showSearch: false,
      });
    });

    it('debounces scheduled syncs and cancels them on immediate sync', async () => {
      jest.useFakeTimers();
      mockValues.set('hapticFeedback', false);

      scheduleMigrationSnapshotSync(300);
      scheduleMigrationSnapshotSync(300);
      jest.advanceTimersByTime(299);
      await Promise.resolve();
      expect(mockWriteMigrationSnapshot).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);

      // Immediate sync cancels a pending debounced timer.
      mockValues.set('hapticFeedback', true);
      scheduleMigrationSnapshotSync(300);
      cancelScheduledMigrationSnapshotSync();
      jest.advanceTimersByTime(300);
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);

      expect(await syncMigrationSnapshot()).toBe(true);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(2);
    });

    it('strips cached provider modules to fit maxSnapshotBytes and skips write if still oversized', async () => {
      mockNativeModule.maxSnapshotBytes = 650;
      mockValues.set('installedProviders', [sampleProvider]);
      mockValues.set('providerModules', [
        {
          value: 'vega',
          sourceAuthor: 'vega',
          version: '1.0.0',
          modules: {posts: 'x'.repeat(600)},
          cachedAt: 1,
        },
      ]);

      expect(await syncMigrationSnapshot()).toBe(true);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);
      const written = parseBackup(mockWriteMigrationSnapshot.mock.calls[0][0]);
      expect(written.providers?.modules).toEqual([]);

      // When even the core payload exceeds maxSnapshotBytes, write is skipped.
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockNativeModule.maxSnapshotBytes = 120;
      expect(await syncMigrationSnapshot(true)).toBe(false);
      expect(mockWriteMigrationSnapshot).toHaveBeenCalledTimes(1);
      expect(warnSpy).toHaveBeenCalled();
    });

    it('never prompts for legacy migration on com.vega', async () => {
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(sampleSnapshot);
      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();
    });
  });

  describe('consumer (renamed package)', () => {
    beforeEach(() => {
      mockNativeModule.packageName = 'vega.app';
    });

    it('offers a Feed-only snapshot and imports settings after confirmation', async () => {
      const settings = {showHero: false, showSearch: true};
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(JSON.stringify({
        app: 'vega', version: BACKUP_VERSION, createdAt: new Date().toISOString(),
        feed: {catalogs: [], settings},
      }));
      expect(await checkLegacyPackageMigration()).toBe(true);
      const dialog = mockShowAppDialog.mock.calls[0][0];
      expect(dialog.message).toContain('(feed)');
      expect(mockValues.get(FEED_SETTINGS_KEY)).toBeUndefined();
      await dialog.actions[1].onPress();
      expect(mockValues.get(FEED_SETTINGS_KEY)).toEqual(settings);
      expect(mockDevReload).toHaveBeenCalled();
    });

    it('never writes snapshots and asks explicit user confirmation before importing data', async () => {
      expect(isMigrationProducer()).toBe(false);
      expect(isMigrationConsumer()).toBe(true);
      expect(await syncMigrationSnapshot()).toBe(false);
      expect(mockWriteMigrationSnapshot).not.toHaveBeenCalled();

      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(sampleSnapshot);

      expect(await checkLegacyPackageMigration()).toBe(true);
      expect(mockShowAppDialog).toHaveBeenCalledTimes(1);

      // Strictly obeys AGENTS.md: nothing is restored before user explicitly confirms
      expect(mockValues.get('installedProviders')).toBeUndefined();
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBeUndefined();

      const dialog = mockShowAppDialog.mock.calls[0][0];
      expect(dialog.title).toBe('Import data from Vega?');
      expect(dialog.message).toContain('settings');
      expect(dialog.message).toContain('library');
      expect(dialog.message).toContain('providers');
      expect(dialog.message).toContain('followed shows');
      expect(dialog.actions.map((a: any) => a.label)).toEqual([
        'Start fresh',
        'Import data',
      ]);

      // Confirming restores all sections, marks handled, and reloads the app
      await dialog.actions[1].onPress();
      expect(mockValues.get('hapticFeedback')).toBe(false);
      expect(mockValues.get('installedProviders')).toEqual([sampleProvider]);
      expect(mockValues.get('watchlist')).toHaveLength(1);
      expect(mockValues.get('followed-shows')).toHaveLength(1);
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBe(true);
      expect(mockToastShow).toHaveBeenCalledWith('Data imported', 0);
      expect(mockDevReload).toHaveBeenCalledWith('Legacy data migrated');
    });

    it('marks handled without restoring when user chooses Start fresh', async () => {
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(sampleSnapshot);

      expect(await checkLegacyPackageMigration()).toBe(true);
      const dialog = mockShowAppDialog.mock.calls[0][0];
      dialog.actions[0].onPress();

      expect(mockValues.get('installedProviders')).toBeUndefined();
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBe(true);

      resetMigrationStateForTests();
      mockShowAppDialog.mockClear();
      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();
    });

    it('skips prompting and marks handled when local app already has user data', async () => {
      mockValues.set('installedProviders', [sampleProvider]);
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);

      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBe(true);
    });

    it('does not mark handled when no snapshot is available yet or another dialog is open', async () => {
      mockHasLegacyMigrationSnapshot.mockResolvedValue(false);
      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBeUndefined();

      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockDialogState.dialog = {title: 'Other dialog'};
      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockValues.get(LEGACY_MIGRATION_HANDLED_KEY)).toBeUndefined();
      expect(mockShowAppDialog).not.toHaveBeenCalled();
      cancelPendingMigrationRetry();
    });

    it('merges into existing local data instead of overwriting during manual migration', async () => {
      const localProvider = {...sampleProvider, version: '2.0.0'};
      const legacyOnlyProvider = {
        ...sampleProvider,
        value: 'legacyOnly',
        display_name: 'Legacy Only',
      };
      mockValues.set('hapticFeedback', true);
      mockValues.set('installedProviders', [localProvider]);
      mockValues.set('providerSources', [{author: 'local', url: 'https://local.test', isDefault: true}]);
      mockValues.set('watchlist', [
        {title: 'Local Title', poster: '', link: 'https://example.com/local', provider: 'vega'},
      ]);
      mockContentState.provider = localProvider;

      mockReadLegacyMigrationSnapshot.mockResolvedValue(
        JSON.stringify({
          app: 'vega',
          version: BACKUP_VERSION,
          createdAt: '2026-11-26T00:00:00.000Z',
          settings: {hapticFeedback: false, subtitleFontSize: 20},
          providers: {
            installed: [legacyOnlyProvider],
            sources: [{author: 'vega', url: 'https://example.com', isDefault: true}],
            modules: [],
            selected: legacyOnlyProvider,
          },
          library: {
            items: [],
            collections: [],
          },
        }),
      );

      expect(await promptLegacyPackageMigration({manual: true})).toBe(true);
      const dialog = mockShowAppDialog.mock.calls[0][0];
      expect(dialog.message).toContain('Merge it into this app?');
      await dialog.actions[1].onPress();

      expect(mockValues.get('hapticFeedback')).toBe(true);
      expect(mockValues.get('subtitleFontSize')).toBe(20);
      expect(mockValues.get('installedProviders')).toEqual([
        localProvider,
        legacyOnlyProvider,
      ]);
      expect(mockContentState.provider).toEqual(localProvider);
      expect(mockValues.get('watchlist')).toEqual([
        {title: 'Local Title', poster: '', link: 'https://example.com/local', provider: 'vega'},
      ]);
    });

    it('retries startup migration when another dialog closes and respects cancelPendingMigrationRetry', async () => {
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(sampleSnapshot);
      mockDialogState.dialog = {title: 'Startup notice'};

      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();

      // Dismissing the blocking dialog triggers the retry cleanly.
      setMockDialog(undefined);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      expect(mockShowAppDialog).toHaveBeenCalledTimes(1);
      expect(mockShowAppDialog.mock.calls[0][0].title).toBe('Import data from Vega?');

      // Cancelling retry prevents triggering after later dismissal; mid-read dialog
      // opening also defers cleanly until closed.
      resetMigrationStateForTests();
      mockShowAppDialog.mockClear();
      mockDialogState.dialog = undefined;
      let resolveRead!: (value: string | null) => void;
      mockReadLegacyMigrationSnapshot.mockImplementation(
        () =>
          new Promise<string | null>(resolve => {
            resolveRead = resolve;
          }),
      );
      const pending = checkLegacyPackageMigration();
      await Promise.resolve();
      await Promise.resolve();
      setMockDialog({title: 'Opened during read'});
      resolveRead(sampleSnapshot);
      expect(await pending).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();

      cancelPendingMigrationRetry();
      setMockDialog(undefined);
      for (let i = 0; i < 8; i += 1) await Promise.resolve();
      expect(mockShowAppDialog).not.toHaveBeenCalled();
    });

    it('handles corrupted snapshot gracefully in both automatic and manual flows', async () => {
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue('{not valid json');

      expect(await checkLegacyPackageMigration()).toBe(false);
      expect(mockShowAppDialog).not.toHaveBeenCalled();

      expect(await promptLegacyPackageMigration({manual: true})).toBe(false);
      expect(mockShowAppDialog).toHaveBeenCalledTimes(1);
      expect(mockShowAppDialog.mock.calls[0][0].variant).toBe('error');
    });

    it('uses clearMigrationSnapshot and supports Updates.reloadAsync when enabled', async () => {
      await clearMigrationSnapshot();
      expect(mockClearMigrationSnapshot).toHaveBeenCalledTimes(1);

      mockUpdates.isEnabled = true;
      mockHasLegacyMigrationSnapshot.mockResolvedValue(true);
      mockReadLegacyMigrationSnapshot.mockResolvedValue(sampleSnapshot);
      expect(await checkLegacyPackageMigration()).toBe(true);
      await mockShowAppDialog.mock.calls[0][0].actions[1].onPress();
      expect(mockUpdatesReloadAsync).toHaveBeenCalledTimes(1);
      expect(mockDevReload).not.toHaveBeenCalled();
    });
  });
});
