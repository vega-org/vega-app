import * as mappings from '../src/lib/tracking/mappings';
import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

let mockExtra: {
  tmdbApiKey?: string;
  traktClientId?: string;
  anilistClientId?: string;
  malClientId?: string;
} = {};

jest.mock('react-native-mmkv-storage', () => {
  const trackingStore = new Map<string, string>();
  const mainStore = new Map<string, string>();
  const cacheStore = new Map<string, string>();
  return {
    mockTrackingStore: trackingStore,
    mockMainStore: mainStore,
    mockCacheStore: cacheStore,
    MMKVLoader: class {
      private instanceId = 'default';
      withInstanceID(id: string) {
        this.instanceId = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        const store =
          this.instanceId === 'tracking'
            ? trackingStore
            : this.instanceId === 'cache'
              ? cacheStore
              : mainStore;
        return {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          getString: (key: string) => store.get(key),
          setString: (key: string, value: string) => {
            store.set(key, value);
          },
          getBool: (key: string) => {
            const val = store.get(key);
            return val === undefined ? undefined : val === 'true';
          },
          setBool: (key: string, value: boolean) => {
            store.set(key, String(value));
          },
          getInt: (key: string) => {
            const val = store.get(key);
            return val === undefined ? undefined : Number(val);
          },
          setInt: (key: string, value: number) => {
            store.set(key, String(value));
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
          clearStore: () => {
            store.clear();
          },
          indexer: {
            hasKey: (key: string) => store.has(key),
            getKeys: async () => Array.from(store.keys()),
          },
        };
      }
    },
  };
});

const {mockTrackingStore, mockMainStore, mockCacheStore} = jest.requireMock(
  'react-native-mmkv-storage',
) as {
  mockTrackingStore: Map<string, string>;
  mockMainStore: Map<string, string>;
  mockCacheStore: Map<string, string>;
};

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));
jest.mock('expo-document-picker', () => ({getDocumentAsync: jest.fn()}));
jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {},
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
  normalizeDownloadLocationConfig: (v: unknown) => v,
  isDefaultDownloadLocation: () => true,
  ensureDownloadFolderExists: jest.fn(async () => undefined),
}));
const mockGetProviderModules = jest.fn();
const mockSandboxInvoke = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    getProviderModules: (...args: any[]) => mockGetProviderModules(...args),
  },
}));
jest.mock('../src/lib/sandbox/sandboxBridge', () => ({
  sandboxBridge: {
    invoke: (...args: any[]) => mockSandboxInvoke(...args),
  },
  setSandboxStateHandler: jest.fn(),
}));
jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => mockExtra,
}));

import {
  BACKUP_VERSION,
  createBackup,
  parseBackup,
  restoreBackup,
} from '../src/lib/backup';
import {
  createFeedBackup,
  restoreFeedBackup,
  validateFeedBackup,
} from '../src/lib/feed/feedBackup';
import {readFeedCache, writeFeedCache} from '../src/lib/feed/feedCache';
import {
  fetchFeedCatalogPage,
  getFeedCatalogAccountScope,
} from '../src/lib/feed/feedCatalogApi';
import {DEFAULT_FEED_CATALOG_IDS} from '../src/lib/feed/feedDefaults';
import {queryClient} from '../src/lib/client';
import {getPresetsForService} from '../src/components/feed/addCatalogHelpers';
import {getNextAnimeSeason, getSupportedFiltersForSource} from '../src/lib/feed/feedFilterOptions';
import type {FeedCatalog} from '../src/lib/feed/feedTypes';
import {
  clearFeedHeroCache,
  fetchFeedHeroMetadata,
} from '../src/lib/feed/feedHeroApi';
import {
  parseTmdbListInput,
  searchTmdbTitles,
} from '../src/lib/feed/tmdbCatalogApi';
import {
  canonicalAttachmentKeys,
  externalItemKey,
  resolveExternalAttachment,
} from '../src/lib/library/externalListTypes';
import {providerManager} from '../src/lib/services/ProviderManager';
import {__resetTrackingStorageForTests} from '../src/lib/tracking/storage';
import {__resetTraktAuthForTests} from '../src/lib/tracking/trakt/auth';
import useContentStore from '../src/lib/zustand/contentStore';
import useExternalListStore from '../src/lib/zustand/externalListStore';
import useFeedStore from '../src/lib/zustand/feedStore';
import useLocalContentStore from '../src/lib/zustand/localContentStore';
import useWatchListStore from '../src/lib/zustand/watchListStore';

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

describe('feed store, fetchers, cache, attachments & backup', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTrackingStore.clear();
    mockMainStore.clear();
    mockCacheStore.clear();
    mockExtra = {
      tmdbApiKey: 'tmdb-key',
      traktClientId: 'trakt-key',
      anilistClientId: '123',
      malClientId: 'mal-key',
    };
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
    useFeedStore.getState().reloadFromStorage();
    useExternalListStore.getState().reloadFromStorage();
    useWatchListStore.setState({watchList: [], collections: []});
    useLocalContentStore.setState({titles: []});
    useContentStore.setState({installedProviders: [], provider: {value: ''} as any});
  });

  afterEach(() => {
    queryClient.clear();
    globalThis.fetch = originalFetch;
  });

  it('seeds 6 TMDB metadata defaults with zero providers, keeps deleted defaults deleted, and supports restoreDefaults', () => {
    const initial = useFeedStore.getState().catalogs;
    expect(initial.map(c => c.id)).toEqual([...DEFAULT_FEED_CATALOG_IDS]);
    expect(initial.every(c => c.service === 'tmdb')).toBe(true);
    expect(useContentStore.getState().installedProviders).toEqual([]);

    // Remove all defaults and reload -> must stay empty
    for (const item of initial) {
      useFeedStore.getState().removeCatalog(item.id);
    }
    expect(useFeedStore.getState().catalogs).toEqual([]);
    useFeedStore.getState().reloadFromStorage();
    expect(useFeedStore.getState().catalogs).toEqual([]);

    // Add a custom catalog then restore defaults -> keeps custom + restores missing defaults
    const custom = useFeedStore.getState().addCatalog({
      name: 'My Custom Feed',
      service: 'anilist',
      source: {kind: 'anilist-preset', preset: 'trending'},
    });
    useFeedStore.getState().restoreDefaults();
    const restoredIds = useFeedStore.getState().catalogs.map(c => c.id);
    expect(restoredIds).toContain(custom.id);
    for (const defId of DEFAULT_FEED_CATALOG_IDS) {
      expect(restoredIds).toContain(defId);
    }
  });

  it('supports rename, filter updates, duplicate, hide/show, reorder, and move', () => {
    const store = useFeedStore.getState();
    const firstId = store.catalogs[0].id;
    store.renameCatalog(firstId, 'Renamed Trending');
    expect(useFeedStore.getState().catalogs[0].name).toBe('Renamed Trending');

    store.updateCatalog(firstId, {
      filters: {contentType: 'movie', timePeriod: 'day'},
    });
    expect(useFeedStore.getState().catalogs[0].filters).toEqual({
      contentType: 'movie',
      timePeriod: 'day',
    });

    const dup = store.duplicateCatalog(firstId);
    expect(dup).toBeDefined();
    expect(dup!.name).toBe('Renamed Trending Copy');
    expect(useFeedStore.getState().catalogs[1].id).toBe(dup!.id);

    store.toggleCatalogHidden(dup!.id);
    expect(useFeedStore.getState().catalogs[1].hidden).toBe(true);
    store.toggleCatalogHidden(dup!.id);
    expect(useFeedStore.getState().catalogs[1].hidden).toBe(false);

    store.moveCatalog(1, 0);
    expect(useFeedStore.getState().catalogs[0].id).toBe(dup!.id);

    const reversed = [...useFeedStore.getState().catalogs].reverse().map(c => c.id);
    store.reorderCatalogs(reversed);
    expect(useFeedStore.getState().catalogs.map(c => c.id)).toEqual(reversed);
  });

  it('fetches TMDB trending, filtered discover (Japanese Horror), public lists, and requires key cleanly', async () => {
    const urls: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('/trending/all/week')) {
        return jsonResponse({
          page: 1,
          total_pages: 3,
          results: [
            {
              id: 550,
              media_type: 'movie',
              title: 'Fight Club',
              poster_path: '/fc.jpg',
              release_date: '1999-10-15',
              vote_average: 8.43,
            },
          ],
        });
      }
      if (url.includes('/discover/movie')) {
        return jsonResponse({
          page: 1,
          total_pages: 1,
          results: [
            {
              id: 2671,
              title: 'Ring',
              poster_path: '/ring.jpg',
              release_date: '1998-01-31',
              vote_average: 7.3,
            },
          ],
        });
      }
      if (url.includes('/list/8276511')) {
        return jsonResponse({
          id: '8276511',
          name: 'Curated Classics',
          items: [
            {
              id: 129,
              media_type: 'movie',
              title: 'Spirited Away',
              poster_path: '/sa.jpg',
              release_date: '2001-07-20',
            },
          ],
        });
      }
      return jsonResponse({});
    }) as typeof fetch;

    const trending = await fetchFeedCatalogPage(useFeedStore.getState().catalogs[0], 1);
    expect(trending.hasNextPage).toBe(true);
    expect(trending.items[0]).toMatchObject({
      kind: 'external',
      key: 'tmdb:movie:550',
      item: {
        service: 'tmdb',
        remoteId: '550',
        tmdbId: 550,
        title: 'Fight Club',
        year: 1999,
        rating: 8.4,
        poster: 'https://image.tmdb.org/t/p/w500/fc.jpg',
        url: 'https://www.themoviedb.org/movie/550',
      },
    });

    const jpHorror: FeedCatalog = {
      id: 'jp-horror',
      name: 'Japanese Horror',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'discover'},
      filters: {
        contentType: 'movie',
        genre: '27',
        language: 'ja',
        year: 1998,
        sortBy: 'vote_average.desc',
      },
      createdAt: 1,
      updatedAt: 1,
    };
    const horrorRes = await fetchFeedCatalogPage(jpHorror, 1);
    expect(horrorRes.items).toHaveLength(1);
    expect(horrorRes.items[0].kind === 'external' && horrorRes.items[0].item.title).toBe(
      'Ring',
    );
    const discoverUrl = urls.find(u => u.includes('/discover/movie'))!;
    expect(discoverUrl).toContain('with_genres=27');
    expect(discoverUrl).toContain('with_original_language=ja');
    expect(discoverUrl).toContain('primary_release_year=1998');
    expect(discoverUrl).toContain('sort_by=vote_average.desc');
    expect(discoverUrl).toContain('vote_count.gte=200');

    expect(
      parseTmdbListInput('https://www.themoviedb.org/list/8276511-curated'),
    ).toEqual({listId: '8276511', defaultName: 'TMDB List #8276511'});

    const listCatalog: FeedCatalog = {
      id: 'tmdb-list-1',
      name: 'Curated',
      service: 'tmdb',
      source: {kind: 'tmdb-list', listId: '8276511'},
      createdAt: 1,
      updatedAt: 1,
    };
    const listRes = await fetchFeedCatalogPage(listCatalog, 1);
    expect(listRes.items).toHaveLength(1);
    expect(listRes.items[0].kind === 'external' && listRes.items[0].item.title).toBe(
      'Spirited Away',
    );

    mockExtra.tmdbApiKey = '';
    await expect(
      fetchFeedCatalogPage(useFeedStore.getState().catalogs[0], 1),
    ).rejects.toThrow('TMDB API key');
  });

  it('fetches Trakt, AniList, and MyAnimeList discovery catalogs cleanly', async () => {
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://api.trakt.tv/movies/watched/monthly')) {
        return jsonResponse([
          {
            watcher_count: 100,
            movie: {
              title: 'Inception',
              year: 2010,
              ids: {trakt: 16662, slug: 'inception-2010', imdb: 'tt1375666', tmdb: 27205},
              images: {poster: ['walter.trakt.tv/inc.jpg']},
            },
          },
        ]);
      }
      if (url === 'https://graphql.anilist.co') {
        const body = JSON.parse(String(init?.body || '{}'));
        expect(body.variables.genre).toBe('Horror');
        expect(body.variables.season).toBe('FALL');
        expect(body.variables.seasonYear).toBe(2024);
        return jsonResponse({
          data: {
            Page: {
              pageInfo: {hasNextPage: true},
              media: [
                {
                  id: 99,
                  format: 'TV',
                  episodes: 12,
                  seasonYear: 2024,
                  averageScore: 86,
                  title: {english: 'Dandadan', romaji: 'Dandadan'},
                  coverImage: {large: 'https://img/ddd.jpg'},
                },
              ],
            },
          },
        });
      }
      if (url.startsWith('https://api.myanimelist.net/v2/anime/ranking')) {
        expect((init?.headers as Record<string, string>)['X-MAL-CLIENT-ID']).toBe(
          'mal-key',
        );
        return jsonResponse({
          data: [
            {
              node: {
                id: 52991,
                title: 'Frieren',
                media_type: 'tv',
                start_date: '2023-09-29',
                mean: 9.3,
                num_episodes: 28,
                main_picture: {large: 'https://img/frieren.jpg'},
              },
            },
          ],
          paging: {next: 'https://api.myanimelist.net/v2/anime/ranking?offset=20'},
        });
      }
      return jsonResponse({});
    }) as typeof fetch;

    const traktRes = await fetchFeedCatalogPage(
      {
        id: 'trakt-w',
        name: 'Trakt Watched',
        service: 'trakt',
        source: {kind: 'trakt-preset', preset: 'watched'},
        filters: {contentType: 'movie', timePeriod: 'month', genre: 'sci-fi'},
        createdAt: 1,
        updatedAt: 1,
      },
      1,
    );
    expect(traktRes.items[0].kind === 'external' && traktRes.items[0].item.title).toBe(
      'Inception',
    );

    const aniRes = await fetchFeedCatalogPage(
      {
        id: 'ani-s',
        name: 'Fall Anime',
        service: 'anilist',
        source: {kind: 'anilist-preset', preset: 'seasonal'},
        filters: {season: 'FALL', seasonYear: 2024, genre: 'Horror'},
        createdAt: 1,
        updatedAt: 1,
      },
      1,
    );
    expect(aniRes.hasNextPage).toBe(true);
    expect(aniRes.items[0].kind === 'external' && aniRes.items[0].item.rating).toBe(8.6);

    const malRes = await fetchFeedCatalogPage(
      {
        id: 'mal-top',
        name: 'Top Anime',
        service: 'myanimelist',
        source: {kind: 'mal-preset', preset: 'all'},
        createdAt: 1,
        updatedAt: 1,
      },
      1,
    );
    expect(malRes.hasNextPage).toBe(true);
    expect(malRes.items[0].kind === 'external' && malRes.items[0].item.title).toBe(
      'Frieren',
    );
  });

  it('skips empty relation pages, retains the cursor and only includes real anime sequels', async () => {
    const catalog: FeedCatalog = {
      id: 'season-sequels', name: 'Sequels', service: 'anilist',
      source: {kind: 'anilist-preset', preset: 'seasonal_sequels'},
      filters: {season: 'WINTER', seasonYear: 2027}, createdAt: 1, updatedAt: 1,
    };
    const calls: number[] = [];
    globalThis.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const {query, variables} = JSON.parse(String(init?.body));
      expect(query).toContain('relationType(version:2)');
      expect(variables).toMatchObject({season: 'WINTER', seasonYear: 2027});
      calls.push(variables.page);
      const entry = (id: number, relationType: string, type = 'ANIME') => ({
        id, relations: {edges: [{relationType, node: {type}}]},
      });
      const media = variables.page === 1
        ? [entry(1, 'SEQUEL'), entry(2, 'PREQUEL', 'MANGA'), entry(3, 'SIDE_STORY')]
        : [entry(4, 'PREQUEL'), entry(4, 'PREQUEL')];
      return jsonResponse({data: {Page: {media, pageInfo: {hasNextPage: true}}}});
    }) as typeof fetch;
    const page = await fetchFeedCatalogPage(catalog, 1);
    expect(calls).toEqual([1, 2]);
    expect(page.items.map(item => item.key)).toEqual(['anilist:series:4']);
    writeFeedCache(catalog, 'public', page);
    expect(readFeedCache(catalog, 'public')?.nextPage).toBe(3);
  });

  it('finds only unwatched direct sequels, including planned titles, per account', async () => {
    const catalog: FeedCatalog = {
      id: 'my-sequels', name: 'My Sequels', service: 'anilist',
      source: {kind: 'anilist-sequels'}, createdAt: 1, updatedAt: 1,
    };
    expect(() => validateFeedBackup({catalogs: [catalog]})).not.toThrow();
    await expect(fetchFeedCatalogPage(catalog, 1)).rejects.toThrow('Connect AniList');
    mockTrackingStore.set('anilist:session', JSON.stringify({name: 'alice', access_token: 't1', expires: 9e15}));
    expect(getFeedCatalogAccountScope(catalog)).toBe('anilist:alice');
    globalThis.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const {query, variables} = JSON.parse(String(init?.body));
      if (query.includes('MediaListCollection')) {
        const entries = ['COMPLETED', 'CURRENT', 'PLANNING', 'DROPPED', 'PAUSED', 'REPEATING']
          .map((status, i) => ({status, media: {id: i + 1, title: {english: 'Anime ' + i}}}));
        return jsonResponse({data: {MediaListCollection: {lists: [{name: 'Favorites', entries}]}}});
      }
      expect(variables.ids).toEqual([1, 2, 6]);
      const edge = (id: number, extra = {}, relationType = 'SEQUEL') =>
        ({relationType, node: {id, type: 'ANIME', isAdult: false, ...extra}});
      const edges = [edge(2), edge(3), edge(4), edge(5), edge(7, {type: 'MANGA'}),
        edge(8, {isAdult: true}), edge(9, {}, 'SPIN_OFF'), edge(10, {format: 'MOVIE'}),
        edge(11, {status: 'CANCELLED'})];
      return jsonResponse({data: {Page: {media: [
        {id: 1, relations: {edges}}, {id: 2, relations: {edges: [edge(3)]}},
      ]}}});
    }) as typeof fetch;
    const result = await fetchFeedCatalogPage(catalog, 1);
    expect(result.items.map(i => i.key)).toEqual(['anilist:series:3', 'anilist:movie:10']);
    expect(result.hasNextPage).toBe(false);
  });

  it('uses a single connected list across pages of My Sequels', async () => {
    const catalog: FeedCatalog = {
      id: 'my-sequels', name: 'My Sequels', service: 'anilist',
      source: {kind: 'anilist-sequels'}, createdAt: 1, updatedAt: 1,
    };
    mockTrackingStore.set('anilist:session', JSON.stringify({name: 'bob', access_token: 't1', expires: 9e15}));
    let listRequests = 0;
    globalThis.fetch = jest.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const {query, variables} = JSON.parse(String(init?.body));
      if (query.includes('MediaListCollection')) {
        listRequests++;
        const entries = Array.from({length: 31}, (_, i) => ({
          status: 'COMPLETED', media: {id: i + 1},
        }));
        return jsonResponse({data: {MediaListCollection: {lists: [{name: 'Completed', entries}]}}});
      }
      const id = variables.ids[0];
      const node = {id: id + 100, type: 'ANIME', isAdult: false};
      const media = [{id, relations: {edges: [{relationType: 'SEQUEL', node}]}}];
      return jsonResponse({data: {Page: {media}}});
    }) as typeof fetch;
    const first = await fetchFeedCatalogPage(catalog, 1);
    expect(first.hasNextPage).toBe(true);
    const second = await fetchFeedCatalogPage(catalog, first.nextPage!);
    expect(second.items[0].key).toBe('anilist:series:131');
    expect(second.hasNextPage).toBe(false);
    expect(listRequests).toBe(1);
  });

  it('exposes new charts and advances next season across the year boundary', async () => {
    expect(getNextAnimeSeason(new Date(2026, 11, 31))).toEqual({season: 'WINTER', seasonYear: 2027});
    const seen: string[] = [];
    globalThis.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      seen.push(url);
      return jsonResponse(url.includes('trakt.tv') ? [] : {});
    }) as typeof fetch;
    for (const service of ['trakt', 'myanimelist', 'tmdb'] as const) {
      for (const {draft} of getPresetsForService(service)) {
        const preset = 'preset' in draft.source ? draft.source.preset : '';
        if (!['played','favorited','collected','boxoffice','ova','movie','tv','special',
              'new_series','upcoming_series','new_movies'].includes(preset)) continue;
        await fetchFeedCatalogPage({...draft, id: preset, createdAt: 1, updatedAt: 1}, 1);
      }
    }
    for (const chart of ['played', 'favorited', 'collected']) {
      expect(seen.some(url => url.includes('/shows/' + chart + '/weekly'))).toBe(true);
    }
    expect(seen.filter(url => url.includes('boxoffice'))).toHaveLength(1);
    for (const ranking of ['movie','tv','ova','special']) {
      expect(seen.some(url => url.includes('ranking_type=' + ranking))).toBe(true);
    }
    expect(seen.filter(url => url.includes('first_air_date.gte='))).toHaveLength(2);
    expect(seen.filter(url => url.includes('primary_release_date.lte='))).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    const day = (offset: number) =>
      new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
    const discover = seen.filter(url => url.includes('/discover/'));
    expect(discover).toEqual(expect.arrayContaining([
      expect.stringContaining('primary_release_date.gte=' + day(-29) + '&primary_release_date.lte=' + today),
      expect.stringContaining('first_air_date.gte=' + day(-29) + '&first_air_date.lte=' + today),
      expect.stringContaining('first_air_date.gte=' + day(1) + '&first_air_date.lte=' + day(30)),
    ]));
  });

  it('reads Library local collections and imported lists cleanly', async () => {
    useWatchListStore.setState({
      collections: [
        {id: 'col-1', name: 'Weekend', icon: 'popcorn', createdAt: 1, updatedAt: 1},
      ],
      watchList: [
        {
          title: 'Local Pick',
          poster: 'https://img/lp.jpg',
          link: '/local-1',
          provider: 'prov1',
          collections: ['col-1'],
        },
        {
          title: 'Other Pick',
          poster: 'https://img/op.jpg',
          link: '/local-2',
          provider: 'prov1',
          collections: ['other'],
        },
      ],
    });

    const libRes = await fetchFeedCatalogPage(
      {
        id: 'lib-1',
        name: 'Weekend',
        service: 'library',
        source: {kind: 'library-local', collectionId: 'col-1'},
        createdAt: 1,
        updatedAt: 1,
      },
      1,
    );
    expect(libRes.items).toHaveLength(1);
    expect(libRes.items[0]).toMatchObject({
      kind: 'library',
      title: 'Local Pick',
      link: '/local-1',
      provider: 'prov1',
    });

    useExternalListStore.getState().addImportedList({
      service: 'trakt',
      name: 'Sci-Fi Public',
      target: {type: 'trakt-list-id', listId: 'sci-fi'},
    });
    const impId = useExternalListStore.getState().importedLists[0].id;
    globalThis.fetch = jest.fn(async () =>
      jsonResponse([
        {
          type: 'movie',
          movie: {title: 'Blade Runner', year: 1982, ids: {trakt: 88, tmdb: 78}},
        },
      ]),
    ) as typeof fetch;

    const impRes = await fetchFeedCatalogPage(
      {
        id: 'lib-imp',
        name: 'Sci-Fi Public',
        service: 'trakt',
        source: {kind: 'library-imported', importedListId: impId},
        createdAt: 1,
        updatedAt: 1,
      },
      1,
    );
    expect(impRes.items[0].kind === 'external' && impRes.items[0].item.title).toBe(
      'Blade Runner',
    );
  });

  it('isolates personal Feed caches by account and invalidates on filter change', () => {
    const personalCatalog: FeedCatalog = {
      id: 'ani-wl',
      name: 'AniList Watching',
      service: 'anilist',
      source: {kind: 'anilist-personal', tabId: 'Watching'},
      createdAt: 1,
      updatedAt: 1,
    };

    mockTrackingStore.set(
      'anilist:session',
      JSON.stringify({access_token: 't1', expires_in: 3600, expires: 9e15, name: 'alice'}),
    );
    const aliceScope = getFeedCatalogAccountScope(personalCatalog);
    expect(aliceScope).toBe('anilist:alice');

    writeFeedCache(personalCatalog, aliceScope, {
      page: 1,
      hasNextPage: false,
      items: [
        {
          kind: 'external',
          key: 'anilist:series:1',
          item: {
            key: 'anilist:series:1',
            service: 'anilist',
            remoteId: '1',
            kind: 'series',
            title: 'Alice Anime',
          },
        },
      ],
    });
    expect(readFeedCache(personalCatalog, aliceScope)?.items).toHaveLength(1);

    mockTrackingStore.set(
      'anilist:session',
      JSON.stringify({access_token: 't2', expires_in: 3600, expires: 9e15, name: 'bob'}),
    );
    const bobScope = getFeedCatalogAccountScope(personalCatalog);
    expect(bobScope).toBe('anilist:bob');
    expect(readFeedCache(personalCatalog, bobScope)).toBeUndefined();

    // Filter change changes fingerprint so stale filter results never bleed through
    const discovery: FeedCatalog = {
      id: 'disc-1',
      name: 'Discover',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'discover'},
      filters: {genre: '27'},
      createdAt: 1,
      updatedAt: 1,
    };
    writeFeedCache(discovery, 'public', {page: 1, hasNextPage: true, items: []});
    expect(readFeedCache(discovery, 'public')).toBeDefined();
    expect(
      readFeedCache({...discovery, filters: {genre: '35'}}, 'public'),
    ).toBeUndefined();
  });

  it('shares attachments between Feed TMDB items and Library Trakt items via canonical keys', () => {
    const tmdbItem = {
      key: externalItemKey('tmdb', 'movie', '550'),
      service: 'tmdb' as const,
      remoteId: '550',
      kind: 'movie' as const,
      title: 'Fight Club',
      tmdbId: 550,
    };
    const traktItem = {
      key: externalItemKey('trakt', 'movie', '387'),
      service: 'trakt' as const,
      remoteId: '387',
      kind: 'movie' as const,
      title: 'Fight Club',
      tmdbId: 550,
      imdbId: 'tt0137523',
    };

    const keys = canonicalAttachmentKeys(tmdbItem);
    useExternalListStore.getState().attachItem(
      tmdbItem.key,
      {provider: 'p1', link: '/fc', title: 'Fight Club'},
      keys,
    );

    const resolvedFromTrakt = resolveExternalAttachment(
      useExternalListStore.getState().attachments,
      traktItem,
    );
    expect(resolvedFromTrakt).toMatchObject({provider: 'p1', link: '/fc'});

    useExternalListStore
      .getState()
      .detachItem(traktItem.key, canonicalAttachmentKeys(traktItem));
    expect(
      resolveExternalAttachment(useExternalListStore.getState().attachments, tmdbItem),
    ).toBeUndefined();
  });

  it('exposes only supported filter flags per service/source', () => {
    expect(
      getSupportedFiltersForSource({kind: 'tmdb-preset', preset: 'trending'}),
    ).toMatchObject({contentType: true, timePeriod: true, genre: false, season: false});
    expect(
      getSupportedFiltersForSource({kind: 'anilist-preset', preset: 'seasonal'}),
    ).toMatchObject({season: true, genre: true, sortBy: true, language: false});
    expect(
      getSupportedFiltersForSource({kind: 'library-local', collectionId: '__all__'}),
    ).toMatchObject({
      contentType: false,
      genre: false,
      year: false,
      language: false,
      sortBy: false,
      timePeriod: false,
      season: false,
    });
  });

  it('exports, validates, and restores Feed backup in replace and merge modes cleanly', () => {
    useFeedStore.getState().addCatalog({
      name: 'Anime Discover',
      service: 'anilist',
      source: {kind: 'anilist-preset', preset: 'trending'},
    });

    const exported = createFeedBackup();
    expect(exported.catalogs.some(c => c.name === 'Anime Discover')).toBe(true);

    const full = parseBackup(JSON.stringify(createBackup({feed: true})));
    expect(full.version).toBe(BACKUP_VERSION);
    expect(full.feed?.catalogs).toEqual(exported.catalogs);

    expect(() => validateFeedBackup({catalogs: [{id: '', name: 'bad'}]})).toThrow(
      'invalid feed catalogs',
    );

    // Replace mode
    const replacedCatalog: FeedCatalog = {
      id: 'imported-feed-1',
      name: 'Imported Feed',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'popular'},
      createdAt: 100,
      updatedAt: 100,
    };
    restoreFeedBackup({catalogs: [replacedCatalog], defaultsSeeded: true}, {mode: 'replace'});
    expect(useFeedStore.getState().catalogs).toEqual([replacedCatalog]);

    // Merge mode keeps existing + appends new
    const extraCatalog: FeedCatalog = {
      id: 'imported-feed-2',
      name: 'Extra Merged',
      service: 'trakt',
      source: {kind: 'trakt-preset', preset: 'popular'},
      createdAt: 200,
      updatedAt: 200,
    };
    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        feed: {catalogs: [replacedCatalog, extraCatalog], defaultsSeeded: true},
      },
      {mode: 'merge'},
    );
    expect(useFeedStore.getState().catalogs.map(c => c.id)).toEqual([
      'imported-feed-1',
      'imported-feed-2',
    ]);
  });

  it('loads provider catalogs/genres (static arrays and functions), fetches provider Feed rows, and backs them up cleanly', async () => {
    mockGetProviderModules.mockReturnValue({
      value: 'vmovies',
      sourceAuthor: 'tester',
      modules: {catalog: 'catalog-code', posts: 'posts-code'},
    });

    // Static arrays
    mockSandboxInvoke.mockResolvedValueOnce({
      catalog: [{title: 'New Shows', filter: 'new-shows'}],
      genres: [{title: 'Sci-Fi', filter: 'genre/sci-fi'}],
    });
    const staticResult = await providerManager.getCatalogAndGenres({
      providerValue: 'vmovies',
    });
    expect(staticResult).toEqual({
      catalog: [{title: 'New Shows', filter: 'new-shows'}],
      genres: [{title: 'Sci-Fi', filter: 'genre/sci-fi'}],
    });

    // Async function exports
    mockSandboxInvoke.mockResolvedValueOnce({
      catalog: async () => [{title: 'Top Movies', filter: 'top-movies'}],
      genres: async () => [{title: 'Action', filter: 'genre/action'}],
    });
    const fnResult = await providerManager.getCatalogAndGenres({
      providerValue: 'vmovies',
    });
    expect(fnResult).toEqual({
      catalog: [{title: 'Top Movies', filter: 'top-movies'}],
      genres: [{title: 'Action', filter: 'genre/action'}],
    });

    const providerCatalog: FeedCatalog = {
      id: 'prov-cat-1',
      name: 'VMovies · New Shows',
      service: 'provider',
      source: {
        kind: 'provider-catalog',
        providerValue: 'vmovies',
        providerName: 'VMovies',
        filter: 'new-shows',
        categoryType: 'catalog',
      },
      createdAt: 1,
      updatedAt: 1,
    };

    // Throws when uninstalled
    await expect(fetchFeedCatalogPage(providerCatalog, 1)).rejects.toThrow(
      'Install VMovies in Extensions',
    );

    // Throws when disabled
    useContentStore.setState({
      installedProviders: [
        {
          value: 'vmovies',
          display_name: 'VMovies',
          installed: true,
          disabled: true,
          type: 'global',
          version: '1.0.0',
          icon: '',
          source: {author: 'tester', url: 'https://example.com'},
        } as any,
      ],
    });
    await expect(fetchFeedCatalogPage(providerCatalog, 1)).rejects.toThrow(
      'disabled in Extensions',
    );

    // Loads and deduplicates posts when enabled
    useContentStore.setState({
      installedProviders: [
        {
          value: 'vmovies',
          display_name: 'VMovies',
          installed: true,
          disabled: false,
          type: 'global',
          version: '1.0.0',
          icon: '',
          source: {author: 'tester', url: 'https://example.com'},
        } as any,
      ],
    });
    mockSandboxInvoke.mockResolvedValueOnce([
      {
        title: 'Dark Matter',
        link: 'https://vmovies.test/dark-matter',
        image: 'https://vmovies.test/dm.jpg',
        cornerTag: 'HD',
        borderRadius: 12,
      },
      {
        title: 'Dark Matter Duplicate',
        link: 'https://vmovies.test/dark-matter',
        image: 'https://vmovies.test/dm2.jpg',
      },
    ]);

    const feedPage = await fetchFeedCatalogPage(providerCatalog, 1);
    expect(feedPage.hasNextPage).toBe(true);
    expect(feedPage.items).toEqual([
      {
        kind: 'provider',
        key: 'provider:vmovies:https://vmovies.test/dark-matter',
        heroItem: expect.objectContaining({
          directProvider: true,
          providerLink: 'https://vmovies.test/dark-matter',
          providerValue: 'vmovies',
        }),
        title: 'Dark Matter',
        poster: 'https://vmovies.test/dm.jpg',
        link: 'https://vmovies.test/dark-matter',
        provider: 'vmovies',
        cornerTag: 'HD',
        borderRadius: 12,
      },
    ]);

    // Backup round-trip and validation
    restoreFeedBackup({catalogs: [providerCatalog], defaultsSeeded: true});
    const backup = createFeedBackup();
    expect(backup.catalogs).toEqual([providerCatalog]);
    expect(() =>
      validateFeedBackup({
        catalogs: [
          {
            ...providerCatalog,
            source: {kind: 'provider-catalog', providerValue: ''},
          },
        ],
      }),
    ).toThrow('invalid feed catalogs');
  });

  it('defaults showHero and showSearch to false, persists updates, and round-trips in backup', () => {
    expect(useFeedStore.getState().showHero).toBe(false);
    expect(useFeedStore.getState().showSearch).toBe(false);

    useFeedStore.getState().setShowHero(true);
    useFeedStore.getState().setShowSearch(true);
    expect(useFeedStore.getState().showHero).toBe(true);
    expect(useFeedStore.getState().showSearch).toBe(true);

    useFeedStore.getState().reloadFromStorage();
    expect(useFeedStore.getState().showHero).toBe(true);
    expect(useFeedStore.getState().showSearch).toBe(true);

    const backup = createFeedBackup();
    expect(backup.settings).toEqual({showHero: true, showSearch: true});

    restoreFeedBackup({catalogs: [], defaultsSeeded: true});
    expect(useFeedStore.getState().showHero).toBe(false);
    expect(useFeedStore.getState().showSearch).toBe(false);

    restoreFeedBackup(backup);
    expect(useFeedStore.getState().showHero).toBe(true);
    expect(useFeedStore.getState().showSearch).toBe(true);

    expect(() =>
      validateFeedBackup({catalogs: [], settings: {showHero: 'yes' as any}}),
    ).toThrow('invalid feed catalogs');
  });

  it.each(['myanimelist', 'anilist'] as const)('uses local %s mappings before title search', async service => {
    const remoteId = service === 'myanimelist' ? '59088' : '178083';
    const lookup = jest.spyOn(mappings, 'mappedTmdbId').mockResolvedValueOnce(105009)
      .mockResolvedValueOnce(undefined);
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue(jsonResponse({results: []}));
    globalThis.fetch = fetchMock;
    const item = {service, remoteId, key: service, kind: 'series' as const, title: 'Tokyo Revengers'};
    try {
      await fetchFeedHeroMetadata(item);
      expect(lookup).toHaveBeenCalledWith(service, remoteId, 'series');
      expect(fetchMock.mock.calls[0][0]).toContain('/tv/105009?');
      await fetchFeedHeroMetadata(item);
      expect(fetchMock.mock.calls[1][0]).toContain('/search/tv?');
    } finally {
      lookup.mockRestore();
    }
  });

  it('searches TMDB multi-search and enriches hero metadata via TMDB + Cinemeta', async () => {
    mockExtra = {tmdbApiKey: 'tmdb-key'};
    const fetchMock = jest.fn<typeof fetch>();
    globalThis.fetch = fetchMock;
    clearFeedHeroCache();

    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        page: 1,
        total_pages: 2,
        results: [
          {id: 1, media_type: 'person', name: 'Ignored Person'},
          {
            id: 27205,
            media_type: 'movie',
            title: 'Inception',
            poster_path: '/inception.jpg',
            release_date: '2010-07-16',
            vote_average: 8.37,
          },
        ],
      }),
    );

    const searchPage = await searchTmdbTitles('Inception', 1);
    expect(searchPage.hasNextPage).toBe(true);
    expect(searchPage.items).toHaveLength(1);
    expect(searchPage.items[0]).toMatchObject({
      kind: 'external',
      item: {
        service: 'tmdb',
        remoteId: '27205',
        kind: 'movie',
        title: 'Inception',
        year: 2010,
        rating: 8.4,
        tmdbId: 27205,
      },
    });

    // TMDB has backdrop & genres, SVG logo skipped -> Cinemeta supplies PNG logo
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          title: 'Inception',
          backdrop_path: '/inc-bg.jpg',
          poster_path: '/inc-poster.jpg',
          genres: [{name: 'Sci-Fi'}, {name: 'Action'}],
          external_ids: {imdb_id: 'tt1375666'},
          images: {
            logos: [{file_path: '/inc-logo.svg', iso_639_1: 'en'}],
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          meta: {
            name: 'Inception',
            logo: 'https://cinemeta.test/inc-logo.png',
          },
        }),
      );

    const external = (searchPage.items[0] as Extract<(typeof searchPage.items)[0], {kind: 'external'}>).item;
    const meta = await fetchFeedHeroMetadata(external);
    fetchMock.mockRejectedValueOnce(new Error('Offline'));
    await expect(fetchFeedHeroMetadata(external, undefined, true)).resolves.toEqual(meta);
    expect(meta).toEqual({
      key: external.key,
      title: 'Inception',
      background: 'https://image.tmdb.org/t/p/w1280/inc-bg.jpg',
      poster: 'https://image.tmdb.org/t/p/w500/inc-poster.jpg',
      logo: 'https://cinemeta.test/inc-logo.png',
      genres: ['Sci-Fi', 'Action'],
      imdbId: 'tt1375666',
      tmdbId: 27205,
    });
  });
});
