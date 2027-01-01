import {afterEach, describe, expect, it, jest} from '@jest/globals';
import {
  calendarDays,
  calendarReleases,
  countdown,
  localDay,
  offsetDay,
  shiftMonth,
  sortCalendarReleases,
  type Release,
  streamingOnDay,
  releaseSubtitle,
  titleKey,
} from '../src/lib/feed/releaseCalendar';
import {fetchAnimeReleases} from '../src/lib/feed/aniListCatalogApi';
import {fetchTmdbReleases} from '../src/lib/feed/tmdbCatalogApi';
import {fetchStreamingReleases} from '../src/lib/feed/tvmazeSchedule';

jest.mock('../src/lib/storage/SettingsStorage', () => ({
  settingsStorage: {getTmdbApiKey: () => 'test'},
}));
jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => ({}),
}));

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
});

describe('Release calendar', () => {
  it('sorts by known airtime or by popularity rank within each source', () => {
    const release = (
      key: string,
      service: Release['item']['service'],
      popularity?: number,
      airingAt?: number,
    ): Release => ({
      kind: 'external', key, popularity, airingAt,
      item: {key, service, remoteId: key, title: key, kind: 'series'},
    });
    const entries = [
      release('B', 'tmdb', 20),
      release('D', 'anilist', 5000, 2000),
      release('C', 'tmdb', 40, 3000),
      release('A', 'anilist', 10000, 1000),
      release('E', 'tvmaze'),
    ];
    const order = (sort: Parameters<typeof sortCalendarReleases>[1]) =>
      sortCalendarReleases(entries, sort).map(entry => entry.key);
    expect(order('time')).toEqual(['A', 'D', 'C', 'B', 'E']);
    expect(order('popular')).toEqual(['C', 'A', 'B', 'D', 'E']);
    expect(order('title')).toEqual(['A', 'B', 'C', 'D', 'E']);
    expect(order('recommended')).toEqual(['B', 'D', 'C', 'A', 'E']);
  });

  it('finds streaming episodes missing from TMDB and honors an IMDb attachment made later', async () => {
    const slot = {
      id: 3791179,
      season: 2,
      number: 10,
      airstamp: '2027-01-01T12:00:00+00:00',
      _embedded: {
        show: {
          id: 78665,
          name: 'Dexter: Resurrection',
          weight: 83,
          premiered: '2025-07-11',
          externals: {imdb: 'tt33043892'},
        },
      },
    };
    const request = jest.fn<typeof original>().mockResolvedValue({
      ok: true,
      json: async () => [slot],
    } as Response);
    globalThis.fetch = request;
    const schedule = await fetchStreamingReleases('2027-01-01');
    expect(request.mock.calls[0][0]).toBe(
      'https://api.tvmaze.com/schedule/web?date=2027-01-01',
    );
    const airTime = new Date(slot.airstamp);
    const timed = streamingOnDay(schedule, localDay(airTime));
    expect(
      streamingOnDay(schedule, localDay(offsetDay(airTime, 1))),
    ).toHaveLength(0);
    const all = calendarReleases(timed, [], [], false);
    expect(all).toHaveLength(1);
    expect(releaseSubtitle(all[0])).toContain('TV · S2E10');
    const byName = {title: 'Dexter Resurrection (2025)'};
    const linked = {title: 'Provider alias', imdbId: 'tt33043892'};
    expect(calendarReleases(timed, [], [byName], true)).toHaveLength(1);
    expect(calendarReleases(timed, [], [linked], true)).toHaveLength(1);
    expect(
      calendarReleases(timed, [], [{...byName, imdbId: 'tt1111111'}], true),
    ).toHaveLength(0);
    const catalog = {
      ...all[0],
      key: 'tmdb:series:123',
      airingAt: undefined,
      popularity: undefined,
      item: {
        ...all[0].item,
        service: 'tmdb' as const,
        tmdbId: 123,
        imdbId: undefined,
      },
    };
    const merged = calendarReleases(timed, [catalog], [linked], true);
    expect(merged).toHaveLength(1);
    expect(merged[0].item).toMatchObject({imdbId: 'tt33043892', tmdbId: 123});
    expect(merged[0]).toMatchObject({popularity: 83, popularitySource: 'tvmaze'});
  });

  it('matches indexed aliases and remote IDs while preserving ID and year conflicts', () => {
    const entry = {
      kind: 'external' as const,
      key: 'anilist:series:17',
      item: {
        key: 'anilist:series:17',
        service: 'anilist' as const,
        remoteId: '17',
        title: 'Origami',
        altTitle: 'Paper Birds',
        kind: 'series' as const,
        year: 2026,
        malId: 34,
      },
    };
    for (const show of [
      {title: 'Provider title', anilistId: 17},
      {title: 'Provider title', malId: 34},
      {title: 'Provider title', altTitle: 'Paper Birds (2026)'},
    ]) {
      expect(calendarReleases([], [entry], [show], true)).toEqual([entry]);
    }
    expect(calendarReleases([], [entry], [
      {title: 'Origami', anilistId: 16, malId: 34},
      {title: 'Paper Birds', year: 2002},
    ], true)).toEqual([]);
  });

  it('builds Monday weeks across years and clamps leap-month navigation', () => {
    const date = new Date(2024, 0, 31, 23);
    expect(localDay(shiftMonth(date, 1))).toBe('2024-02-29');
    expect(localDay(shiftMonth(date, -1))).toBe('2023-12-31');
    const days = calendarDays(new Date(2025, 0, 1), false);
    expect(days).toHaveLength(7);
    expect(localDay(days[0])).toBe('2024-12-30');
    expect(localDay(days[6])).toBe('2025-01-05');
    expect(calendarDays(new Date(2024, 8, 1), true)).toHaveLength(42);
  });

  it('rounds up until airtime and matches followed titles with year suffixes', () => {
    expect(countdown(61000, 2000)).toBe('In 1m');
    expect(countdown(61000, 61000)).toBe('Aired');
    expect(titleKey('Series (2025)')).toBe(titleKey('series'));
  });

  it('uses TV air dates and primary movie dates and keeps pagination', async () => {
    const fetch = jest.fn<typeof original>().mockResolvedValue({
      ok: true,
      json: async () => ({total_pages: 2, results: [{id: 5, name: 'Test', popularity: 25}]}),
    } as Response);
    globalThis.fetch = fetch;
    const tv = await fetchTmdbReleases('tv', '2026-12-28', 1);
    expect(tv.items[0].item.kind).toBe('series');
    expect(tv.items[0].popularity).toBe(25);
    expect(tv.hasNextPage).toBe(true);
    expect(fetch.mock.calls[0][0]).toContain(
      'air_date.gte=2026-12-28&air_date.lte=2026-12-28',
    );
    const movies = await fetchTmdbReleases('movie', '2026-12-28', 2);
    expect(movies.hasNextPage).toBe(false);
    expect(fetch.mock.calls[1][0]).toContain(
      'primary_release_date.gte=2026-12-28&primary_release_date.lte=2026-12-28',
    );
  });

  it('includes local midnight and preserves separate episodes while excluding adult results', async () => {
    const date = new Date(2026, 2, 8);
    const start = date.getTime();
    const end = offsetDay(date, 1).getTime();
    const airingSchedules = [1, 2, 3].map(episode => ({
      episode,
      airingAt: start / 1000,
      media: {id: 17, title: {english: 'Show'}, popularity: 3000, isAdult: episode === 3},
    }));
    const fetch = jest.fn<typeof original>().mockResolvedValue({
      ok: true,
      json: async () => ({data: {Page: {airingSchedules}}}),
    } as Response);
    globalThis.fetch = fetch;
    const {items} = await fetchAnimeReleases(start, end, 1);
    expect(JSON.parse(String(fetch.mock.calls[0][1]?.body)).variables).toEqual({
      start: start / 1000 - 1,
      end: end / 1000,
      page: 1,
    });
    expect(items).toHaveLength(2);
    expect(items[0].key).not.toBe(items[1].key);
    expect(items[0].airingAt).toBe(start);
    expect(items[0].popularity).toBe(3000);
  });
});
