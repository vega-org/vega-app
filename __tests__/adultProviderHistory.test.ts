import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockInstalledProviders = [
  {value: 'normal-ext', display_name: 'Normal', adult: false},
  {value: 'adult-ext', display_name: 'Adult 18+', adult: true},
];

jest.mock('../src/lib/storage/StorageService', () => ({
  createZustandStorage: () => ({
    getItem: jest.fn(() => null),
    setItem: jest.fn(),
    removeItem: jest.fn(),
  }),
  mainStorage: {
    getArray: jest.fn(() => mockInstalledProviders),
    getBool: jest.fn(() => false),
    getString: jest.fn(() => undefined),
    getNumber: jest.fn(() => undefined),
    getObject: jest.fn(() => undefined),
    setString: jest.fn(),
    setBool: jest.fn(),
    setNumber: jest.fn(),
    setArray: jest.fn(),
    setObject: jest.fn(),
  },
}));

jest.mock('../src/lib/storage/extensionStorage', () => ({
  extensionStorage: {
    getInstalledProviders: () => mockInstalledProviders,
  },
}));

const mockSetProgress = jest.fn();
let mockHideAdultFromContinueWatching = true;
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    hideAdultFromContinueWatching: () => mockHideAdultFromContinueWatching,
  },
  watchProgressStorage: {
    setProgress: (...args: unknown[]) => mockSetProgress(...args),
  },
}));

const mockSetSyncedEpisodeProgress = jest.fn();
jest.mock('../src/lib/sync/syncService', () => ({
  setSyncedEpisodeProgress: (...args: unknown[]) =>
    mockSetSyncedEpisodeProgress(...args),
}));

import {isAdultProvider} from '../src/lib/providers/adultProvider';
import useContinueWatchingStore from '../src/lib/zustand/continueWatchingStore';
import {markEpisodesWatched} from '../src/lib/utils/episodeProgress';

describe('18+ provider Continue Watching & History exclusion', () => {
  beforeEach(() => {
    mockHideAdultFromContinueWatching = true;
    useContinueWatchingStore.setState({items: []});
    mockSetProgress.mockClear();
    mockSetSyncedEpisodeProgress.mockClear();
  });

  it('identifies 18+ providers correctly', () => {
    expect(isAdultProvider('adult-ext')).toBe(true);
    expect(isAdultProvider('normal-ext')).toBe(false);
    expect(isAdultProvider(undefined)).toBe(false);
  });

  it('does not add 18+ provider items to Continue Watching', () => {
    useContinueWatchingStore.getState().upsertItem({
      id: 'https://adult.example/video-1',
      title: 'Adult Title',
      episode: {title: 'Ep 1', link: 'https://adult.example/ep-1'},
      type: 'movie',
      providerValue: 'adult-ext',
      infoUrl: 'https://adult.example/video-1',
      position: 120,
      duration: 600,
      updatedAt: 1000,
    });

    expect(useContinueWatchingStore.getState().items).toHaveLength(0);

    useContinueWatchingStore.getState().upsertItem({
      id: 'https://normal.example/show-1',
      title: 'Normal Title',
      episode: {title: 'Ep 1', link: 'https://normal.example/ep-1'},
      type: 'movie',
      providerValue: 'normal-ext',
      infoUrl: 'https://normal.example/show-1',
      position: 120,
      duration: 600,
      updatedAt: 1000,
    });

    expect(useContinueWatchingStore.getState().items).toHaveLength(1);
    expect(useContinueWatchingStore.getState().items[0].providerValue).toBe(
      'normal-ext',
    );
  });

  it('skips watch progress and synced history for 18+ provider episodes', () => {
    markEpisodesWatched(
      [{title: 'Ep 1', link: 'https://adult.example/ep-1'}],
      true,
      {
        sync: {
          infoUrl: 'https://adult.example/video-1',
          title: 'Adult Title',
          provider: 'adult-ext',
          type: 'series',
          seasonTitle: 'Season 1',
        },
      },
    );

    expect(mockSetProgress).not.toHaveBeenCalled();
    expect(mockSetSyncedEpisodeProgress).not.toHaveBeenCalled();
    expect(useContinueWatchingStore.getState().items).toHaveLength(0);
  });

  it('allows NSFW items in Continue Watching and history when the toggle is off', () => {
    mockHideAdultFromContinueWatching = false;

    useContinueWatchingStore.getState().upsertItem({
      id: 'https://adult.example/video-1',
      title: 'Adult Title',
      episode: {title: 'Ep 1', link: 'https://adult.example/ep-1'},
      type: 'movie',
      providerValue: 'adult-ext',
      infoUrl: 'https://adult.example/video-1',
      position: 120,
      duration: 600,
      updatedAt: 1000,
    });

    expect(useContinueWatchingStore.getState().items).toHaveLength(1);
    expect(useContinueWatchingStore.getState().items[0].providerValue).toBe(
      'adult-ext',
    );

    markEpisodesWatched(
      [{title: 'Ep 1', link: 'https://adult.example/ep-1'}],
      true,
      {
        sync: {
          infoUrl: 'https://adult.example/video-1',
          title: 'Adult Title',
          provider: 'adult-ext',
          type: 'series',
          seasonTitle: 'Season 1',
        },
      },
    );

    expect(mockSetProgress).toHaveBeenCalledTimes(1);
    expect(mockSetSyncedEpisodeProgress).toHaveBeenCalledTimes(1);
  });
});
