import {beforeEach, describe, expect, it, jest} from '@jest/globals';

import {decodeSyncSnapshot} from '../src/lib/sync/sqliteSnapshot';

jest.mock('expo-sqlite', () => require('./fixtures/nodeSqliteAdapter.cjs'));

// One shared SAF folder; every phone gets its own modules and storage.
const mockFiles = new Map<string, string>();
const mockDirectories = new Set<string>(['content://tree']);
let mockUuid = 0;

jest.mock('expo-crypto', () => ({
  randomUUID: () => `device-${++mockUuid}`,
}));

jest.mock('expo-file-system/legacy', () => ({
  StorageAccessFramework: {
    readDirectoryAsync: async (uri: string) =>
      [...mockDirectories, ...mockFiles.keys()].filter(
        child => child.slice(0, child.lastIndexOf('/')) === uri,
      ),
    makeDirectoryAsync: async (uri: string, name: string) => {
      mockDirectories.add(`${uri}/${name}`);
      return `${uri}/${name}`;
    },
    createFileAsync: async (uri: string, name: string) => {
      mockFiles.set(`${uri}/${name}`, '');
      return `${uri}/${name}`;
    },
    writeAsStringAsync: async (uri: string, content: string) => {
      mockFiles.set(uri, content);
    },
    readAsStringAsync: async (uri: string) => mockFiles.get(uri) ?? '',
  },
}));

jest.mock('../src/lib/storage/StorageService', () => {
  const makeStorage = () => {
    const values = new Map<string, unknown>();
    const get = (key: string) => values.get(key);
    const set = (key: string, value: unknown) => {
      values.set(key, JSON.parse(JSON.stringify(value)));
    };
    return {
      values,
      getString: get,
      setString: set,
      getNumber: get,
      setNumber: set,
      getObject: get,
      setObject: set,
      getArray: get,
      setArray: set,
    };
  };
  const mainStorage = makeStorage();
  return {
    mainStorage,
    cacheStorage: makeStorage(),
    getDataProfile: () => mainStorage.getString('vega-active-data-profile') || 'guest',
  };
});

jest.mock('../src/lib/storage/WatchListStorage', () => {
  const {mainStorage} = require('../src/lib/storage/StorageService');
  return {
    WatchListKeys: {WATCH_LIST: 'watchlist'},
    watchListStorage: {
      getWatchList: () => mainStorage.getArray('watchlist') || [],
      getCollections: () => [],
      saveCollections: () => undefined,
    },
  };
});

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    getDownloadLocationConfig: () => ({type: 'saf', uri: 'content://tree'}),
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri?: string) => uri?.split('/').pop() || '',
  isSafDownloadLocation: () => true,
}));

jest.mock('../src/lib/zustand/downloadsStore', () => {
  const {mainStorage} = require('../src/lib/storage/StorageService');
  return {
    __esModule: true,
    default: {getState: () => ({downloads: mainStorage.getObject('downloads') || {}})},
  };
});

jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {getState: () => ({items: []})},
}));

jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true,
  default: {getState: () => ({watchList: [], collections: []})},
}));

type Phone = {
  storage: {values: Map<string, unknown>};
  publish: () => Promise<void>;
  setWatchList: (links: string[]) => void;
};

let mockHardwareId = '';
jest.mock('react-native', () => ({
  NativeModules: {
    VegaSyncStorage: {
      deviceId: mockHardwareId,
      listDirectory: async (uri: string) =>
        [...mockDirectories, ...mockFiles.keys()]
          .filter(child => child.slice(0, child.lastIndexOf('/')) === uri)
          .map(child => ({uri: child, name: child.split('/').pop(), isDirectory: mockDirectories.has(child)})),
      createDocument: async (uri: string, name: string, directory: boolean) => {
        const child = `${uri}/${name}`;
        if (directory) mockDirectories.add(child);
        else mockFiles.set(child, '');
        return child;
      },
      readManifest: async (uri: string) => mockFiles.get(uri) ?? '',
      readSnapshot: async (uri: string) => mockFiles.get(uri) ?? '',
      writeSnapshot: async (uri: string, content: string) => {
        mockFiles.set(uri, content);
      },
    },
  },
}));

const installApp = (hardwareId: string): Phone => {
  mockHardwareId = hardwareId;
  let phone: Phone | undefined;
  jest.isolateModules(() => {
    const storage = require('../src/lib/storage/StorageService').mainStorage;
    phone = {
      storage,
      publish: require('../src/lib/sync/syncService').publishSyncManifest,
      setWatchList: links => storage.setArray('watchlist', links.map(link => ({
        title: link, link, provider: 'p', poster: '', updatedAt: 1,
      }))),
    };
  });
  return phone!;
};

const manifests = () => Promise.all([...mockFiles.values()].map(decodeSyncSnapshot));

describe('stable sync device identity', () => {
  beforeEach(() => {
    mockFiles.clear();
    mockDirectories.clear();
    mockDirectories.add('content://tree');
    mockUuid = 0;
  });

  it('keeps two phones separate even when Auto Backup copied the old device id', async () => {
    const a = installApp('hardware-a');
    a.setWatchList(['a']);
    await a.publish();
    const backup = new Map(a.storage.values);
    const b = installApp('hardware-b');
    backup.forEach((value, key) => b.storage.values.set(key, value));
    b.setWatchList(['b']);
    await b.publish();
    a.setWatchList(['a-new']);
    await a.publish();
    const snapshots = await manifests();
    expect(snapshots.map(file => file.deviceId).sort()).toEqual(['hardware-a', 'hardware-b']);
    expect(Object.keys(snapshots.find(file => file.deviceId === 'hardware-a')!.watchlist!)).toEqual(['a-new']);
    expect(Object.keys(snapshots.find(file => file.deviceId === 'hardware-b')!.watchlist!)).toEqual(['b']);
  });

  it('keeps the guest SQLite file intact while accounts share one downloads snapshot', async () => {
    const phone = installApp('hardware-a');
    phone.setWatchList(['guest-title']);
    await phone.publish();
    const [guestFile, guestSnapshot] = [...mockFiles.entries()][0];
    const video = {
      id: 'video', title: 'Film', type: 'movie', status: 'completed',
      filePath: 'content://tree/Film.mp4', updatedAt: 2, totalBytes: 123,
    };
    phone.storage.values.set('downloads', {
      video,
      video_subtitle_en: {...video, id: 'video_subtitle_en', filePath: 'content://tree/Film.en.srt'},
      partial: {...video, id: 'partial', status: 'downloading'},
    });
    for (const account of ['alice', 'bob']) {
      phone.storage.values.set('vega-active-data-profile', account);
      phone.setWatchList([account + '-private-title']);
      await phone.publish();
    }
    expect(mockFiles.get(guestFile)).toBe(guestSnapshot);
    const snapshots = await manifests();
    expect(snapshots).toHaveLength(2);
    const shared = snapshots.find(snapshot => snapshot.deviceId === 'hardware-a-downloads')!;
    expect(shared).toMatchObject({
      revision: 2, watchlist: {}, history: {}, collections: {}, tombstones: {},
      downloads: {
        video: {relativePath: 'Film.mp4', isSubtitle: false},
        video_subtitle_en: {relativePath: 'Film.en.srt', isSubtitle: true},
      },
    });
    expect(Object.keys(shared.downloads).sort()).toEqual(['video', 'video_subtitle_en']);
    expect(JSON.stringify(snapshots)).not.toContain('private-title');
    phone.storage.values.set('vega-active-data-profile', 'guest');
    phone.setWatchList(['guest-update']);
    await phone.publish();
    const guest = (await manifests()).find(snapshot => snapshot.deviceId === 'hardware-a')!;
    expect(guest.revision).toBe(2);
    expect(Object.keys(guest.watchlist!)).toEqual(['guest-update']);
  });

  it('does not create a device when Syncthing restores an older revision', async () => {
    const phone = installApp('hardware-a');
    await phone.publish();
    const [uri, first] = [...mockFiles.entries()][0];
    await phone.publish();
    mockFiles.set(uri, first);
    await phone.publish();
    expect((await manifests())).toHaveLength(1);
    expect((await manifests())[0].deviceId).toBe('hardware-a');
    expect((await manifests())[0].revision).toBe(3);
  });

  it('reuses its hardware identity across updates with restored local state', async () => {
    const old = installApp('hardware-a');
    await old.publish();
    const state = new Map(old.storage.values);
    const updated = installApp('hardware-a');
    state.forEach((value, key) => updated.storage.values.set(key, value));
    await updated.publish();
    expect((await manifests())).toHaveLength(1);
    expect((await manifests())[0].revision).toBe(2);
  });

  it('serializes overlapping publishes without rotating identity or reordering revisions', async () => {
    const phone = installApp('hardware-a');
    await Promise.all(Array.from({length: 10}, () => phone.publish()));
    expect((await manifests())).toHaveLength(1);
    expect((await manifests())[0].revision).toBe(10);
  });
  it('preserves an existing installation id when upgrading from before device binding', async () => {
    const phone = installApp('hardware-a');
    phone.storage.values.set('vega-sync-device-id', 'legacy-device-id');
    phone.storage.values.set('vega-sync-published-revision', 500);
    await phone.publish();
    await phone.publish();
    expect((await manifests())).toHaveLength(1);
    expect((await manifests())[0].deviceId).toBe('legacy-device-id');
  });

});
