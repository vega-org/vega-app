import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('../src/lib/storage/StorageService', () => {
  const store = new Map<string, string | number>();
  return {
    __mockStorage: store,
    registerStorageClearHook: () => {},
    mainStorage: {
      getString: (key: string) => {
        const value = store.get(key);
        return typeof value === 'string' ? value : undefined;
      },
      setString: (key: string, value: string) => {
        store.set(key, value);
      },
      getNumber: (key: string) => {
        const value = store.get(key);
        return typeof value === 'number' ? value : undefined;
      },
      setNumber: (key: string, value: number) => {
        store.set(key, value);
      },
    },
  };
});

import {
  loadCachedRemoteDefaults,
  parseRemoteDefaults,
  refreshRemoteDefaults,
  shouldRefreshRemoteDefaults,
} from '../src/lib/services/remoteDefaults';
import {SettingsKeys} from '../src/lib/storage/SettingsStorage';
import {
  getDefaultOverride,
  setDefaultOverrides,
} from '../src/lib/storage/defaultOverrides';

const mockStorage: Map<string, string | number> = (
  require('../src/lib/storage/StorageService') as {
    __mockStorage: Map<string, string | number>;
  }
).__mockStorage;

const VALUES_KEY = 'remoteDefaults:values';
const FETCHED_AT_KEY = 'remoteDefaults:fetchedAt';
const HOUR_MS = 60 * 60 * 1000;

describe('remoteDefaults', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    mockStorage.clear();
    setDefaultOverrides({});
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    global.fetch = originalFetch;
  });

  describe('parseRemoteDefaults', () => {
    it('parses valid defaults and drops unknown, blocked, wrong-type, and oversized entries', () => {
      const payload: unknown = JSON.parse(
        JSON.stringify({
          defaults: {
            [SettingsKeys.HAPTIC_FEEDBACK]: false,
            [SettingsKeys.SEEK_INTERVAL]: 15,
            [SettingsKeys.PRIMARY_COLOR]: '#FF5500',
            unknownSettingKey: true,
            constructor: 'bad',
            prototype: 123,
            [SettingsKeys.AUTO_DOWNLOAD]: {enabled: true},
            [SettingsKeys.CUSTOM_COLOR]: '',
            [SettingsKeys.TMDB_API_KEY]: 'x'.repeat(501),
            [SettingsKeys.PLAYBACK_SPEED]: null,
            [SettingsKeys.EXCLUDED_QUALITIES]: ['480p'],
          },
        }),
      );

      expect(parseRemoteDefaults(payload)).toEqual({
        [SettingsKeys.HAPTIC_FEEDBACK]: false,
        [SettingsKeys.SEEK_INTERVAL]: 15,
        [SettingsKeys.PRIMARY_COLOR]: '#FF5500',
      });
    });

    it('drops prototype keys and never-defaultable settings', () => {
      const payload = JSON.parse(
        '{"defaults":{' +
          '"__proto__":{"polluted":true},' +
          `"${SettingsKeys.TELEMETRY_OPT_IN}":true,` +
          `"${SettingsKeys.VERIFICATION_WINDOWS}":"allow",` +
          `"${SettingsKeys.BYEDPI_CMD_ARGS}":"--dns 1.1.1.1",` +
          `"${SettingsKeys.TMDB_API_KEY}":"key",` +
          `"${SettingsKeys.DOWNLOAD_LOCATION}":"/sdcard/x",` +
          `"${SettingsKeys.PROVIDER_ORDER}":"a,b",` +
          `"${SettingsKeys.HAPTIC_FEEDBACK}":true` +
          '}}',
      );

      expect(parseRemoteDefaults(payload)).toEqual({
        [SettingsKeys.HAPTIC_FEEDBACK]: true,
      });
      expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    });

    it('drops non-finite numbers', () => {
      expect(
        parseRemoteDefaults({
          defaults: {
            [SettingsKeys.SEEK_INTERVAL]: Number.NaN,
            [SettingsKeys.PLAYBACK_SPEED]: Number.POSITIVE_INFINITY,
            [SettingsKeys.FORWARD_BUFFER_MB]: 64,
          },
        }),
      ).toEqual({
        [SettingsKeys.FORWARD_BUFFER_MB]: 64,
      });
    });

    it('accepts direct boolean preference keys while dropping array, launcher icon, and external app keys', () => {
      expect(
        parseRemoteDefaults({
          defaults: {
            disableDrawer: true,
            showRecentlyWatched: false,
            useExternalPlayer: true,
            alwaysExternalDownloader: false,
            [SettingsKeys.LAUNCHER_ICON]: 'blue',
            [SettingsKeys.EXCLUDED_QUALITIES]: '480p',
            externalPlayerApp: 'org.videolan.vlc',
            externalDownloaderApp: 'com.dv.adm',
          },
        }),
      ).toEqual({
        disableDrawer: true,
        showRecentlyWatched: false,
        useExternalPlayer: true,
        alwaysExternalDownloader: false,
      });
    });

    it('returns undefined when defaults is missing or not an object', () => {
      expect(parseRemoteDefaults(null)).toBeUndefined();
      expect(parseRemoteDefaults({})).toBeUndefined();
      expect(parseRemoteDefaults({defaults: null})).toBeUndefined();
      expect(parseRemoteDefaults({defaults: []})).toBeUndefined();
      expect(parseRemoteDefaults({defaults: 'bad'})).toBeUndefined();
    });
  });

  describe('shouldRefreshRemoteDefaults', () => {
    it('returns false when fetched 1 hour ago, true when 13 hours ago, true on clock skew, and true when absent', () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);

      expect(shouldRefreshRemoteDefaults()).toBe(true);

      mockStorage.set(FETCHED_AT_KEY, now - HOUR_MS);
      expect(shouldRefreshRemoteDefaults()).toBe(false);

      mockStorage.set(FETCHED_AT_KEY, now + HOUR_MS);
      expect(shouldRefreshRemoteDefaults()).toBe(true);

      mockStorage.set(FETCHED_AT_KEY, now - 13 * HOUR_MS);
      expect(shouldRefreshRemoteDefaults()).toBe(true);
    });
  });

  describe('loadCachedRemoteDefaults', () => {
    it('applies cached values and drops invalid entries', () => {
      mockStorage.set(
        VALUES_KEY,
        JSON.stringify({
          [SettingsKeys.HAPTIC_FEEDBACK]: false,
          [SettingsKeys.BYEDPI_CMD_ARGS]: '--evil',
          unknownKey: true,
        }),
      );

      loadCachedRemoteDefaults();

      expect(getDefaultOverride(SettingsKeys.HAPTIC_FEEDBACK)).toBe(false);
      expect(getDefaultOverride(SettingsKeys.BYEDPI_CMD_ARGS)).toBeUndefined();
      expect(getDefaultOverride('unknownKey')).toBeUndefined();
    });

    it('clears overrides when the cache is missing or corrupt', () => {
      setDefaultOverrides({[SettingsKeys.HAPTIC_FEEDBACK]: true});

      mockStorage.set(VALUES_KEY, 'not json');
      loadCachedRemoteDefaults();

      expect(getDefaultOverride(SettingsKeys.HAPTIC_FEEDBACK)).toBeUndefined();
    });
  });

  describe('refreshRemoteDefaults', () => {
    it('skips fetch when cached defaults are fresh', async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);
      mockStorage.set(FETCHED_AT_KEY, now - HOUR_MS);

      const mockFetch = jest.fn<typeof fetch>();
      global.fetch = mockFetch;

      await expect(refreshRemoteDefaults()).resolves.toEqual([]);

      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('returns changed keys, returns empty on unchanged payload, and reports removed keys when cleared', async () => {
      let now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockImplementation(() => now);
      mockStorage.set(FETCHED_AT_KEY, now - 13 * HOUR_MS);

      const initialPayload = JSON.stringify({
        defaults: {
          [SettingsKeys.HAPTIC_FEEDBACK]: false,
          [SettingsKeys.SEEK_INTERVAL]: 20,
          unknownKey: 'ignored',
        },
      });
      const mockFetch = jest
        .fn<typeof fetch>()
        .mockResolvedValueOnce({
          ok: true,
          text: async () => initialPayload,
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          text: async () => initialPayload,
        } as Response)
        .mockResolvedValueOnce({
          ok: true,
          text: async () => JSON.stringify({defaults: {}}),
        } as Response);
      global.fetch = mockFetch;

      const firstChanged = await refreshRemoteDefaults();
      expect(firstChanged.sort()).toEqual([
        SettingsKeys.HAPTIC_FEEDBACK,
        SettingsKeys.SEEK_INTERVAL,
      ]);
      expect(mockStorage.get(VALUES_KEY)).toBe(
        JSON.stringify({
          [SettingsKeys.HAPTIC_FEEDBACK]: false,
          [SettingsKeys.SEEK_INTERVAL]: 20,
        }),
      );
      expect(mockStorage.get(FETCHED_AT_KEY)).toBe(now);
      expect(getDefaultOverride(SettingsKeys.HAPTIC_FEEDBACK)).toBe(false);
      expect(getDefaultOverride(SettingsKeys.SEEK_INTERVAL)).toBe(20);

      now += 13 * HOUR_MS;
      await expect(refreshRemoteDefaults()).resolves.toEqual([]);

      now += 13 * HOUR_MS;
      const clearedChanged = await refreshRemoteDefaults();
      expect(clearedChanged.sort()).toEqual([
        SettingsKeys.HAPTIC_FEEDBACK,
        SettingsKeys.SEEK_INTERVAL,
      ]);
      expect(getDefaultOverride(SettingsKeys.HAPTIC_FEEDBACK)).toBeUndefined();
      expect(getDefaultOverride(SettingsKeys.SEEK_INTERVAL)).toBeUndefined();
      expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it('deduplicates concurrent in-flight refreshRemoteDefaults calls', async () => {
      const now = 1_700_000_000_000;
      jest.spyOn(Date, 'now').mockReturnValue(now);

      let resolveFetch!: (res: Response) => void;
      const pendingResponse = new Promise<Response>(resolve => {
        resolveFetch = resolve;
      });
      const mockFetch = jest
        .fn<typeof fetch>()
        .mockReturnValue(pendingResponse);
      global.fetch = mockFetch;

      const firstPromise = refreshRemoteDefaults();
      const secondPromise = refreshRemoteDefaults();

      expect(mockFetch).toHaveBeenCalledTimes(1);

      resolveFetch({
        ok: true,
        text: async () =>
          JSON.stringify({defaults: {[SettingsKeys.HAPTIC_FEEDBACK]: true}}),
      } as Response);

      const [firstResult, secondResult] = await Promise.all([
        firstPromise,
        secondPromise,
      ]);
      expect(firstResult).toEqual([SettingsKeys.HAPTIC_FEEDBACK]);
      expect(secondResult).toEqual([SettingsKeys.HAPTIC_FEEDBACK]);
    });

    it('leaves cached values and timestamp untouched when fetch rejects', async () => {
      const now = 1_700_000_000_000;
      const previousFetchedAt = now - 13 * HOUR_MS;
      const previousValues = JSON.stringify({
        [SettingsKeys.HAPTIC_FEEDBACK]: true,
      });
      jest.spyOn(Date, 'now').mockReturnValue(now);
      mockStorage.set(FETCHED_AT_KEY, previousFetchedAt);
      mockStorage.set(VALUES_KEY, previousValues);

      const mockFetch = jest
        .fn<typeof fetch>()
        .mockRejectedValue(new Error('Network offline'));
      global.fetch = mockFetch;

      await expect(refreshRemoteDefaults()).resolves.toEqual([]);

      expect(mockStorage.get(VALUES_KEY)).toBe(previousValues);
      expect(mockStorage.get(FETCHED_AT_KEY)).toBe(previousFetchedAt);
    });

    it('blocks remote overrides for torrent safety settings', () => {
      expect(
        parseRemoteDefaults({
          defaults: {
            [SettingsKeys.TORRENT_ENABLED]: true,
            [SettingsKeys.TORRENT_SEEDING_ENABLED]: true,
            [SettingsKeys.TORRENT_ROUTE_VIA_WARP]: false,
            [SettingsKeys.TORRENT_WARP_KILL_SWITCH]: false,
          },
        }),
      ).toEqual({});
    });
  });
});
