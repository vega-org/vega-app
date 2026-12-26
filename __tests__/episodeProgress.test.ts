import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockSetProgress = jest.fn();
const mockGetProgress = jest.fn((..._args: unknown[]) => null);
const mockSync = jest.fn();
const mockRecordMark = jest.fn();
jest.mock('../src/lib/account/mediaRegistry', () => ({
  resolveOrCreateTitle: () => ({id: 'vg_series'}),
  createVegaEpisodeId: (_id: string, _season: unknown, _ep: unknown, label: string) => label,
}));
jest.mock('../src/lib/account/personalTrackingStore', () => ({
  getState: () => ({incognitoMode: false, recordMark: mockRecordMark}),
}));
const mockMarkContinueWatching = jest.fn();

jest.mock('../src/lib/storage', () => ({
  watchProgressStorage: {
    setProgress: (...args: unknown[]) => mockSetProgress(...args),
    getProgress: (...args: unknown[]) => mockGetProgress(...args),
  },
}));
jest.mock('../src/lib/sync/syncService', () => ({
  setSyncedEpisodeProgress: (...args: unknown[]) => mockSync(...args),
}));
jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {
    getState: () => ({
      markEpisodesWatched: (...args: unknown[]) =>
        mockMarkContinueWatching(...args),
    }),
  },
}));

import {
  episodesUpTo,
  isDescendingEpisodeOrder,
  markEpisodesWatched,
  toChronologicalEpisodes,
} from '../src/lib/utils/episodeProgress';

const episodes = [1, 2, 3, 4, 5].map(n => ({
  title: `Episode ${n}`,
  link: `https://example.com/e${n}`,
}));

const sync = {
  title: 'Show',
  provider: 'vega',
  infoUrl: 'https://example.com/show',
  type: 'series',
  seasonTitle: 'Season 1',
};

const writtenLinks = () => mockSetProgress.mock.calls.map(call => call[0]);

describe('episodesUpTo', () => {
  it('includes every episode up to and including the link', () => {
    expect(episodesUpTo(episodes, episodes[2].link)).toEqual(
      episodes.slice(0, 3),
    );
  });

  it('handles the first and last episode', () => {
    expect(episodesUpTo(episodes, episodes[0].link)).toEqual([episodes[0]]);
    expect(episodesUpTo(episodes, episodes[4].link)).toEqual(episodes);
  });

  it('returns nothing for an unknown link', () => {
    expect(episodesUpTo(episodes, 'missing')).toEqual([]);
  });

  it('follows the list it is given, not a descending display order', () => {
    const descending = [...episodes].reverse();
    // The caller passes episode order; a reversed list would pick the wrong side.
    expect(episodesUpTo(episodes, episodes[1].link)).toEqual(
      episodes.slice(0, 2),
    );
    expect(episodesUpTo(descending, episodes[1].link)).toEqual(
      descending.slice(0, 4),
    );
  });
});

describe('markEpisodesWatched', () => {
  it('records a distinct account mark for each selected episode', () => {
    mockRecordMark.mockClear();
    markEpisodesWatched(episodes.slice(0, 2), true, {sync});
    expect(mockRecordMark).toHaveBeenCalledTimes(2);
    expect(mockRecordMark).toHaveBeenLastCalledWith(expect.objectContaining({
      titleId: 'vg_series', episodeId: 'Episode 2', action: 'watched',
    }));
  });
  beforeEach(() => {
    mockSetProgress.mockClear();
    mockGetProgress.mockClear();
    mockSync.mockClear();
    mockMarkContinueWatching.mockClear();
  });

  it('writes watched progress for each episode, syncs only the last, and updates Continue Watching', () => {
    markEpisodesWatched(episodesUpTo(episodes, episodes[2].link), true, {
      sync,
      seasonEpisodes: episodes,
    });

    expect(writtenLinks()).toEqual(episodes.slice(0, 3).map(e => e.link));
    mockSetProgress.mock.calls.forEach(call =>
      expect({position: call[1], duration: call[2]}).toEqual({
        position: 1,
        duration: 1,
      }),
    );
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledWith({
      ...sync,
      episode: episodes[2],
      position: 1,
      duration: 1,
    });
    expect(mockMarkContinueWatching).toHaveBeenCalledTimes(1);
    expect(mockMarkContinueWatching).toHaveBeenCalledWith(
      expect.objectContaining({
        id: sync.infoUrl,
        title: sync.title,
        providerValue: sync.provider,
        infoUrl: sync.infoUrl,
        type: sync.type,
        seasonTitle: sync.seasonTitle,
        seasonEpisodes: episodes,
        markedEpisodes: episodes.slice(0, 3),
        watched: true,
      }),
    );
  });

  it('marks unwatched and syncs the chosen episode', () => {
    markEpisodesWatched(episodes, false, {
      sync,
      syncEpisode: episodes[1],
      seasonEpisodes: episodes,
    });

    expect(writtenLinks()).toEqual(episodes.map(e => e.link));
    mockSetProgress.mock.calls.forEach(call =>
      expect({position: call[1], duration: call[2]}).toEqual({
        position: 0,
        duration: 1,
      }),
    );
    expect(mockSync).toHaveBeenCalledTimes(1);
    expect(mockSync).toHaveBeenCalledWith(
      expect.objectContaining({episode: episodes[1], position: 0}),
    );
    expect(mockMarkContinueWatching).toHaveBeenCalledWith(
      expect.objectContaining({
        markedEpisodes: episodes,
        seasonEpisodes: episodes,
        watched: false,
      }),
    );
  });

  it('does nothing for an empty list', () => {
    markEpisodesWatched([], true, {sync});

    expect(mockSetProgress).not.toHaveBeenCalled();
    expect(mockSync).not.toHaveBeenCalled();
    expect(mockMarkContinueWatching).not.toHaveBeenCalled();
  });
});

const makeItem = (title: string, suffix = title) => ({
  title,
  link: `https://example.com/${encodeURIComponent(suffix)}`,
});

describe('isDescendingEpisodeOrder and toChronologicalEpisodes', () => {
  it('reverses newest-first SxEy episodes without mutating input and feeds episodesUpTo chronologically', () => {
    const newestFirst = [
      makeItem('S2 E5 · Panick Attack', 'e5'),
      makeItem('S2 E4 · Live Free and Die', 'e4'),
      makeItem('S2 E3 · Young Blood', 'e3'),
      makeItem('S2 E2 · Fallen', 'e2'),
      makeItem('S2 E1 · Risky Business', 'e1'),
    ];
    const snapshot = [...newestFirst];

    expect(
      isDescendingEpisodeOrder(newestFirst, 'Season 2 • 2160p • WEB-DL • H265'),
    ).toBe(true);

    const chronological = toChronologicalEpisodes(
      newestFirst,
      'Season 2 • 2160p • WEB-DL • H265',
    );
    expect(newestFirst).toEqual(snapshot);
    expect(chronological).not.toBe(newestFirst);
    expect(chronological.map(ep => ep.link)).toEqual([
      newestFirst[4].link,
      newestFirst[3].link,
      newestFirst[2].link,
      newestFirst[1].link,
      newestFirst[0].link,
    ]);
    expect(episodesUpTo(chronological, newestFirst[1].link).map(ep => ep.link)).toEqual([
      newestFirst[4].link,
      newestFirst[3].link,
      newestFirst[2].link,
      newestFirst[1].link,
    ]);
  });

  it.each([
    ['Episode N', ['Episode 5', 'Episode 4', 'Episode 3', 'Episode 2', 'Episode 1']],
    ['Ep. N', ['Ep. 5', 'Ep. 4', 'Ep. 3', 'Ep. 2', 'Ep. 1']],
    ['E0N', ['E05', 'E04', 'E03', 'E02', 'E01']],
    ['NxNN', ['2x05', '2x04', '2x03', '2x02', '2x01']],
    ['N. Title', ['5. Finale', '4. Turn', '3. Rising', '2. Setup', '1. Pilot']],
    ['bare digits', ['5', '4', '3', '2', '1']],
    ['Part N', ['Part 3', 'Part 2', 'Part 1']],
    ['bare-space N Title', ['5 Five', '4 Four', '3 Three', '2 Two', '1 One']],
    ['two-item bare-space decrement', ['2 Two', '1 One']],
    ['multi-season SxEy', ['S2 E2', 'S2 E1', 'S1 E10', 'S1 E9']],
    ['Season X Episode Y', ['Season 2 Episode 1', 'Season 1 Episode 10']],
    ['Episode 0 prologue', ['Episode 2', 'Episode 1', 'Episode 0']],
  ])('detects descending order for %s', (_label, titles) => {
    const items = titles.map((title, index) => makeItem(title, `${index}`));
    expect(isDescendingEpisodeOrder(items)).toBe(true);
    expect(toChronologicalEpisodes(items)).toEqual([...items].reverse());
  });

  it('preserves relative position of unnumbered specials and fractional episodes when reversing', () => {
    const items = [
      'E5',
      'E4',
      'Special',
      'E3.5',
      'E3',
      'E2',
      'E1',
    ].map(title => makeItem(title));

    const chronological = toChronologicalEpisodes(items);
    expect(chronological.map(item => item.title)).toEqual([
      'E1',
      'E2',
      'E3',
      'E3.5',
      'Special',
      'E4',
      'E5',
    ]);
  });

  it.each([
    ['already ascending', ['Episode 1', 'Episode 2', 'Episode 3', 'Episode 4', 'Episode 5']],
    ['single item', ['Episode 1']],
    ['empty list', []],
    ['unnumbered titles', ['Pilot', 'The Middle', 'Finale']],
    ['movie quality links', ['2160p WEB-DL', '1080p WEB-DL', '720p WEB-DL']],
    ['duplicate episode qualities', ['E1 1080p', 'E1 720p']],
    ['scrambled order', ['E3', 'E1', 'E2']],
    ['mixed prose titles with leading numbers', ['24 Hours', 'The Night', '7 Days', 'Finale']],
    ['two non-adjacent prose titles with leading numbers', ['24 Hours', '7 Days']],
  ])('does not reverse %s and returns the original reference', (_label, titles) => {
    const items = titles.map((title, index) => makeItem(title, `${index}`));
    expect(isDescendingEpisodeOrder(items)).toBe(false);
    expect(toChronologicalEpisodes(items)).toBe(items);
  });
});
