import {
  buildCarCatalog,
  buildCarHandoffPayload,
  normalizePlayableUri,
  parseCarProgressUpdates,
  reconcileCarProgress,
  sanitizeHeaders,
} from '../src/lib/androidAuto/carCatalog';
import type {LocalTitle} from '../src/lib/localContent/model';
import type {ContinueWatchingItem} from '../src/lib/zustand/continueWatchingStore';
import type {DownloadItem} from '../src/lib/zustand/downloadsStore';

function makeDownload(overrides: Partial<DownloadItem> = {}): DownloadItem {
  return {
    schemaVersion: 1,
    id: 'dl-1',
    title: 'Sample Episode',
    showName: 'Sample Show',
    episodeName: 'Episode 1',
    seasonTitle: 'Season 1',
    type: 'series',
    url: 'https://cdn.example.com/ep1.mp4',
    sourceLink: 'ep-1-src',
    infoUrl: 'show-1',
    provider: 'safe-provider',
    sourceType: 'http',
    isTorrent: false,
    filePath: '/storage/emulated/0/Download/ep1.mp4',
    totalBytes: 1000,
    downloadedBytes: 1000,
    speed: 0,
    status: 'completed',
    canPause: false,
    canResume: false,
    createdAt: 100,
    updatedAt: 200,
    completedAt: 300,
    ...overrides,
  };
}

function makeCw(overrides: Partial<ContinueWatchingItem> = {}): ContinueWatchingItem {
  return {
    id: 'cw-1',
    title: 'Sample Show',
    episodeTitle: 'Episode 1',
    seasonTitle: 'Season 1',
    episode: {title: 'Episode 1', link: 'https://provider.example/watch/1', sourceLink: 'ep-1-src'},
    type: 'series',
    providerValue: 'safe-provider',
    infoUrl: 'show-1',
    position: 120,
    duration: 1800,
    updatedAt: 500,
    ...overrides,
  };
}

function makeLocalTitle(overrides: Partial<LocalTitle> = {}): LocalTitle {
  return {
    id: 'local-show',
    rootUri: 'content://tree/root',
    folderUri: 'content://tree/show',
    name: 'Local Show',
    useMetadataTitles: false,
    episodes: [
      {
        uri: 'content://tree/show/s01e01.mkv',
        name: 'S01E01.mkv',
        folder: 'Season 1',
        season: 1,
        episode: 1,
      },
    ],
    ...overrides,
  };
}

describe('carCatalog', () => {
  test('normalizePlayableUri validates schemes and normalizes absolute paths', () => {
    expect(normalizePlayableUri('/sdcard/Movies/a.mp4')).toBe('file:///sdcard/Movies/a.mp4');
    expect(normalizePlayableUri('content://media/external/video/1')).toBe('content://media/external/video/1');
    expect(normalizePlayableUri('https://example.com/v.m3u8')).toBe('https://example.com/v.m3u8');
    expect(normalizePlayableUri('magnet:?xt=urn:btih:abc')).toBeNull();
    expect(normalizePlayableUri(['javascript', 'alert(1)'].join(':'))).toBeNull();
    expect(normalizePlayableUri('https://example.com/a\nb')).toBeNull();
    expect(normalizePlayableUri('   ')).toBeNull();
  });

  test('sanitizeHeaders drops invalid entries and CRLF values', () => {
    expect(
      sanitizeHeaders({
        Referer: 'https://example.com',
        Bad: 'a\r\nb',
        '': 'value',
        Empty: '   ',
      }),
    ).toEqual({Referer: 'https://example.com'});
  });

  test('buildCarCatalog includes completed offline downloads, local SAF files, and direct-media CW only', () => {
    const snapshot = buildCarCatalog({
      downloads: {
        ok: makeDownload({finalDocumentUri: 'content://downloads/ep1.mp4'}),
        sub: makeDownload({id: 'sub-1', isSubtitle: true}),
        torrent: makeDownload({id: 'tor-1', sourceType: 'torrent', isTorrent: true}),
        downloading: makeDownload({id: 'inc-1', status: 'downloading'}),
        adult: makeDownload({id: 'adult-1', provider: 'adult-provider'}),
      },
      localTitles: [
        makeLocalTitle({
          playback: {
            episodeUri: 'content://tree/show/s01e01.mkv',
            position: 45,
            duration: 600,
            updatedAt: 900,
          },
        }),
      ],
      continueWatching: [
        makeCw(),
        makeCw({
          id: 'cw-page-only',
          infoUrl: 'show-2',
          episode: {title: 'HTML Page', link: 'https://site.example/show/ep-2'},
        }),
        makeCw({
          id: 'cw-direct',
          infoUrl: 'show-3',
          episode: {title: 'Direct HLS', link: 'https://cdn.example/live/ep3.m3u8'},
          position: 30,
          duration: 300,
          updatedAt: 800,
        }),
        makeCw({
          id: 'cw-adult',
          providerValue: 'adult-provider',
          infoUrl: 'show-4',
          episode: {title: 'Adult', link: 'https://cdn.example/adult.mp4'},
        }),
      ],
      readProgress: () => null,
      isAdultProvider: provider => provider === 'adult-provider',
      hideAdult: true,
      now: 1000,
    });

    expect(snapshot.version).toBe(1);
    expect(snapshot.generatedAt).toBe(1000);
    expect(snapshot.items.map(i => i.id)).toEqual([
      'dl:dl-1',
      'local:local-show:content://tree/show/s01e01.mkv',
      'cw:cw-direct:https://cdn.example/live/ep3.m3u8',
    ]);

    const dl = snapshot.items[0];
    expect(dl.uri).toBe('content://downloads/ep1.mp4');
    expect(dl.positionMs).toBe(120000);
    expect(dl.durationMs).toBe(1800000);
    expect(dl.headers).toBeUndefined();

    const local = snapshot.items[1];
    expect(local.positionMs).toBe(45000);
    expect(local.durationMs).toBe(600000);
  });

  test('buildCarHandoffPayload skips live, adult, and invalid URIs', () => {
    expect(
      buildCarHandoffPayload({
        itemId: 'x',
        title: 'Live',
        uri: 'https://cdn.example/live.m3u8',
        source: 'continueWatching',
        positionSeconds: 10,
        durationSeconds: 0,
        isLive: true,
      }),
    ).toBeNull();

    expect(
      buildCarHandoffPayload({
        itemId: 'x',
        title: 'Adult',
        uri: 'https://cdn.example/video.mp4',
        source: 'continueWatching',
        positionSeconds: 10,
        durationSeconds: 100,
        isAdult: true,
      }),
    ).toBeNull();

    const payload = buildCarHandoffPayload({
      itemId: 'cw:1',
      title: 'Movie',
      uri: 'https://cdn.example/movie.m3u8',
      headers: {Referer: 'https://cdn.example/'},
      source: 'continueWatching',
      positionSeconds: 999,
      durationSeconds: 100,
      now: 1234,
    });
    expect(payload?.positionMs).toBe(100000);
    expect(payload?.headers).toEqual({Referer: 'https://cdn.example/'});
    expect(payload?.mimeType).toBe('application/x-mpegURL');
  });

  test('reconcileCarProgress applies only newer valid entries', () => {
    const updateCW = jest.fn();
    const saveLocal = jest.fn();
    const setStored = jest.fn();

    const updates = parseCarProgressUpdates(
      JSON.stringify([
        {
          itemId: 'local:local-show:content://tree/show/s01e01.mkv',
          source: 'local',
          uri: 'content://tree/show/s01e01.mkv',
          localTitleId: 'local-show',
          positionMs: 120000,
          durationMs: 600000,
          updatedAt: 2000,
        },
        {
          itemId: 'dl:dl-1',
          source: 'download',
          uri: 'content://downloads/ep1.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-1-src',
          positionMs: 60000,
          durationMs: 1800000,
          updatedAt: 400, // older than cw.updatedAt (500) -> ignored
        },
        {
          itemId: 'dl:dl-1',
          source: 'download',
          uri: 'content://downloads/ep1.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-1-src',
          positionMs: 300000,
          durationMs: 1800000,
          updatedAt: 2500,
        },
        {broken: true},
      ]),
    );

    expect(updates).toHaveLength(3);
    const applied = reconcileCarProgress(updates, {
      continueWatching: [makeCw({updatedAt: 500})],
      localTitles: [
        makeLocalTitle({
          playback: {
            episodeUri: 'content://tree/show/s01e01.mkv',
            position: 45,
            duration: 600,
            updatedAt: 900,
          },
        }),
      ],
      updateContinueWatchingProgress: updateCW,
      saveLocalPlayback: saveLocal,
      setStoredProgress: setStored,
    });

    expect(applied).toBe(2);
    expect(saveLocal).toHaveBeenCalledWith(
      'local-show',
      'content://tree/show/s01e01.mkv',
      120,
      600,
    );
    expect(updateCW).toHaveBeenCalledTimes(1);
    expect(updateCW).toHaveBeenCalledWith(
      'cw-1',
      300,
      1800,
      expect.objectContaining({sourceLink: 'ep-1-src'}),
    );
    expect(setStored).toHaveBeenCalledTimes(2);
  });
});
