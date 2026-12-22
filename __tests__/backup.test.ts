import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockValues = new Map<string, unknown>();
const mockContentState = {
  provider: {value: ''} as any,
  setProvider: jest.fn((provider: any) => {
    mockContentState.provider = provider;
  }),
  setInstalledProviders: jest.fn(),
};
const mockSetThemeState = jest.fn();
const mockSetLibraryState = jest.fn();
jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true, default: {setState: (state: unknown) => mockSetLibraryState(state)},
}));

jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {
    hasKey: (key: string) => mockValues.has(key),
    getBool: (key: string, defaultValue = false) =>
      mockValues.has(key) ? mockValues.get(key) : defaultValue,
    setBool: (key: string, value: boolean) => mockValues.set(key, value),
    getString: (key: string) => mockValues.get(key),
    setString: (key: string, value: string) => mockValues.set(key, value),
    getNumber: (key: string) => mockValues.get(key),
    setNumber: (key: string, value: number) => mockValues.set(key, value),
    getObject: (key: string) => mockValues.get(key),
    setObject: (key: string, value: unknown) => mockValues.set(key, value),
    getArray: (key: string) => mockValues.get(key),
    setArray: (key: string, value: unknown[]) => mockValues.set(key, value),
    delete: (key: string) => mockValues.delete(key),
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('../src/lib/zustand/contentStore', () => ({
  __esModule: true,
  default: {getState: () => mockContentState},
}));

jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: {setState: (state: unknown) => mockSetThemeState(state)},
}));

const mockProgress = new Map<string, {position: number; duration: number}>();
jest.mock('../src/lib/storage/WatchProgressStorage', () => ({
  watchProgressStorage: {
    getProgress: (key: string) => mockProgress.get(key) ?? null,
    getAllProgress: () => Object.fromEntries(mockProgress),
    setAllProgress: (entries: Record<string, {position: number; duration: number}>) =>
      Object.entries(entries).forEach(([key, value]) => mockProgress.set(key, value)),
  },
}));

const mockHistoryState = {items: [] as any[]};
jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {
    getState: () => mockHistoryState,
    setState: (state: {items: any[]}) => {
      mockHistoryState.items = state.items;
    },
  },
}));

const mockReloadFollowedShows = jest.fn();
const mockSyncEpisodeCheckSchedule = jest.fn(async () => {});
jest.mock('../src/lib/zustand/followedShowsStore', () => ({
  __esModule: true,
  default: {
    getState: () => ({reloadFromStorage: mockReloadFollowedShows}),
  },
  syncEpisodeCheckSchedule: () => mockSyncEpisodeCheckSchedule(),
}));

jest.mock('expo-document-picker', () => ({getDocumentAsync: jest.fn()}));
jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {},
  readAsStringAsync: jest.fn(),
  writeAsStringAsync: jest.fn(),
}));

import {
  BACKUP_VERSION,
  createBackup,
  parseBackup,
  restoreBackup,
} from '../src/lib/backup';

const provider = {
  value: 'vega',
  display_name: 'Vega',
  type: 'global',
  installed: true,
  disabled: false,
  version: '1.0.0',
  icon: '',
  source: {author: 'vega', url: 'https://example.com'},
};

describe('backup', () => {
  it('rejects durable rows outside the selected sections', () => {
    const settings = {app: 'vega', version: 2, settings: {}, durableLibrary: {devices: []}};
    expect(() => parseBackup(JSON.stringify(settings))).toThrow(/durable library/);
    const history = {...settings, history: [], durableLibrary: {history: []}};
    expect(parseBackup(JSON.stringify(history)).durableLibrary).toEqual({history: []});
    expect(() => parseBackup(JSON.stringify({...history, durableLibrary: {progress: []}}))).toThrow();
  });
  beforeEach(() => {
    mockValues.clear();
    mockProgress.clear();
    mockHistoryState.items = [];
    mockContentState.provider = {value: ''};
    jest.clearAllMocks();
  });

  it.each([1, 2, 3, 4, 5, 6, 7])('exports only selected sections for selection %i', mask => {
    const selection = {settings: Boolean(mask & 1), library: Boolean(mask & 2), providers: Boolean(mask & 4)};
    mockValues.set('hapticFeedback', false);
    const backup = parseBackup(JSON.stringify(createBackup(selection)));
    expect(Object.prototype.hasOwnProperty.call(backup, 'settings')).toBe(selection.settings);
    expect(Object.prototype.hasOwnProperty.call(backup, 'library')).toBe(selection.library);
    expect(Object.prototype.hasOwnProperty.call(backup, 'providers')).toBe(selection.providers);

    mockValues.clear();
    mockValues.set('hapticFeedback', true);
    mockValues.set('installedProviders', [provider]);
    mockValues.set('providerSources', [{author: 'mine', url: 'https://example.com/mine'}]);
    mockValues.set('watchlist', ['existing library']);
    mockSetThemeState.mockClear();
    mockSetLibraryState.mockClear();
    mockContentState.setInstalledProviders.mockClear();
    restoreBackup(backup);
    expect(mockValues.get('hapticFeedback')).toBe(!selection.settings);
    expect(mockSetThemeState).toHaveBeenCalledTimes(selection.settings ? 1 : 0);
    expect(mockSetLibraryState).toHaveBeenCalledTimes(selection.library ? 1 : 0);
    expect(mockContentState.setInstalledProviders).toHaveBeenCalledTimes(selection.providers ? 1 : 0);
    if (!selection.providers) {
      expect(mockValues.get('installedProviders')).toEqual([provider]);
      expect(mockValues.get('providerSources')).toEqual([{author: 'mine', url: 'https://example.com/mine'}]);
    }
    if (!selection.library) expect(mockValues.get('watchlist')).toEqual(['existing library']);
  });

  it('rejects an empty selection and malformed optional sections', () => {
    expect(() => createBackup({settings: false, library: false, providers: false})).toThrow('Select at least one');
    const header = {app: 'vega', version: BACKUP_VERSION, createdAt: ''};
    for (const sections of [{}, {settings: null}, {providers: {}}, {settings: {}, providers: null}]) {
      expect(() => parseBackup(JSON.stringify({...header, ...sections}))).toThrow('incomplete');
    }
  });

  it('still accepts version 1 full backups', () => {
    const backup = createBackup();
    backup.version = 1;
    expect(parseBackup(JSON.stringify(backup)).version).toBe(1);
  });

  it('includes only saved settings and skips device specific ones', () => {
    mockValues.set('hapticFeedback', false);
    mockValues.set('useExternalPlayer', true);
    mockValues.set('subtitleFontSize', 20);
    mockValues.set('seekInterval', 30);
    mockValues.set('playbackSpeed', 1.5);
    mockValues.set('excludedQualities', ['480p']);
    mockValues.set('autoPlayNextEpisode', true);
    mockValues.set('forwardBufferMB', 128);
    mockValues.set('backBufferMB', 32);
    mockValues.set('downloadConnections', 8);
    mockValues.set('parallelStreaming', true);
    mockValues.set('subtitleTextOpacity', 0.8);
    mockValues.set('alwaysCastMode', true);
    mockValues.set('askLocalFileFirst', true);
    mockValues.set('downloadLocation', 'content://tree/primary');
    mockValues.set('launcherIcon', 'dark');

    const backup = createBackup();

    expect(backup.app).toBe('vega');
    expect(backup.version).toBe(BACKUP_VERSION);
    expect(backup.settings).toEqual({
      hapticFeedback: false,
      useExternalPlayer: true,
      subtitleFontSize: 20,
      seekInterval: 30,
      playbackSpeed: 1.5,
      excludedQualities: ['480p'],
      autoPlayNextEpisode: true,
      downloadConnections: 8,
      parallelStreaming: true,
      subtitleTextOpacity: 0.8,
      alwaysCastMode: true,
      askLocalFileFirst: true,
    });
  });

  it('round trips player appearance, arrangement, ambient and download preferences', () => {
    const saved = {
      playerControlStyle: JSON.stringify({backgroundOpacity: 0.3,
        titleBackground: true, scale: 1.2, seekbarScale: 1.5}),
      playerControlLayout: JSON.stringify({top: ['settings'], bottom: ['audio', 'subtitle']}),
      hiddenPlayerControls: ['speed', 'pip'],
      ambientVideo: true,
      ambientIntensity: 0.45,
      ambientSpread: 1.25,
      ambientResponseMs: 120,
      enableVolumeBoost: false,
      autoDownloadServerFallback: false,
    };
    Object.entries(saved).forEach(([key, value]) => mockValues.set(key, value));
    const backup = parseBackup(JSON.stringify(createBackup()));
    expect(backup.settings).toEqual(saved);
    mockValues.clear();
    restoreBackup(backup);
    Object.entries(saved).forEach(([key, value]) => expect(mockValues.get(key)).toEqual(value));
  });

  it('restores settings, providers and the selected provider', () => {
    mockValues.set('hapticFeedback', false);
    mockValues.set('installedProviders', [provider]);
    mockValues.set('providerSources', [
      {author: 'vega', url: 'https://example.com'},
    ]);
    mockValues.set('providerModules', [
      {value: 'vega', version: '1.0.0', modules: {posts: 'code'}, cachedAt: 1},
    ]);
    mockValues.set('disabledProviders', ['other']);
    mockContentState.provider = provider;

    const backup = parseBackup(JSON.stringify(createBackup()));
    mockValues.clear();
    mockContentState.provider = {value: ''};

    restoreBackup(backup);

    expect(mockValues.get('hapticFeedback')).toBe(false);
    expect(mockValues.get('installedProviders')).toEqual([provider]);
    expect(mockValues.get('providerSources')).toHaveLength(1);
    expect(mockValues.get('providerModules')).toHaveLength(1);
    expect(mockValues.get('disabledProviders')).toEqual(['other']);
    expect(mockContentState.setInstalledProviders).toHaveBeenCalledWith([
      provider,
    ]);
    expect(mockContentState.provider).toEqual(provider);
    expect(mockSetThemeState.mock.invocationCallOrder[0]).toBeLessThan(
      mockContentState.setProvider.mock.invocationCallOrder[0],
    );
  });

  it('ignores settings with the wrong type and unknown keys', () => {
    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      settings: {
        hapticFeedback: 'yes',
        subtitleFontSize: 18,
        playbackSpeed: 1.25,
        downloadLocation: 'content://tree/primary',
        somethingElse: true,
      },
      providers: {installed: [], sources: [], modules: []},
    });

    expect(mockValues.has('hapticFeedback')).toBe(false);
    expect(mockValues.get('subtitleFontSize')).toBe(18);
    expect(mockValues.get('playbackSpeed')).toBe(1.25);
    expect(mockValues.has('downloadLocation')).toBe(false);
    expect(mockValues.has('somethingElse')).toBe(false);
  });

  it('skips providers missing fields the UI needs', () => {
    const withoutType = {...provider, type: undefined};

    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      settings: {},
      providers: {
        installed: [provider, withoutType as any],
        sources: [],
        modules: [],
      },
    });

    expect(mockValues.get('installedProviders')).toEqual([provider]);
  });

  it('round trips titles, categories and assignments and updates the live library', () => {
    const library = {
      items: [{title: 'Saved show', poster: 'poster', link: 'episode', provider: 'vega', collections: ['custom']}],
      collections: [{id: 'custom', name: 'Favorites', icon: 'star', color: '#123456', createdAt: 1, updatedAt: 2}],
    };
    mockValues.set('watchlist', library.items);
    mockValues.set('library-collections', library.collections);
    mockValues.set('library-default-collection-added', true);
    const backup = parseBackup(JSON.stringify(createBackup()));
    expect(backup.library).toEqual(library);
    mockValues.clear();
    restoreBackup(backup);
    expect(mockValues.get('watchlist')).toEqual(library.items);
    expect(mockValues.get('library-collections')).toEqual(library.collections);
    expect(mockValues.get('library-default-collection-added')).toBe(true);
    expect(mockSetLibraryState).toHaveBeenCalledWith({watchList: library.items, collections: library.collections});
  });

  it('leaves the library alone when restoring an older backup', () => {
    const backup = createBackup();
    delete backup.library;
    mockValues.set('watchlist', ['existing']);
    restoreBackup(backup);
    expect(mockValues.get('watchlist')).toEqual(['existing']);
    expect(mockSetLibraryState).not.toHaveBeenCalled();
  });

  it('restores an empty library without recreating the default category', () => {
    const backup = createBackup();
    backup.library = {items: [], collections: []};
    restoreBackup(backup);
    expect(mockValues.get('library-collections')).toEqual([]);
    expect(mockValues.get('library-default-collection-added')).toBe(true);
  });

  it('rejects malformed library before changing settings', () => {
    const backup = createBackup();
    backup.library = {items: [null], collections: []} as any;
    backup.settings.hapticFeedback = true;
    expect(() => parseBackup(JSON.stringify(backup))).toThrow('invalid library');
    expect(() => restoreBackup(backup)).toThrow('invalid library');
    expect(mockValues.has('hapticFeedback')).toBe(false);
  });

  it('rejects files that are not a Vega backup', () => {
    expect(() => parseBackup('not json')).toThrow('not a Vega backup');
    expect(() => parseBackup('{"app":"other","version":1}')).toThrow(
      'not a Vega backup',
    );
    expect(() =>
      parseBackup(JSON.stringify({app: 'vega', version: BACKUP_VERSION + 1})),
    ).toThrow('newer version');
    expect(() =>
      parseBackup(JSON.stringify({app: 'vega', version: BACKUP_VERSION})),
    ).toThrow('incomplete');
  });

  const historyItem = (id: string, updatedAt: number) => ({
    id,
    title: `Show ${id}`,
    episode: {title: 'Episode 1', link: `https://example.com/${id}/1`},
    type: 'series',
    providerValue: 'demo',
    infoUrl: `https://example.com/${id}`,
    position: 120,
    duration: 1200,
    updatedAt,
  });
  const only = (section: 'history' | 'progress') => ({
    settings: false,
    library: false,
    providers: false,
    history: section === 'history',
    progress: section === 'progress',
  });

  it('exports watch history and progress only when selected', () => {
    mockHistoryState.items = [historyItem('a', 10)];
    mockProgress.set('https://example.com/a/1', {position: 120, duration: 1200});
    const full = parseBackup(JSON.stringify(createBackup()));
    expect(full.history).toEqual([historyItem('a', 10)]);
    expect(full.progress).toEqual({
      'https://example.com/a/1': {position: 120, duration: 1200},
    });
    const historyOnly = createBackup(only('history'));
    expect(historyOnly.history).toHaveLength(1);
    expect(Object.prototype.hasOwnProperty.call(historyOnly, 'progress')).toBe(false);
    const progressOnly = createBackup(only('progress'));
    expect(Object.prototype.hasOwnProperty.call(progressOnly, 'history')).toBe(false);
  });

  it('merges history by id and keeps the newer entry', () => {
    mockHistoryState.items = [historyItem('a', 50), historyItem('b', 5)];
    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      history: [historyItem('a', 10), historyItem('b', 90), historyItem('c', 30)],
    });
    expect(mockHistoryState.items.map(item => [item.id, item.updatedAt])).toEqual([
      ['b', 90],
      ['a', 50],
      ['c', 30],
    ]);
  });

  it('only overwrites progress that is missing or less watched', () => {
    mockProgress.set('kept', {position: 900, duration: 1000});
    mockProgress.set('raised', {position: 100, duration: 1000});
    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      progress: {
        kept: {position: 100, duration: 1000},
        raised: {position: 1, duration: 1},
        added: {position: 50, duration: 100},
      },
    });
    expect(mockProgress.get('kept')).toEqual({position: 900, duration: 1000});
    expect(mockProgress.get('raised')).toEqual({position: 1, duration: 1});
    expect(mockProgress.get('added')).toEqual({position: 50, duration: 100});
  });

  it('rejects invalid history or progress without restoring anything', () => {
    const header = {app: 'vega', version: BACKUP_VERSION, createdAt: ''};
    expect(() =>
      parseBackup(JSON.stringify({...header, history: [{id: 'a'}]})),
    ).toThrow('invalid watch history');
    expect(() =>
      parseBackup(JSON.stringify({...header, progress: {a: {position: 'x', duration: 1}}})),
    ).toThrow('invalid watch progress');
    expect(() =>
      restoreBackup({
        ...header,
        history: [historyItem('a', 1)],
        progress: {a: {position: NaN, duration: 1}},
      } as any),
    ).toThrow('invalid watch progress');
    expect(mockHistoryState.items).toEqual([]);
    expect(mockProgress.size).toBe(0);
  });

  it('keeps version 2 and ignores unknown sections so apps stay compatible', () => {
    expect(BACKUP_VERSION).toBe(2);
    const parsed = parseBackup(
      JSON.stringify({
        app: 'vega',
        version: 2,
        createdAt: '',
        settings: {hapticFeedback: true},
        futureSection: {anything: 1},
      }),
    );
    expect(() => restoreBackup(parsed)).not.toThrow();
    expect(mockValues.get('hapticFeedback')).toBe(true);
  });

  it('still imports version 2 backups without history or progress', () => {
    mockValues.set('hapticFeedback', true);
    const v2 = {...createBackup(only('history')), version: 2, history: undefined};
    delete (v2 as any).history;
    const parsed = parseBackup(JSON.stringify({...v2, settings: {hapticFeedback: true}}));
    expect(parsed.version).toBe(2);
    expect(() => restoreBackup(parsed)).not.toThrow();
    expect(mockHistoryState.items).toEqual([]);
  });

  it('round-trips torrent and WARP routing settings in backup', () => {
    mockValues.set('torrentEnabled', true);
    mockValues.set('torrentSeedingEnabled', false);
    mockValues.set('torrentRouteViaWarp', false);
    mockValues.set('torrentWarpKillSwitch', true);

    const raw = JSON.stringify(
      createBackup({
        settings: true,
        library: false,
        providers: false,
        history: false,
        progress: false,
      }),
    );
    mockValues.clear();

    restoreBackup(parseBackup(raw));
    expect(mockValues.get('torrentEnabled')).toBe(true);
    expect(mockValues.get('torrentSeedingEnabled')).toBe(false);
    expect(mockValues.get('torrentRouteViaWarp')).toBe(false);
    expect(mockValues.get('torrentWarpKillSwitch')).toBe(true);
  });

  const followedShow = (id: string, updatedAt: number, extra: Record<string, unknown> = {}) => ({
    id,
    link: `https://example.com/${id}`,
    provider: 'demo',
    providerName: 'Demo',
    title: `Followed ${id}`,
    poster: 'https://example.com/poster.jpg',
    seasonTitle: 'Season 1',
    seasonIndex: 0,
    episodesLink: `https://example.com/${id}/eps`,
    knownEpisodeKeys: ['ep1'],
    knownEpisodeTitles: ['Episode 1'],
    knownEpisodeCount: 1,
    createdAt: 100,
    updatedAt,
    lastCheckedAt: updatedAt,
    ...extra,
  });

  const onlySection = (section: 'followedShows' | 'settings') => ({
    settings: section === 'settings',
    library: false,
    providers: false,
    history: false,
    progress: false,
    followedShows: section === 'followedShows',
  });

  it('exports followed shows only when selected and omits transient errors and nextAt', () => {
    mockValues.set('followed-shows', [
      followedShow('demo::a', 500, {lastError: 'Temporary timeout'}),
    ]);
    mockValues.set('followed-shows-update-interval', 'custom');
    mockValues.set('followed-shows-custom-schedule', {
      days: [1, 4],
      hour: 20,
      minute: 30,
      nextAt: 999999999999,
    });
    mockValues.set('followed-shows-wifi-only', true);
    mockValues.set('followed-shows-unfollow-on-library-removal', true);
    mockValues.set('followed-shows-unfollow-on-continue-watching-removal', false);

    const full = parseBackup(JSON.stringify(createBackup()));
    expect(full.followedShows).toEqual({
      shows: [followedShow('demo::a', 500)],
      updateInterval: 'custom',
      customSchedule: {days: [1, 4], hour: 20, minute: 30},
      wifiOnly: true,
      unfollowOnLibraryRemoval: true,
      unfollowOnContinueWatchingRemoval: false,
    });
    expect(
      Object.prototype.hasOwnProperty.call(full.followedShows!.shows[0], 'lastError'),
    ).toBe(false);

    const settingsOnly = createBackup(onlySection('settings'));
    expect(Object.prototype.hasOwnProperty.call(settingsOnly, 'followedShows')).toBe(false);

    const followedOnly = createBackup(onlySection('followedShows'));
    expect(followedOnly.followedShows?.shows).toHaveLength(1);
    expect(Object.prototype.hasOwnProperty.call(followedOnly, 'settings')).toBe(false);
  });

  it('merges followed shows by id keeping newer updatedAt, restores schedule, and syncs store', () => {
    mockValues.set('followed-shows', [
      followedShow('demo::local-newer', 900, {knownEpisodeCount: 5}),
      followedShow('demo::local-older', 100, {knownEpisodeCount: 1}),
      followedShow('demo::local-only', 300),
    ]);

    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      followedShows: {
        shows: [
          followedShow('demo::local-newer', 200, {knownEpisodeCount: 2}),
          followedShow('demo::local-older', 800, {
            knownEpisodeCount: 4,
            lastError: 'stale',
          }),
          followedShow('demo::imported-only', 600),
        ],
        updateInterval: 'custom',
        customSchedule: {days: [2, 2, 5], hour: 9, minute: 15},
        wifiOnly: true,
        unfollowOnLibraryRemoval: true,
        unfollowOnContinueWatchingRemoval: true,
      },
    });

    const savedShows = mockValues.get('followed-shows') as any[];
    expect(savedShows.map(item => [item.id, item.updatedAt])).toEqual([
      ['demo::local-newer', 900],
      ['demo::local-older', 800],
      ['demo::imported-only', 600],
      ['demo::local-only', 300],
    ]);
    expect(savedShows.find(item => item.id === 'demo::local-older').knownEpisodeCount).toBe(4);
    expect(savedShows.find(item => item.id === 'demo::local-older').lastError).toBeUndefined();
    expect(mockValues.get('followed-shows-update-interval')).toBe('custom');
    const restoredSchedule = mockValues.get('followed-shows-custom-schedule') as any;
    expect(restoredSchedule.days).toEqual([2, 5]);
    expect(restoredSchedule.nextAt).toBeGreaterThan(Date.now());
    expect(mockValues.get('followed-shows-wifi-only')).toBe(true);
    expect(mockValues.get('followed-shows-unfollow-on-library-removal')).toBe(true);
    expect(
      mockValues.get('followed-shows-unfollow-on-continue-watching-removal'),
    ).toBe(true);
    expect(mockReloadFollowedShows).toHaveBeenCalledTimes(1);
    expect(mockSyncEpisodeCheckSchedule).toHaveBeenCalledTimes(1);
  });

  it('falls back custom interval without schedule to off and keeps followed shows untouched when section absent', () => {
    mockValues.set('followed-shows', [followedShow('demo::keep', 400)]);
    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      followedShows: {
        shows: [],
        updateInterval: 'custom',
      },
    });
    expect(mockValues.get('followed-shows-update-interval')).toBe('off');
    expect(mockValues.get('followed-shows')).toHaveLength(1);

    mockReloadFollowedShows.mockClear();
    restoreBackup({
      app: 'vega',
      version: BACKUP_VERSION,
      createdAt: '',
      settings: {hapticFeedback: true},
    });
    expect(mockReloadFollowedShows).not.toHaveBeenCalled();
  });

  it('rejects malformed followed shows before mutating any section', () => {
    const header = {app: 'vega', version: BACKUP_VERSION, createdAt: ''};
    const badPayloads = [
      {shows: 'not-an-array'},
      {shows: [{id: '', link: 'x', provider: 'p', title: 'T'}]},
      {shows: [], updateInterval: 'every-5-seconds'},
      {shows: [], customSchedule: {days: [], hour: 12, minute: 0}},
      {shows: [], customSchedule: {days: [1], hour: 25, minute: 0}},
      {shows: [], wifiOnly: 'yes'},
    ];
    for (const followedShows of badPayloads) {
      expect(() =>
        parseBackup(JSON.stringify({...header, followedShows})),
      ).toThrow('invalid followed shows');
      expect(() =>
        restoreBackup({
          ...header,
          settings: {hapticFeedback: true},
          followedShows: followedShows as any,
        }),
      ).toThrow('invalid followed shows');
    }
    expect(mockValues.has('hapticFeedback')).toBe(false);
    expect(mockReloadFollowedShows).not.toHaveBeenCalled();
  });
});

describe('restoreBackup merge mode', () => {
  beforeEach(() => {
    mockValues.clear();
    mockProgress.clear();
    mockHistoryState.items = [];
    mockContentState.provider = {value: ''};
    jest.clearAllMocks();
  });

  it('keeps locally changed settings, merges providerOrder, and avoids mixed theme accent state', () => {
    mockValues.set('hapticFeedback', true);
    mockValues.set('providerOrder', ['localA', 'shared']);
    mockValues.set('primaryColor', '#112233');

    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        settings: {
          hapticFeedback: false,
          subtitleFontSize: 22,
          providerOrder: ['importedFirst', 'shared', 'importedLast'],
          primaryColor: '#ff0000',
          isCustomTheme: true,
          accentSource: 'custom',
          customColor: '#ff0000',
        },
      },
      {mode: 'merge'},
    );

    expect(mockValues.get('hapticFeedback')).toBe(true);
    expect(mockValues.get('subtitleFontSize')).toBe(22);
    expect(mockValues.get('providerOrder')).toEqual([
      'localA',
      'shared',
      'importedFirst',
      'importedLast',
    ]);
    expect(mockValues.get('primaryColor')).toBe('#112233');
    expect(mockValues.has('isCustomTheme')).toBe(false);
    expect(mockValues.has('accentSource')).toBe(false);
    expect(mockValues.has('customColor')).toBe(false);
    expect(mockSetThemeState).not.toHaveBeenCalled();

    // When no accent keys exist locally, imported theme accent bundle is applied cleanly.
    mockValues.delete('primaryColor');
    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        settings: {
          primaryColor: '#abcdef',
          isCustomTheme: true,
          accentSource: 'custom',
          customColor: '#abcdef',
        },
      },
      {mode: 'merge'},
    );
    expect(mockValues.get('primaryColor')).toBe('#abcdef');
    expect(mockValues.get('isCustomTheme')).toBe(true);
    expect(mockValues.get('accentSource')).toBe('custom');
    expect(mockValues.get('customColor')).toBe('#abcdef');
    expect(mockSetThemeState).toHaveBeenCalledTimes(1);
  });

  it('merges library items and collections without overwriting local edits or deleting on empty import', () => {
    mockValues.set('library-default-collection-added', true);
    mockValues.set('library-collections', [
      {id: 'watchlist', name: 'Watchlist', icon: 'bookmark', createdAt: 0, updatedAt: 0},
      {id: 'local-col', name: 'Local List', icon: 'heart', createdAt: 50, updatedAt: 50},
    ]);
    mockValues.set('watchlist', [
      {
        title: 'Local Edited Title',
        poster: 'local-poster',
        link: 'https://example.com/shared',
        provider: 'vega',
        updatedAt: 100,
        collections: ['local-col'],
      },
      {
        title: 'Local Only',
        poster: 'p1',
        link: 'https://example.com/local-only',
        provider: 'vega',
        collections: ['local-col'],
      },
    ]);

    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        library: {
          collections: [
            {id: 'watchlist', name: 'Renamed Legacy', icon: 'star', createdAt: 0, updatedAt: 120},
            {id: 'local-col', name: 'Old Col Name', icon: 'film', createdAt: 10, updatedAt: 20},
            {id: 'imported-col', name: 'Anime', icon: 'tv', createdAt: 25, updatedAt: 25},
          ],
          items: [
            {
              title: 'Legacy Title',
              poster: 'old-poster',
              link: 'https://example.com/shared',
              provider: 'other',
              updatedAt: 999,
              collections: ['imported-col'],
            },
            {
              title: 'Imported Only',
              poster: 'p2',
              link: 'https://example.com/imported-only',
              provider: 'vega',
              collections: ['imported-col'],
            },
          ],
        },
      },
      {mode: 'merge'},
    );

    expect(mockValues.get('library-collections')).toEqual([
      {id: 'watchlist', name: 'Renamed Legacy', icon: 'star', createdAt: 0, updatedAt: 120},
      {id: 'imported-col', name: 'Anime', icon: 'tv', createdAt: 25, updatedAt: 25},
      {id: 'local-col', name: 'Local List', icon: 'heart', createdAt: 50, updatedAt: 50},
    ]);

    const items = mockValues.get('watchlist') as any[];
    expect(items).toHaveLength(3);
    expect(items.find(i => i.link === 'https://example.com/shared')).toEqual({
      title: 'Local Edited Title',
      poster: 'local-poster',
      link: 'https://example.com/shared',
      provider: 'vega',
      updatedAt: 100,
      collections: ['local-col', 'imported-col'],
    });
    expect(items.find(i => i.link === 'https://example.com/local-only')?.title).toBe(
      'Local Only',
    );
    expect(items.find(i => i.link === 'https://example.com/imported-only')?.title).toBe(
      'Imported Only',
    );

    // Empty import must never erase local library items or collections.
    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        library: {items: [], collections: []},
      },
      {mode: 'merge'},
    );
    expect((mockValues.get('watchlist') as any[]).length).toBe(3);
    expect((mockValues.get('library-collections') as any[]).length).toBe(3);
  });

  it('merges providers, sources, modules, and disabled list while preserving active local state', () => {
    const localProvider = {...provider, version: '2.0.0'};
    const importedProvider = {
      ...provider,
      value: 'imported',
      display_name: 'Imported',
      source: {author: 'legacyAuthor', url: 'https://legacy.test'},
    };
    const disabledImportedProvider = {
      ...provider,
      value: 'importedDisabled',
      display_name: 'Imported Disabled',
    };

    mockValues.set('installedProviders', [localProvider]);
    mockValues.set('providerSources', [
      {
        author: 'localAuthor',
        url: 'https://local.test',
        name: 'Local Source',
        selected: true,
        isDefault: true,
      },
    ]);
    mockValues.set('providerModules', [
      {value: 'vega', sourceAuthor: 'vega', version: '2.0.0', modules: {posts: 'local'}, cachedAt: 20},
    ]);
    mockValues.set('disabledProviders', ['localDisabled']);
    mockContentState.provider = localProvider;

    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        providers: {
          installed: [
            {...provider, version: '1.0.0'},
            importedProvider,
            disabledImportedProvider,
          ],
          sources: [
            {author: 'localAuthor', url: 'https://old-url.test', name: 'Old', isDefault: false},
            {author: 'legacyAuthor', url: 'https://legacy.test', isDefault: true},
          ],
          modules: [
            {value: 'vega', sourceAuthor: 'vega', version: '1.0.0', modules: {posts: 'old'}, cachedAt: 10},
            {value: 'imported', sourceAuthor: 'legacyAuthor', version: '1.0.0', modules: {posts: 'new'}, cachedAt: 5},
          ],
          disabled: ['vega', 'importedDisabled', 'localDisabled'],
          selected: importedProvider,
        },
      },
      {mode: 'merge'},
    );

    expect(mockValues.get('installedProviders')).toEqual([
      localProvider,
      importedProvider,
      disabledImportedProvider,
    ]);
    expect(mockValues.get('providerSources')).toEqual([
      {
        author: 'localAuthor',
        url: 'https://local.test',
        name: 'Local Source',
        selected: true,
        isDefault: true,
      },
      {
        author: 'legacyAuthor',
        url: 'https://legacy.test',
        selected: true,
        isDefault: false,
      },
    ]);
    expect(mockValues.get('providerModules')).toEqual([
      {value: 'vega', sourceAuthor: 'vega', version: '2.0.0', modules: {posts: 'local'}, cachedAt: 20},
      {value: 'imported', sourceAuthor: 'legacyAuthor', version: '1.0.0', modules: {posts: 'new'}, cachedAt: 5},
    ]);
    // 'vega' was already installed locally before merge so it is NOT disabled,
    // while 'importedDisabled' keeps its disabled state from the legacy app.
    expect(mockValues.get('disabledProviders')).toEqual([
      'localDisabled',
      'importedDisabled',
    ]);
    expect(mockContentState.provider).toEqual(localProvider);

    // Empty providers import does not wipe local providers or sources.
    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        providers: {installed: [], sources: [], modules: []},
      },
      {mode: 'merge'},
    );
    expect((mockValues.get('installedProviders') as any[]).length).toBe(3);
    expect((mockValues.get('providerSources') as any[]).length).toBe(2);
  });

  it('keeps local followed-show preferences and local show on equal timestamps', () => {
    const show = (id: string, updatedAt: number, seasonTitle: string) => ({
      id,
      link: `https://example.com/${id}`,
      provider: 'demo',
      providerName: 'Demo',
      title: `Show ${id}`,
      poster: '',
      seasonTitle,
      seasonIndex: 0,
      knownEpisodeKeys: ['e1'],
      knownEpisodeTitles: ['E1'],
      knownEpisodeCount: 1,
      createdAt: 100,
      updatedAt,
    });

    mockValues.set('followed-shows', [show('demo::tie', 500, 'Local Tie Season')]);
    mockValues.set('followed-shows-update-interval', '24h');
    mockValues.set('followed-shows-wifi-only', false);

    restoreBackup(
      {
        app: 'vega',
        version: BACKUP_VERSION,
        createdAt: '',
        followedShows: {
          shows: [
            show('demo::tie', 500, 'Imported Tie Season'),
            show('demo::new', 300, 'Imported New'),
          ],
          updateInterval: '72h',
          wifiOnly: true,
          unfollowOnLibraryRemoval: true,
        },
      },
      {mode: 'merge'},
    );

    const mergedShows = mockValues.get('followed-shows') as any[];
    expect(mergedShows.find(s => s.id === 'demo::tie')?.seasonTitle).toBe('Local Tie Season');
    expect(mergedShows.find(s => s.id === 'demo::new')?.seasonTitle).toBe('Imported New');
    expect(mockValues.get('followed-shows-update-interval')).toBe('24h');
    expect(mockValues.get('followed-shows-wifi-only')).toBe(false);
    expect(mockValues.get('followed-shows-unfollow-on-library-removal')).toBe(true);
  });
});
