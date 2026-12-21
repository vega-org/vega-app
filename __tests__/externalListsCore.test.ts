import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

let mockExtra: {malClientId?: string; traktClientId?: string; anilistClientId?: string} = {};

jest.mock('react-native-mmkv-storage', () => {
  const trackingStore = new Map<string, string>();
  const mainStore = new Map<string, string>();
  return {
    mockTrackingStore: trackingStore,
    mockMainStore: mainStore,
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
        const store = this.instanceId === 'tracking' ? trackingStore : mainStore;
        return {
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

const {mockTrackingStore, mockMainStore} = jest.requireMock('react-native-mmkv-storage') as {
  mockTrackingStore: Map<string, string>;
  mockMainStore: Map<string, string>;
};

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));

jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => mockExtra,
}));

import {
  detectServiceFromInput,
  parseExternalListInput,
} from '../src/lib/library/externalListParser';
import {
  fetchConnectedList,
  fetchImportedList,
  fetchLazyExternalTab,
  removeTraktItems,
  traktRemovalPath,
  previewAndResolveImport,
} from '../src/lib/library/externalListApi';
import {externalItemKey, importedForProvider} from '../src/lib/library/externalListTypes';
import {aniList, myAnimeList} from '../src/lib/tracking/anime';
import {trakt} from '../src/lib/tracking/trakt';
import {__resetTraktAuthForTests} from '../src/lib/tracking/trakt/auth';
import {
  __resetTrackingStorageForTests,
  matchKey,
  savedMatch,
  titleEnabled,
  write,
} from '../src/lib/tracking/storage';
import useExternalListStore, {
  linkExternalItemToTracker,
} from '../src/lib/zustand/externalListStore';

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

describe('external list parser', () => {
  it('detects service from URLs and handles invalid inputs', () => {
    expect(detectServiceFromInput('https://trakt.tv/users/alice/lists/top')).toBe('trakt');
    expect(detectServiceFromInput('myanimelist.net/animelist/bob')).toBe('myanimelist');
    expect(detectServiceFromInput('https://anilist.co/user/carol/animelist')).toBe('anilist');
    expect(detectServiceFromInput('alice')).toBeUndefined();
    expect(detectServiceFromInput('https://example.com/list')).toBeUndefined();
  });

  it('parses Trakt URLs and usernames', () => {
    expect(
      parseExternalListInput('anilist', 'https://trakt.tv/users/alice/lists/sci-fi-picks?sort=rank,asc'),
    ).toMatchObject({
      service: 'trakt',
      target: {type: 'trakt-user-list', username: 'alice', listSlug: 'sci-fi-picks'},
      defaultName: 'Sci Fi Picks',
    });

    expect(parseExternalListInput('trakt', 'https://trakt.tv/lists/98765')).toMatchObject({
      service: 'trakt',
      target: {type: 'trakt-list-id', listId: '98765'},
    });

    expect(parseExternalListInput('trakt', 'https://trakt.tv/users/alice/watchlist')).toMatchObject({
      service: 'trakt',
      target: {type: 'trakt-user', username: 'alice'},
    });

    expect(parseExternalListInput('trakt', '@john.doe')).toMatchObject({
      service: 'trakt',
      target: {type: 'trakt-user', username: 'john.doe'},
    });
  });

  it('parses MyAnimeList and AniList URLs and usernames', () => {
    expect(
      parseExternalListInput('trakt', 'https://myanimelist.net/animelist/bob_1?status=7'),
    ).toMatchObject({
      service: 'myanimelist',
      target: {type: 'mal-user', username: 'bob_1'},
    });

    expect(
      parseExternalListInput('trakt', 'https://anilist.co/user/carol/animelist/Custom%20List'),
    ).toMatchObject({
      service: 'anilist',
      target: {type: 'anilist-user', username: 'carol', listFilter: 'Custom List'},
    });

    expect(parseExternalListInput('anilist', 'carol_dev')).toMatchObject({
      service: 'anilist',
      target: {type: 'anilist-user', username: 'carol_dev'},
    });

    expect(() => parseExternalListInput('anilist', '')).toThrow();
    expect(() =>
      parseExternalListInput('myanimelist', 'https://myanimelist.net/mangalist/bob'),
    ).toThrow(/Manga lists are not supported/);
    expect(() => parseExternalListInput('trakt', 'https://imdb.com/list/ls123')).toThrow(
      /Unsupported URL/,
    );
  });
});

describe('external list APIs', () => {
  const fetchMock = jest.fn<typeof fetch>();

  beforeEach(() => {
    mockTrackingStore.clear();
    mockMainStore.clear();
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
    useExternalListStore.getState().reloadFromStorage();
    mockExtra = {traktClientId: 'trakt-id', malClientId: 'mal-id', anilistClientId: '1234'};
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('fetches chunked AniList collections, respects sectionOrder, and deduplicates All', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            User: {
              name: 'Carol',
              mediaListOptions: {
                animeList: {sectionOrder: ['Favorites', 'Watching', 'Completed']},
              },
            },
            MediaListCollection: {
              hasNextChunk: true,
              lists: [
                {
                  name: 'Completed',
                  status: 'COMPLETED',
                  entries: [
                    {
                      progress: 24,
                      score: 9.5,
                      status: 'COMPLETED',
                      media: {
                        id: 9253,
                        format: 'TV',
                        episodes: 24,
                        seasonYear: 2011,
                        averageScore: 91,
                        title: {english: 'Steins;Gate', romaji: 'Steins;Gate'},
                        coverImage: {large: 'https://img/sg.jpg'},
                      },
                    },
                  ],
                },
              ],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: {
            MediaListCollection: {
              hasNextChunk: false,
              lists: [
                {
                  name: 'Watching',
                  status: 'CURRENT',
                  entries: [
                    {
                      progress: 3,
                      score: 0,
                      status: 'CURRENT',
                      media: {
                        id: 5114,
                        format: 'TV',
                        episodes: 64,
                        title: {english: 'Fullmetal Alchemist: Brotherhood', romaji: 'Hagane no Renkinjutsushi'},
                      },
                    },
                  ],
                },
                {
                  name: 'Favorites',
                  entries: [
                    {
                      progress: 24,
                      score: 9.5,
                      status: 'COMPLETED',
                      media: {
                        id: 9253,
                        format: 'TV',
                        episodes: 24,
                        title: {english: 'Steins;Gate', romaji: 'Steins;Gate'},
                      },
                    },
                  ],
                },
              ],
            },
          },
        }),
      );

    const data = await fetchImportedList({
      id: 'imp1',
      service: 'anilist',
      name: 'Carol',
      target: {type: 'anilist-user', username: 'Carol'},
      createdAt: 1,
    });

    expect(data.tabs.map(t => t.name)).toEqual(['All', 'Favorites', 'Watching', 'Completed']);
    expect(data.tabs[0].items).toHaveLength(2);
    expect(data.tabs[2].items?.[0]).toMatchObject({
      title: 'Fullmetal Alchemist: Brotherhood',
      altTitle: 'Hagane no Renkinjutsushi',
      progress: 3,
      totalEpisodes: 64,
    });
  });

  it('fetches connected and public MyAnimeList lists with pagination and private errors', async () => {
    mockTrackingStore.set(
      'myanimelist:session',
      JSON.stringify({
        access_token: 'mal-token',
        expires_in: 3600,
        expires: Date.now() + 3600_000,
        name: 'maluser',
      }),
    );

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              node: {
                id: 1,
                title: 'Cowboy Bebop',
                media_type: 'tv',
                num_episodes: 26,
                mean: 8.75,
                alternative_titles: {en: 'Cowboy Bebop'},
              },
              list_status: {status: 'completed', is_rewatching: true, num_episodes_watched: 10, score: 9},
            },
          ],
          paging: {next: 'https://api.myanimelist.net/v2/users/@me/animelist?offset=1'},
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          data: [
            {
              node: {
                id: 5,
                title: 'Cowboy Bebop: Tengoku no Tobira',
                media_type: 'movie',
                num_episodes: 1,
                alternative_titles: {en: "Cowboy Bebop: Knockin' on Heaven's Door"},
              },
              list_status: {status: 'completed', num_episodes_watched: 1, score: 8},
            },
          ],
        }),
      );

    const data = await fetchConnectedList('myanimelist');
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer mal-token',
    });
    expect(data.tabs.map(t => t.name)).toEqual(['All', 'Rewatching', 'Completed']);
    expect(data.tabs[0].items?.[1]).toMatchObject({
      kind: 'movie',
      altTitle: "Cowboy Bebop: Knockin' on Heaven's Door",
    });

    fetchMock.mockResolvedValueOnce(jsonResponse({error: 'forbidden'}, 403));
    await expect(
      fetchImportedList({
        id: 'imp2',
        service: 'myanimelist',
        name: 'Private',
        target: {type: 'mal-user', username: 'secret'},
        createdAt: 1,
      }),
    ).rejects.toThrow(/private/i);
  });

  it('fetches connected Trakt tabs, deduplicates episode entries, resolves posters, and loads lazy custom lists', async () => {
    mockTrackingStore.set(
      'trakt:session',
      JSON.stringify({
        access_token: 'trakt-token',
        refresh_token: 'trakt-refresh',
        expires_in: 3600,
        created_at: Math.floor(Date.now() / 1000),
        username: 'alice',
      }),
    );

    fetchMock.mockImplementation(async input => {
      const url = String(input);
      if (url.includes('users/me/watchlist')) {
        return jsonResponse([
          {
            type: 'show',
            show: {
              ids: {trakt: 100, slug: 'severance', imdb: 'tt11280740'},
              title: 'Severance',
              images: {poster: ['media.trakt.tv/p1.webp']},
            },
          },
          {
            type: 'episode',
            show: {
              ids: {trakt: 100, slug: 'severance', imdb: 'tt11280740'},
              title: 'Severance',
            },
          },
        ]);
      }
      if (url.includes('users/me/favorites')) return jsonResponse([]);
      if (url.includes('sync/watched/shows')) return jsonResponse([]);
      if (url.includes('sync/watched/movies')) {
        return jsonResponse([
          {
            last_watched_at: '2026-05-01T10:00:00Z',
            movie: {
              ids: {trakt: 200, imdb: 'tt0816692'},
              title: 'Interstellar',
              year: 2014,
            },
          },
        ]);
      }
      if (url.includes('users/me/lists/sci-fi/items')) {
        return jsonResponse([
          {
            type: 'movie',
            movie: {ids: {trakt: 300, slug: 'arrival'}, title: 'Arrival'},
          },
        ]);
      }
      if (url.includes('users/me/lists')) {
        return jsonResponse([{name: 'Sci-Fi', item_count: 1, ids: {trakt: 55, slug: 'sci-fi'}}]);
      }
      if (url.includes('users/likes/lists')) return jsonResponse([]);
      return jsonResponse([], 404);
    });

    const data = await fetchConnectedList('trakt');
    expect(data.tabs.map(t => t.name)).toEqual(['Watchlist', 'Watched', 'Sci-Fi']);
    expect(data.tabs[0].items).toHaveLength(1);
    expect(data.tabs[0].items?.[0].poster).toBe('https://media.trakt.tv/p1.webp');
    expect(data.tabs[1].items?.[0].poster).toBe(
      'https://images.metahub.space/poster/small/tt0816692/img',
    );

    const lazyTab = data.tabs[2];
    expect(lazyTab.lazyLoader).toBeDefined();
    const lazyItems = await fetchLazyExternalTab(lazyTab.lazyLoader!);
    expect(lazyItems.map(i => i.title)).toEqual(['Arrival']);
    expect(traktRemovalPath(data.tabs[1])).toBeUndefined();
    expect(traktRemovalPath({id: 'liked:abc', name: 'Liked',
      lazyLoader: {kind: 'trakt-user-list', listId: 'abc'}})).toBeUndefined();
    expect(traktRemovalPath({id: 'favorites', name: 'Favorites'})).toBe('sync/favorites/remove');
    await expect(removeTraktItems('bob', lazyTab, lazyItems)).rejects.toThrow('Reopen');
    fetchMock.mockResolvedValueOnce(jsonResponse({deleted: {movies: 1, shows: 1}}));
    await removeTraktItems('alice', data.tabs[0], [...data.tabs[0].items!, ...lazyItems]);
    const [url, options] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe('https://api.trakt.tv/sync/watchlist/remove');
    expect(JSON.parse(String(options?.body))).toEqual({
      movies: [{ids: {trakt: 300}}], shows: [{ids: {trakt: 100}}],
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({deleted: {movies: 0}}));
    await expect(removeTraktItems('alice', lazyTab, lazyItems)).rejects.toThrow('confirm every removal');
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/users/me/lists/sci-fi/items/remove');
  });

  it('previews public Trakt list with All, Movies, and Shows tabs when mixed', async () => {
    fetchMock.mockImplementation(async input => {
      const url = String(input);
      if (url.endsWith('users/alice/lists/top-picks')) {
        return jsonResponse({name: 'Top Picks', ids: {trakt: 77, slug: 'top-picks'}});
      }
      if (url.includes('users/alice/lists/top-picks/items')) {
        return jsonResponse([
          {type: 'movie', movie: {ids: {trakt: 1}, title: 'Dune'}},
          {type: 'show', show: {ids: {trakt: 2}, title: 'Andor'}},
        ]);
      }
      return jsonResponse({}, 404);
    });

    const preview = await previewAndResolveImport(
      'trakt',
      'https://trakt.tv/users/alice/lists/top-picks',
    );
    expect(preview.configDraft.name).toBe('Top Picks');
    expect(preview.initialData.tabs.map(t => t.name)).toEqual(['All', 'Movies', 'Shows']);
  });
});

describe('externalListStore & tracker linking', () => {
  beforeEach(() => {
    mockTrackingStore.clear();
    mockMainStore.clear();
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
    useExternalListStore.getState().reloadFromStorage();
  });

  it('persists active source, deduplicates imported lists, and resets on removal', () => {
    const store = useExternalListStore.getState();
    const first = store.addImportedList({
      service: 'anilist',
      name: 'Carol (AniList)',
      target: {type: 'anilist-user', username: 'Carol'},
    });
    const duplicate = store.addImportedList({
      service: 'anilist',
      name: 'Carol Updated',
      target: {type: 'anilist-user', username: 'carol'},
    });
    expect(duplicate.id).toBe(first.id);
    expect(useExternalListStore.getState().importedLists).toHaveLength(1);
    expect(useExternalListStore.getState().importedLists[0].name).toBe('Carol Updated');

    store.setActiveSource({type: 'imported', id: first.id});
    useExternalListStore.getState().reloadFromStorage();
    expect(useExternalListStore.getState().activeSource).toEqual({
      type: 'imported',
      id: first.id,
    });

    useExternalListStore.getState().removeImportedList(first.id);
    expect(useExternalListStore.getState().activeSource).toEqual({type: 'local'});
  });

  it('recovers IDs from older provider attachments regardless of alias order', () => {
    const record = {provider: 'p', link: 'show', title: 'Show', attachedAt: 1};
    const records = {'imdb:series:tt123': record, 'tmdb:series:42': record, 'trakt:series:77': record};
    expect(importedForProvider(records, 'p', 'show')).toMatchObject({
      service: 'trakt', kind: 'series', remoteId: '77', imdbId: 'tt123', tmdbId: 42,
    });
    expect(importedForProvider(records, 'other', 'show')).toBeUndefined();
  });

  it('attaches items and seeds tracker match without bypassing per-title opt-in', () => {
    mockTrackingStore.set(
      'anilist:session',
      JSON.stringify({
        access_token: 'ani-tok',
        expires_in: 3600,
        expires: Date.now() + 3600_000,
        name: 'carol',
      }),
    );

    const ctx = {
      key: externalItemKey('anilist', 'series', '9253'),
      service: 'anilist' as const,
      remoteId: '9253',
      kind: 'series' as const,
      title: 'Steins;Gate',
      url: 'https://anilist.co/anime/9253',
    };
    const attachment = {
      provider: 'animepahe',
      link: 'https://animepahe/sg',
      title: 'Steins;Gate',
    };

    useExternalListStore.getState().attachItem(ctx.key, attachment);
    expect(useExternalListStore.getState().attachments[ctx.key]).toMatchObject(attachment);

    linkExternalItemToTracker(ctx, attachment);
    const content = {
      provider: 'animepahe',
      link: 'https://animepahe/sg',
      title: 'Steins;Gate',
      kind: 'series' as const,
      isAnime: true,
    };
    expect(savedMatch(aniList, content)?.id).toBe('9253');
    expect(savedMatch(aniList, content)?.url).toBe('https://anilist.co/anime/9253');
    expect(titleEnabled(aniList, content)).toBe(false);

    write(matchKey(aniList, content), {id: 'custom-99', title: 'Custom Match'});
    linkExternalItemToTracker(ctx, attachment);
    expect(savedMatch(aniList, content)?.id).toBe('custom-99');

    useExternalListStore.getState().detachItem(ctx.key);
    expect(useExternalListStore.getState().attachments[ctx.key]).toBeUndefined();
    expect(trakt.account()).toBeUndefined();
    expect(myAnimeList.account()).toBeUndefined();
  });
});
