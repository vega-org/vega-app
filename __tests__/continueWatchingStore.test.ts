jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {getArray: (key: string) => key === 'installedProviders' ? [{value: 'vega', linkIdentity: {titleField: 'malId', titlePrefix: 'mal:', episodeField: 'kitsuId', episodePrefix: 'kitsu:', seriesSeparator: ':'}}] : [], getString: () => undefined, getObject: () => undefined, getBool: () => false, getNumber: () => undefined},
  createZustandStorage: () => ({getItem: () => null, setItem: jest.fn(), removeItem: jest.fn()}),
}));
import {beforeEach, describe, expect, it, jest} from '@jest/globals';

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }

    initialize() {
      return {
        getString: () => undefined,
        setString: () => undefined,
        getBool: () => undefined,
        setBool: () => undefined,
        getInt: () => undefined,
        setInt: () => undefined,
        removeItem: () => undefined,
        clearStore: () => undefined,
      };
    }
  },
}));

import useContinueWatchingStore, {
  type ContinueWatchingItem,
} from '../src/lib/zustand/continueWatchingStore';

const createItem = (id: string, updatedAt: number): ContinueWatchingItem => ({
  id,
  title: id,
  episode: {title: 'Episode 1', link: `https://example.com/${id}`},
  type: 'series',
  providerValue: 'vega',
  infoUrl: id,
  position: 0,
  duration: 0,
  updatedAt,
});

describe('continue watching store', () => {
  beforeEach(() => {
    useContinueWatchingStore.setState({items: []});
  });

  it('reunites existing Feed and catalog entries on startup and subsequent playback', () => {
    const catalog = JSON.stringify({malId: '123', title: 'Steel Ball Run', image: 'a', type: 'series'});
    const feed = JSON.stringify({malId: '123', title: 'STEEL BALL RUN', image: 'b', type: 'series'});
    const older = {...createItem(catalog, 10), position: 120,
      episode: {title: '10', link: JSON.stringify({kitsuId: 'kitsu:42:10'})}};
    const newer = {...createItem(feed, 20), position: 30,
      episode: {title: '11', link: JSON.stringify({kitsuId: 'kitsu:42:11'})}};
    const merge = useContinueWatchingStore.persist.getOptions().merge!;
    const restored = merge({items: [older, newer]}, useContinueWatchingStore.getState());
    expect(restored.items).toEqual([newer]);
    useContinueWatchingStore.setState(restored);
    const {upsertItem, updateProgress} = useContinueWatchingStore.getState();
    upsertItem({...older, id: 'mal:123', infoUrl: 'mal:123'});
    updateProgress('mal:123', 150, 1200, older.episode);
    expect(useContinueWatchingStore.getState().items).toEqual([
      expect.objectContaining({id: 'mal:123', position: 150, episode: older.episode}),
    ]);
  });

  it('matches Kitsu fallback by series, keeping other IDs and providers separate', () => {
    const {upsertItem} = useContinueWatchingStore.getState();
    const link = (malId: number) => JSON.stringify({malId, title: 'JoJo', type: 'series'});
    const episode = {title: '11', link: JSON.stringify({kitsuId: 'kitsu:42:11'})};
    upsertItem({...createItem('catalog://42', 10), episode: {title: '10', link: JSON.stringify({kitsuId: 'kitsu:42:10'})}});
    upsertItem({...createItem(link(123), 20), episode});
    upsertItem({...createItem(link(124), 30), episode});
    upsertItem({...createItem(link(125), 40), infoUrl: link(123), providerValue: 'another'});
    expect(useContinueWatchingStore.getState().items.map(item => item.id))
      .toEqual([link(125), link(124), link(123)]);
  });

  it('keeps opaque links separate for providers without an identity rule', () => {
    const {upsertItem} = useContinueWatchingStore.getState();
    for (const id of ['mal:123', JSON.stringify({malId: '123'})]) {
      upsertItem({...createItem(id, 10), providerValue: 'other'});
    }
    expect(useContinueWatchingStore.getState().items).toHaveLength(2);
  });

  it('keeps a new show when the list is already full', () => {
    useContinueWatchingStore.setState({
      items: Array.from({length: 30}, (_, index) =>
        createItem(`old-${index}`, 1000 - index),
      ),
    });

    const {upsertItem, updateProgress} = useContinueWatchingStore.getState();
    upsertItem(createItem('new-show', 0));
    updateProgress('new-show', 60, 1200);

    const items = useContinueWatchingStore.getState().items;
    expect(items).toHaveLength(30);
    expect(items[0]).toMatchObject({id: 'new-show', position: 60});
    expect(items.some(item => item.id === 'old-29')).toBe(false);
  });

  it('replaces an existing entry for the same show', () => {
    const {upsertItem} = useContinueWatchingStore.getState();
    upsertItem(createItem('show', 10));
    upsertItem(createItem('show', 20));

    expect(useContinueWatchingStore.getState().items).toEqual([
      createItem('show', 20),
    ]);
  });

  it('does not write progress onto a different episode', () => {
    const {upsertItem, updateProgress} = useContinueWatchingStore.getState();
    upsertItem({
      ...createItem('show', 10),
      episode: {title: 'Episode 3', link: 'https://example.com/e3'},
      position: 1200,
      duration: 2400,
    });

    updateProgress('show', 900, 2400, {
      title: 'Episode 4',
      link: 'https://example.com/e4',
    });

    expect(useContinueWatchingStore.getState().items[0]).toMatchObject({
      episode: {link: 'https://example.com/e3'},
      position: 1200,
      updatedAt: 10,
    });

    updateProgress('show', 1300, 2400, {
      title: 'Episode 3',
      link: 'https://example.com/e3',
    });

    expect(useContinueWatchingStore.getState().items[0]).toMatchObject({
      position: 1300,
    });
  });

  describe('finishing an episode', () => {
    const episode4 = {title: 'Episode 4', link: 'https://example.com/e4'};
    const episode5 = {title: 'Episode 5', link: 'https://example.com/e5'};
    const watchedEpisode4 = (): ContinueWatchingItem => ({
      ...createItem('show', 10),
      seasonTitle: 'Season 1',
      episode: episode4,
      position: 2300,
      duration: 2400,
    });

    it('moves the show on to the next episode', () => {
      const {upsertItem, finishEpisode} = useContinueWatchingStore.getState();
      upsertItem(watchedEpisode4());
      upsertItem(createItem('other', 20));
      const before = Date.now();

      expect(finishEpisode('show', episode4, episode5)).toBe(true);

      const [first, second] = useContinueWatchingStore.getState().items;
      expect(first).toMatchObject({
        id: 'show',
        episode: episode5,
        episodeTitle: 'Episode 5',
        seasonTitle: 'Season 1',
        position: 0,
        duration: 0,
      });
      expect(first.updatedAt).toBeGreaterThanOrEqual(before);
      expect(second.id).toBe('other');
    });

    it('changes nothing before the episode counts as watched', () => {
      const {upsertItem, finishEpisode} = useContinueWatchingStore.getState();
      upsertItem({...watchedEpisode4(), position: 2000});

      expect(finishEpisode('show', episode4, episode5)).toBe(false);
      expect(useContinueWatchingStore.getState().items).toEqual([
        {...watchedEpisode4(), position: 2000},
      ]);
    });

    it('keeps a watched movie or last episode where it is', () => {
      const {upsertItem, finishEpisode} = useContinueWatchingStore.getState();
      const movie = {...watchedEpisode4(), id: 'movie', type: 'movie'};
      upsertItem(movie);
      upsertItem(watchedEpisode4());

      expect(finishEpisode('movie', episode4, episode5)).toBe(false);
      expect(finishEpisode('show', episode4)).toBe(false);
      expect(finishEpisode('missing', episode4, episode5)).toBe(false);
      expect(useContinueWatchingStore.getState().items).toEqual([
        watchedEpisode4(),
        movie,
      ]);
    });

    it('moves on only once', () => {
      const {upsertItem, updateProgress, finishEpisode} =
        useContinueWatchingStore.getState();
      upsertItem(watchedEpisode4());
      finishEpisode('show', episode4, episode5);
      const items = useContinueWatchingStore.getState().items;

      expect(finishEpisode('show', episode4, episode5)).toBe(false);
      expect(useContinueWatchingStore.getState().items).toBe(items);

      // The credits of the watched episode keep reporting progress.
      updateProgress('show', 2390, 2400, episode4);
      expect(useContinueWatchingStore.getState().items).toEqual(items);
    });
  });

  describe('manually marking episodes watched', () => {
    const season = [1, 2, 3, 4, 5].map(n => ({
      title: `Episode ${n}`,
      link: `https://example.com/e${n}`,
    }));

    it('advances an existing show to the next unwatched episode and promotes it', () => {
      const {upsertItem, markEpisodesWatched} =
        useContinueWatchingStore.getState();
      upsertItem({
        ...createItem('show', 10),
        seasonTitle: 'Season 1',
        episode: season[1],
        position: 500,
        duration: 1200,
      });
      upsertItem(createItem('other', 20));

      expect(
        markEpisodesWatched({
          id: 'show',
          title: 'Show',
          providerValue: 'vega',
          infoUrl: 'show',
          type: 'series',
          seasonTitle: 'Season 1',
          seasonEpisodes: season,
          markedEpisodes: [season[1]],
          watched: true,
          readProgress: () => null,
        }),
      ).toBe(true);

      const [first, second] = useContinueWatchingStore.getState().items;
      expect(first).toMatchObject({
        id: 'show',
        episode: season[2],
        episodeTitle: 'Episode 3',
        position: 0,
        duration: 0,
      });
      expect(second.id).toBe('other');
    });

    it('adds a new series with a next episode and keeps the 30-item cap', () => {
      useContinueWatchingStore.setState({
        items: Array.from({length: 30}, (_, index) =>
          createItem(`old-${index}`, 1000 - index),
        ),
      });

      const changed = useContinueWatchingStore
        .getState()
        .markEpisodesWatched({
          id: 'new-show',
          title: 'New Show',
          providerValue: 'vega',
          infoUrl: 'new-show',
          type: 'series',
          seasonTitle: 'Season 1',
          seasonEpisodes: season,
          markedEpisodes: [season[0]],
          watched: true,
          readProgress: () => null,
        });

      expect(changed).toBe(true);
      const items = useContinueWatchingStore.getState().items;
      expect(items).toHaveLength(30);
      expect(items[0]).toMatchObject({
        id: 'new-show',
        episode: season[1],
        episodeTitle: 'Episode 2',
      });
      expect(items.some(item => item.id === 'old-29')).toBe(false);
    });

    it('returns false and preserves store reference when nothing changes', () => {
      useContinueWatchingStore.setState({
        items: [
          {
            ...createItem('show', 10),
            episode: season[3],
            position: 600,
            duration: 1200,
          },
        ],
      });
      const before = useContinueWatchingStore.getState().items;

      expect(
        useContinueWatchingStore.getState().markEpisodesWatched({
          id: 'show',
          title: 'Show',
          providerValue: 'vega',
          infoUrl: 'show',
          type: 'series',
          seasonTitle: 'Season 1',
          seasonEpisodes: season,
          markedEpisodes: [season[0]],
          watched: true,
          readProgress: () => null,
        }),
      ).toBe(false);
      expect(useContinueWatchingStore.getState().items).toBe(before);
    });
  });
});

describe('live channel recency', () => {
  beforeEach(() => useContinueWatchingStore.setState({items: []}));
  it('moves a live channel ahead of previously watched titles without resume progress', () => {
    const channel = createItem('live', 0);
    useContinueWatchingStore.setState({items: [createItem('movie', 100), channel]});
    useContinueWatchingStore.getState().recordLivePlayback('live', channel.episode);
    const first = useContinueWatchingStore.getState().items[0];
    expect(first).toMatchObject({id: 'live', position: 0, duration: 0});
    expect(first.updatedAt).toBeGreaterThan(100);
  });
  it('clears obsolete DVR progress and throttles repeated activity writes', () => {
    const channel = {...createItem('live', 0), position: 90, duration: 100};
    useContinueWatchingStore.setState({items: [channel]});
    const store = useContinueWatchingStore.getState();
    store.recordLivePlayback('live', channel.episode);
    const recorded = useContinueWatchingStore.getState().items;
    expect(recorded[0]).toMatchObject({position: 0, duration: 0});
    store.recordLivePlayback('live', channel.episode);
    expect(useContinueWatchingStore.getState().items).toBe(recorded);
  });
  it('ignores stale episode callbacks and removed channels', () => {
    const channel = createItem('live', 0);
    useContinueWatchingStore.setState({items: [channel]});
    const before = useContinueWatchingStore.getState().items;
    useContinueWatchingStore.getState().recordLivePlayback('live', {title: 'other', link: 'other'});
    useContinueWatchingStore.getState().recordLivePlayback('removed', channel.episode);
    expect(useContinueWatchingStore.getState().items).toBe(before);
  });
});

it('immediately promotes a recently revisited channel even within the write throttle', () => {
  const now = Date.now();
  const channel = createItem('live', now - 500);
  useContinueWatchingStore.setState({items: [createItem('movie', now - 100), channel]});
  useContinueWatchingStore.getState().recordLivePlayback('live', channel.episode);
  expect(useContinueWatchingStore.getState().items[0].id).toBe('live');
});
