jest.mock('../src/lib/appBuildConfig', () => ({
  ...jest.requireActual('../src/lib/appBuildConfig'),
  getEmbeddedAppExtra: () => ({vegaAccountApiUrl: 'https://api.example.org'}),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('react-native-mmkv-storage', () => {
  const stores = new Map<string, Map<string, string>>();
  return {
    MMKVLoader: class {
      private id = 'default';
      withInstanceID(id: string) {
        this.id = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        if (!stores.has(this.id)) stores.set(this.id, new Map());
        const data = stores.get(this.id)!;
        return {
          getString: (k: string) => data.get(k),
          setString: (k: string, v: string) => {
            data.set(k, v);
          },
          getBool: (k: string) => (data.has(k) ? data.get(k) === 'true' : undefined),
          setBool: (k: string, v: boolean) => {
            data.set(k, String(v));
          },
          getInt: (k: string) => (data.has(k) ? Number(data.get(k)) : undefined),
          setInt: (k: string, v: number) => {
            data.set(k, String(v));
          },
          removeItem: (k: string) => {
            data.delete(k);
          },
          clearStore: () => {
            data.clear();
          },
          indexer: {
            hasKey: (k: string) => data.has(k),
            getKeys: async () => [...data.keys()],
          },
        };
      }
    },
  };
});

jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    fetchManifest: jest.fn(async () => undefined),
    installProvider: jest.fn(async () => undefined),
  },
}));

import {
  applyRemoteCategoryRecords,
  buildExportOpsForCategory,
  isUntouchedDefaultFeed,
  mergeOrderedIds,
  readPortableSettings,
  resolveLocalFeedDependencies,
} from '../src/lib/account/categoryAdapters';
import {isApplyingCloudSync, runWithCloudSyncGuard} from '../src/lib/account/folderSyncBridge';
import {
  ingestRemoteMediaBundle,
  resolveOrCreateTitle,
  createVegaEpisodeId,
  resetMediaRegistryScope,
  setMediaRegistryScope,
} from '../src/lib/account/mediaRegistry';
import usePersonalTrackingStore from '../src/lib/account/personalTrackingStore';
import {setAccountFetchForTests} from '../src/lib/account/apiClient';
import {clearAccountAuthStorage, saveAccountSession} from '../src/lib/account/secureStore';
import {loadProfileData} from '../src/lib/account/profileData';
import {settingsStorage} from '../src/lib/storage/SettingsStorage';
import {watchProgressStorage} from '../src/lib/storage/WatchProgressStorage';
import useExternalListStore from '../src/lib/zustand/externalListStore';
import type {ProfileSummary, SyncOperation, SyncRecord, SyncCategory} from '../src/lib/account/types';
import {accountSyncEngine} from '../src/lib/account/syncEngine';
import useSyncStateStore, {cacheProfileForScope} from '../src/lib/account/syncStateStore';
import {extensionManager} from '../src/lib/services/ExtensionManager';
import {extensionStorage, ExtensionKeys} from '../src/lib/storage/extensionStorage';
import {mainStorage} from '../src/lib/storage/StorageService';
import {sourceTokenStorage} from '../src/lib/storage/sourceTokenStorage';
import {watchListStorage, WatchListKeys} from '../src/lib/storage/WatchListStorage';
import useContinueWatchingStore from '../src/lib/zustand/continueWatchingStore';
import useFeedStore from '../src/lib/zustand/feedStore';
import useFollowedShowsStore from '../src/lib/zustand/followedShowsStore';
import useWatchListStore from '../src/lib/zustand/watchListStore';

beforeEach(() => {
  jest.clearAllMocks();
  mainStorage.clearAll();
  setMediaRegistryScope('sync_test');
  resetMediaRegistryScope('sync_test');
  usePersonalTrackingStore.getState().switchScope('sync_test');
  usePersonalTrackingStore.getState().resetScope('sync_test');
  useSyncStateStore.getState().switchProfileScope('sync_test');
  useSyncStateStore.getState().resetProfileScope('sync_test');
  useContinueWatchingStore.setState({items: []});
  useWatchListStore.setState({watchList: [], collections: []});
  useFollowedShowsStore.setState({shows: []});
  mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, []);
  mainStorage.setArray(ExtensionKeys.INSTALLED_PROVIDERS, []);
});

describe('release gate: zero auto-installs for sources and providers', () => {
  it('stages remote sources and providers without installing or fetching manifests', async () => {
    expect(extensionStorage.getProviderSources()).toHaveLength(0);
    expect(extensionStorage.getInstalledProviders()).toHaveLength(0);

    applyRemoteCategoryRecords('sources', [
      {
        kind: 'source_ref',
        recordId: 'author1',
        revision: 1,
        schemaVersion: 1,
        titleId: null,
        episodeId: null,
        payload: {
          sourceId: 'author1',
          author: 'author1',
          displayName: 'Community Source',
          manifestUrl: 'https://repo.example.com/manifest.json',
        },
        deleted: false,
        updatedAt: Date.now(),
      },
    ]);

    applyRemoteCategoryRecords('providers', [
      {
        kind: 'provider_ref',
        recordId: 'author1::alpha',
        revision: 1,
        schemaVersion: 1,
        titleId: null,
        episodeId: null,
        payload: {
          sourceRef: 'author1',
          providerValue: 'alpha',
          displayName: 'Alpha Provider',
          versionHint: '1.2.3',
          enabled: true,
        },
        deleted: false,
        updatedAt: Date.now(),
      },
    ]);

    // Resolving Feed dependencies must also leave installs at zero.
    const resolved = resolveLocalFeedDependencies(
      [
        {
          id: 'cat_prov',
          name: 'Alpha Trending',
          service: 'provider',
          source: {kind: 'provider-catalog', sourceRef: 'author1', providerValue: 'alpha'},
        },
      ],
      {
        maxCatalogVersion: 1,
        installedProviders: extensionStorage.getInstalledProviders().map(p => ({
          sourceRef: p.source.author,
          providerValue: p.value,
          enabled: !p.disabled,
        })),
        connectedAccounts: {},
        collectionIds: [],
        importedListIds: [],
        customListIds: [],
      },
    );
    expect(resolved[0].status).toBe('provider_missing');
    expect(extensionStorage.getProviderSources()).toHaveLength(0);
    expect(extensionStorage.getInstalledProviders()).toHaveLength(0);
    expect(extensionManager.fetchManifest).not.toHaveBeenCalled();
    expect(extensionManager.installProvider).not.toHaveBeenCalled();
    expect(useSyncStateStore.getState().pendingProviderInventory.sources).toHaveLength(1);
    expect(useSyncStateStore.getState().pendingProviderInventory.providers).toHaveLength(1);

    // Explicit restore adds only the selected source and preserves existing sources.
    extensionStorage.addProviderSources('existing', 'https://keep.example.com', 'https://keep.example.com/manifest.json', 'Existing');
    const result = await accountSyncEngine.restoreSelectedProvidersAndSources({
      sourceRecordIds: ['author1'],
      providerRecordIds: [],
    });
    expect(result.sourcesAdded).toEqual(['author1']);
    expect(extensionStorage.getProviderSources().map(s => s.author).sort()).toEqual([
      'author1',
      'existing',
    ]);
    expect(extensionManager.fetchManifest).toHaveBeenCalledTimes(1);
    expect(extensionManager.installProvider).not.toHaveBeenCalled();
  });

  it('never exports private/tokened sources or remote provider absence deletes', () => {
    extensionStorage.addProviderSources('publicAuthor', 'https://pub.example.com', 'https://pub.example.com/manifest.json', 'Public');
    extensionStorage.addProviderSources('privateAuthor', 'https://priv.example.com', 'https://priv.example.com/manifest.json', 'Private');
    sourceTokenStorage.set('privateAuthor', 'secret-pat');

    const exported = buildExportOpsForCategory('sources');
    expect(exported).toHaveLength(1);
    expect(exported[0].recordId).toBe('publicAuthor');

    extensionStorage.setInstalledProviders([
      {
        value: 'localKeep',
        display_name: 'Keep Me',
        source: {author: 'publicAuthor', url: 'https://pub.example.com'},
        version: '1.0.0',
        icon: '',
        disabled: false,
        type: 'global',
        installed: true,
      },
    ]);
    applyRemoteCategoryRecords('providers', [
      {
        kind: 'provider_ref',
        recordId: 'publicAuthor::localKeep',
        revision: 2,
        schemaVersion: 1,
        titleId: null,
        episodeId: null,
        payload: null,
        deleted: true,
        updatedAt: Date.now(),
      },
    ]);
    expect(extensionStorage.getInstalledProviders()).toHaveLength(1);
    sourceTokenStorage.delete('privateAuthor');
  });
});

describe('13 category adapters, feed resolver, and folder sync coexistence', () => {
  it('excludes device-local settings keys from portable settings export', () => {
    const portable = readPortableSettings();
    const keys = Object.keys(portable);
    expect(keys).toContain('theme');
    expect(keys).toContain('watchedThresholdPercent');
    expect(keys).not.toContain('downloadLocation');
    expect(keys).not.toContain('launcherIcon');
    expect(keys).not.toContain('syncEnabled');
    expect(keys).not.toContain('tmdbApiKey');
  });

  it('keeps history deletion independent of Continue Watching', () => {
    useContinueWatchingStore.setState({
      items: [
        {
          id: 'cw1',
          title: 'Show One',
          episode: {title: 'Ep 1', link: 'https://ep/1'},
          type: 'series',
          providerValue: 'alpha',
          infoUrl: 'https://show/1',
          position: 120,
          duration: 1800,
          updatedAt: Date.now(),
        },
      ],
    });
    usePersonalTrackingStore.getState().recordViewing({
      id: 'vw1',
      titleId: 'vg_1',
      atMs: Date.now(),
      title: 'Show One',
    });

    applyRemoteCategoryRecords('history', [
      {
        kind: 'viewing',
        recordId: 'vw1',
        revision: 2,
        schemaVersion: 1,
        titleId: null,
        episodeId: null,
        payload: null,
        deleted: true,
        updatedAt: Date.now(),
      },
    ]);
    expect(usePersonalTrackingStore.getState().viewings.vw1).toBeUndefined();
    expect(useContinueWatchingStore.getState().items).toHaveLength(1);
  });

  it('preserves titles when a collection is deleted remotely', () => {
    mainStorage.setBool(WatchListKeys.DEFAULT_COLLECTION_ADDED, true);
    watchListStorage.saveCollections([
      {id: 'c1', name: 'Favorites', icon: 'star', createdAt: 1, updatedAt: 1},
    ]);
    watchListStorage.saveWatchList([
      {title: 'Movie A', poster: '', link: 'vega:vg_a', provider: 'vega-cloud', collections: ['c1']},
    ]);
    applyRemoteCategoryRecords('library', [
      {
        kind: 'collection',
        recordId: 'c1',
        revision: 2,
        schemaVersion: 1,
        titleId: null,
        episodeId: null,
        payload: null,
        deleted: true,
        updatedAt: Date.now(),
      },
    ]);
    expect(watchListStorage.getCollections()).toHaveLength(0);
    expect(watchListStorage.getWatchList()).toHaveLength(1);
  });

  it('retains imdbId and tmdbId aliases on provider-independent library items', () => {
    ingestRemoteMediaBundle({
      titles: [{id: 'vg_cloud_1', kind: 'movie', title: 'Cloud Movie', releaseYear: 2024}],
      aliases: [
        {titleId: 'vg_cloud_1', namespace: 'imdb', externalId: 'tt7654321', origin: 'verified'},
        {titleId: 'vg_cloud_1', namespace: 'tmdb', externalId: '424242', origin: 'verified'},
      ],
      episodes: [],
    });
    applyRemoteCategoryRecords('library', [
      {
        kind: 'item',
        recordId: 'vg_cloud_1',
        revision: 1,
        schemaVersion: 1,
        titleId: 'vg_cloud_1',
        episodeId: null,
        payload: {title: 'Cloud Movie', kind: 'movie', year: 2024},
        deleted: false,
        updatedAt: Date.now(),
      },
    ]);
    const saved = watchListStorage.getWatchList().find(i => i.link === 'vega:vg_cloud_1');
    expect(saved?.externalItem?.imdbId).toBe('tt7654321');
    expect(saved?.externalItem?.tmdbId).toBe(424242);
  });

  it('resolves all feed dependency statuses and detects order conflicts', () => {
    const resolved = resolveLocalFeedDependencies(
      [
        {id: '1', name: 'Prov', service: 'provider', source: {kind: 'provider-catalog', sourceRef: 'a', providerValue: 'x'}},
        {id: '2', name: 'Disabled', service: 'provider', source: {kind: 'provider-catalog', sourceRef: 'a', providerValue: 'dis'}},
        {id: '3', name: 'Trakt', service: 'trakt', source: {kind: 'trakt-personal'}},
        {id: '4', name: 'Mismatch', service: 'anilist', source: {kind: 'anilist-personal', accountHint: 'userB'}},
        {id: '5', name: 'List', service: 'library', source: {kind: 'library-imported', importedListId: 'missing'}},
        {id: '6', name: 'Col', service: 'library', source: {kind: 'library-local', collectionId: 'missing'}},
        {id: '7', name: 'Future', service: 'tmdb', source: {kind: 'tmdb-preset'}, catalogVersion: 99},
      ],
      {
        maxCatalogVersion: 1,
        installedProviders: [{sourceRef: 'a', providerValue: 'dis', enabled: false}],
        connectedAccounts: {anilist: 'userA'},
        collectionIds: [],
        importedListIds: [],
        customListIds: [],
      },
    );
    expect(resolved.map(r => r.status)).toEqual([
      'provider_missing',
      'provider_disabled',
      'account_disconnected',
      'account_mismatch',
      'list_missing',
      'collection_missing',
      'unsupported_version',
    ]);

    const merged = mergeOrderedIds(['a', 'b', 'c'], ['b', 'a', 'c'], ['a', 'c', 'b']);
    expect(merged.conflict).toBe(true);
    expect(merged.orderedIds).toHaveLength(3);

    useFeedStore.getState().restoreDefaults();
    expect(isUntouchedDefaultFeed(useFeedStore.getState().catalogs, false)).toBe(true);
    expect(isUntouchedDefaultFeed(useFeedStore.getState().catalogs, true)).toBe(false);
  });

  it('activates the cloud sync guard without leaking state on errors', () => {
    expect(isApplyingCloudSync()).toBe(false);
    expect(() =>
      runWithCloudSyncGuard(() => {
        expect(isApplyingCloudSync()).toBe(true);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(isApplyingCloudSync()).toBe(false);
  });
});

const record = (kind: string, recordId: string, payload: SyncRecord['payload']): SyncRecord => ({
  kind, recordId, payload, revision: 1, schemaVersion: 1, titleId: null, episodeId: null,
  deleted: payload === null, updatedAt: 10,
});

it('updates only the matching episode when both devices share a display name', () => {
  const title = resolveOrCreateTitle({providerValue: 'demo', link: 'series', kind: 'series', title: 'Series'});
  const ep = createVegaEpisodeId(title.id, undefined, undefined, 'ep2');
  useContinueWatchingStore.setState({items: [{
    id: 'entry', title: 'Series', infoUrl: 'series', providerValue: 'demo', type: 'series',
    episode: {link: 'episode-link-2', title: 'ep2'}, position: 4, duration: 100, updatedAt: 10,
  }]});
  const checkpoint = {
    ...record('checkpoint', 'cp_' + ep, {
      deviceName: 'Vega Mobile', positionMs: 30000, durationMs: 100000, updatedAtMs: 20,
    }), episodeId: ep, titleId: title.id,
  };
  applyRemoteCategoryRecords('progress', [checkpoint]);
  expect(useContinueWatchingStore.getState().items[0].position).toBe(30);
  expect(watchProgressStorage.getProgress('episode-link-2')?.position).toBe(30);
  applyRemoteCategoryRecords('progress', [{
    ...checkpoint, episodeId: 'another-episode', recordId: 'cp_other', revision: 2,
    payload: {...checkpoint.payload, positionMs: 80000, updatedAtMs: 30},
  }]);
  expect(useContinueWatchingStore.getState().items[0].position).toBe(30);
  expect(watchProgressStorage.getProgress('series')).toBeNull();
});

it('keeps imported list IDs stable through remote updates and removal', () => {
  const list = record('external_list', 'shared-list', {
    service: 'trakt', name: 'Original', target: {type: 'trakt-user', username: 'test'},
  });
  applyRemoteCategoryRecords('imports', [list]);
  applyRemoteCategoryRecords('imports', [{...list, revision: 2, payload: {...list.payload, name: 'Updated'}}]);
  expect(useExternalListStore.getState().importedLists).toMatchObject([{id: 'shared-list', name: 'Updated'}]);
  applyRemoteCategoryRecords('imports', [record('external_list', 'shared-list', null)]);
  expect(useExternalListStore.getState().importedLists).toEqual([]);
});

it('keeps a cloud-only title ID even when there are no external aliases', () => {
  ingestRemoteMediaBundle({titles: [{id: 'vg_saved', kind: 'movie', title: 'Saved'}], aliases: [], episodes: []});
  applyRemoteCategoryRecords('library', [
    {...record('item', 'vg_saved', {title: 'Saved'}), titleId: 'vg_saved'},
  ]);
  expect(buildExportOpsForCategory('library').find(op => op.kind === 'item')?.titleId).toBe('vg_saved');
});

it('refuses to replace an existing source or install from a mismatched manifest cache', async () => {
  extensionStorage.addProviderSources('owner', 'https://keep.example.com');
  applyRemoteCategoryRecords('sources', [record('source_ref', 'owner', {
    author: 'owner', displayName: 'Owner', manifestUrl: 'https://different.example.com/manifest.json',
  })]);
  applyRemoteCategoryRecords('providers', [record('provider_ref', 'owner::one', {
    sourceRef: 'owner', providerValue: 'one', enabled: true,
  })]);
  extensionStorage.setAvailableProviders('owner', [{
    value: 'one', source: {author: 'owner', url: 'https://different.example.com'},
    icon: '', type: 'global', disabled: false, installed: false, display_name: 'One', version: '1',
  }]);
  const result = await accountSyncEngine.restoreSelectedProvidersAndSources({
    sourceRecordIds: ['owner'], providerRecordIds: ['owner::one'],
  });
  expect(result.sourcesFailed).toHaveLength(1);
  expect(result.providersFailed).toHaveLength(1);
  expect(extensionStorage.getProviderSources()[0].url).toBe('https://keep.example.com');
  expect(extensionManager.fetchManifest).not.toHaveBeenCalled();
  expect(extensionManager.installProvider).not.toHaveBeenCalled();
});

it('inherits the guest folder sync choice until a profile explicitly overrides it', () => {
  expect(settingsStorage.isSyncEnabled()).toBe(true);
  loadProfileData('alice');
  expect(settingsStorage.isSyncEnabled()).toBe(true);
  settingsStorage.setSyncEnabled(false);
  loadProfileData('guest');
  expect(settingsStorage.isSyncEnabled()).toBe(true);
  settingsStorage.setSyncEnabled(false);
  loadProfileData('bob');
  expect(settingsStorage.isSyncEnabled()).toBe(false);
  settingsStorage.setSyncEnabled(true);
  loadProfileData('alice');
  expect(settingsStorage.isSyncEnabled()).toBe(false);
  loadProfileData('bob');
  expect(settingsStorage.isSyncEnabled()).toBe(true);
  loadProfileData('guest');
  expect(settingsStorage.isSyncEnabled()).toBe(false);
});

it('separates guest, account library and episode positions across switches and clears', () => {
  watchProgressStorage.clearAllProgress(true);
  const guest = {title: 'Guest', link: 'guest-title', provider: 'alpha', poster: ''};
  watchListStorage.saveWatchList([guest]);
  watchProgressStorage.setProgress('same-episode', 25, 100);
  loadProfileData('A');
  expect(useWatchListStore.getState().watchList).toEqual([]);
  expect(watchProgressStorage.getProgress('same-episode')).toBeNull();
  loadProfileData('A', true);
  expect(useWatchListStore.getState().watchList).toEqual([guest]);
  watchListStorage.saveWatchList([{...guest, title: 'Private'}]);
  watchProgressStorage.setProgress('same-episode', 50, 100);
  loadProfileData('B');
  expect(useWatchListStore.getState().watchList).toEqual([]);
  expect(watchProgressStorage.getProgress('same-episode')).toBeNull();
  watchProgressStorage.clearAllProgress();
  loadProfileData('A');
  expect(useWatchListStore.getState().watchList[0].title).toBe('Private');
  expect(watchProgressStorage.getProgress('same-episode')?.position).toBe(50);
  loadProfileData('guest');
  expect(useWatchListStore.getState().watchList).toEqual([guest]);
  expect(watchProgressStorage.getProgress('same-episode')?.position).toBe(25);
});

function saveSession(id: string) {
  return saveAccountSession({
    serverUrl: 'https://sync.example.com', serverId: 'server', webOrigin: 'https://example.com',
    accountId: id, username: id, primaryProfileId: id, deviceId: 'device-' + id,
    deviceName: 'Test', platform: 'android', accessToken: id, refreshToken: 'refresh-' + id,
    accessTokenExpiresAtMs: Date.now() + 300000, refreshTokenExpiresAtMs: Date.now() + 500000,
  });
}

it('opens guest data before hydration and leaves a saved session dormant in a local build', async () => {
  const guest = {title: 'Guest', link: 'guest-title', poster: '', provider: 'alpha'};
  watchListStorage.saveWatchList([guest]);
  watchProgressStorage.setProgress('episode', 12, 100);
  const key = saveSession('saved');
  const profile = 'server::saved::saved';
  loadProfileData(profile);
  watchListStorage.saveWatchList([{...guest, title: 'Private'}]);
  watchProgressStorage.setProgress('episode', 65, 100);
  const build = require('../src/lib/appBuildConfig') as typeof import('../src/lib/appBuildConfig');
  const extra = jest.spyOn(build, 'getEmbeddedAppExtra').mockReturnValue({});
  jest.useFakeTimers();
  try {
    await jest.isolateModulesAsync(async () => {
      const storage = require('../src/lib/storage/StorageService') as typeof import('../src/lib/storage/StorageService');
      const progress = require('../src/lib/storage/WatchProgressStorage').watchProgressStorage;
      const library = require('../src/lib/zustand/watchListStore').default;
      expect(storage.getDataProfile()).toBe('guest');
      expect(library.getState().watchList).toEqual([guest]);
      expect(progress.getProgress('episode')?.position).toBe(12);
      const api = require('../src/lib/account/apiClient') as typeof import('../src/lib/account/apiClient');
      const auth = require('../src/lib/account/secureStore') as typeof import('../src/lib/account/secureStore');
      const readKey = jest.spyOn(auth, 'getActiveAccountKey');
      const fetch = jest.fn();
      api.setAccountFetchForTests(fetch);
      const engine = require('../src/lib/account/syncEngine').accountSyncEngine as typeof accountSyncEngine;
      const tracking = require('../src/lib/account/personalTrackingStore').default as typeof usePersonalTrackingStore;
      const sync = require('../src/lib/account/syncStateStore').default as typeof useSyncStateStore;
      const timers = jest.getTimerCount();
      await engine.bootstrap();
      await engine.switchAccount(key);
      engine.onAppForeground();
      await engine.syncNow();
      await engine.connectLiveSync();
      engine.onAppBackground();
      expect(api.getDefaultAccountUrls()).toEqual({apiUrl: '', webUrl: ''});
      await expect(api.accountFetch('/me')).rejects.toMatchObject({code: 'accounts_disabled'});
      await expect(api.verifyAccountServer('https://sync.example.com')).rejects.toMatchObject({code: 'accounts_disabled'});
      await expect(engine.onSignedIn()).rejects.toMatchObject({code: 'accounts_disabled'});
      expect(readKey).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(timers);
      expect(sync.getState().signedIn).toBe(false);
      const playback = engine.createPlaybackSession({titleId: 'local', title: 'Local', kind: 'movie'});
      playback.start();
      playback.recordElapsed(35000);
      playback.checkpoint(35, 100);
      tracking.getState().setPersonalRating('local', 7);
      expect(tracking.getState().viewings[playback.viewingId].title).toBe('Local');
      expect(tracking.getState().ratings.local.score).toBe(7);
      expect(sync.getState().outbox).toEqual([]);
      progress.setProgress('episode', 35, 100);
    });
    expect(mainStorage.getString('vega-active-data-profile')).toBe(profile);
    expect(watchListStorage.getWatchList()[0].title).toBe('Private');
    expect(watchProgressStorage.getProgress('episode')?.position).toBe(65);
    expect(require('../src/lib/account/secureStore').getActiveAccountKey()).toBe(key);
    loadProfileData('guest');
    expect(watchProgressStorage.getProgress('episode')?.position).toBe(35);
  } finally {
    extra.mockRestore();
    jest.useRealTimers();
    clearAccountAuthStorage();
    watchProgressStorage.clearAllProgress(true);
  }
});

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {status});
const page = (records: SyncRecord[] = [], generation = 1) => json({
  initialized: true, generation, records, nextCursor: records.length, hasMore: false, encoding: 'json',
  media: {titles: [], aliases: [], episodes: []},
});

describe('sync engine request lifecycle', () => {
  const store = useSyncStateStore.getState;
  let requests: string[];
  let pushed: SyncOperation[];
  let respond: (url: string, body: any) => Response | Promise<Response> | undefined;

  beforeEach(async () => {
    requests = [];
    pushed = [];
    respond = () => undefined;
    clearAccountAuthStorage();
    await accountSyncEngine.bootstrap();
    setAccountFetchForTests(async (url, init) => {
      requests.push(url);
      const body = init?.body ? JSON.parse(String(init.body)) : {};
      const response = respond(url, body);
      if (response) return response;
      if (url.endsWith('/me')) {
        const id = (init?.headers as Record<string, string>).Authorization.slice(7);
        return json({account: {id, username: id, primaryProfileId: id}, primaryProfile: {id}});
      }
      if (url.endsWith('/selection') || url.endsWith('/summary')) return json({categories: []});
      if (url.endsWith('/push')) {
        pushed.push(...body.operations);
        return json({results: body.operations.map((op: SyncOperation) => ({
          ...op, status: 'accepted', revision: pushed.length,
        }))});
      }
      return page();
    });
    await accountSyncEngine.switchAccount(saveSession('alice'));
  });

  afterEach(() => {
    clearAccountAuthStorage();
    accountSyncEngine.resetAfterLocalErase();
    setAccountFetchForTests(undefined);
  });

  function enable(...categories: SyncCategory[]) {
    store().updatePersisted({onboardingComplete: true});
    for (const category of categories) store().setCategoryEnabled(category, true);
  }

  it('keeps setup retryable and does not publish guest or device data after declining merge', async () => {
    extensionStorage.addProviderSources('local', 'https://repo.example.com');
    respond = url => url.endsWith('/selection') ? json({error: 'unavailable'}, 503) : undefined;
    const setup = {mode: 'custom' as const, categories: {sources: true}, mergeGuestData: false};
    await expect(accountSyncEngine.completeOnboarding(setup)).rejects.toThrow();
    expect(store().onboardingComplete).toBe(false);
    expect(store().outbox).toHaveLength(0);
    respond = () => undefined;
    await accountSyncEngine.completeOnboarding(setup);
    expect(store().onboardingComplete).toBe(true);
    expect(pushed).toHaveLength(0);
  });

  it('discards a delayed pull after switching account and never uploads the next account outbox', async () => {
    enable('ratings');
    let deliver!: (response: Response) => void;
    let started!: () => void;
    const pending = new Promise<Response>(resolve => {deliver = resolve;});
    const waiting = new Promise<void>(resolve => {started = resolve;});
    respond = url => {
      if (!url.includes('/snapshot?')) return;
      started();
      return pending;
    };
    const flight = accountSyncEngine.syncNow();
    await waiting;
    await accountSyncEngine.switchAccount(saveSession('bob'));
    enable('ratings');
    usePersonalTrackingStore.getState().setPersonalRating('vg_bob', 4);
    deliver(page([{...record('rating', 'vg_alice', {score: 9}), titleId: 'vg_alice'}]));
    await flight;
    expect(store().account?.id).toBe('bob');
    expect(store().cursors.ratings).toBe(0);
    expect(usePersonalTrackingStore.getState().ratings.vg_alice).toBeUndefined();
    expect(store().outbox.map(op => op.recordId)).toEqual(['vg_bob']);
    expect(pushed).toHaveLength(0);
  });

  it('removes queued edits on title exclusion and makes no requests while paused', async () => {
    enable('ratings', 'progress');
    usePersonalTrackingStore.getState().setPersonalRating('vg_private', 8);
    expect(store().outbox).toHaveLength(1);
    usePersonalTrackingStore.getState().setTitleExcluded('vg_private', true);
    expect(store().outbox).toHaveLength(0);
    accountSyncEngine.setPaused(true);
    requests.length = 0;
    await accountSyncEngine.syncNow();
    await accountSyncEngine.checkHandoffBeforePlay('vg_private');
    accountSyncEngine.enqueueManualImdbAttachment('vg_private', 'tt1234');
    expect(requests).toEqual([]);
  });

  it('quarantines offline edits when a category generation changes', async () => {
    enable('ratings');
    store().setRecordRevision('ratings', 'rating', 'vg_a', 5);
    usePersonalTrackingStore.getState().setPersonalRating('vg_a', 8);
    respond = url => url.includes('/snapshot?') ? page([], 2) : undefined;
    await accountSyncEngine.syncNow();
    expect(store().generations.ratings).toBe(2);
    expect(store().getRecordRevision('ratings', 'rating', 'vg_a')).toBe(0);
    expect(store().outbox).toHaveLength(0);
    expect(store().conflicts[0].localPayload).toEqual({score: 8});
    expect(pushed).toHaveLength(0);
  });

  it('drains live events during a push and rebases an edit made before the acknowledgement', async () => {
    enable('ratings', 'notes');
    usePersonalTrackingStore.getState().setPersonalRating('vg_a', 3);
    respond = url => {
      if (url.endsWith('/push') && !pushed.length) {
        usePersonalTrackingStore.getState().setPersonalRating('vg_a', 7);
        void accountSyncEngine.syncNow({categories: ['notes', 'ratings']});
      }
      return undefined;
    };
    await accountSyncEngine.syncNow({categories: ['ratings']});
    expect(pushed.map(op => [op.payload?.score, op.baseRevision])).toEqual([[3, 0], [7, 1]]);
    expect(requests.some(url => url.includes('category=notes'))).toBe(true);
    usePersonalTrackingStore.getState().setPersonalRating('vg_a', null);
    await accountSyncEngine.syncNow();
    expect(pushed[2]).toMatchObject({deleted: true, baseRevision: 2, titleId: null, episodeId: null});
  });

  it('accepts the local conflict choice even after a cloud deletion was applied', async () => {
    enable('ratings');
    applyRemoteCategoryRecords('ratings', [{...record('rating', 'vg_a', null), revision: 5}]);
    store().addConflict({
      id: 'c', category: 'ratings', kind: 'rating', recordId: 'vg_a', titleId: 'vg_a',
      localDeleted: false, localPayload: {score: 9}, remoteDeleted: true,
      remotePayload: null, remoteRevision: 5, createdAt: 1,
    });
    accountSyncEngine.resolveConflict('c', 'local');
    await accountSyncEngine.syncNow();
    expect(pushed[0]).toMatchObject({titleId: 'vg_a', baseRevision: 5, payload: {score: 9}});
    expect(usePersonalTrackingStore.getState().ratings.vg_a.score).toBe(9);
    expect(store().conflicts).toHaveLength(0);
  });

  it('syncs completed episode history with progress disabled and preserves the start time', async () => {
    enable('history');
    ingestRemoteMediaBundle({titles: [{id: 'vg_a', kind: 'series', title: 'Series'}], aliases: [], episodes: []});
    const session = accountSyncEngine.createPlaybackSession({
      titleId: 'vg_a', episodeId: 'ep_a', title: 'Series', kind: 'series',
    });
    session.start();
    const start = usePersonalTrackingStore.getState().viewings[session.viewingId].atMs;
    session.checkpoint(95, 100, true);
    let episodes;
    respond = (url, body) => {
      if (url.endsWith('/push')) episodes = body.media.episodes;
      return undefined;
    };
    await accountSyncEngine.syncNow();
    expect(episodes).toEqual([{id: 'ep_a', seriesId: 'vg_a'}]);
    expect(pushed).toHaveLength(1);
    expect(pushed[0].payload).toMatchObject({atMs: start, completedAtMs: expect.any(Number)});
  });

  it('infers series kind when exporting library items present in followed shows or Continue Watching', () => {
    watchListStorage.saveWatchList([
      {title: 'Followed Show', poster: '', link: 'https://show/followed', provider: 'alpha'},
      {title: 'CW Show', poster: '', link: 'https://show/cw', provider: 'alpha'},
    ]);
    useFollowedShowsStore.setState({
      shows: [
        {
          id: 'f1',
          title: 'Followed Show',
          poster: '',
          link: 'https://show/followed',
          provider: 'alpha',
          seasonTitle: 'Season 1',
          createdAt: 1,
          seenEpisodes: [],
        },
      ],
    });
    useContinueWatchingStore.setState({
      items: [
        {
          id: 'cw_series',
          title: 'CW Show',
          episode: {title: 'Ep 1', link: 'https://show/cw/ep1'},
          type: 'series',
          providerValue: 'alpha',
          infoUrl: 'https://show/cw',
          position: 30,
          duration: 1200,
          updatedAt: Date.now(),
        },
      ],
    });
    const ops = buildExportOpsForCategory('library');
    const followedOp = ops.find(op => op.kind === 'item' && op.payload?.title === 'Followed Show');
    const cwOp = ops.find(op => op.kind === 'item' && op.payload?.title === 'CW Show');
    expect(followedOp?.payload?.kind).toBe('series');
    expect(cwOp?.payload?.kind).toBe('series');
  });

  it('self-heals misclassified movie titles and bundles episodes when pushing stuck history/progress ops', async () => {
    enable('history');
    enable('progress');
    ingestRemoteMediaBundle({
      titles: [{id: 'vg_stuck', kind: 'movie', title: 'Stuck Series'}],
      aliases: [],
      episodes: [],
    });
    store().enqueueOp({
      category: 'history',
      kind: 'viewing',
      recordId: 'vw_stuck',
      baseRevision: 0,
      titleId: 'vg_stuck',
      episodeId: 'vg_stuck_ep_1',
      payload: {atMs: 1000, title: 'Stuck Series', kind: 'series'},
      deleted: false,
    });
    store().enqueueOp({
      category: 'progress',
      kind: 'checkpoint',
      recordId: 'cp_vg_stuck_ep_1',
      baseRevision: 0,
      titleId: 'vg_stuck',
      episodeId: 'vg_stuck_ep_1',
      payload: {positionMs: 10000, durationMs: 60000},
      deleted: false,
    });
    store().enqueueOp({
      category: 'progress',
      kind: 'resume',
      recordId: 'vg_stuck',
      baseRevision: 0,
      titleId: 'vg_stuck',
      episodeId: 'vg_stuck_ep_1',
      payload: {episodeId: 'vg_stuck_ep_1', checkpointId: 'cp_vg_stuck_ep_1'},
      deleted: false,
    });
    const bundles: Array<{titles?: Array<{id: string; kind: string}>; episodes?: Array<{id: string; seriesId: string}>}> = [];
    respond = (url, body) => {
      if (url.endsWith('/push') && body?.media) bundles.push(body.media);
      return undefined;
    };
    await accountSyncEngine.syncNow();
    expect(bundles.length).toBeGreaterThanOrEqual(1);
    for (const bundle of bundles) {
      expect(bundle.titles?.find(t => t.id === 'vg_stuck')?.kind).toBe('series');
      expect(bundle.episodes).toEqual([{id: 'vg_stuck_ep_1', seriesId: 'vg_stuck'}]);
    }
    expect(store().outbox).toHaveLength(0);
  });
});

describe('profile caching across restarts and account switches', () => {
  const makeProfile = (overrides: Partial<ProfileSummary> = {}): ProfileSummary => ({
    id: 'prof_1',
    displayName: 'Himanshu',
    icon: {
      iconType: 'preset',
      presetId: 'cats:luna',
      url: null,
      gravatarUrl: null,
      fallbackPresetId: 'thumbs:orbit',
    },
    restricted: false,
    revision: 3,
    createdAt: 1700000000000,
    ...overrides,
  });

  it('persists profile fields across unrelated sync writes and rehydrates on switchProfileScope', () => {
    const store = useSyncStateStore.getState();
    const profile = makeProfile();
    store.switchProfileScope('srv::acc1::prof_1');
    store.setSessionSlice({
      signedIn: true,
      profileScope: 'srv::acc1::prof_1',
      primaryProfile: profile,
      verifiedEmail: 'user@example.com',
      twoFactorEnabled: true,
    });

    store.setPaused(true);
    store.enqueueOp({
      category: 'settings',
      kind: 'preference',
      recordId: 'theme',
      baseRevision: 0,
      payload: {value: 'dark'},
      deleted: false,
    });

    store.switchProfileScope('guest');
    expect(useSyncStateStore.getState().primaryProfile).toBeNull();
    expect(useSyncStateStore.getState().verifiedEmail).toBeNull();
    expect(useSyncStateStore.getState().twoFactorEnabled).toBe(false);

    store.switchProfileScope('srv::acc1::prof_1');
    const rehydrated = useSyncStateStore.getState();
    expect(rehydrated.primaryProfile).toEqual(profile);
    expect(rehydrated.verifiedEmail).toBe('user@example.com');
    expect(rehydrated.twoFactorEnabled).toBe(true);
    expect(rehydrated.paused).toBe(true);
  });

  it('isolates cached profiles across account scopes and preserves cache across guest switch', () => {
    const store = useSyncStateStore.getState();
    const profileA = makeProfile({id: 'prof_a', displayName: 'Account A'});
    const profileB = makeProfile({
      id: 'prof_b',
      displayName: 'Account B',
      icon: {
        iconType: 'preset',
        presetId: 'planets:vega',
        url: null,
        gravatarUrl: null,
        fallbackPresetId: 'thumbs:orbit',
      },
    });

    store.switchProfileScope('srv::accA::prof_a');
    store.setSessionSlice({
      signedIn: true,
      profileScope: 'srv::accA::prof_a',
      primaryProfile: profileA,
      verifiedEmail: 'a@example.com',
      twoFactorEnabled: true,
    });

    store.switchProfileScope('srv::accB::prof_b');
    expect(useSyncStateStore.getState().primaryProfile).toBeNull();
    store.setSessionSlice({
      signedIn: true,
      profileScope: 'srv::accB::prof_b',
      primaryProfile: profileB,
      verifiedEmail: 'b@example.com',
      twoFactorEnabled: false,
    });

    store.switchProfileScope('guest');
    expect(useSyncStateStore.getState().primaryProfile).toBeNull();

    store.switchProfileScope('srv::accA::prof_a');
    expect(useSyncStateStore.getState().primaryProfile).toEqual(profileA);
    expect(useSyncStateStore.getState().verifiedEmail).toBe('a@example.com');
    expect(useSyncStateStore.getState().twoFactorEnabled).toBe(true);

    store.switchProfileScope('srv::accB::prof_b');
    expect(useSyncStateStore.getState().primaryProfile).toEqual(profileB);
    expect(useSyncStateStore.getState().verifiedEmail).toBe('b@example.com');
    expect(useSyncStateStore.getState().twoFactorEnabled).toBe(false);
  });

  it('caches profile for an inactive scope so switchProfileScope hydrates it immediately', () => {
    const store = useSyncStateStore.getState();
    store.switchProfileScope('guest');
    const profile = makeProfile({id: 'prof_new', displayName: 'Fresh Sign-In'});

    cacheProfileForScope('srv::accNew::prof_new', profile);
    expect(useSyncStateStore.getState().primaryProfile).toBeNull();

    store.switchProfileScope('srv::accNew::prof_new');
    expect(useSyncStateStore.getState().primaryProfile).toEqual(profile);
  });
});

it('keeps locally imported videos out of cloud checkpoints and resumes', () => {
  const previous = useContinueWatchingStore.getState().items;
  try {
    useContinueWatchingStore.setState({items: [
      {id: 'local', title: 'Private', infoUrl: 'vega-local:private', providerValue: 'local',
       type: 'series', episode: {link: 'file:///private', title: 'Private'}, position: 3, duration: 500, updatedAt: 10},
      {id: 'provider', title: 'Public', infoUrl: 'online', providerValue: 'demo',
       type: 'movie', episode: {link: 'online', title: 'Public'}, position: 7, duration: 500, updatedAt: 11},
    ]});
    const ops = buildExportOpsForCategory('progress');
    expect(ops.map(op => op.kind)).toEqual(['checkpoint', 'resume']);
    expect(ops[0].payload?.positionMs).toBe(7000);
    expect(ops[1].payload?.card).toMatchObject({title:'Public',link:'online',provider:'demo'});
  } finally {
    useContinueWatchingStore.setState({items: previous});
  }
});
it('restores series details with the original provider and a separate checkpoint', () => {
  const card = {title:'Series',provider:'demo',link:'https://example.org/series',poster:'https://example.org/p.jpg',seasonNumber:2,episodeNumber:8};
  const target = {titleId:'testcard',episodeId:'testep'};
  applyRemoteCategoryRecords('progress',[{...record('resume','testcard',{card,checkpointId:'cp_testep',updatedAtMs:100}),...target}]);
  applyRemoteCategoryRecords('progress',[{...record('checkpoint','cp_testep',{positionMs:22000,durationMs:90000,updatedAtMs:100}),...target}]);
  const item=useContinueWatchingStore.getState().items.find(entry=>entry.infoUrl===card.link);
  expect(item).toMatchObject({providerValue:'demo',position:22,poster:card.poster,episode:{seasonNumber:2,episodeNumber:8}});
});
