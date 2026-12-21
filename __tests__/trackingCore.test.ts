import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockStore = new Map<string, string>();
let mockExtra: {malClientId?: string; traktClientId?: string} = {};

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }
    withEncryption() {
      return this;
    }
    initialize() {
      return {
        getString: (key: string) => mockStore.get(key),
        setString: (key: string, value: string) => {
          mockStore.set(key, value);
        },
        removeItem: (key: string) => {
          mockStore.delete(key);
        },
        clearStore: () => {
          mockStore.clear();
        },
      };
    }
  },
}));

jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => mockExtra,
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    getWatchedPercent: () => 85,
  },
}));

import {completeEpisode, suggestEpisode} from '../src/lib/tracking/episode';
import * as mappings from '../src/lib/tracking/mappings';
import {createPlayback} from '../src/lib/tracking/playback';
import {drain, pendingCount, submit} from '../src/lib/tracking/queue';
import {
  __resetTrackingStorageForTests,
  accountKey,
  visibleFor,
  clearTrackingStorage,
  hasTrackingMatch,
  matchKey,
  resolveMatch,
  setTitleEnabled,
  titleEnabled,
  requireOptIn,
  confirmGuesses,
  write,
} from '../src/lib/tracking/storage';
jest.mock('expo-crypto', () => ({getRandomBytesAsync: async () => new Uint8Array(32).fill(1)}));
import {Linking} from 'react-native';
import {combinedAnime, setCombined, trackingChoices, updatePair} from '../src/lib/tracking/combined';
import {aniList, myAnimeList} from '../src/lib/tracking/anime';
import {trakt, TraktError} from '../src/lib/tracking/trakt';
import {__resetTraktAuthForTests} from '../src/lib/tracking/trakt/auth';
import type {Content, Match, Tracker} from '../src/lib/tracking/types';

const originalFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  } as Response;
}

const showContent: Content = {
  provider: 'test-provider',
  link: 'https://provider.test/show/1',
  title: 'Breaking Bad (2008)',
  kind: 'series',
  imdbId: 'tt0903747',
  tmdbId: 1396,
};

const movieContent: Content = {
  provider: 'test-provider',
  link: 'https://provider.test/movie/1',
  title: 'Interstellar',
  kind: 'movie',
  imdbId: 'tt0816692',
};

const matchOne: Match = {
  id: '1388',
  title: 'Breaking Bad',
  year: 2008,
  poster: 'https://img.example/bb.jpg',
};

describe('episode suggestion & completion', () => {
  it('marks provider-supplied season and episode as automatic (including season 0)', () => {
    expect(
      suggestEpisode({
        title: 'Special Episode',
        link: 'https://p/0',
        seasonNumber: 0,
        episodeNumber: 3,
      }),
    ).toEqual({season: 0, episode: 3, automatic: true});

    expect(
      suggestEpisode({
        title: 'Episode 5',
        link: 'https://p/5',
        seasonNumber: 2,
        episodeNumber: 5,
      }),
    ).toEqual({season: 2, episode: 5, automatic: true});
  });

  it('requires confirmation when provider metadata is partial', () => {
    expect(
      suggestEpisode({
        title: 'Episode 05',
        link: 'https://p/5',
        seasonNumber: 2,
      }),
    ).toEqual({season: 2, episode: 5, automatic: false});
  });

  it.each([
    ['S02E05', '', 2, 5],
    ['Season 2 Episode 5', '', 2, 5],
    ['2x05', '', 2, 5],
    ['Episode 05', 'Season 2', 2, 5],
    ['EP 12 - Finale', 'Season 1', 1, 12],
    ['S00E03', '', 0, 3],
    ['S02E05 - 5.1 Audio', '', 2, 5],
    ['Episode 1 - 1000 Years', 'Season 1', 1, 1],
  ])('infers %s (%s) as S%iE%i with automatic=false', (title, group, season, episode) => {
    expect(suggestEpisode({title, link: 'https://p/ep'}, group)).toEqual({
      automatic: false,
      season,
      episode,
    });
  });

  it.each([
    ['Episode 3.5', 'Season 2'],
    ['Ep 12.5', 'Season 1'],
    ['S01E03.5', ''],
    ['3.5 - Recap', 'Season 1'],
    ['S01E01-E02', ''],
    ['S01E01E02', ''],
    ['Ep 1-2', 'Season 1'],
    ['Episode 1 & 2', 'Season 1'],
    ['01-02', 'Season 1'],
    ['1080p', 'Season 1'],
    ['720 - HD', 'Season 1'],
    ['2024 - Trailer', 'Season 1'],
  ])('flags ambiguous or non-episode title "%s" without guessing an episode', (title, group) => {
    const result = suggestEpisode({title, link: 'https://p/ep'}, group);
    expect(result.automatic).toBe(false);
    expect(result.episode).toBeUndefined();
  });

  it('validates completeEpisode bounds', () => {
    expect(completeEpisode({season: 0, episode: 1})).toEqual({season: 0, episode: 1});
    expect(completeEpisode({season: -1, episode: 1})).toBeUndefined();
    expect(completeEpisode({season: 1, episode: 0})).toBeUndefined();
    expect(completeEpisode({season: 1})).toBeUndefined();
  });
});

describe('trakt client, credentials, oauth, and api', () => {
  const fetchMock = jest.fn<typeof fetch>();

  beforeEach(() => {
    mockStore.clear();
    mockExtra = {traktClientId: 'build-id'};
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
    fetchMock.mockReset();
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    jest.useRealTimers();
    globalThis.fetch = originalFetch;
  });

  it('manages build vs custom on-device credentials', async () => {
    expect(trakt.credentials?.configured()).toBe(true);
    expect(trakt.credentials?.hasCustom()).toBe(false);

    mockExtra = {};
    expect(trakt.credentials?.configured()).toBe(false);

    expect(() => trakt.credentials?.save('  ', 'secret')).toThrow();
    expect(() => trakt.credentials?.save('  ')).toThrow();

    // Public PKCE app credentials (Client ID only, no secret)
    trakt.credentials?.save(' public-id ');
    expect(trakt.credentials?.configured()).toBe(true);
    expect(trakt.credentials?.hasCustom()).toBe(true);

    // Custom legacy credentials with secret override build credentials
    trakt.credentials?.save(' custom-id ', ' custom-secret ');
    expect(trakt.credentials?.configured()).toBe(true);
    expect(trakt.credentials?.hasCustom()).toBe(true);

    fetchMock.mockResolvedValueOnce(
      jsonResponse({device_code: 'd1', user_code: 'ABCD', expires_in: 60, interval: 1}),
    );
    const controller = new AbortController();
    const showCode = jest.fn(() => controller.abort());
    await trakt.connect(showCode, controller.signal);

    expect(showCode).toHaveBeenCalledWith('ABCD', 'https://auth.trakt.tv/activate');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://auth.trakt.tv/oauth/device/code',
      expect.objectContaining({
        headers: expect.objectContaining({'trakt-api-key': 'custom-id'}),
      }),
    );

    trakt.credentials?.clear();
    expect(trakt.credentials?.hasCustom()).toBe(false);
    expect(trakt.credentials?.configured()).toBe(false);
  });

  it('completes device-code OAuth polling across 400 and 429 and clears timer on abort', async () => {
    jest.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          device_code: 'dev1',
          user_code: 'CODE12',
          verification_url: 'https://trakt.tv/activate',
          expires_in: 600,
          interval: 1,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({}, 400))
      .mockResolvedValueOnce(jsonResponse({}, 429))
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: 'tok-1',
          refresh_token: 'ref-1',
          expires_in: 7200,
          created_at: Math.floor(Date.now() / 1000),
        }),
      )
      .mockResolvedValueOnce(jsonResponse({user: {username: 'alice'}}));

    const controller = new AbortController();
    const showCode = jest.fn();
    const promise = trakt.connect(showCode, controller.signal);

    await jest.advanceTimersByTimeAsync(1000);
    expect(showCode).toHaveBeenCalledWith('CODE12', 'https://trakt.tv/activate');
    await jest.advanceTimersByTimeAsync(1000);
    await jest.advanceTimersByTimeAsync(6000);
    await promise;

    expect(trakt.account()).toBe('alice');
    expect(jest.getTimerCount()).toBe(0);

    // Abort mid-wait cleans up pending timer
    fetchMock.mockResolvedValueOnce(
      jsonResponse({device_code: 'dev2', user_code: 'CODE34', expires_in: 600, interval: 5}),
    );
    const controller2 = new AbortController();
    const connect2 = trakt.connect(jest.fn(), controller2.signal);
    await jest.advanceTimersByTimeAsync(10);
    expect(jest.getTimerCount()).toBeGreaterThan(0);
    controller2.abort();
    await connect2;
    expect(jest.getTimerCount()).toBe(0);
  });

  it('handles declined (418) and expired (410) device codes', async () => {
    jest.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(jsonResponse({device_code: 'd', user_code: 'U', expires_in: 60, interval: 1}))
      .mockResolvedValueOnce(jsonResponse({}, 418));
    const p1 = trakt.connect(jest.fn(), new AbortController().signal).catch(e => e);
    await jest.advanceTimersByTimeAsync(1000);
    expect(await p1).toEqual(new Error('Authorization declined.'));

    fetchMock
      .mockResolvedValueOnce(jsonResponse({device_code: 'd', user_code: 'U', expires_in: 60, interval: 1}))
      .mockResolvedValueOnce(jsonResponse({}, 410));
    const p2 = trakt.connect(jest.fn(), new AbortController().signal).catch(e => e);
    await jest.advanceTimersByTimeAsync(1000);
    expect(await p2).toEqual(new Error('Code expired. Connect again for a new code.'));
  });

  it('refreshes expiring tokens, retries on 401, maps invalid refresh to 401, and disconnects', async () => {
    trakt.credentials!.save('build-id', 'build-secret');
    const now = Math.floor(Date.now() / 1000);
    write('trakt:session', {
      access_token: 'old-tok',
      refresh_token: 'ref-tok',
      expires_in: 30,
      created_at: now,
      username: 'alice',
    });
    __resetTraktAuthForTests();

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: 'new-tok',
          refresh_token: 'ref-tok-2',
          expires_in: 7200,
          created_at: now,
        }),
      )
      .mockResolvedValueOnce(jsonResponse([{movie: {ids: {trakt: 99, imdb: 'tt0816692'}, title: 'Interstellar'}}]));

    const found = await trakt.lookup(movieContent);
    expect(found?.id).toBe('99');
    expect(found?.poster).toBe('https://images.metahub.space/poster/small/tt0816692/img');

    // Retry on 401
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 401))
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: 'newer-tok',
          refresh_token: 'ref-tok-3',
          expires_in: 7200,
          created_at: now,
        }),
      )
      .mockResolvedValueOnce(jsonResponse({title: 'Pilot'}));
    expect(await trakt.episodeTitle({kind: 'series', id: '1388', episode: {season: 1, episode: 1}})).toBe('Pilot');

    // Invalid refresh token returns TraktError(401)
    fetchMock
      .mockResolvedValueOnce(jsonResponse({}, 401))
      .mockResolvedValueOnce(jsonResponse({}, 400));
    await expect(trakt.episodeTitle({kind: 'series', id: '1388', episode: {season: 1, episode: 1}})).rejects.toMatchObject({
      status: 401,
    });

    // Disconnect revokes token and clears session
    fetchMock.mockResolvedValueOnce(jsonResponse(undefined, 200));
    await trakt.disconnect();
    expect(trakt.account()).toBeUndefined();
    expect(fetchMock).toHaveBeenLastCalledWith(
      'https://auth.trakt.tv/oauth/revoke',
      expect.objectContaining({
        body: JSON.stringify({client_id: 'build-id', client_secret: 'build-secret', token: 'newer-tok'}),
      }),
    );
  });

  it('omits client_secret across device token, refresh, and revoke for Client-ID-only apps', async () => {
    jest.useFakeTimers();
    mockExtra = {traktClientId: 'pkce-client-id'};
    __resetTraktAuthForTests();

    const now = Math.floor(Date.now() / 1000);
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({device_code: 'dev-pkce', user_code: 'PKCE1', expires_in: 600, interval: 1}),
      )
      .mockResolvedValueOnce(
        jsonResponse({access_token: 'pkce-tok', refresh_token: 'pkce-ref', expires_in: 10, created_at: now}),
      )
      .mockResolvedValueOnce(jsonResponse({user: {username: 'pkceuser'}}));

    const connectPromise = trakt.connect(jest.fn(), new AbortController().signal);
    await jest.advanceTimersByTimeAsync(1000);
    await connectPromise;

    expect(fetchMock.mock.calls.slice(0, 3).map(([url]) => url)).toEqual([
      'https://auth.trakt.tv/oauth/device/code',
      'https://auth.trakt.tv/oauth/device/token',
      'https://api.trakt.tv/users/settings',
    ]);
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toEqual({
      client_id: 'pkce-client-id',
      code: 'dev-pkce',
    });

    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({access_token: 'pkce-tok-2', refresh_token: 'pkce-ref-2', expires_in: 7200, created_at: now}),
      )
      .mockResolvedValueOnce(jsonResponse({title: 'Pilot'}));
    await trakt.episodeTitle({kind: 'series', id: '1', episode: {season: 1, episode: 1}});
    expect(fetchMock.mock.calls[3][0]).toBe('https://auth.trakt.tv/oauth/token');
    expect(JSON.parse(String(fetchMock.mock.calls[3][1]?.body))).toEqual({
      client_id: 'pkce-client-id',
      grant_type: 'refresh_token',
      refresh_token: 'pkce-ref',
    });

    fetchMock.mockResolvedValueOnce(jsonResponse(undefined, 200));
    await trakt.disconnect();
    expect(JSON.parse(String(fetchMock.mock.calls[5][1]?.body))).toEqual({
      client_id: 'pkce-client-id',
      token: 'pkce-tok-2',
    });
  });

  it('creates private Trakt lists, renames by ID and deletes only the selected list', async () => {
    write('trakt:session', {access_token: 'token', username: 'viewer',
      created_at: Date.now() / 1000, expires_in: 7200});
    fetchMock.mockResolvedValueOnce(jsonResponse({name: 'Weekend', ids: {trakt: 7}}))
      .mockResolvedValueOnce(jsonResponse({name: 'Later', ids: {trakt: 7}}))
      .mockResolvedValueOnce(jsonResponse(undefined, 204));
    const list = await trakt.changeList!({kind: 'create', name: 'Weekend'});
    expect(list).toEqual({id: '7', name: 'Weekend'});
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toEqual({name: 'Weekend', privacy: 'private'});
    await trakt.changeList!({kind: 'rename', list: list!, name: 'Later'});
    await trakt.changeList!({kind: 'delete', list: list!});
    expect(fetchMock.mock.calls.map(([url, options]) => [url, options?.method])).toEqual([
      ['https://api.trakt.tv/users/me/lists', 'POST'],
      ['https://api.trakt.tv/users/me/lists/7', 'PUT'],
      ['https://api.trakt.tv/users/me/lists/7', 'DELETE'],
    ]);
  });

  it('loads owned Trakt lists and adds a show to the selected list', async () => {
    write('trakt:session', {access_token: 'token', username: 'viewer',
      created_at: Date.now() / 1000, expires_in: 7200});
    fetchMock.mockResolvedValueOnce(jsonResponse([{name: 'Weekend', ids: {trakt: 7}}]));
    expect(await trakt.customLists!()).toEqual([{id: '7', name: 'Weekend'}]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.trakt.tv/users/me/lists');
    fetchMock.mockResolvedValueOnce(jsonResponse({added: {shows: 1}}));
    const target = {kind: 'series' as const, id: '42'};
    expect(await trakt.addToList!(target, '7')).toBe('saved');
    const [url, request] = fetchMock.mock.calls[1];
    expect(url).toBe('https://api.trakt.tv/users/me/lists/7/items');
    expect(JSON.parse(String(request?.body))).toEqual({shows: [{ids: {trakt: 42}}]});
    fetchMock.mockResolvedValueOnce(jsonResponse({existing: {shows: 1}}));
    expect(await trakt.addToList!(target, '7')).toBe('existing');
    fetchMock.mockResolvedValueOnce(jsonResponse({not_found: {shows: [target]}}));
    await expect(trakt.addToList!(target, '7')).rejects.toThrow('match');
  });

  it.each(['movie', 'series'] as const)('adds a %s to the Trakt watchlist', async kind => {
    write('trakt:session', {access_token: 'token', username: 'viewer',
      created_at: Date.now() / 1000, expires_in: 7200});
    fetchMock.mockResolvedValue(jsonResponse({not_found: {}}));
    await trakt.addToList!({kind, id: '42'});
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.trakt.tv/sync/watchlist');
    expect(JSON.parse(String(request?.body))).toEqual({
      [kind === 'movie' ? 'movies' : 'shows']: [{ids: {trakt: 42}}],
    });
  });

  it('supports lookup, search, progress, setWatched, ratings, rate, and scrobble', async () => {
    const now = Math.floor(Date.now() / 1000);
    write('trakt:session', {
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 7200,
      created_at: now,
      username: 'alice',
    });
    __resetTraktAuthForTests();

    // Ambiguous IMDb lookup falls through to TMDB
    fetchMock
      .mockResolvedValueOnce(jsonResponse([
        {show: {ids: {trakt: 1}, title: 'A'}},
        {show: {ids: {trakt: 2}, title: 'B'}},
      ]))
      .mockResolvedValueOnce(jsonResponse([
        {show: {ids: {trakt: 1388, slug: 'breaking-bad'}, title: 'Breaking Bad', images: {poster: ['walter.jpg']}}},
      ]));
    const lookedUp = await trakt.lookup(showContent);
    expect(lookedUp).toMatchObject({
      id: '1388',
      poster: 'https://walter.jpg',
      url: 'https://trakt.tv/shows/breaking-bad',
    });

    // Search
    fetchMock.mockResolvedValueOnce(jsonResponse([
      {show: {ids: {trakt: 10, imdb: 'tt0000010'}, title: 'Fallback Poster'}},
    ]));
    const searched = await trakt.search('Fallback', 'series', 2);
    expect(searched[0].poster).toBe('https://images.metahub.space/poster/small/tt0000010/img');
    expect(searched[0].url).toBe('https://trakt.tv/search/trakt/10?id_type=show');

    // resolveUrl fetches slug for legacy cached matches without url
    fetchMock.mockResolvedValueOnce(jsonResponse({ids: {trakt: 99, slug: 'interstellar-2014'}}));
    expect(await trakt.resolveUrl?.({kind: 'movie', id: '99'})).toBe('https://trakt.tv/movies/interstellar-2014');

    // Movie progress & watched
    fetchMock.mockResolvedValueOnce(jsonResponse([{id: 'h1'}]));
    expect(await trakt.progress({kind: 'movie', id: '99'})).toEqual({watched: [], movieWatched: true});

    // Show progress
    fetchMock.mockResolvedValueOnce(jsonResponse({
      aired: 10,
      next_episode: {season: 1, number: 3},
      seasons: [{number: 1, episodes: [{number: 1, completed: true}, {number: 2, completed: true}, {number: 3, completed: false}]}],
    }));
    expect(await trakt.progress({kind: 'series', id: '1388'})).toEqual({
      watched: [{season: 1, episode: 1}, {season: 1, episode: 2}],
      available: [{season: 1, episode: 1}, {season: 1, episode: 2}, {season: 1, episode: 3}],
      total: 10,
      next: {season: 1, episode: 3},
    });

    fetchMock.mockResolvedValueOnce(jsonResponse([{number: 2, episodes: [{number: 4, title: 'Down', ids: {trakt: 41}}]}]));
    expect(await trakt.episodes?.('1388')).toEqual([{season: 2, episode: 4, id: '41', title: 'Down'}]);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/shows/1388/seasons?extended=episodes');
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.deleteHistory?.({kind: 'series', id: '1388'});
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/sync/history/remove');
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({shows: [{ids: {trakt: 1388}}]});

    // Bulk setWatched groups by season
    fetchMock.mockResolvedValueOnce(jsonResponse({not_found: {episodes: []}}));
    await trakt.setWatched(
      {kind: 'series', id: '1388', episode: {season: 2, episode: 1}},
      true,
      [{season: 1, episode: 1}, {season: 1, episode: 2}, {season: 2, episode: 1}],
      '2026-01-01T00:00:00.000Z',
    );
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      shows: [{
        ids: {trakt: 1388},
        seasons: [
          {number: 1, episodes: [{number: 1, watched_at: '2026-01-01T00:00:00.000Z'}, {number: 2, watched_at: '2026-01-01T00:00:00.000Z'}]},
          {number: 2, episodes: [{number: 1, watched_at: '2026-01-01T00:00:00.000Z'}]},
        ],
      }],
    });

    // Remove movie watched
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.setWatched({kind: 'movie', id: '99'}, false);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/sync/history/remove');

    // Ratings & rate
    fetchMock
      .mockResolvedValueOnce(jsonResponse({rating: 9.2}))
      .mockResolvedValueOnce(jsonResponse([{rating: 10, show: {ids: {trakt: 1388}}}]));
    expect(await trakt.ratings({kind: 'series', id: '1388'})).toEqual({community: 9.2, personal: 10});

    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.rate({kind: 'series', id: '1388'}, 9);
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/sync/ratings');

    const title = {kind: 'series' as const, id: '1388'};
    const remoteRating = async (rating: number) => {
      fetchMock
        .mockResolvedValueOnce(jsonResponse({rating: 9.2}))
        .mockResolvedValueOnce(jsonResponse([{rating, show: {ids: {trakt: 1388}}}]));
      return (await trakt.ratings(title)).personal;
    };
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.rate(title, 7.5);
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      shows: [{ids: {trakt: 1388}, rating: 8}],
    });
    expect(await remoteRating(8)).toBe(7.5);
    expect(await remoteRating(6)).toBe(6);
    expect(await remoteRating(8)).toBe(8);

    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.rate(title, 0.5);
    expect(await remoteRating(1)).toBe(0.5);
    fetchMock.mockResolvedValueOnce(jsonResponse({}));
    await trakt.rate({kind: 'series', id: '1388'});
    expect(fetchMock.mock.calls.at(-1)?.[0]).toBe('https://api.trakt.tv/sync/ratings/remove');

    expect(await remoteRating(1)).toBe(1);

    // Scrobble clamps percent
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ids: {trakt: 555}}))
      .mockResolvedValueOnce(jsonResponse({}));
    await trakt.scrobble?.({kind: 'series', id: '1388', episode: {season: 1, episode: 2}}, 'pause', 120.456);
    expect(JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body))).toEqual({
      episode: {ids: {trakt: 555}},
      progress: 100,
    });
  });
});

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  let currentAccount: string | undefined = 'alice';
  return {
    id: 'mock-tracker',
    name: 'Mock',
    account: () => currentAccount,
    connect: jest.fn(async () => {
      currentAccount = 'alice';
    }),
    disconnect: jest.fn(async () => {
      currentAccount = undefined;
    }),
    lookup: jest.fn(async () => matchOne),
    search: jest.fn(async () => [matchOne]),
    progress: jest.fn(async () => ({watched: []})),
    episodeTitle: jest.fn(async () => 'Pilot'),
    ratings: jest.fn(async () => ({})),
    rate: jest.fn(async () => {}),
    setWatched: jest.fn(async () => {}),
    scrobble: jest.fn(async () => {}),
    ...overrides,
  };
}

describe('storage & offline queue', () => {
  beforeEach(() => {
    mockStore.clear();
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
  });

  it('does not collide or cache lookup results when imdbId and tmdbId are missing', async () => {
    const tracker = makeTracker({
      lookup: jest.fn(async c => ({id: c.title, title: c.title})),
    });
    const first: Content = {provider: 'p', link: 'l1', title: 'Show A', kind: 'series'};
    const second: Content = {provider: 'p', link: 'l2', title: 'Show B', kind: 'series'};

    expect((await resolveMatch(tracker, first))?.id).toBe('Show A');
    expect((await resolveMatch(tracker, second))?.id).toBe('Show B');
    expect(hasTrackingMatch(tracker, first)).toBe(false);

    write(matchKey(tracker, first), {id: 'Show A', title: 'Show A'});
    expect(hasTrackingMatch(tracker, first)).toBe(true);
    expect(hasTrackingMatch(tracker, second)).toBe(false);
  });

  it('deduplicates checkpoints, preserves watched entries, retries transient errors, and drops 404/unresolvable items', async () => {
    let online = false;
    const setWatched = jest.fn(async () => {
      if (!online) throw new Error('Network error');
    });
    const scrobble = jest.fn(async () => {
      if (!online) throw new Error('Network error');
    });
    const tracker = makeTracker({setWatched, scrobble});

    submit(tracker, {
      content: showContent,
      match: matchOne,
      episode: {season: 1, episode: 1},
      action: 'start',
      percent: 10,
      at: new Date().toISOString(),
    });
    submit(tracker, {
      content: showContent,
      match: matchOne,
      episode: {season: 1, episode: 1},
      action: 'pause',
      percent: 45,
      at: new Date().toISOString(),
    });
    submit(tracker, {
      content: showContent,
      match: matchOne,
      episode: {season: 1, episode: 1},
      action: 'watched',
      percent: 90,
      at: new Date().toISOString(),
    });
    submit(tracker, {
      content: showContent,
      match: matchOne,
      episode: {season: 1, episode: 2},
      action: 'pause',
      percent: 30,
      at: new Date().toISOString(),
    });
    await drain(tracker);
    // Ep 1 stale checkpoints were replaced by watched; Ep 2 checkpoint was kept separately.
    expect(pendingCount(tracker)).toBe(2);

    setWatched.mockClear();
    scrobble.mockClear();
    online = true;
    await drain(tracker);
    expect(pendingCount(tracker)).toBe(0);
    expect(scrobble).toHaveBeenCalledWith(
      {kind: 'series', id: '1388', episode: {season: 1, episode: 2}},
      'pause',
      30,
    );
    expect(setWatched).toHaveBeenCalledTimes(1);

    // Permanent 404 is dropped
    setWatched.mockRejectedValueOnce(new TraktError(404));
    submit(tracker, {
      content: showContent,
      match: matchOne,
      episode: {season: 99, episode: 99},
      action: 'watched',
      percent: 100,
      at: new Date().toISOString(),
    });
    await drain(tracker);
    expect(pendingCount(tracker)).toBe(0);

    // Unresolvable content (lookup returns undefined) is dropped instead of looping forever
    const unresolvedTracker = makeTracker({lookup: jest.fn(async () => undefined)});
    submit(unresolvedTracker, {
      content: showContent,
      episode: {season: 1, episode: 1},
      action: 'watched',
      percent: 100,
      at: new Date().toISOString(),
    });
    await drain(unresolvedTracker);
    expect(pendingCount(unresolvedTracker)).toBe(0);
  });

  it('isolates accounts and clears cached Trakt session on clearTrackingStorage', () => {
    write('trakt:session', {
      access_token: 'tok',
      refresh_token: 'ref',
      expires_in: 7200,
      created_at: Math.floor(Date.now() / 1000),
      username: 'alice',
    });
    __resetTraktAuthForTests();
    expect(trakt.account()).toBe('alice');

    const tracker = makeTracker();
    submit(tracker, {
      content: showContent,
      match: matchOne,
      action: 'watched',
      percent: 100,
      at: new Date().toISOString(),
    });
    expect(pendingCount(tracker)).toBe(1);
    expect(accountKey(tracker)).toContain('alice');

    clearTrackingStorage();
    expect(trakt.account()).toBeUndefined();
    expect(pendingCount(tracker)).toBe(0);
  });
});

describe('playback session tracking', () => {
  beforeEach(() => {
    mockStore.clear();
    __resetTrackingStorageForTests();
  });

  it('requires explicit title consent even after a lookup or a saved match', () => {
    const tracker = makeTracker();
    expect(requireOptIn(tracker)).toBe(true);
    expect(confirmGuesses(tracker)).toBe(true);
    write(matchKey(tracker, showContent), {id: '1388', title: 'Breaking Bad'});
    for (const content of [showContent, movieContent]) {
      const session = createPlayback([tracker], content, {title: 'S01E03', link: '3'});
      session.progress(99, 100);
      expect(session.finish()).toEqual([]);
      expect(titleEnabled(tracker, content)).toBe(false);
    }
    expect(tracker.lookup).not.toHaveBeenCalled();
    expect(tracker.setWatched).not.toHaveBeenCalled();
    setTitleEnabled(tracker, showContent, true);
    expect(titleEnabled(tracker, showContent)).toBe(true);
    expect(titleEnabled(tracker, movieContent)).toBe(false);
    expect(titleEnabled(makeTracker({account: () => 'bob'}), showContent)).toBe(false);
    setTitleEnabled(tracker, showContent, false);
    write('opt-in:' + accountKey(tracker), false);
    expect(titleEnabled(tracker, showContent)).toBe(false);
    expect(titleEnabled(tracker, movieContent)).toBe(true);
  });

  it('sends complete guesses only at the threshold with confirmation turned off and skips unknown numbers', async () => {
    const tracker = makeTracker();
    setTitleEnabled(tracker, showContent, true);
    write('confirm:' + accountKey(tracker), false);
    write(matchKey(tracker, showContent), {id: '1388', title: 'Breaking Bad'});
    const session = createPlayback([tracker], showContent, {title: 'S02E03', link: 'ep3'});
    session.progress(35, 100);
    expect(tracker.scrobble).not.toHaveBeenCalled();
    session.progress(90, 100);
    expect(session.finish()).toEqual([]);
    await drain(tracker);
    expect(tracker.setWatched).toHaveBeenCalledWith({kind: 'series', id: '1388', episode: {season: 2, episode: 3}}, true, undefined, expect.any(String));
    const unknown = createPlayback([tracker], showContent, {title: 'Pilot', link: 'p'});
    unknown.progress(90, 100);
    expect(unknown.finish()).toEqual([]);
    expect(tracker.setWatched).toHaveBeenCalledTimes(1);
  });

  it('auto-tracks matched episodes with provider numbers without prompting', async () => {
    const scrobble = jest.fn(async () => {});
    const setWatched = jest.fn(async () => {});
    const tracker = makeTracker({scrobble, setWatched});
    setTitleEnabled(tracker, showContent, true);
    const session = createPlayback(
      [tracker],
      showContent,
      {title: 'Pilot', link: 'ep1', seasonNumber: 1, episodeNumber: 1},
      'Season 1',
    );

    session.progress(10, 100);
    await new Promise(resolve => setImmediate(resolve));
    await drain(tracker);
    expect(scrobble).toHaveBeenCalledWith({kind: 'series', id: '1388', episode: {season: 1, episode: 1}}, 'start', 10);

    session.pause();
    await drain(tracker);
    expect(scrobble).toHaveBeenCalledWith({kind: 'series', id: '1388', episode: {season: 1, episode: 1}}, 'pause', 10);

    session.resume();
    await drain(tracker);
    session.progress(90, 100);
    await drain(tracker);
    expect(setWatched).toHaveBeenCalledTimes(1);
    expect(session.needsConfirmation()).toBe(false);
    expect(session.finish()).toEqual([]);
  });

  it('sends start again on resume when a progress tick arrives while paused', async () => {
    const scrobble = jest.fn(async () => {});
    const tracker = makeTracker({scrobble});
    setTitleEnabled(tracker, showContent, true);
    const session = createPlayback(
      [tracker],
      showContent,
      {title: 'Pilot', link: 'ep1', seasonNumber: 1, episodeNumber: 1},
      'Season 1',
    );

    session.progress(10, 100);
    await new Promise(resolve => setImmediate(resolve));
    await drain(tracker);
    session.pause();
    await drain(tracker);
    // The player reports the paused position once more after pausing.
    session.progress(10.4, 100);
    await drain(tracker);
    session.resume();
    await drain(tracker);

    expect((scrobble.mock.calls as unknown[][]).map(call => call[1])).toEqual([
      'start',
      'pause',
      'start',
    ]);
  });

  it('never sends unconfirmed scrobbles for inferred episodes and prompts once after watched threshold', async () => {
    const scrobble = jest.fn(async () => {});
    const setWatched = jest.fn(async () => {});
    const tracker = makeTracker({scrobble, setWatched});
    setTitleEnabled(tracker, showContent, true);
    const session = createPlayback(
      [tracker],
      showContent,
      {title: 'S01E02 - Cat in the Bag', link: 'ep2'},
      'Season 1',
    );

    session.progress(50, 100);
    session.pause();
    session.resume();
    await drain(tracker);
    expect(scrobble).not.toHaveBeenCalled();
    expect(session.needsConfirmation()).toBe(false);

    session.progress(86, 100);
    expect(setWatched).not.toHaveBeenCalled();
    expect(session.needsConfirmation()).toBe(true);
    expect(session.finish()).toEqual([tracker]);
    expect(session.finish()).toEqual([]);
  });

  it('prompts when title has no ID and no saved match', () => {
    const tracker = makeTracker({lookup: jest.fn(async () => undefined)});
    write('opt-in:' + accountKey(tracker), false);
    const session = createPlayback(
      [tracker],
      {provider: 'p', link: 'l', title: 'Unknown', kind: 'movie'},
      {title: 'Movie', link: 'm1'},
    );
    session.progress(90, 100);
    expect(session.needsConfirmation()).toBe(true);
    expect(session.finish()).toEqual([tracker]);
  });

  it('queues offline watched update for automatic provider episodes without prompting', async () => {
    const lookup = jest.fn(async () => {
      throw new Error('Offline');
    });
    const setWatched = jest.fn(async () => {});
    const tracker = makeTracker({lookup, setWatched});
    setTitleEnabled(tracker, showContent, true);
    const session = createPlayback(
      [tracker],
      showContent,
      {title: 'Episode 1', link: 'ep1', seasonNumber: 1, episodeNumber: 1},
    );

    session.progress(90, 100);
    await new Promise(resolve => setImmediate(resolve));
    expect(session.needsConfirmation()).toBe(false);
    expect(session.finish()).toEqual([]);
    expect(pendingCount(tracker)).toBe(1);
  });

  it('does nothing when automatic tracking is disabled', () => {
    const tracker = makeTracker();
    setTitleEnabled(tracker, movieContent, true);
    write('auto:' + accountKey(tracker), false);
    const session = createPlayback(
      [tracker],
      movieContent,
      {title: 'Interstellar', link: 'm1'},
    );
    session.progress(95, 100);
    expect(session.needsConfirmation()).toBe(false);
    expect(session.finish()).toEqual([]);
  });
});

describe('anime list tracking', () => {
  const target = {id: '22', kind: 'series' as const, episode: {season: 1, episode: 12}};
  const fetchMock = jest.fn<typeof fetch>();
  beforeEach(() => {
    mockStore.clear();
    globalThis.fetch = fetchMock.mockReset();
  });
  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
    mockStore.clear();
  });
  it('converts a split season for anime lists while preserving the Trakt episode', async () => {
    const services = [myAnimeList, aniList, makeTracker({id: 'trakt'})];
    jest.spyOn(mappings, 'mappedAnime').mockReturnValue(true);
    jest.spyOn(mappings, 'mappedEpisodes').mockReturnValue({
      myanimelist: {id: '38524', episode: 3, review: false},
      anilist: {id: '104578', episode: 3, review: false},
    });
    const content = {...showContent, tmdbId: 1429};
    for (const service of services) {
      write(service.id + ':session', {name: 'viewer'});
      setTitleEnabled(service, content, true);
    }
    write(matchKey(services[2], content), matchOne);
    const mal = jest.spyOn(myAnimeList, 'setWatched').mockResolvedValue(undefined);
    const ani = jest.spyOn(aniList, 'setWatched').mockResolvedValue(undefined);
    const session = createPlayback(services, content, {link: 'test', title: 'Ep 15', seasonNumber: 3, episodeNumber: 15});
    session.progress(99, 100);
    await Promise.all(services.map(drain));
    expect(session.finish()).toEqual([]);
    expect(mal.mock.calls[0][0]).toMatchObject({id: '38524', episode: {season: 1, episode: 3}});
    expect(ani.mock.calls[0][0]).toMatchObject({id: '104578', episode: {season: 1, episode: 3}});
    expect(services[2].setWatched).toHaveBeenCalledWith(expect.objectContaining({
      episode: {season: 3, episode: 15},
    }), true, undefined, expect.any(String));
  });

  it('tracks exact offsets independently in combined mode and reviews uncertain offsets', async () => {
    const services = [myAnimeList, aniList];
    const content = {...showContent, isAnime: true, title: 'Split season'};
    const item = {link: 'test', title: 'Episode 11', seasonNumber: 6, episodeNumber: 11};
    for (const service of services) {
      write(service.id + ':session', {name: 'viewer'});
      setTitleEnabled(service, content, true);
    }
    setCombined(true);
    const rows = [
      {service: 'mal', target: 45, input: '1-', output: '1-'},
      {service: 'anilist', target: 67, input: '2-12', output: '1-11'},
    ];
    const exact = {
      myanimelist: mappings.convertEpisode(rows, 'mal', 11),
      anilist: mappings.convertEpisode(rows, 'anilist', 11),
    };
    jest.spyOn(mappings, 'mappedAnime').mockReturnValue(true);
    const lookup = jest.spyOn(mappings, 'mappedEpisodes').mockReturnValue(exact);
    const mal = jest.spyOn(myAnimeList, 'setWatched').mockResolvedValue(undefined);
    const ani = jest.spyOn(aniList, 'setWatched').mockResolvedValue(undefined);
    const session = createPlayback(services, content, item);
    session.progress(95, 100);
    expect(session.needsConfirmation()).toBe(false);
    expect(session.finish()).toEqual([]);
    await Promise.all(services.map(drain));
    expect(mal.mock.calls[0][0]).toMatchObject({id: '45', episode: {season: 1, episode: 11}});
    expect(ani.mock.calls[0][0]).toMatchObject({id: '67', episode: {season: 1, episode: 10}});

    const inferred = createPlayback(services, content, {link: 'test', title: 'S06E11'});
    inferred.progress(95, 100);
    expect(trackingChoices(inferred.finish())).toEqual([combinedAnime]);

    lookup.mockReturnValueOnce({...exact, anilist: {id: '67', episode: 5, review: true}});
    const uncertain = createPlayback(services, content, item);
    uncertain.progress(95, 100);
    expect(trackingChoices(uncertain.finish())).toEqual([combinedAnime]);

    write(matchKey(aniList, {...content, mappingScope: '6:67:45'}), {...matchOne, id: '99'});
    const override = createPlayback(services, content, item);
    override.progress(95, 100);
    expect(trackingChoices(override.finish())).toEqual([combinedAnime]);
    await Promise.all(services.map(drain));
    expect(mal).toHaveBeenCalledTimes(1);
    expect(ani).toHaveBeenCalledTimes(1);
  });

  it('reviews an incomplete pair once and queues complete pairs independently', async () => {
    const services = [myAnimeList, aniList];
    const content = {...showContent, isAnime: true};
    for (const service of services) {
      write(service.id + ':session', {name: 'viewer'});
      setTitleEnabled(service, content, true);
    }
    setCombined(true);
    write(matchKey(myAnimeList, content), {...matchOne, id: '12'});
    const mal = jest.spyOn(myAnimeList, 'setWatched').mockResolvedValue(undefined);
    const ani = jest.spyOn(aniList, 'setWatched').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const item = {title: 'Episode 6', link: 'test', seasonNumber: 1, episodeNumber: 6};
    const start = jest.spyOn(myAnimeList, 'scrobble').mockResolvedValue(undefined);
    const first = createPlayback(services, content, item);
    first.progress(10, 100);
    await drain(myAnimeList);
    expect(start).not.toHaveBeenCalled();
    first.progress(99, 100);
    expect(trackingChoices(first.finish())).toEqual([combinedAnime]);
    expect(mal).not.toHaveBeenCalled();
    write(matchKey(aniList, content), {...matchOne, id: '34'});
    const second = createPlayback(services, content, item);
    second.progress(99, 100);
    expect(second.finish()).toEqual([]);
    await Promise.all(services.map(drain));
    expect(services.map(pendingCount)).toEqual([0, 1]);
    await Promise.all(services.map(drain));
    expect(services.map(pendingCount)).toEqual([0, 0]);
    expect(mal).toHaveBeenCalledTimes(1);
    expect(ani).toHaveBeenCalledTimes(2);
  });

  it('sends half ratings and status to the corresponding accounts independently', async () => {
    const targets = [{...target, id: '9'}, target];
    const mal = jest.spyOn(myAnimeList, 'rate').mockResolvedValue(undefined);
    const ani = jest.spyOn(aniList, 'rate').mockResolvedValue(undefined);
    await updatePair(targets, {kind: 'rate', score: 8.5});
    expect(mal).toHaveBeenCalledWith(targets[0], 9);
    expect(ani).toHaveBeenCalledWith(targets[1], 8.5);
    const malStatus = jest.spyOn(myAnimeList, 'setStatus').mockResolvedValue(undefined);
    const aniStatus = jest.spyOn(aniList, 'setStatus').mockResolvedValue(undefined);
    await updatePair(targets, {kind: 'status', status: 'Dropped'});
    expect(malStatus).toHaveBeenCalledWith(targets[0], 'Dropped');
    expect(aniStatus).toHaveBeenCalledWith(targets[1], 'Dropped');
  });

  it('starts a matched anime without submitting its guessed episode', async () => {
    const tracker = {...aniList, account: () => 'viewer', scrobble: jest.fn<NonNullable<Tracker['scrobble']>>().mockResolvedValue(undefined)};
    const content = {...showContent, isAnime: true};
    write(matchKey(tracker, content), matchOne);
    setTitleEnabled(tracker, content, true);
    const session = createPlayback([tracker], content, {title: 'Episode 3', link: 'test'});
    session.progress(10, 100);
    await drain(tracker);
    expect(tracker.scrobble).toHaveBeenCalledWith(expect.objectContaining({episode: undefined}), 'start', 10);
    session.progress(99, 100);
    expect(session.finish()).toEqual([tracker]);
    expect(tracker.scrobble).toHaveBeenCalledTimes(1);
  });

  it.each([aniList, myAnimeList])('skips Watching for an episode beyond the matched $name entry', async tracker => {
    write(tracker.id + ':session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const content = {...showContent, isAnime: true};
    write(matchKey(tracker, content), matchOne);
    setTitleEnabled(tracker, content, true);
    fetchMock.mockResolvedValue(jsonResponse(tracker === aniList
      ? {data: {Media: {episodes: 12}}} : {num_episodes: 12}));
    const session = createPlayback([tracker], content, {
      title: 'Episode 13', link: 'test', seasonNumber: 1, episodeNumber: 13,
    });
    session.progress(10, 100);
    await drain(tracker);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pendingCount(tracker)).toBe(0);
  });

  it('filters unflagged titles independently and keeps Trakt visible', () => {
    expect(visibleFor(trakt, showContent)).toBe(true);
    expect(visibleFor(aniList, showContent)).toBe(false);
    expect(myAnimeList.shortName).toBe('MAL');
    expect(visibleFor(myAnimeList, {...showContent, isAnime: true})).toBe(true);
    setTitleEnabled(myAnimeList, showContent, true);
    expect(visibleFor(myAnimeList, showContent)).toBe(true);
    setTitleEnabled(myAnimeList, showContent, false);
    write('anime-only:anilist', false);
    expect(visibleFor(aniList, showContent)).toBe(true);
    expect(visibleFor(myAnimeList, showContent)).toBe(false);
  });

  it('appends to fresh AniList names and deletes by name', async () => {
    write('anilist:session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const settings = (...customLists: string[]) => ({mediaListOptions: {animeList: {customLists}}});
    fetchMock.mockResolvedValueOnce(jsonResponse({data: {Viewer: settings('Old')}}))
      .mockResolvedValueOnce(jsonResponse({data: {UpdateUser: settings('Old', 'New')}}))
      .mockResolvedValueOnce(jsonResponse({data: {DeleteCustomList: {deleted: true}}}));
    const list = await aniList.changeList!({kind: 'create', name: 'New'});
    expect(list).toEqual({id: 'New', name: 'New'});
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body)).variables).toEqual({names: ['Old', 'New']});
    await aniList.changeList!({kind: 'delete', list: list!});
    expect(JSON.parse(String(fetchMock.mock.calls[2][1]?.body)).variables).toEqual({name: 'New'});
    expect(myAnimeList.changeList).toBeUndefined();
  });

  it('loads AniList custom lists and preserves existing memberships and status', async () => {
    write('anilist:session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const Viewer = {mediaListOptions: {animeList: {customLists: ['Favorites', 'Weekend']}}};
    fetchMock.mockResolvedValueOnce(jsonResponse({data: {Viewer}}));
    expect(await aniList.customLists!()).toEqual([
      {id: 'Favorites', name: 'Favorites'}, {id: 'Weekend', name: 'Weekend'},
    ]);
    const target = {kind: 'series' as const, id: '42'};
    const membership = (customLists: Record<string, boolean> | null) => jsonResponse({data: {
      Viewer, Media: {mediaListEntry: customLists && {id: 1, customLists}},
    }});
    const saved = jsonResponse({data: {SaveMediaListEntry: {id: 1}}});
    const lastVariables = () => JSON.parse(String(fetchMock.mock.calls.at(-1)?.[1]?.body)).variables;
    fetchMock.mockResolvedValueOnce(membership({Favorites: true, Weekend: false})).mockResolvedValueOnce(saved);
    expect(await aniList.addToList!(target, 'Weekend')).toBe('saved');
    expect(lastVariables()).toEqual({id: 42, lists: ['Favorites', 'Weekend']});
    fetchMock.mockResolvedValueOnce(membership(null)).mockResolvedValueOnce(saved);
    expect(await aniList.addToList!(target, 'Weekend')).toBe('saved');
    expect(lastVariables()).toEqual({id: 42, lists: ['Weekend'], status: 'PLANNING'});
    fetchMock.mockClear().mockResolvedValueOnce(membership({Weekend: true}));
    expect(await aniList.addToList!(target, 'Weekend')).toBe('existing');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(membership(null));
    await expect(aniList.addToList!(target, 'Deleted')).rejects.toThrow('renamed or deleted');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([aniList, myAnimeList])('adds new $name entries and preserves existing progress', async tracker => {
    write(tracker.id + ':session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const ani = tracker === aniList;
    const target = {kind: 'series' as const, id: '42'};
    fetchMock.mockResolvedValueOnce(jsonResponse(ani ? {data: {Media: {}}} : {}))
      .mockResolvedValueOnce(jsonResponse(ani ? {data: {SaveMediaListEntry: {id: 1}}} : {}));
    await expect(tracker.addToList!(target)).resolves.toBe('saved');
    const body = String(fetchMock.mock.calls[1][1]?.body);
    if (ani) expect(JSON.parse(body).variables).toEqual({id: 42, status: 'PLANNING'});
    else expect(body).toContain('status=plan_to_watch');
    fetchMock.mockClear().mockResolvedValue(jsonResponse(ani
      ? {data: {Media: {mediaListEntry: {status: 'CURRENT', progress: 3}}}}
      : {my_list_status: {status: 'watching', num_episodes_watched: 3}}));
    await expect(tracker.addToList!(target)).resolves.toBe('existing');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([aniList, myAnimeList])('updates $name status and preserves completed replays', async tracker => {
    write(tracker.id + ':session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const ani = tracker === aniList;
    const movie = {id: '42', kind: 'movie' as const};
    const response = (done: boolean) => jsonResponse(ani
      ? {data: {Media: {episodes: 1, mediaListEntry: {status: done ? 'COMPLETED' : 'PLANNING', progress: Number(done)}}}}
      : {num_episodes: 1, my_list_status: {status: done ? 'completed' : 'plan_to_watch', num_episodes_watched: Number(done)}});
    fetchMock.mockResolvedValue(response(false));
    const last = () => String(fetchMock.mock.calls.at(-1)?.[1]?.body);
    await tracker.scrobble!(movie, 'start', 1);
    expect(last()).toContain(ani ? 'CURRENT' : 'status=watching');
    await tracker.setStatus!(movie, 'Dropped');
    expect(last()).toContain(ani ? 'DROPPED' : 'status=dropped');
    await tracker.setWatched(movie, true);
    expect(last()).toContain(ani ? 'COMPLETED' : 'status=completed');
    fetchMock.mockClear().mockResolvedValue(response(true));
    await tracker.scrobble!(movie, 'start', 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await tracker.progress(movie)).listStatus).toBe('Completed');
  });

  it('uses the MyAnimeList build ID without requesting user credentials', () => {
    mockExtra = {malClientId: 'test-build-id'};
    try {
      expect(myAnimeList.credentials!.hasCustom()).toBe(false);
      expect(myAnimeList.credentials!.configured()).toBe(true);
    } finally {
      mockExtra = {};
    }
  });
  it.each([aniList, myAnimeList])('signs in with $name and removes access on disconnect', async tracker => {
    tracker.credentials!.save('123');
    let callback: (event: {url: string}) => void;
    const remove = jest.fn();
    jest.spyOn(Linking, 'addEventListener').mockImplementation((_, handler) => {
      callback = handler;
      return {remove};
    });
    const ani = tracker === aniList;
    jest.spyOn(Linking, 'openURL').mockImplementation(async url => {
      const state = new URLSearchParams(url.split('?')[1]).get('state');
      const redirect = tracker.credentials!.redirect!;
      callback({url: redirect + '?state=wrong&code=fake'});
      expect(fetchMock).not.toHaveBeenCalled();
      callback({url: redirect + (ani ? '#access_token=token' : '?code=valid') + '&state=' + state});
    });
    if (!ani) fetchMock.mockResolvedValueOnce(jsonResponse({access_token: 'token', expires_in: 3600}));
    fetchMock.mockResolvedValueOnce(jsonResponse(ani ? {data: {Viewer: {name: 'viewer'}}} : {name: 'viewer'}));
    await tracker.connect(jest.fn(), new AbortController().signal);
    expect(remove).toHaveBeenCalled();
    expect(tracker.account()).toBe('viewer');
    await tracker.disconnect();
    expect(tracker.account()).toBeUndefined();
  });
  it.each([aniList, myAnimeList])('keeps $name progress monotonic and completes the last episode', async tracker => {
    write(tracker.id + ':session', {access_token: 'token', name: 'viewer', expires: Date.now() + 120000});
    const ani = tracker === aniList;
    fetchMock.mockResolvedValue(jsonResponse(ani
      ? {data: {Media: {episodes: 12, mediaListEntry: {progress: 8, score: 7}}}}
      : {num_episodes: 12, my_list_status: {num_episodes_watched: 8, score: 7}}));
    expect((await tracker.progress(target)).watched).toHaveLength(8);
    await tracker.setWatched({...target, episode: {season: 1, episode: 4}}, true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await tracker.setWatched(target, true);
    const body = String(fetchMock.mock.calls.at(-1)?.[1]?.body);
    if (ani) expect(JSON.parse(body).variables).toMatchObject({progress: 12, status: 'COMPLETED'});
    else expect(body).toContain('num_watched_episodes=12&status=completed');
    await tracker.rate(target, 9);
    expect(fetchMock.mock.calls.at(-1)?.[1]?.body).toContain(ani ? '"score":90' : 'score=9');
    await expect(tracker.setWatched({...target, episode: {season: 1, episode: 13}}, true)).rejects.toMatchObject({status: 422});
  });

  it('deletes AniList and MyAnimeList entries via deleteHistory and updatePair', async () => {
    write(aniList.id + ':session', {access_token: 'ani-tok', name: 'viewer', expires: Date.now() + 120000});
    write(myAnimeList.id + ':session', {access_token: 'mal-tok', name: 'viewer', expires: Date.now() + 120000});

    fetchMock
      .mockResolvedValueOnce(jsonResponse({data: {Media: {mediaListEntry: {id: 999}}}}))
      .mockResolvedValueOnce(jsonResponse({data: {DeleteMediaListEntry: {deleted: true}}}));
    await aniList.deleteHistory!({id: '23', kind: 'series'});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      query: expect.stringContaining('DeleteMediaListEntry'),
      variables: {id: 999},
    });

    fetchMock.mockReset().mockResolvedValueOnce(jsonResponse({data: {Media: {mediaListEntry: null}}}));
    await aniList.deleteHistory!({id: '23', kind: 'series'});
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset().mockResolvedValueOnce(jsonResponse([], 200));
    await myAnimeList.deleteHistory!({id: '42', kind: 'series'});
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.myanimelist.net/v2/anime/42/my_list_status',
      expect.objectContaining({method: 'DELETE'}),
    );

    fetchMock.mockReset().mockResolvedValueOnce(jsonResponse({}, 404));
    await myAnimeList.deleteHistory!({id: '42', kind: 'series'});

    const malDel = jest.spyOn(myAnimeList, 'deleteHistory').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const aniDel = jest.spyOn(aniList, 'deleteHistory').mockResolvedValue(undefined);
    expect(await updatePair([{id: '42', kind: 'series'}, {id: '23', kind: 'series'}], {kind: 'delete'})).toEqual([0]);
    expect(malDel).toHaveBeenCalledWith({id: '42', kind: 'series'});
    expect(aniDel).toHaveBeenCalledWith({id: '23', kind: 'series'});
  });
});
