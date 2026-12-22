import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

type Listener = (state: any) => void;

const mockCreateStore = (initial: Record<string, unknown>) => {
  let state: any = {...initial};
  const listeners: Listener[] = [];
  return {
    getState: () => state,
    setState: (partial: Record<string, unknown> | ((s: any) => Record<string, unknown>)) => {
      const update = typeof partial === 'function' ? partial(state) : partial;
      state = {...state, ...update};
      listeners.forEach(listener => listener(state));
    },
    subscribe: (listener: Listener) => {
      listeners.push(listener);
      return () => {
        const idx = listeners.indexOf(listener);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    },
  };
};

jest.mock('expo-crypto', () => ({randomUUID: () => 'mobile-cutover-device'}));

jest.mock('../src/lib/storage/StorageService', () => {
  const makeStorage = () => {
    const values = new Map<string, unknown>();
    return {
      values,
      getString: (k: string) => values.get(k),
      setString: (k: string, v: unknown) => values.set(k, v),
      getNumber: (k: string) => values.get(k),
      setNumber: (k: string, v: unknown) => values.set(k, v),
      getBool: (k: string, fallback = false) => (values.has(k) ? values.get(k) : fallback),
      setBool: (k: string, v: unknown) => values.set(k, v),
      getObject: (k: string) => values.get(k),
      setObject: (k: string, v: unknown) => values.set(k, JSON.parse(JSON.stringify(v))),
      getArray: (k: string) => values.get(k),
      setArray: (k: string, v: unknown) => values.set(k, JSON.parse(JSON.stringify(v))),
      delete: (k: string) => values.delete(k),
      clear: () => values.clear(),
    };
  };
  return {mainStorage: makeStorage(), cacheStorage: makeStorage()};
});

const mockProgress = new Map<string, {position: number; duration: number}>();
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isSyncEnabled: () => false,
    getDownloadLocationConfig: () => ({type: 'saf', uri: 'content://tree'}),
  },
  watchProgressStorage: {
    resolveKey: (k: string) => k,
    setProgress: (k: string, position: number, duration: number) => {
      mockProgress.set(k, {position, duration});
    },
    getAllProgress: () => Object.fromEntries(mockProgress.entries()),
    clearAllProgress: () => mockProgress.clear(),
  },
}));

jest.mock('../src/lib/storage/WatchListStorage', () => {
  const {mainStorage} = require('../src/lib/storage/StorageService');
  return {
    WatchListKeys: {WATCH_LIST: 'watchlist', COLLECTIONS: 'collections'},
    watchListStorage: {
      getWatchList: () => mainStorage.getArray('watchlist') || [],
      getCollections: () => mainStorage.getArray('collections') || [],
      saveCollections: (cols: unknown[]) => {
        mainStorage.setArray('collections', cols);
        return cols;
      },
    },
  };
});

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri?: string) => uri?.split('/').pop() || '',
  isSafDownloadLocation: () => true,
}));

jest.mock('../src/lib/sync/mobileManifestStorage', () => ({
  isSupportedSyncLocation: () => false,
  readMobileSyncManifests: jest.fn(async () => []),
  resolveMobileSyncFileWithLegacyFallback: jest.fn(async () => null),
  writeMobileSyncManifest: jest.fn(async () => true),
}));

jest.mock('../src/lib/zustand/downloadsStore', () => {
  const store = mockCreateStore({downloads: {}});
  const state = store.getState();
  state.removeDownload = (id: string) => {
    const downloads = {...store.getState().downloads};
    delete downloads[id];
    store.setState({downloads});
  };
  return {__esModule: true, default: store};
});

jest.mock('../src/lib/zustand/continueWatchingStore', () => {
  const store = mockCreateStore({items: []});
  const state = store.getState();
  state.removeItem = (id: string) => {
    store.setState({
      items: store.getState().items.filter((item: any) => item.id !== id),
    });
  };
  return {__esModule: true, default: store};
});

jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true,
  default: mockCreateStore({watchList: [], collections: []}),
}));

import {SqliteSyncLibraryRepository, type SqliteDriver, type SqlParam} from '../src/lib/sync/v2';

type NodeDatabaseSync = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: Array<string | number | null>): {changes: number};
    get(...params: Array<string | number | null>): unknown;
    all(...params: Array<string | number | null>): unknown[];
  };
  close(): void;
};

function createNodeSqliteDriver(dbPath: string): () => Promise<SqliteDriver> {
  return async () => {
    const sqlite = (process as unknown as {
      getBuiltinModule?: (id: string) => {DatabaseSync: new (p: string) => NodeDatabaseSync};
    }).getBuiltinModule?.('node:sqlite');
    if (!sqlite?.DatabaseSync) {
      throw new Error('node:sqlite DatabaseSync unavailable');
    }
    const db = new sqlite.DatabaseSync(dbPath);
    const normalize = (params?: SqlParam[]) =>
      (params ?? []).map(p => (p === undefined ? null : p));
    return {
      exec: async sql => {
        db.exec(sql);
      },
      run: async (sql, params) => {
        const res = db.prepare(sql).run(...normalize(params));
        return {changes: Number(res.changes || 0)};
      },
      getFirst: async <T>(sql: string, params?: SqlParam[]) => {
        const row = db.prepare(sql).get(...normalize(params));
        return row == null ? null : (row as T);
      },
      getAll: async <T>(sql: string, params?: SqlParam[]) =>
        db.prepare(sql).all(...normalize(params)) as T[],
      close: async () => {
        db.close();
      },
    };
  };
}

const tempDirs: string[] = [];
function makeDbPath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-cutover-'));
  tempDirs.push(dir);
  return path.join(dir, 'vega-sync.sqlite');
}

function loadSyncModule() {
  jest.resetModules();
  return {
    mainStorage: require('../src/lib/storage/StorageService').mainStorage,
    downloads: require('../src/lib/zustand/downloadsStore').default,
    continueWatching: require('../src/lib/zustand/continueWatchingStore').default,
    watchList: require('../src/lib/zustand/watchListStore').default,
    sync: require('../src/lib/sync/syncService') as typeof import('../src/lib/sync/syncService'),
  };
}

function makeCwItem(index: number) {
  return {
    id: `show-${index}`,
    title: `Show ${index}`,
    episode: {id: `ep-${index}`, title: `Ep ${index}`, link: `/ep/${index}`, sourceLink: `/src/${index}`},
    type: 'series',
    providerValue: 'prov-a',
    infoUrl: `/show/${index}`,
    position: 120,
    duration: 1800,
    updatedAt: 1700000000000 + index * 1000,
  };
}

describe('mobile Sync V2 live cutover', () => {
  beforeEach(() => {
    mockProgress.clear();
  });

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      try {
        fs.rmSync(dir, {recursive: true, force: true});
      } catch {
        // Ignore cleanup errors on Windows.
      }
    }
  });

  it('retains 65 items across 30-item trims, handles deletes, collections, local download suppression, restore and erase', async () => {
    const dbPath = makeDbPath();
    const m = loadSyncModule();
    const repo = new SqliteSyncLibraryRepository({openDriver: createNodeSqliteDriver(dbPath)});

    m.sync.setSyncV2RepositoryForTests(repo);
    await m.sync.initializeSyncService();
    await m.sync.flushSyncV2BridgeForTests();

    // Insert 65 items through the 30-item capped Continue Watching store.
    for (let i = 0; i < 65; i += 1) {
      const current = m.continueWatching.getState().items;
      const next = [makeCwItem(i), ...current]
        .sort((a: any, b: any) => b.updatedAt - a.updatedAt)
        .slice(0, 30);
      m.continueWatching.setState({items: next});
    }
    await m.sync.flushSyncV2BridgeForTests();
    await repo.close();

    // Reopen and verify all 65 entries survived without any deletion tombstones.
    const reopened = new SqliteSyncLibraryRepository({openDriver: createNodeSqliteDriver(dbPath)});
    try {
      const counts = await reopened.getLibraryCounts();
      expect(counts.historyTotal).toBe(65);
      expect(counts.deletions).toBe(0);

      const page1 = await reopened.readHistoryPage({limit: 25});
      expect(page1.items).toHaveLength(25);
      expect(page1.hasMore).toBe(true);
      const last1 = page1.items[page1.items.length - 1];
      const page2 = await reopened.readHistoryPage({
        after: {lastPlayedMs: last1.lastPlayedMs, entryKey: last1.entryKey},
        limit: 25,
      });
      expect(page2.items).toHaveLength(25);
      expect(page2.hasMore).toBe(true);
      const last2 = page2.items[page2.items.length - 1];
      const page3 = await reopened.readHistoryPage({
        after: {lastPlayedMs: last2.lastPlayedMs, entryKey: last2.entryKey},
        limit: 25,
      });
      expect(page3.items).toHaveLength(15);
      expect(page3.hasMore).toBe(false);

      // Re-attach reopened repo to live stores for explicit mutations.
      m.sync.setSyncV2RepositoryForTests(reopened);

      // Continue Watching dismissal hides from Continue Watching without deleting full history.
      m.continueWatching.getState().removeItem('show-64');
      await m.sync.flushSyncV2BridgeForTests();
      expect((await reopened.getLibraryCounts()).historyTotal).toBe(65);
      expect((await reopened.getLibraryCounts()).historyVisible).toBe(64);
      expect((await reopened.getLibraryCounts()).deletions).toBe(0);
      expect((await reopened.readContinueWatching(100)).some(r => r.link === '/show/64')).toBe(false);
      expect((await reopened.readHistoryPage({limit: 100, includeHidden: true})).items.some(r => r.link === '/show/64')).toBe(true);

      // Explicit history delete removes the entry and records a deletion tombstone.
      await reopened.deleteHistory('prov-a:/src/64');
      expect((await reopened.getLibraryCounts()).historyTotal).toBe(64);
      expect((await reopened.getLibraryCounts()).deletions).toBe(1);

      // Independent watchlist & collections + collection delete preserving watchlist title.
      const col1 = {id: 'c1', name: 'Watchlist', icon: 'bookmark', createdAt: 1, updatedAt: 1};
      const col2 = {id: 'c2', name: 'Sci-Fi', icon: 'rocket', createdAt: 2, updatedAt: 2};
      const wl = {
        title: 'Arrival',
        poster: 'a.jpg',
        link: '/movie/arrival',
        provider: 'prov-a',
        collections: ['c1', 'c2'],
        updatedAt: 100,
      };
      m.mainStorage.setArray('watchlist', [wl]);
      m.mainStorage.setArray('collections', [col1, col2]);
      m.watchList.setState({watchList: [wl], collections: [col1, col2]});
      await m.sync.flushSyncV2BridgeForTests();
      expect((await reopened.readWatchlistPage()).items[0].collectionIds).toEqual(['c1', 'c2']);

      const wlAfter = [{...wl, collections: ['c1'], updatedAt: 200}];
      m.mainStorage.setArray('watchlist', wlAfter);
      m.mainStorage.setArray('collections', [col1]);
      m.watchList.setState({watchList: wlAfter, collections: [col1]});
      await m.sync.flushSyncV2BridgeForTests();
      expect((await reopened.readCollections()).map(c => c.id)).toEqual(['c1']);
      expect((await reopened.readWatchlistPage()).items).toHaveLength(1);
      expect((await reopened.readWatchlistPage()).items[0].collectionIds).toEqual(['c1']);

      // Completed download removal suppresses local_file ONLY (asset intact, no asset deletion change).
      const dl = {
        id: 'dl-1',
        title: 'Arrival',
        type: 'movie',
        provider: 'prov-a',
        infoUrl: '/movie/arrival',
        filePath: 'content://tree/Arrival.mp4',
        finalDocumentUri: 'content://tree/Arrival.mp4',
        url: 'https://cdn.invalid/signed?secret=123',
        headers: {Authorization: 'Bearer SECRET'},
        totalBytes: 2048,
        downloadedBytes: 2048,
        status: 'completed',
        completedAt: 100,
        updatedAt: 100,
      };
      m.downloads.setState({downloads: {'dl-1': dl}});
      await m.sync.flushSyncV2BridgeForTests();
      const changesBeforeRemove = (await reopened.readChangesSince('assets', 0)).changes.length;
      m.downloads.getState().removeDownload('dl-1');
      await m.sync.flushSyncV2BridgeForTests();
      const changesAfterRemove = (await reopened.readChangesSince('assets', 0)).changes.length;
      expect(changesAfterRemove).toBe(changesBeforeRemove);
      const assetsPage = await reopened.readAssetsPage();
      expect(assetsPage.items).toHaveLength(1);
      expect(assetsPage.items[0].localFile?.availability).toBe('suppressed');
      expect(assetsPage.items[0].localFile?.suppressedAutoDownload).toBe(true);

      // Clear watch progress clears SQLite progress and creates a clear marker.
      m.sync.clearSyncedWatchProgress();
      await m.sync.flushSyncV2BridgeForTests();
      expect((await reopened.getLibraryCounts()).progress).toBe(0);
      expect((await reopened.getLibraryCounts()).clearMarkers).toBe(1);

      // Settings-only import preserves both the library and pairing identity.
      const beforeRestoreMeta = await reopened.getMeta();
      const beforeRestoreCounts = await reopened.getLibraryCounts();
      const backup = {app: 'vega' as const, version: 2, createdAt: new Date(0).toISOString()};
      const restoreLegacy = jest.fn();
      await m.sync.reconcileSyncV2AfterBackupRestore({...backup, settings: {}}, restoreLegacy);
      expect(restoreLegacy).toHaveBeenCalledTimes(1);
      expect(await reopened.getMeta()).toEqual(beforeRestoreMeta);
      expect(await reopened.getLibraryCounts()).toEqual(beforeRestoreCounts);

      // A complete library restore rotates trust and keeps the durable rows.
      const durableLibrary = await reopened.exportBackupRows(['history', 'watchlist']);
      await m.sync.reconcileSyncV2AfterBackupRestore({
        ...backup,
        library: {items: [], collections: []},
        history: [],
        progress: {},
        durableLibrary,
      }, restoreLegacy);
      const afterRestoreMeta = await reopened.getMeta();
      expect(afterRestoreMeta.installationId).not.toBe(beforeRestoreMeta.installationId);
      expect(afterRestoreMeta.dbGeneration).not.toBe(beforeRestoreMeta.dbGeneration);
      expect(afterRestoreMeta.installationId).not.toBe(afterRestoreMeta.dbGeneration);
      expect((await reopened.getLibraryCounts()).historyTotal).toBe(beforeRestoreCounts.historyTotal);
      expect((await reopened.getLibraryCounts()).watchlist).toBe(1);

      // Erase rotates IDs again and empties all library tables.
      await m.sync.eraseSyncV2LocalData();
      const afterEraseMeta = await reopened.getMeta();
      expect(afterEraseMeta.installationId).not.toBe(afterRestoreMeta.installationId);
      expect(afterEraseMeta.dbGeneration).not.toBe(afterRestoreMeta.dbGeneration);
      const erasedCounts = await reopened.getLibraryCounts();
      expect(erasedCounts.historyTotal).toBe(0);
      expect(erasedCounts.watchlist).toBe(0);
      expect(erasedCounts.collections).toBe(0);
      expect(erasedCounts.assets).toBe(0);
      expect(erasedCounts.changes).toBe(0);
    } finally {
      m.sync.setSyncV2RepositoryForTests(null);
      await reopened.close();
    }
  });
});
