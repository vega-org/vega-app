const mockDrainNativeCarProgress = jest.fn();
const mockSyncNativeCarCatalog = jest.fn(
  (_snapshot: {items: unknown[]}) => Promise.resolve(0),
);
const mockGetProgress = jest.fn(() => null);
const mockSetProgress = jest.fn();
let mockHideAdult = true;
const mockPrefListeners = new Set<
  (state: {hideAdultFromContinueWatching: boolean}) => void
>();
const mockUpdateContinueProgress = jest.fn(
  (_id: string, position: number, duration: number) => {
    mockCwState.items = mockCwState.items.map(item =>
      item.id === _id
        ? {
            ...item,
            position,
            duration,
            updatedAt: item.updatedAt + 1000,
          }
        : item,
    );
  },
);
const mockSaveLocalPlayback = jest.fn();

jest.mock('../src/lib/car/carBridge', () => ({
  supportsCarPlayback: true,
  drainNativeCarProgress: () => mockDrainNativeCarProgress(),
  setNativeCarAudioContinueWhileDriving: jest.fn(() => Promise.resolve()),
  syncNativeCarCatalog: (snapshot: {items: unknown[]}) =>
    mockSyncNativeCarCatalog(snapshot),
}));

jest.mock('../src/lib/tv', () => ({isTV: false}));

jest.mock('../src/lib/providers/adultProvider', () => ({
  isAdultProvider: (providerValue?: string | null) =>
    providerValue === 'adult-provider',
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    hideAdultFromContinueWatching: () => mockHideAdult,
    isCarAudioContinueWhileDrivingEnabled: () => true,
    getWatchedPercent: () => 85,
  },
  watchProgressStorage: {
    getProgress: (key: string) => mockGetProgress(key),
    setProgress: (key: string, pos: number, dur: number) =>
      mockSetProgress(key, pos, dur),
  },
}));

const mockCwState = {
  items: [
    {
      id: 'cw-1',
      title: 'Sample Show',
      episodeTitle: 'Episode 1',
      seasonTitle: 'Season 1',
      episode: {
        title: 'Episode 1',
        link: 'https://provider.example/watch/1',
        sourceLink: 'ep-1-src',
      },
      type: 'series',
      providerValue: 'safe-provider',
      infoUrl: 'show-1',
      position: 100,
      duration: 1800,
      updatedAt: 500,
    },
  ],
  updateProgress: mockUpdateContinueProgress,
  upsertItem: jest.fn(),
  finishEpisode: jest.fn(() => false),
};

jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {
    persist: {hasHydrated: () => true, onFinishHydration: () => () => {}},
    getState: () => mockCwState,
    subscribe: () => () => {},
  },
}));

jest.mock('../src/lib/zustand/downloadsStore', () => ({
  __esModule: true,
  default: {
    persist: {hasHydrated: () => true, onFinishHydration: () => () => {}},
    getState: () => ({downloads: {}}),
    subscribe: () => () => {},
  },
}));

jest.mock('../src/lib/zustand/localContentStore', () => ({
  __esModule: true,
  default: {
    persist: {hasHydrated: () => true, onFinishHydration: () => () => {}},
    getState: () => ({titles: [], savePlayback: mockSaveLocalPlayback}),
    subscribe: () => () => {},
  },
}));

jest.mock('../src/lib/zustand/navigationPreferencesStore', () => ({
  __esModule: true,
  default: {
    getState: () => ({hideAdultFromContinueWatching: mockHideAdult}),
    subscribe: (
      listener: (state: {hideAdultFromContinueWatching: boolean}) => void,
    ) => {
      mockPrefListeners.add(listener);
      return () => mockPrefListeners.delete(listener);
    },
  },
}));

import {
  drainCarProgressUpdates,
  startCarCatalogSync,
  subscribeCarProgressApplied,
} from '../src/lib/car/carSync';

describe('carSync drainCarProgressUpdates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('re-reads progress flushed while an earlier drain is still in flight', async () => {
    let resolveFirst!: (value: string) => void;
    const firstRead = new Promise<string>(resolve => {
      resolveFirst = resolve;
    });

    mockDrainNativeCarProgress
      .mockReturnValueOnce(firstRead)
      .mockResolvedValueOnce(
        JSON.stringify([
          {
            itemId: 'dl:dl-1',
            source: 'download',
            uri: 'content://downloads/ep1.mp4',
            providerValue: 'safe-provider',
            infoUrl: 'show-1',
            episodeIdentity: 'ep-1-src',
            positionMs: 125000,
            durationMs: 1800000,
            updatedAt: 2000,
          },
        ]),
      );

    const appliedPositions: number[] = [];
    const unsubscribe = subscribeCarProgressApplied(updates => {
      appliedPositions.push(...updates.map(u => u.positionMs));
    });

    // Foreground starts D1 before the car finishes flushing its final position.
    const d1 = drainCarProgressUpdates();
    // Resume triggers D2 after flush while D1 is still in flight.
    const d2 = drainCarProgressUpdates();

    resolveFirst(
      JSON.stringify([
        {
          itemId: 'dl:dl-1',
          source: 'download',
          uri: 'content://downloads/ep1.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-1-src',
          positionMs: 120000,
          durationMs: 1800000,
          updatedAt: 1000,
        },
      ]),
    );

    const [c1, c2] = await Promise.all([d1, d2]);
    unsubscribe();

    expect(mockDrainNativeCarProgress).toHaveBeenCalledTimes(2);
    expect(c1).toBe(2);
    expect(c2).toBe(2);
    expect(appliedPositions).toEqual([120000, 125000]);
  });

  test('resyncs the car catalog when hideAdultFromContinueWatching changes', async () => {
    jest.useFakeTimers();
    try {
      mockHideAdult = false;
      mockDrainNativeCarProgress.mockResolvedValueOnce('[]');
      mockCwState.items = [
        {
          id: 'cw-adult',
          title: 'Adult Show',
          episodeTitle: 'Episode 1',
          seasonTitle: 'Season 1',
          episode: {
            title: 'Episode 1',
            link: 'https://cdn.example/video.mp4',
            sourceLink: 'ep-adult-1',
          },
          type: 'series',
          providerValue: 'adult-provider',
          infoUrl: 'adult-1',
          position: 100,
          duration: 1800,
          updatedAt: 500,
        },
      ];

      const stop = startCarCatalogSync();
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }
      expect(mockSyncNativeCarCatalog).toHaveBeenCalledTimes(1);
      expect(mockSyncNativeCarCatalog.mock.calls[0][0].items).toHaveLength(1);

      mockHideAdult = true;
      mockPrefListeners.forEach(listener =>
        listener({hideAdultFromContinueWatching: true}),
      );
      jest.advanceTimersByTime(250);
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
      }

      expect(mockSyncNativeCarCatalog).toHaveBeenCalledTimes(2);
      expect(mockSyncNativeCarCatalog.mock.calls[1][0].items).toHaveLength(0);
      stop();
    } finally {
      jest.useRealTimers();
    }
  });
});
