import {
  clearWatchHistory,
  getWatchHistory,
  isNsfwWatchHistoryEnabled,
  isWatchHistoryEnabled,
  recordVisit,
  removeWatchHistoryItems,
  setNsfwWatchHistoryEnabled,
  setWatchHistoryEnabled,
  visitKey,
} from '../src/lib/player/watchHistory';

jest.mock('../src/lib/storage/StorageService', () => {
  const storage = new Map<string, string>();
  return {
    mainStorage: {
      getString: (k: string) => storage.get(k),
      setString: (k: string, v: string) => storage.set(k, v),
    },
  };
});

it('defaults watch history and NSFW recording to off, records poster/episode, and supports bulk delete', () => {
  expect(isWatchHistoryEnabled()).toBe(false);
  expect(isNsfwWatchHistoryEnabled()).toBe(false);

  const safeShow = {
    title: 'Dexter: Resurrection',
    episode: 'S02E09 · Episode 9',
    poster: 'https://img.test/dexter.jpg',
    link: 'https://example.test/dexter',
    at: 1000,
    provider: 'test',
    adult: false,
  };
  const adultProviderShow = {
    title: 'Night Show',
    episode: 'Ep 1',
    link: 'https://example.test/adult-provider',
    at: 1500,
    provider: 'adult-provider',
    adult: true,
  };
  const nsfwTitleShow = {
    title: 'Sample 18+ OVA',
    episode: 'Ep 1',
    link: 'https://example.test/nsfw-title',
    at: 1600,
    provider: 'test',
    adult: false,
  };

  recordVisit(safeShow);
  expect(getWatchHistory()).toEqual([]);

  setWatchHistoryEnabled(true);
  recordVisit(safeShow);
  recordVisit(adultProviderShow);
  recordVisit(nsfwTitleShow);
  expect(getWatchHistory()).toHaveLength(1);
  expect(getWatchHistory()[0]).toMatchObject({
    title: 'Dexter: Resurrection',
    episode: 'S02E09 · Episode 9',
    poster: 'https://img.test/dexter.jpg',
  });

  recordVisit({...safeShow, episode: 'S02E10 · Finale', at: 2000});
  expect(getWatchHistory()).toHaveLength(1);
  expect(getWatchHistory()[0].episode).toBe('S02E10 · Finale');

  setNsfwWatchHistoryEnabled(true);
  recordVisit(adultProviderShow);
  recordVisit(nsfwTitleShow);
  expect(getWatchHistory()).toHaveLength(3);

  const toDelete = new Set([visitKey(adultProviderShow), visitKey(nsfwTitleShow)]);
  const remaining = removeWatchHistoryItems(toDelete);
  expect(remaining).toHaveLength(1);
  expect(remaining[0].title).toBe('Dexter: Resurrection');

  clearWatchHistory();
  expect(getWatchHistory()).toEqual([]);
});
