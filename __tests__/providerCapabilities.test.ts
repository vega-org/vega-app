import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockGetPosts = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockGetCatalog = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockGetMetaData = jest.fn<(...args: any[]) => Promise<any>>();
const mockGetStream = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockGetDetails = jest.fn<(...args: any[]) => Promise<any>>();
const mockMappedTmdbId = jest.fn<(...args: any[]) => Promise<number | undefined>>();
let mockTmdbKey = '';
let mockInstalledProviders: any[] = [];

jest.mock('react-native-mmkv-storage', () => {
  const store = new Map<string, string>();
  return {
    mockStore: store,
    MMKVLoader: class {
      withInstanceID() {
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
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

const {mockStore: mockCache} = jest.requireMock('react-native-mmkv-storage') as {
  mockStore: Map<string, string>;
};

jest.mock('../src/lib/storage', () => ({
  cacheStorage: {
    getString: (key: string) => mockCache.get(key),
    setString: (key: string, value: string) => {
      mockCache.set(key, value);
    },
  },
}));

jest.mock('../src/lib/zustand/contentStore', () => ({
  __esModule: true,
  default: {
    getState: () => ({
      installedProviders: mockInstalledProviders,
    }),
  },
}));

jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getCatalog: (...args: any[]) => mockGetCatalog(...args),
    getPosts: (...args: any[]) => mockGetPosts(...args),
    getMetaData: (...args: any[]) => mockGetMetaData(...args),
    getStream: (...args: any[]) => mockGetStream(...args),
    getDetails: (...args: any[]) => mockGetDetails(...args),
  },
}));

jest.mock('../src/lib/tracking/mappings', () => ({
  mappedTmdbId: (...args: any[]) => mockMappedTmdbId(...args),
}));

jest.mock('../src/lib/feed/tmdbCatalogApi', () => ({
  fetchTmdbCatalogPage: jest.fn(),
  getOptionalTmdbApiKey: () => mockTmdbKey,
}));

jest.mock('../src/lib/hooks/useHomePageData', () => ({
  prefetchArtworkShape: jest.fn(),
}));

import {
  DEFAULT_PROVIDER_CAPABILITIES,
  canBrowseProviderOnHome,
  canSearchStreamingProvider,
  canStreamFromProvider,
  getProviderCapabilities,
  getRequiredProviderModuleFiles,
  hasProviderCapability,
  isCatalogOnlyProvider,
  normalizeProviderCapabilities,
} from '../src/lib/providers/capabilities';
import {parseProviderBundleJson} from '../src/lib/services/localProviderBundle';
import {fetchProviderCatalogPage} from '../src/lib/feed/providerFeedApi';
import {fetchFeedHeroMetadata} from '../src/lib/feed/feedHeroApi';
import {
  getGenreOptionsForService,
  getLanguageOptionsForSource,
  getSortOptionsForService,
  getSupportedFiltersForSource,
} from '../src/lib/feed/feedFilterOptions';
import {normalizeFeedFilters} from '../src/lib/feed/feedTypes';
import {testProvider} from '../src/lib/services/providerDiagnostics';

const originalFetch = globalThis.fetch;

describe('unified provider capabilities', () => {
  beforeEach(() => {
    mockCache.clear();
    mockTmdbKey = '';
    mockInstalledProviders = [];
    mockGetCatalog.mockReset();
    mockGetPosts.mockReset();
    mockGetMetaData.mockReset();
    mockGetStream.mockReset();
    mockGetDetails.mockReset();
    mockMappedTmdbId.mockReset();
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('normalizes capabilities and preserves legacy defaults when omitted', () => {
    expect(normalizeProviderCapabilities(undefined)).toBeUndefined();
    expect(normalizeProviderCapabilities(['invalid'])).toBeUndefined();
    expect(normalizeProviderCapabilities(['CATALOG', 'catalog', 'search', 'bogus'])).toEqual([
      'catalog',
      'search',
    ]);

    expect(getProviderCapabilities({})).toEqual(DEFAULT_PROVIDER_CAPABILITIES);
    expect(canBrowseProviderOnHome({})).toBe(true);
    expect(canStreamFromProvider({})).toBe(true);
    expect(canSearchStreamingProvider({})).toBe(true);
    expect(isCatalogOnlyProvider({})).toBe(false);

    const catalogOnly = {capabilities: ['catalog' as const]};
    expect(hasProviderCapability(catalogOnly, 'catalog')).toBe(true);
    expect(isCatalogOnlyProvider(catalogOnly)).toBe(true);
    expect(canBrowseProviderOnHome(catalogOnly)).toBe(false);
    expect(canStreamFromProvider(catalogOnly)).toBe(false);
    expect(canSearchStreamingProvider(catalogOnly)).toBe(false);
    expect(getRequiredProviderModuleFiles(catalogOnly.capabilities)).toEqual(['catalog']);

    const searchableCatalog = {capabilities: ['catalog' as const, 'search' as const]};
    expect(isCatalogOnlyProvider(searchableCatalog)).toBe(true);
    expect(canSearchStreamingProvider(searchableCatalog)).toBe(false);
    expect(getRequiredProviderModuleFiles(searchableCatalog.capabilities)).toEqual(['catalog']);

    const streamOnly = {capabilities: ['stream' as const, 'search' as const]};
    expect(canBrowseProviderOnHome(streamOnly)).toBe(false);
    expect(canStreamFromProvider(streamOnly)).toBe(true);
    expect(canSearchStreamingProvider(streamOnly)).toBe(true);
    expect(getRequiredProviderModuleFiles(streamOnly.capabilities)).toEqual([
      'posts',
      'meta',
      'stream',
    ]);
    expect(getRequiredProviderModuleFiles(undefined)).toEqual([
      'posts',
      'meta',
      'stream',
      'catalog',
    ]);
  });

  it('validates single-file catalog bundles while still requiring modules for regular providers', () => {
    const catalogBundle = parseProviderBundleJson(
      JSON.stringify({
        value: 'animeCharts',
        display_name: 'Anime Charts',
        version: '1.0.0',
        capabilities: ['catalog'],
        modules: {
          catalog: 'exports.catalog = []; exports.getPosts = async () => [];',
        },
      }),
      'anime-charts.json',
    );
    expect(catalogBundle.providers[0].capabilities).toEqual(['catalog']);
    expect(catalogBundle.modulesByValue.animeCharts.catalog).toBeTruthy();

    expect(() =>
      parseProviderBundleJson(
        JSON.stringify({
          value: 'regularBroken',
          display_name: 'Broken Regular',
          version: '1.0.0',
          modules: {
            catalog: 'exports.catalog = [];',
          },
        }),
        'broken.json',
      ),
    ).toThrow(/missing required modules/i);
  });

  it('maps catalog-only feed items to external items and forwards normalized custom filters', async () => {
    mockInstalledProviders = [
      {
        value: 'animeCharts',
        display_name: 'Anime Charts',
        version: '1.0.0',
        icon: '',
        disabled: false,
        installed: true,
        type: 'anime',
        capabilities: ['catalog'],
        source: {author: 'test', url: 'https://example.com'},
      },
    ];
    mockGetPosts.mockResolvedValue([
      {
        id: 'entry-1',
        title: 'The Apothecary Diaries',
        link: '',
        type: 'series',
        image: 'https://example.com/poster.jpg',
        background: 'https://example.com/bg.jpg',
        logo: 'https://example.com/logo.png',
        description: 'A young apothecary...',
        genres: ['Drama', 'Mystery'],
        year: 2023,
        rating: 8.6,
        ids: {tmdb: 209867, anilist: 161645, mal: 54492},
      },
    ]);

    const filters = normalizeFeedFilters({
      genre: 'mystery',
      year: 2023,
      custom: {platform: 'netflix', dubbed: true, blank: '   '},
    });
    expect(filters).toEqual({
      genre: 'mystery',
      year: 2023,
      custom: {platform: 'netflix', dubbed: true},
    });

    const page = await fetchProviderCatalogPage(
      {
        kind: 'provider-catalog',
        providerValue: 'animeCharts',
        providerName: 'Anime Charts',
        filter: 'discover',
        categoryType: 'catalog',
        catalogOnly: true,
      },
      1,
      undefined,
      filters,
    );

    expect(mockGetPosts).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: 'discover',
        page: 1,
        providerValue: 'animeCharts',
        filters: {
          genre: 'mystery',
          year: 2023,
          custom: {platform: 'netflix', dubbed: true},
        },
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.items[0].kind).toBe('external');
    if (page.items[0].kind === 'external') {
      expect(page.items[0].item).toMatchObject({
        service: 'provider',
        kind: 'series',
        title: 'The Apothecary Diaries',
        background: 'https://example.com/bg.jpg',
        logo: 'https://example.com/logo.png',
        description: 'A young apothecary...',
        genres: ['Drama', 'Mystery'],
        tmdbId: 209867,
        anilistId: 161645,
        malId: 54492,
        providerValue: 'animeCharts',
        providerItemId: 'entry-1',
      });
    }
  });

  it('resolves hero metadata in priority order: post -> getDetails -> ID enrichment', async () => {
    mockTmdbKey = 'tmdb-test-key';
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => ({
        overview: 'TMDB overview',
        backdrop_path: '/tmdb-bg.jpg',
        poster_path: '/tmdb-poster.jpg',
        genres: [{name: 'Action'}],
        images: {logos: [{file_path: '/tmdb-logo.png', iso_639_1: 'en'}]},
      }),
    } as Response);
    globalThis.fetch = fetchMock;

    mockGetDetails.mockResolvedValue({
      logo: 'https://provider.test/logo.png',
      description: 'Provider details description',
      ids: {anilist: 178083},
    });
    mockMappedTmdbId.mockResolvedValue(105009);

    const meta = await fetchFeedHeroMetadata({
      key: 'provider:series:animeCharts:ep1',
      service: 'provider',
      remoteId: 'animeCharts:ep1',
      kind: 'series',
      title: 'Tokyo Revengers',
      poster: 'https://provider.test/poster.jpg',
      background: 'https://provider.test/bg.jpg',
      providerValue: 'animeCharts',
      providerItemId: 'ep1',
    });

    expect(mockGetDetails).toHaveBeenCalledWith(
      expect.objectContaining({providerValue: 'animeCharts', id: 'ep1'}),
    );
    expect(mockMappedTmdbId).toHaveBeenCalledWith('anilist', '178083', 'series');
    expect(meta.background).toBe('https://provider.test/bg.jpg');
    expect(meta.logo).toBe('https://provider.test/logo.png');
    expect(meta.description).toBe('Provider details description');
    expect(meta.genres).toEqual(['Action']);
    expect(meta.tmdbId).toBe(105009);
  });

  it('sends declared defaults and preserves explicit false', async () => {
    mockInstalledProviders = [{value: 'charts', capabilities: ['catalog']}];
    mockGetPosts.mockResolvedValue([]);
    await fetchProviderCatalogPage({
      kind: 'provider-catalog', providerValue: 'charts', providerName: 'Charts',
      filter: 'top', categoryType: 'catalog',
      customFilters: [
        {type: 'toggle', key: 'one', label: 'One', default: true},
        {type: 'toggle', key: 'two', label: 'Two', default: true},
      ],
    }, 1, undefined, {custom: {two: false}});
    expect(mockGetPosts).toHaveBeenCalledWith(expect.objectContaining({
      filters: {custom: {one: true, two: false}},
    }));
  });

  it('derives supported filter UI options for provider catalogs', () => {
    const source = {
      kind: 'provider-catalog' as const,
      providerValue: 'animeCharts',
      providerName: 'Anime Charts',
      filter: 'discover',
      categoryType: 'catalog' as const,
      filterConfig: {
        contentType: ['movie', 'series'] as ('movie' | 'series')[],
        genre: [{label: 'Action', value: 'action'}],
        year: true,
        season: true,
        language: [{label: 'Japanese', value: 'ja'}],
        timePeriod: ['day', 'week'] as ('day' | 'week')[],
        sortBy: [{label: 'Popular', value: 'popular'}],
      },
    };
    expect(getSupportedFiltersForSource(source)).toEqual({
      contentType: true,
      allowedContentTypes: ['all', 'movie', 'series'],
      genre: true,
      year: true,
      language: true,
      sortBy: true,
      timePeriod: true,
      allowedTimePeriods: ['day', 'week'],
      season: true,
    });
    expect(getGenreOptionsForService('provider', source)).toEqual([{label: 'Action', value: 'action'}]);
    expect(getLanguageOptionsForSource(source)).toEqual([{label: 'Japanese', value: 'ja'}]);
    expect(getSortOptionsForService('provider', source)).toEqual([{label: 'Popular', value: 'popular'}]);
  });

  it('tests catalog-only providers using catalog and posts stages without requiring streams', async () => {
    mockGetCatalog.mockResolvedValue([{title: 'Trending', filter: 'trending'}]);
    mockGetPosts.mockResolvedValue([{title: 'Show', link: '', image: ''}]);

    const result = await testProvider('animeCharts', undefined, undefined, {
      catalogOnly: true,
    });
    expect(result.catalog.title).toBe('Trending');
    expect(result.post.title).toBe('Show');
    expect(result.streams).toEqual([]);
    expect(mockGetMetaData).not.toHaveBeenCalled();
    expect(mockGetStream).not.toHaveBeenCalled();
  });
});
