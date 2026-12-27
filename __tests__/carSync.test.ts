const mockDrainNativeCarProgress = jest.fn();
const mockGetProgress = jest.fn(() => null);
const mockSetProgress = jest.fn();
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
  syncNativeCarCatalog: jest.fn(() => Promise.resolve(0)),
}));

jest.mock('../src/lib/tv', () => ({isTV: false}));

jest.mock('../src/lib/providers/adultProvider', () => ({
  isAdultProvider: () => false,
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    hideAdultFromContinueWatching: () => true,
    isCarAudioContinueWhileDrivingEnabled: () => true,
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

import {
  drainCarProgressUpdates,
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
});
