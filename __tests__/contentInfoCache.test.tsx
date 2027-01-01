jest.mock('../src/lib/zustand/metadataOverrideStore', () => ({__esModule: true, default: (selector: any) => selector({overrides: {}}), metadataOverrideKey: (provider: string, link: string) => JSON.stringify([provider, link]), applyMetadataOverride: (info: any) => info}));
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';

const mockCache = new Map<string, string>();
const mockGetMetaData = jest.fn();
const mockMappedTmdbId = jest.fn();
const mockFetchFeedHeroMetadata = jest.fn();
jest.mock('../src/lib/localContent/files', () => ({listLocalFolder: jest.fn()}));

jest.mock('../src/lib/storage', () => ({
  cacheStorage: {
    getString: (key: string) => mockCache.get(key),
    setString: (key: string, value: string) => mockCache.set(key, value),
  },
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {getMetaData: (args: object) => mockGetMetaData(args)},
}));
jest.mock('../src/lib/zustand/localContentStore', () => ({__esModule: true, default: (selector: any) => selector({titles: []})}));

jest.mock('axios', () => ({get: jest.fn()}));
jest.mock('../src/lib/tracking/animeAuth', () => ({getAnimeClientId: () => 'test-mal-client'}));
jest.mock('../src/lib/tracking/mappings', () => ({
  refreshMappings: async () => {},
  mappedTmdbId: (...args: unknown[]) => mockMappedTmdbId(...args),
}));
jest.mock('../src/lib/feed/feedHeroApi', () => ({
  fetchFeedHeroMetadata: (...args: unknown[]) => mockFetchFeedHeroMetadata(...args),
  readStoredFeedHeroMetadata: () => undefined,
}));

import {useContentDetails, useContentInfo} from '../src/lib/hooks/useContentInfo';
import {syncCachePolicy} from '../src/lib/providers/cachePolicy';

const link = 'https://example.com/show';
const providerInfo = {
  title: 'Show',
  synopsis: '',
  image: '',
  imdbId: '',
  type: 'series',
  linkList: [{title: 'Season 1', episodesLink: 'https://example.com/s1'}],
};

const renderInfo = async () => {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  let data: unknown;
  let tree: renderer.ReactTestRenderer | undefined;
  const Probe = () => {
    data = useContentInfo(link, 'vega').data;
    return null;
  };
  await act(async () => {
    tree = renderer.create(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    // React Query notifies through setTimeout, so wait past it.
    await new Promise(resolve => setTimeout(resolve, 20));
  });
  act(() => tree?.unmount());
  client.clear();
  return data;
};

describe('useContentInfo cache', () => {
  beforeEach(() => {
    syncCachePolicy([]);
    mockCache.clear();
    mockGetMetaData.mockReset();
    mockGetMetaData.mockResolvedValue(providerInfo);
    mockMappedTmdbId.mockReset();
    mockFetchFeedHeroMetadata.mockReset();
  });

  it('fetches from the provider when the cache has no links', async () => {
    mockCache.set(link, JSON.stringify({name: 'Show', videos: []}));
    mockCache.set(
      `contentInfo:vega:${link}`,
      JSON.stringify({name: 'Show', videos: []}),
    );

    const data = await renderInfo();

    expect(mockGetMetaData).toHaveBeenCalledTimes(1);
    expect(data).toEqual(providerInfo);
  });

  it('fetches fresh content and leaves stored data alone when a provider opts out', async () => {
    const key = `contentInfo:vega:${link}`;
    const existing = JSON.stringify({...providerInfo, title: 'Cached title'});
    mockCache.set(key, existing);
    mockCache.set(`contentInfo:updatedAt:vega:${link}`, String(Date.now()));
    syncCachePolicy([{value: 'vega', disableCache: true}]);
    try {
      expect(await renderInfo()).toEqual(providerInfo);
      expect(mockGetMetaData).toHaveBeenCalledTimes(1);
      expect(mockCache.get(key)).toBe(existing);
    } finally {
      syncCachePolicy([]);
    }
  });

  it('uses fresh cached info that has links without refetching', async () => {
    mockCache.set(`contentInfo:vega:${link}`, JSON.stringify(providerInfo));
    mockCache.set(
      `contentInfo:updatedAt:vega:${link}`,
      String(Date.now()),
    );

    const data = await renderInfo();

    expect(mockGetMetaData).not.toHaveBeenCalled();
    expect(data).toEqual(providerInfo);
  });

  it('shows catalog metadata without a provider request, including on refresh', async () => {
    const client = new QueryClient();
    let details: ReturnType<typeof useContentDetails>;
    const Probe = () => {
      details = useContentDetails('external:anilist:series:123', 'external', {
        key: 'anilist:series:123', service: 'anilist', remoteId: '123', kind: 'series',
        title: 'Catalog Show', description: 'Catalog synopsis', year: 2024,
        poster: 'https://example.com/poster.jpg', genres: ['Drama'],
      });
      return null;
    };
    let tree: renderer.ReactTestRenderer;
    try {
      await act(async () => {
        tree = renderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
      });
      expect(details!.info).toMatchObject({title: 'Catalog Show', type: 'series', linkList: []});
      expect(details!.meta).toMatchObject({description: 'Catalog synopsis', year: 2024, genres: ['Drama']});
      await act(async () => details!.refetch());
      expect(mockGetMetaData).not.toHaveBeenCalled();
    } finally {
      act(() => tree?.unmount());
      client.clear();
    }
  });

  it.each(['anilist', 'myanimelist'] as const)('loads synopsis and genres by exact %s ID', async service => {
    const client = new QueryClient();
    const fetchMetadata = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => service === 'anilist'
        ? {data: {Media: {id: 123, description: 'A <i>catalog</i> synopsis.', genres: ['Drama']}}}
        : {id: 123, synopsis: 'A catalog synopsis.', genres: [{name: 'Drama'}]},
    } as Response);
    let details: ReturnType<typeof useContentDetails>;
    let tree: renderer.ReactTestRenderer | undefined;
    const key = `${service}:series:123`;
    const Probe = () => {
      details = useContentDetails(`external:${key}`, 'external', {
        key, service, remoteId: '123', kind: 'series', title: 'Catalog Show',
      });
      return null;
    };
    try {
      await act(async () => {
        tree = renderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
      });
      await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
      expect(details!.info?.synopsis).toBe('A catalog synopsis.');
      expect(details!.meta?.genres).toEqual(['Drama']);
      expect(mockGetMetaData).not.toHaveBeenCalled();
      if (service === 'anilist') {
        expect(JSON.parse(String(fetchMetadata.mock.calls[0][1]?.body)).variables).toEqual({id: 123});
      } else {
        expect(fetchMetadata.mock.calls[0][0]).toBe('https://api.myanimelist.net/v2/anime/123?fields=synopsis,genres');
      }
    } finally {
      act(() => tree?.unmount());
      fetchMetadata.mockRestore();
      client.clear();
    }
  });

  it('uses an unambiguous local anime mapping for TMDB artwork while preserving the selected anime title', async () => {
    mockMappedTmdbId.mockResolvedValue(456);
    mockFetchFeedHeroMetadata.mockResolvedValue({
      title: 'Parent show', tmdbId: 456, background: 'https://example.com/backdrop.jpg',
    });
    const client = new QueryClient();
    let tree: renderer.ReactTestRenderer | undefined;
    let details: ReturnType<typeof useContentDetails>;
    function Probe() {
      details = useContentDetails('external:myanimelist:series:123', 'external', {
        key: 'myanimelist:series:123', service: 'myanimelist', remoteId: '123', kind: 'series',
        title: 'Selected season', description: 'Season synopsis', genres: ['Drama'],
      });
      return null;
    }
    try {
      await act(async () => {
        tree = renderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
      });
      await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
      await act(async () => new Promise(resolve => setTimeout(resolve, 20)));
      expect(mockMappedTmdbId).toHaveBeenCalledWith('myanimelist', '123', 'series');
      expect(mockFetchFeedHeroMetadata).toHaveBeenCalledWith(expect.objectContaining({tmdbId: 456}), expect.anything(), true);
      expect(details!.info).toMatchObject({title: 'Selected season', tmdbId: 456, synopsis: 'Season synopsis'});
      expect(details!.meta?.background).toBe('https://example.com/backdrop.jpg');
    } finally {
      act(() => tree?.unmount());
      client.clear();
    }
  });

  it('serves stale or untimestamped cache immediately and revalidates in background', async () => {
    const updatedInfo = {
      ...providerInfo,
      linkList: [
        {
          title: 'Season 2',
          directLinks: [
            {title: 'S2 E5 · Panick Attack', link: 'https://example.com/e5'},
            {title: 'S2 E4 · Live Free and Die', link: 'https://example.com/e4'},
          ],
        },
      ],
    };
    let resolveFetch!: (value: typeof updatedInfo) => void;
    mockGetMetaData.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          resolveFetch = resolve;
        }),
    );
    mockCache.set(`contentInfo:vega:${link}`, JSON.stringify(providerInfo));

    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    let observedData: unknown;
    let tree: renderer.ReactTestRenderer | undefined;
    const Probe = () => {
      observedData = useContentInfo(link, 'vega').data;
      return null;
    };

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <Probe />
          </QueryClientProvider>,
        );
      });
      await act(async () => {
        await new Promise(resolve => setTimeout(resolve, 20));
      });

      expect(observedData).toEqual(providerInfo);
      expect(mockGetMetaData).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveFetch(updatedInfo);
        await new Promise(resolve => setTimeout(resolve, 20));
      });

      expect(observedData).toEqual(updatedInfo);
      expect(
        JSON.parse(mockCache.get(`contentInfo:vega:${link}`)!),
      ).toEqual(updatedInfo);
      expect(
        Number(mockCache.get(`contentInfo:updatedAt:vega:${link}`)),
      ).toBeGreaterThan(0);
    } finally {
      act(() => tree?.unmount());
      client.clear();
    }
  });
});
