import fs from 'fs';
import path from 'path';

const mockAddTorrent = jest.fn((..._args: unknown[]) => Promise.resolve({infoHash: ''}));
const mockClearStreamCache = jest.fn((..._args: unknown[]) => Promise.resolve(false));
const mockInitEngine = jest.fn((..._args: unknown[]) => Promise.resolve({streamPort: 8080}));
const mockSetTorrentConfig = jest.fn((..._args: unknown[]) => Promise.resolve(true));
const mockStopSession = jest.fn((..._args: unknown[]) => Promise.resolve(true));
const mockPauseTorrent = jest.fn((..._args: unknown[]) => Promise.resolve(true));
const mockResumeTorrent = jest.fn((..._args: unknown[]) => Promise.resolve(null));
const mockDeleteTorrent = jest.fn((..._args: unknown[]) => Promise.resolve(true));
const mockGetStats = jest.fn((..._args: unknown[]) =>
  Promise.resolve({
    state: 'WARP disconnected (paused)',
    progress: 0.5,
    downloadRate: 0,
    uploadRate: 0,
    numPeers: 0,
    numSeeds: 0,
    totalDone: 50,
    totalWanted: 100,
    hasMetadata: true,
  }),
);
const mockWaitForWarpReady = jest.fn((..._args: unknown[]) => Promise.resolve(true));

let mockTorrentEnabled = true;
let mockTorrentSeedingEnabled = true;
let mockTorrentRouteViaWarp = true;
let mockTorrentWarpKillSwitchEnabled = false;

jest.mock('react-native', () => ({
  Platform: {OS: 'android'},
  NativeModules: {
    TorrentModule: {
      initEngine: (...args: unknown[]) => mockInitEngine(...args),
      addTorrent: (...args: unknown[]) => mockAddTorrent(...args),
      clearStreamCache: (...args: unknown[]) => mockClearStreamCache(...args),
      setTorrentConfig: (...args: unknown[]) => mockSetTorrentConfig(...args),
      stopSession: (...args: unknown[]) => mockStopSession(...args),
      pauseTorrent: (...args: unknown[]) => mockPauseTorrent(...args),
      resumeTorrent: (...args: unknown[]) => mockResumeTorrent(...args),
      deleteTorrent: (...args: unknown[]) => mockDeleteTorrent(...args),
      getStats: (...args: unknown[]) => mockGetStats(...args),
    },
  },
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isTorrentEnabled: () => mockTorrentEnabled,
    isTorrentSeedingEnabled: () => mockTorrentSeedingEnabled,
    isTorrentRouteViaWarp: () => mockTorrentRouteViaWarp,
    isTorrentWarpKillSwitchEnabled: () => mockTorrentWarpKillSwitchEnabled,
  },
}));

jest.mock('../src/lib/services/warpService', () => ({
  waitForWarpReady: () => mockWaitForWarpReady(),
}));

import {
  base32ToHex,
  normalizeMagnetLink,
  torrentManager,
} from '../src/lib/torrentManager';
import {
  TorrentDisabledError,
  TorrentWarpKillSwitchError,
} from '../src/lib/torrentStream';

const HEX = '0123456789abcdef0123456789abcdef01234567';
const BASE32 = 'AERUKZ4JVPG66AJDIVTYTK6N54ASGRLH';

describe('base32ToHex', () => {
  it('decodes 20-byte info hashes', () => {
    expect(base32ToHex(BASE32)).toBe(HEX);
    expect(base32ToHex('AAAQEAYEAUDAOCAJBIFQYDIOB4IBCEQT')).toBe(
      '000102030405060708090a0b0c0d0e0f10111213',
    );
  });

  it('is case-insensitive', () => {
    expect(base32ToHex(BASE32.toLowerCase())).toBe(HEX);
  });
});

describe('normalizeMagnetLink', () => {
  it('rewrites a base32 btih to hex', () => {
    expect(
      normalizeMagnetLink(`magnet:?xt=urn:btih:${BASE32}&dn=Movie&tr=udp%3A`),
    ).toBe(`magnet:?xt=urn:btih:${HEX}&dn=Movie&tr=udp%3A`);
    expect(
      normalizeMagnetLink(
        `magnet:?dn=Movie&xt=urn:btih:${BASE32.toLowerCase()}`,
      ),
    ).toBe(`magnet:?dn=Movie&xt=urn:btih:${HEX}`);
  });

  it('leaves hex magnets and other inputs unchanged', () => {
    const hexMagnet = `magnet:?xt=urn:btih:${HEX.toUpperCase()}&dn=Movie`;
    expect(normalizeMagnetLink(hexMagnet)).toBe(hexMagnet);
    expect(normalizeMagnetLink('https://example.com/a.torrent')).toBe(
      'https://example.com/a.torrent',
    );
    expect(normalizeMagnetLink('/data/file.torrent')).toBe(
      '/data/file.torrent',
    );
  });
});

describe('torrentManager.addTorrent', () => {
  beforeEach(async () => {
    await torrentManager.stopSession();
    jest.clearAllMocks();
    mockTorrentEnabled = true;
    mockTorrentSeedingEnabled = true;
    mockTorrentRouteViaWarp = true;
    mockTorrentWarpKillSwitchEnabled = false;
    mockWaitForWarpReady.mockResolvedValue(true);
    mockInitEngine.mockResolvedValue({streamPort: 8080});
    mockAddTorrent.mockResolvedValue({infoHash: HEX});
  });

  it('passes a hex btih to the native module for base32 magnets', async () => {
    await torrentManager.addTorrent(`magnet:?xt=urn:btih:${BASE32}&dn=Movie`);
    expect(mockAddTorrent).toHaveBeenCalledWith(
      `magnet:?xt=urn:btih:${HEX}&dn=Movie`,
      null,
      null,
    );
  });

  it('rejects with TorrentDisabledError when torrenting is disabled', async () => {
    mockTorrentEnabled = false;
    await expect(
      torrentManager.addTorrent(`magnet:?xt=urn:btih:${HEX}&dn=Movie`),
    ).rejects.toBeInstanceOf(TorrentDisabledError);
    expect(mockAddTorrent).not.toHaveBeenCalled();
  });

  it('blocks addTorrent and resumeTorrent when WARP kill switch is enabled and WARP is disconnected', async () => {
    mockTorrentWarpKillSwitchEnabled = true;
    mockWaitForWarpReady.mockResolvedValue(false);

    await expect(
      torrentManager.addTorrent(`magnet:?xt=urn:btih:${HEX}&dn=Movie`),
    ).rejects.toBeInstanceOf(TorrentWarpKillSwitchError);
    expect(mockInitEngine).not.toHaveBeenCalled();
    expect(mockAddTorrent).not.toHaveBeenCalled();

    await expect(torrentManager.resumeTorrent(HEX)).rejects.toBeInstanceOf(
      TorrentWarpKillSwitchError,
    );
    expect(mockResumeTorrent).not.toHaveBeenCalled();
  });

  it('allows addTorrent and resumeTorrent when WARP kill switch is enabled and WARP is connected', async () => {
    mockTorrentWarpKillSwitchEnabled = true;
    mockWaitForWarpReady.mockResolvedValue(true);

    await expect(
      torrentManager.addTorrent(`magnet:?xt=urn:btih:${HEX}&dn=Movie`),
    ).resolves.toEqual({infoHash: HEX});
    expect(mockInitEngine).toHaveBeenCalledTimes(1);
    expect(mockAddTorrent).toHaveBeenCalledTimes(1);

    await expect(torrentManager.resumeTorrent(HEX)).resolves.toBeUndefined();
    expect(mockResumeTorrent).toHaveBeenCalledWith(HEX);
  });
});

describe('torrentManager session controls', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockTorrentEnabled = true;
    mockTorrentSeedingEnabled = false;
    mockTorrentRouteViaWarp = true;
    mockTorrentWarpKillSwitchEnabled = false;
  });

  it('syncs runtime config and stops session when torrents are disabled', async () => {
    await torrentManager.syncConfig();
    expect(mockSetTorrentConfig).toHaveBeenCalledWith(true, true, false);

    mockTorrentSeedingEnabled = true;
    mockTorrentWarpKillSwitchEnabled = true;
    await torrentManager.syncConfig();
    expect(mockSetTorrentConfig).toHaveBeenCalledWith(false, true, true);

    await torrentManager.stopSession();
    expect(mockStopSession).toHaveBeenCalledTimes(1);

    // pauseTorrent / deleteTorrent are safe no-ops after session stops
    await expect(torrentManager.pauseTorrent(HEX)).resolves.toBeUndefined();
    await expect(torrentManager.deleteTorrent(HEX)).resolves.toBeUndefined();
    expect(mockPauseTorrent).not.toHaveBeenCalled();
    expect(mockDeleteTorrent).not.toHaveBeenCalled();
  });

  it('allows getStats to report paused kill-switch state without re-running init', async () => {
    mockTorrentWarpKillSwitchEnabled = true;
    mockWaitForWarpReady.mockResolvedValueOnce(true);
    await torrentManager.init();
    mockWaitForWarpReady.mockClear();
    mockWaitForWarpReady.mockResolvedValue(false);

    const stats = await torrentManager.getStats(HEX);
    expect(stats.state).toBe('WARP disconnected (paused)');
    expect(mockWaitForWarpReady).not.toHaveBeenCalled();
  });

  it('enforces fail-closed kill switch primitives in Android TorrentModule.kt', () => {
    const kotlinSource = fs.readFileSync(
      path.join(
        __dirname,
        '..',
        'native-src',
        'android',
        'com',
        'vega',
        'TorrentModule.kt',
      ),
      'utf8',
    );
    expect(kotlinSource).toContain('class KillSwitchBlockedException');
    expect(kotlinSource).toContain('KILL_SWITCH_ERROR_CODE = "WARP_KILL_SWITCH"');
    expect(kotlinSource).toContain('fun isKillSwitchBlockedLocked()');
    expect(kotlinSource).toContain('sm.pause()');
    expect(kotlinSource).toContain('sm.resume()');
    expect(kotlinSource).toContain('lifecycleExecutor.execute');
    expect(kotlinSource).toContain('enable_incoming_tcp');
    expect(kotlinSource).toContain('enable_incoming_utp');
    expect(kotlinSource).not.toContain('upload_rate_limit.swigValue(), 1');
    expect(kotlinSource).toContain('upload_rate_limit.swigValue(), 0');
    expect(kotlinSource).toContain('unchoke_slots_limit.swigValue(), 0');
    expect(kotlinSource).toContain('allowed_fast_set_size.swigValue(), 0');
    expect(kotlinSource).toContain('active_seeds.swigValue(), 0');
    expect(kotlinSource).toMatch(
      /private fun checkStreams\(\)[\s\S]*?synchronized\(sessionLock\)\s*\{\s*if \(isKillSwitchBlockedLocked\(\)\) return/,
    );
  });
});

describe('torrentManager.clearStreamCache', () => {
  it('delegates to native TorrentModule.clearStreamCache', async () => {
    mockClearStreamCache.mockResolvedValueOnce(true);
    await expect(torrentManager.clearStreamCache()).resolves.toBe(true);
    expect(mockClearStreamCache).toHaveBeenCalledTimes(1);
  });

  it('returns false when native cleanup fails', async () => {
    mockClearStreamCache.mockRejectedValueOnce(new Error('disk error'));
    await expect(torrentManager.clearStreamCache()).resolves.toBe(false);
  });
});
