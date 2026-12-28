import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockValues = new Map<string, unknown>();
let mockPlatformOS: 'android' | 'ios' = 'android';
let mockIsPlayStore = false;
const mockShowToast = jest.fn();

jest.mock('../src/lib/appBuildConfig', () => ({
  isPlayStoreBuild: () => mockIsPlayStore,
}));

jest.mock('../src/platform/feedback', () => ({
  Toast: {show: (message: string, duration: number) => mockShowToast(message, duration), LONG: 1},
}));
const mockSyncConfig = jest.fn<() => Promise<void>>(() => Promise.resolve());

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
  },
}));

jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {
    hasKey: (key: string) => mockValues.has(key),
    getBool: (key: string, defaultValue = false) =>
      mockValues.has(key)
        ? (mockValues.get(key) as boolean)
        : defaultValue,
    setBool: (key: string, value: boolean) => mockValues.set(key, value),
    getString: (key: string) => mockValues.get(key) as string | undefined,
    setString: (key: string, value: string) => mockValues.set(key, value),
    getNumber: (key: string) => mockValues.get(key) as number | undefined,
    setNumber: (key: string, value: number) => mockValues.set(key, value),
    getArray: (key: string) => mockValues.get(key) as unknown[] | undefined,
    setArray: (key: string, value: unknown[]) => mockValues.set(key, value),
    delete: (key: string) => mockValues.delete(key),
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('../src/lib/torrentManager', () => ({
  torrentManager: {
    syncConfig: () => mockSyncConfig(),
  },
}));

jest.mock('../src/lib/storage', () => {
  const {
    SettingsKeys,
    settingsStorage,
  } = require('../src/lib/storage/SettingsStorage');
  return {SettingsKeys, settingsStorage};
});

import {
  SettingsKeys,
  settingsStorage,
} from '../src/lib/storage/SettingsStorage';
import {parseRemoteDefaults} from '../src/lib/storage/defaultOverrides';
import {isTorrentStream, isTorrentUrl} from '../src/lib/torrentStream';
import {
  ensureTorrentEnabled,
  useTorrentConsentStore,
} from '../src/lib/zustand/torrentConsentStore';

const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

describe('mobile torrent settings & defaults', () => {
  beforeEach(() => {
    mockValues.clear();
    mockPlatformOS = 'android';
    mockIsPlayStore = false;
    mockShowToast.mockClear();
    mockSyncConfig.mockClear();
    useTorrentConsentStore.setState({requests: []});
  });

  it('keeps P2P torrents and kill switch off by default while seeding and WARP routing default on', () => {
    expect(settingsStorage.isTorrentEnabled()).toBe(false);
    expect(settingsStorage.isTorrentSeedingEnabled()).toBe(true);
    expect(settingsStorage.isTorrentRouteViaWarp()).toBe(true);
    expect(settingsStorage.isTorrentWarpKillSwitchEnabled()).toBe(false);

    settingsStorage.setTorrentEnabled(true);
    settingsStorage.setTorrentSeedingEnabled(false);
    settingsStorage.setTorrentRouteViaWarp(false);
    settingsStorage.setTorrentWarpKillSwitchEnabled(true);

    expect(settingsStorage.isTorrentEnabled()).toBe(true);
    expect(settingsStorage.isTorrentSeedingEnabled()).toBe(false);
    expect(settingsStorage.isTorrentRouteViaWarp()).toBe(false);
    expect(settingsStorage.isTorrentWarpKillSwitchEnabled()).toBe(true);
  });

  it('forces torrent enablement, WARP torrent routing, and kill switch off on iOS even if stored', () => {
    mockValues.set(SettingsKeys.TORRENT_ENABLED, true);
    mockValues.set(SettingsKeys.TORRENT_ROUTE_VIA_WARP, true);
    mockValues.set(SettingsKeys.TORRENT_WARP_KILL_SWITCH, true);
    mockPlatformOS = 'ios';

    expect(settingsStorage.isTorrentEnabled()).toBe(false);
    expect(settingsStorage.isTorrentRouteViaWarp()).toBe(false);
    expect(settingsStorage.isTorrentWarpKillSwitchEnabled()).toBe(false);
  });

  it('keeps Play Store P2P off and uses advanced defaults even with restored GitHub settings', () => {
    mockValues.set(SettingsKeys.TORRENT_ENABLED, true);
    mockValues.set(SettingsKeys.TORRENT_FULL_DOWNLOAD, false);
    mockValues.set(SettingsKeys.TORRENT_SEEDING_ENABLED, false);
    mockValues.set(SettingsKeys.TORRENT_ROUTE_VIA_WARP, false);
    mockValues.set(SettingsKeys.TORRENT_WARP_KILL_SWITCH, true);
    mockIsPlayStore = true;

    settingsStorage.setTorrentEnabled(false);
    expect(settingsStorage.hasPlayStoreP2pConsent()).toBe(false);
    expect(settingsStorage.isTorrentEnabled()).toBe(false);
    expect(settingsStorage.isTorrentFullDownload()).toBe(true);
    expect(settingsStorage.isTorrentSeedingEnabled()).toBe(true);
    expect(settingsStorage.isTorrentRouteViaWarp()).toBe(true);
    expect(settingsStorage.isTorrentWarpKillSwitchEnabled()).toBe(false);

    mockIsPlayStore = false;
    expect(settingsStorage.isTorrentEnabled()).toBe(true);
    expect(settingsStorage.isTorrentFullDownload()).toBe(false);
    expect(settingsStorage.isTorrentSeedingEnabled()).toBe(false);
    expect(settingsStorage.isTorrentRouteViaWarp()).toBe(false);
    expect(settingsStorage.isTorrentWarpKillSwitchEnabled()).toBe(true);
  });

  it('blocks remote default overrides for torrent safety settings', () => {
    const parsed = parseRemoteDefaults({
      defaults: {
        [SettingsKeys.TORRENT_ENABLED]: true,
        [SettingsKeys.PLAY_STORE_P2P_ENABLED]: true,
        [SettingsKeys.TORRENT_WARP_KILL_SWITCH]: true,
        [SettingsKeys.TORRENT_ROUTE_VIA_WARP]: false,
        [SettingsKeys.TORRENT_SEEDING_ENABLED]: false,
        [SettingsKeys.HAPTIC_FEEDBACK]: false,
      },
    });

    expect(parsed).toBeDefined();
    expect(parsed?.[SettingsKeys.TORRENT_ENABLED]).toBeUndefined();
    expect(parsed?.[SettingsKeys.PLAY_STORE_P2P_ENABLED]).toBeUndefined();
    expect(parsed?.[SettingsKeys.TORRENT_WARP_KILL_SWITCH]).toBeUndefined();
    expect(parsed?.[SettingsKeys.TORRENT_ROUTE_VIA_WARP]).toBeUndefined();
    expect(parsed?.[SettingsKeys.TORRENT_SEEDING_ENABLED]).toBeUndefined();
    expect(parsed?.[SettingsKeys.HAPTIC_FEEDBACK]).toBe(false);
  });
});

describe('isTorrentUrl and isTorrentStream', () => {
  it('recognizes magnet URIs, .torrent links, and torrent-typed streams', () => {
    expect(isTorrentUrl('magnet:?xt=urn:btih:0123456789abcdef')).toBe(true);
    expect(isTorrentUrl('  https://example.com/Movie.TORRENT?token=1  ')).toBe(
      true,
    );
    expect(isTorrentUrl('https://example.com/video.mp4')).toBe(false);
    expect(isTorrentUrl(null)).toBe(false);

    expect(
      isTorrentStream({type: 'torrent', link: 'https://example.com/file'}),
    ).toBe(true);
    expect(
      isTorrentStream({
        type: 'mp4',
        link: 'https://example.com/release.torrent',
      }),
    ).toBe(true);
    expect(
      isTorrentStream({type: 'hls', link: 'https://example.com/master.m3u8'}),
    ).toBe(false);
  });
});

describe('ensureTorrentEnabled consent flow', () => {
  beforeEach(() => {
    mockValues.clear();
    mockPlatformOS = 'android';
    mockIsPlayStore = false;
    mockShowToast.mockClear();
    mockSyncConfig.mockClear();
    useTorrentConsentStore.setState({requests: []});
  });

  it('resolves true immediately without prompting when already enabled', async () => {
    settingsStorage.setTorrentEnabled(true);
    await expect(ensureTorrentEnabled('play')).resolves.toBe(true);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('returns false immediately on iOS without prompting', async () => {
    mockPlatformOS = 'ios';
    await expect(ensureTorrentEnabled('play')).resolves.toBe(false);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('persists enablement and syncs config for GitHub downloads', async () => {
    const pending = ensureTorrentEnabled('download');
    await flush();

    const [request] = useTorrentConsentStore.getState().requests;
    expect(request?.action).toBe('download');

    request.finish(true);
    await expect(pending).resolves.toBe(true);
    expect(settingsStorage.isTorrentEnabled()).toBe(true);
    expect(mockSyncConfig).toHaveBeenCalledTimes(1);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('leaves torrents disabled when user cancels', async () => {
    const pending = ensureTorrentEnabled('play');
    await flush();

    const [request] = useTorrentConsentStore.getState().requests;
    request.finish(false);

    await expect(pending).resolves.toBe(false);
    expect(settingsStorage.isTorrentEnabled()).toBe(false);
    expect(mockSyncConfig).not.toHaveBeenCalled();
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('only unlocks Play Store P2P when the playback prompt is accepted', async () => {
    mockIsPlayStore = true;
    await expect(ensureTorrentEnabled('download')).resolves.toBe(false);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
    expect(settingsStorage.hasPlayStoreP2pConsent()).toBe(false);

    const cancelled = ensureTorrentEnabled('play');
    const [first] = useTorrentConsentStore.getState().requests;
    expect(first.action).toBe('play');
    first.finish(false);
    await expect(cancelled).resolves.toBe(false);
    expect(settingsStorage.hasPlayStoreP2pConsent()).toBe(false);

    const accepted = ensureTorrentEnabled('play');
    const [second] = useTorrentConsentStore.getState().requests;
    second.finish(true);
    await expect(accepted).resolves.toBe(true);
    expect(settingsStorage.hasPlayStoreP2pConsent()).toBe(true);
    expect(settingsStorage.isTorrentEnabled()).toBe(true);
    await expect(ensureTorrentEnabled('play')).resolves.toBe(true);
    await expect(ensureTorrentEnabled('download')).resolves.toBe(true);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
    expect(mockSyncConfig).toHaveBeenCalledTimes(1);
  });

  it('keeps the Play Store switch unlocked after it is turned off without prompting again', async () => {
    mockIsPlayStore = true;
    const accepted = ensureTorrentEnabled('play');
    useTorrentConsentStore.getState().requests[0].finish(true);
    await accepted;

    settingsStorage.setTorrentEnabled(false);
    expect(settingsStorage.hasPlayStoreP2pConsent()).toBe(true);
    expect(settingsStorage.isTorrentEnabled()).toBe(false);
    await expect(ensureTorrentEnabled('play')).resolves.toBe(false);
    await expect(ensureTorrentEnabled('download')).resolves.toBe(false);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);

    settingsStorage.setTorrentEnabled(true);
    await expect(ensureTorrentEnabled('play')).resolves.toBe(true);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('settles concurrent callers from a single user confirmation', async () => {
    const first = ensureTorrentEnabled('play');
    const second = ensureTorrentEnabled('download');
    await flush();

    const requests = useTorrentConsentStore.getState().requests;
    expect(requests).toHaveLength(2);
    requests[0].finish(true);

    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
  });

  it('respects pre-aborted and mid-flight aborted AbortSignal', async () => {
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      ensureTorrentEnabled('play', {signal: preAborted.signal}),
    ).resolves.toBe(false);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);

    const controller = new AbortController();
    const pending = ensureTorrentEnabled('play', {signal: controller.signal});
    await flush();
    expect(useTorrentConsentStore.getState().requests).toHaveLength(1);

    controller.abort();
    await expect(pending).resolves.toBe(false);
    expect(useTorrentConsentStore.getState().requests).toHaveLength(0);
    expect(settingsStorage.isTorrentEnabled()).toBe(false);
  });
});
