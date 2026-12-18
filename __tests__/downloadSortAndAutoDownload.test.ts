import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const getMockStore = (): Map<string, unknown> => {
  const g = globalThis as {__mockDownloadSortStore?: Map<string, unknown>};
  if (!g.__mockDownloadSortStore) {
    g.__mockDownloadSortStore = new Map<string, unknown>();
  }
  return g.__mockDownloadSortStore;
};

jest.mock('react-native-mmkv-storage', () => {
  const g = globalThis as {__mockDownloadSortStore?: Map<string, unknown>};
  const map = (g.__mockDownloadSortStore = new Map<string, unknown>());
  return {
    MMKVLoader: class {
      withInstanceID() {
        return this;
      }
      initialize() {
        return {
          getString: (k: string) => {
            const v = map.get(k);
            return typeof v === 'string' ? v : undefined;
          },
          setString: (k: string, v: string) => {
            map.set(k, v);
          },
          getBool: (k: string) => {
            const v = map.get(k);
            return typeof v === 'boolean' ? v : undefined;
          },
          setBool: (k: string, v: boolean) => {
            map.set(k, v);
          },
          getInt: (k: string) => {
            const v = map.get(k);
            return typeof v === 'number' ? v : undefined;
          },
          setInt: (k: string, v: number) => {
            map.set(k, v);
          },
          getArray: (k: string) => {
            const v = map.get(k);
            return Array.isArray(v) ? v : undefined;
          },
          setArray: (k: string, v: unknown[]) => {
            map.set(k, v);
          },
          getMap: (k: string) => {
            const v = map.get(k);
            return v && typeof v === 'object' && !Array.isArray(v) ? v : undefined;
          },
          setMap: (k: string, v: Record<string, unknown>) => {
            map.set(k, v);
          },
          removeItem: (k: string) => {
            map.delete(k);
          },
          clearStore: () => {
            map.clear();
          },
          indexer: {
            hasKey: (k: string) => map.has(k),
          },
        };
      }
    },
  };
});

jest.mock('../src/lib/storage/SettingsStorage', () => ({
  settingsStorage: {
    isTorrentEnabled: () => false,
    getExcludedQualities: () => [],
  },
}));

jest.mock('../src/lib/client', () => ({
  queryClient: {
    setQueryData: jest.fn(),
    invalidateQueries: jest.fn(),
  },
}));
jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    getProviderByValue: jest.fn(),
  },
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getStream: jest.fn(),
    getMetaData: jest.fn(),
    getEpisodes: jest.fn(),
  },
}));
jest.mock('../src/lib/services/Notification', () => ({
  __esModule: true,
  default: {
    displayEpisodeNotification: jest.fn(),
  },
}));
jest.mock('../src/lib/quickDownload', () => ({
  queueQuickDownload: jest.fn(),
}));
jest.mock('../src/lib/services/dohService', () => ({
  syncDohSettings: jest.fn(),
}));
jest.mock('../src/lib/sandbox/sandboxBridge', () => ({
  sandboxBridge: {
    isRegistered: () => false,
    register: jest.fn(),
    unregister: jest.fn(),
    handleSandboxMessage: jest.fn(),
    handleReload: jest.fn(),
  },
}));
jest.mock('../src/lib/sandbox/sandboxHtml', () => ({
  buildSandboxHtml: () => '',
  SANDBOX_ORIGIN: 'https://sandbox.local',
}));
jest.mock('../src/lib/sandbox/generated/sandboxRuntime.generated', () => ({
  SANDBOX_RUNTIME: '',
}));
jest.mock('../src/lib/services/episodeCheckNative', () => ({
  BACKGROUND_SANDBOX_MESSAGE_EVENT: 'msg',
  BACKGROUND_SANDBOX_RELOAD_EVENT: 'reload',
  episodeCheckNative: {
    isAvailable: () => false,
    schedule: jest.fn(),
    scheduleAt: jest.fn(),
    cancel: jest.fn(),
  },
}));

import {
  DOWNLOAD_SORT_KEY,
  getSavedDownloadSort,
  saveDownloadSort,
  sortDownloads,
} from '../src/lib/downloadSort';
import {
  pickBestStream,
  queueAutoDownloads,
} from '../src/lib/services/episodeCheckService';
import {providerManager} from '../src/lib/services/ProviderManager';
import {queueQuickDownload} from '../src/lib/quickDownload';
import {useDownloadsStore} from '../src/lib/zustand/downloadsStore';
import {followedShowsStorage} from '../src/lib/storage/FollowedShowsStorage';
import useFollowedShowsStore from '../src/lib/zustand/followedShowsStore';
import {
  createFollowedShowsBackup,
  restoreFollowedShowsBackup,
} from '../src/lib/followedShowsBackup';
import type {DownloadItem} from '../src/lib/zustand/downloadsStore';
import type {Stream} from '../src/lib/providers/types';

const makeDownload = (overrides: Partial<DownloadItem>): DownloadItem => ({
  schemaVersion: 1,
  id: 'id-1',
  title: 'Show A',
  type: 'series',
  url: 'https://example.com/a.mp4',
  sourceType: 'http',
  isTorrent: false,
  filePath: '/tmp/a.mp4',
  totalBytes: 1000,
  downloadedBytes: 500,
  speed: 100,
  status: 'downloading',
  canPause: true,
  canResume: false,
  createdAt: 100,
  updatedAt: 100,
  ...overrides,
});

describe('downloadSort', () => {
  beforeEach(() => {
    getMockStore().clear();
  });

  it('persists valid sort orders and falls back to date-desc for invalid values', () => {
    expect(getSavedDownloadSort()).toBe('date-desc');
    saveDownloadSort('speed-desc');
    expect(getSavedDownloadSort()).toBe('speed-desc');
    getMockStore().set(DOWNLOAD_SORT_KEY, 'not-a-real-sort');
    expect(getSavedDownloadSort()).toBe('date-desc');
  });

  it('sorts downloads by date, progress, size, name, and speed without mutating input', () => {
    const items = [
      makeDownload({id: 'a', title: 'Bravo', createdAt: 200, totalBytes: 500, downloadedBytes: 100, speed: 50}),
      makeDownload({id: 'b', title: 'Alpha', createdAt: 100, totalBytes: 2000, downloadedBytes: 1800, speed: 300}),
      makeDownload({id: 'c', title: 'Charlie', createdAt: 300, totalBytes: 0, downloadedBytes: 0, speed: 0}),
    ];
    const snapshot = items.map(item => item.id);

    expect(sortDownloads(items, 'date-desc').map(i => i.id)).toEqual(['c', 'a', 'b']);
    expect(sortDownloads(items, 'date-asc').map(i => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortDownloads(items, 'progress-desc').map(i => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortDownloads(items, 'size-desc').map(i => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortDownloads(items, 'name-asc').map(i => i.id)).toEqual(['b', 'a', 'c']);
    expect(sortDownloads(items, 'speed-desc').map(i => i.id)).toEqual(['b', 'a', 'c']);
    expect(items.map(i => i.id)).toEqual(snapshot);
  });
});

describe('pickBestStream', () => {
  it('filters DRM and torrent streams by default and ranks qualities including p-suffix and 4K', () => {
    const streams: Stream[] = [
      {server: 'drm', link: 'https://a.com/drm.mpd', type: 'dash', quality: '2160', drm: {type: 'widevine'}},
      {server: 'tor', link: 'magnet:?xt=urn:btih:1234', type: 'torrent', quality: '2160'},
      {server: 'sd', link: 'https://a.com/480.mp4', type: 'mp4', quality: '480p'},
      {server: 'hd', link: 'https://a.com/1080.mp4', type: 'mp4', quality: '1080p'},
    ];

    expect(pickBestStream(streams)?.server).toBe('hd');
    expect(pickBestStream(streams, {allowTorrents: true})?.server).toBe('tor');
    expect(
      pickBestStream(streams, {excludedQualities: ['1080']})?.server,
    ).toBe('sd');
  });

  it('returns undefined when no downloadable stream exists', () => {
    expect(pickBestStream([])).toBeUndefined();
    expect(
      pickBestStream([
        {server: 'drm', link: 'https://a.com/drm.mpd', type: 'dash', drm: {type: 'widevine'}},
      ]),
    ).toBeUndefined();
  });
});

describe('followed shows auto-download state and backup', () => {
  beforeEach(() => {
    getMockStore().clear();
    useFollowedShowsStore.getState().reloadFromStorage();
  });

  it('cleans up autoDownloadIds when unfollowing a show or clearing all shows', () => {
    const store = useFollowedShowsStore.getState();
    const show = store.followShow({
      provider: 'p1',
      providerName: 'Provider 1',
      link: 'https://example.com/show-1',
      title: 'Show 1',
      poster: '',
      seasonTitle: 'Season 1',
      seasonIndex: 0,
      knownEpisodeKeys: ['ep-1'],
      knownEpisodeTitles: ['episode 1'],
      knownEpisodeCount: 1,
    });

    store.setAutoDownload(show.id, true);
    expect(useFollowedShowsStore.getState().autoDownloadIds).toEqual([show.id]);

    useFollowedShowsStore.getState().unfollowShow(show.id);
    expect(useFollowedShowsStore.getState().autoDownloadIds).toEqual([]);
    expect(followedShowsStorage.getAutoDownloadIds()).toEqual([]);
  });

  it('includes and merges autoDownloadIds in followed shows backup', () => {
    const showA = useFollowedShowsStore.getState().followShow({
      provider: 'p1',
      providerName: 'Provider 1',
      link: 'https://example.com/show-a',
      title: 'Show A',
      poster: '',
      seasonTitle: 'Season 1',
      seasonIndex: 0,
      knownEpisodeKeys: ['ep-1'],
      knownEpisodeTitles: ['episode 1'],
      knownEpisodeCount: 1,
    });
    useFollowedShowsStore.getState().setAutoDownload(showA.id, true);

    const backup = createFollowedShowsBackup();
    expect(backup.autoDownloadIds).toEqual([showA.id]);

    // Clear and add a different local show, then merge backup
    useFollowedShowsStore.getState().unfollowAllShows();
    const showB = useFollowedShowsStore.getState().followShow({
      provider: 'p1',
      providerName: 'Provider 1',
      link: 'https://example.com/show-b',
      title: 'Show B',
      poster: '',
      seasonTitle: 'Season 1',
      seasonIndex: 0,
      knownEpisodeKeys: ['ep-1'],
      knownEpisodeTitles: ['episode 1'],
      knownEpisodeCount: 1,
    });
    useFollowedShowsStore.getState().setAutoDownload(showB.id, true);

    restoreFollowedShowsBackup(backup, {mode: 'merge'});
    const autoIds = useFollowedShowsStore.getState().autoDownloadIds;
    expect(autoIds).toContain(showA.id);
    expect(autoIds).toContain(showB.id);
  });
});

describe('queueAutoDownloads', () => {
  const episode = {title: 'Episode 2', link: 'https://example.com/show-a/ep-2'};
  const stream: Stream = {
    server: 'hd',
    link: 'https://a.com/1080.mp4',
    type: 'mp4',
    quality: '1080p',
  };
  const getStream = providerManager.getStream as jest.Mock;
  const queue = queueQuickDownload as jest.Mock;

  const followShowA = () =>
    useFollowedShowsStore.getState().followShow({
      provider: 'p1',
      providerName: 'Provider 1',
      link: 'https://example.com/show-a',
      title: 'Show A',
      poster: '',
      seasonTitle: 'Season 1',
      seasonIndex: 0,
      knownEpisodeKeys: ['ep-1'],
      knownEpisodeTitles: ['episode 1'],
      knownEpisodeCount: 1,
    });

  const existingEpisodeDownload = (status: DownloadItem['status']) =>
    makeDownload({
      id: 'manual-ep-2',
      title: 'Show A Episode 2',
      status,
      infoUrl: 'https://example.com/show-a',
      sourceLink: episode.link,
      seasonTitle: 'Season 1',
      episodeName: 'Episode 2',
    });

  beforeEach(() => {
    getMockStore().clear();
    useFollowedShowsStore.getState().reloadFromStorage();
    useDownloadsStore.setState({downloads: {}});
    getStream.mockReset();
    getStream.mockResolvedValue([stream]);
    queue.mockReset();
  });

  it('queues a new episode that has no download yet', async () => {
    const show = followShowA();

    await queueAutoDownloads(show, [episode]);

    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue.mock.calls[0][0]).toMatchObject({
      infoUrl: show.link,
      sourceLink: episode.link,
      episodeName: 'Episode 2',
    });
  });

  it.each(['downloading', 'paused', 'error', 'completed'] as const)(
    'leaves an episode alone when its download is already %s',
    async status => {
      const show = followShowA();
      const existing = existingEpisodeDownload(status);
      useDownloadsStore.setState({downloads: {[existing.id]: existing}});

      await queueAutoDownloads(show, [episode]);

      expect(getStream).not.toHaveBeenCalled();
      expect(queue).not.toHaveBeenCalled();
      expect(useDownloadsStore.getState().downloads[existing.id]).toBe(
        existing,
      );
    },
  );

  it('queues a distinct episode when another season uses the same link', async () => {
    const show = followShowA();
    const existing = {
      ...existingEpisodeDownload('completed'),
      seasonTitle: 'Season 2',
    };
    useDownloadsStore.setState({downloads: {[existing.id]: existing}});

    await queueAutoDownloads(show, [episode]);

    expect(queue).toHaveBeenCalledTimes(1);
    expect(queue.mock.calls[0][0].downloadId).not.toBe(existing.id);
  });

  it('skips an episode the user started while its links were loading', async () => {
    const show = followShowA();
    const existing = existingEpisodeDownload('starting');
    getStream.mockImplementation(async () => {
      useDownloadsStore.setState({downloads: {[existing.id]: existing}});
      return [stream];
    });

    await queueAutoDownloads(show, [episode]);

    expect(getStream).toHaveBeenCalledTimes(1);
    expect(queue).not.toHaveBeenCalled();
  });
});
