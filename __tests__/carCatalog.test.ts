import {
  buildCarCatalog,
  buildCarHandoffPayload,
  getDownloadCarGroup,
  getLocalCarGroup,
  normalizePlayableUri,
  parseCarProgressUpdates,
  reconcileCarProgress,
  sanitizeHeaders,
} from '../src/lib/car/carCatalog';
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

    expect(
      buildCarHandoffPayload({
        itemId: 'x',
        title: 'DRM Stream',
        uri: 'https://cdn.example/video.mpd',
        source: 'continueWatching',
        positionSeconds: 10,
        durationSeconds: 100,
        hasDrm: true,
      }),
    ).toBeNull();

    expect(
      buildCarHandoffPayload({
        itemId: 'x',
        title: 'Remote Torrent',
        uri: 'https://tracker.example/movie.torrent?token=abc',
        source: 'continueWatching',
        positionSeconds: 10,
        durationSeconds: 100,
      }),
    ).toBeNull();

    expect(
      buildCarHandoffPayload({
        itemId: 'dl:legacy',
        title: 'Legacy Local File',
        uri: 'file:///storage/emulated/0/Download/movie.torrent',
        source: 'download',
        positionSeconds: 10,
        durationSeconds: 100,
      }),
    ).not.toBeNull();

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

  test('buildCarCatalog omits compatibility-only formats when excludeCompatibilityFormats is enabled', () => {
    const snapshot = buildCarCatalog({
      downloads: {
        mp4: makeDownload({
          id: 'dl-mp4',
          filePath: '/storage/emulated/0/Download/ep1.mp4',
          videoType: 'mp4',
        }),
        mkvByExt: makeDownload({
          id: 'dl-mkv-ext',
          filePath: '/storage/emulated/0/Download/ep2.mkv',
        }),
        mkvByType: makeDownload({
          id: 'dl-mkv-type',
          filePath: '/storage/emulated/0/Download/ep3',
          videoType: 'video/x-matroska',
        }),
        dash: makeDownload({
          id: 'dl-dash',
          filePath: '/storage/emulated/0/Download/ep4.mpd',
          videoType: 'mpd',
        }),
      },
      localTitles: [
        makeLocalTitle({
          episodes: [
            {
              uri: 'file:///docs/s01e01.mkv',
              name: 'S01E01.mkv',
              folder: 'Season 1',
              season: 1,
              episode: 1,
            },
            {
              uri: 'file:///docs/s01e02.mp4',
              name: 'S01E02.mp4',
              folder: 'Season 1',
              season: 1,
              episode: 2,
            },
          ],
        }),
      ],
      continueWatching: [
        makeCw({
          id: 'cw-hls',
          infoUrl: 'show-hls',
          episode: {title: 'HLS', link: 'https://cdn.example/ep1.m3u8'},
        }),
        makeCw({
          id: 'cw-webm',
          infoUrl: 'show-webm',
          episode: {title: 'WebM', link: 'https://cdn.example/ep2.webm'},
        }),
      ],
      readProgress: () => null,
      excludeCompatibilityFormats: true,
      now: 1000,
    });

    expect(snapshot.items.map(i => i.id)).toEqual([
      'dl:dl-mp4',
      'local:local-show:file:///docs/s01e02.mp4',
      'cw:cw-hls:https://cdn.example/ep1.m3u8',
    ]);
  });

  test('reconcileCarProgress saves externally opened videos by URI', () => {
    const uri = 'content://media/external/video/1';
    const latest = {
      itemId: `local:file:${uri}`,
      source: 'local' as const,
      uri,
      episodeIdentity: uri,
      positionMs: 120000,
      durationMs: 600000,
      updatedAt: 2000,
    };
    const setStoredProgress = jest.fn();
    const saveLocalPlayback = jest.fn();
    const updateContinueWatchingProgress = jest.fn();
    const onApplied = jest.fn();

    expect(
      reconcileCarProgress(
        [
          latest,
          {...latest, positionMs: 90000, updatedAt: 1000},
          {...latest, uri: 'invalid-uri', updatedAt: 3000},
        ],
        {
          continueWatching: [makeCw({episode: {title: 'Opened video', link: uri}})],
          localTitles: [],
          updateContinueWatchingProgress,
          saveLocalPlayback,
          setStoredProgress,
          onApplied,
        },
      ),
    ).toBe(1);
    expect(setStoredProgress).toHaveBeenCalledTimes(1);
    expect(setStoredProgress).toHaveBeenCalledWith(uri, 120, 600);
    expect(onApplied).toHaveBeenCalledWith(latest);
    expect(saveLocalPlayback).not.toHaveBeenCalled();
    expect(updateContinueWatchingProgress).not.toHaveBeenCalled();
  });

  test('reconcileCarProgress compares local resume recency across episode changes', () => {
    const updateCW = jest.fn();
    const saveLocal = jest.fn();
    const setStored = jest.fn();
    const onApplied = jest.fn();

    const localTitle = makeLocalTitle({
      episodes: [
        {
          uri: 'content://tree/show/s01e01.mkv',
          name: 'S01E01.mkv',
          folder: 'Season 1',
          season: 1,
          episode: 1,
        },
        {
          uri: 'content://tree/show/s01e02.mkv',
          name: 'S01E02.mkv',
          folder: 'Season 1',
          season: 1,
          episode: 2,
        },
      ],
      playback: {
        episodeUri: 'content://tree/show/s01e02.mkv',
        position: 90,
        duration: 600,
        updatedAt: 5000,
      },
    });

    const applied = reconcileCarProgress(
      [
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
          itemId: 'local:local-show:content://tree/show/s01e02.mkv',
          source: 'local',
          uri: 'content://tree/show/s01e02.mkv',
          localTitleId: 'local-show',
          positionMs: 300000,
          durationMs: 600000,
          updatedAt: 7000,
        },
        {
          itemId: 'local:local-show:content://tree/show/s01e01.mkv',
          source: 'local',
          uri: 'content://tree/show/s01e01.mkv',
          localTitleId: 'local-show',
          positionMs: 400000,
          durationMs: 600000,
          updatedAt: 6000,
        },
      ],
      {
        continueWatching: [],
        localTitles: [localTitle],
        updateContinueWatchingProgress: updateCW,
        saveLocalPlayback: saveLocal,
        setStoredProgress: setStored,
        onApplied,
      },
    );

    expect(applied).toBe(1);
    expect(saveLocal).toHaveBeenCalledTimes(1);
    expect(saveLocal).toHaveBeenCalledWith(
      'local-show',
      'content://tree/show/s01e02.mkv',
      300,
      600,
    );
    expect(setStored).toHaveBeenCalledTimes(1);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(onApplied).toHaveBeenCalledWith(
      expect.objectContaining({updatedAt: 7000}),
    );
  });

  test('reconcileCarProgress updates show history when car playback changes episodes', () => {
    const updateCW = jest.fn();
    const upsertCW = jest.fn();
    const saveLocal = jest.fn();
    const setStored = jest.fn();
    const onApplied = jest.fn();

    const dlEp2 = makeDownload({
      id: 'dl-2',
      episodeName: 'Episode 2',
      seasonTitle: 'Season 2',
      sourceLink: 'ep-2-src',
      finalDocumentUri: 'content://downloads/ep2.mp4',
    });

    const applied = reconcileCarProgress(
      [
        {
          itemId: 'dl:dl-2',
          source: 'download',
          uri: 'content://downloads/ep2.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-2-src',
          positionMs: 100000,
          durationMs: 1800000,
          updatedAt: 400, // older than cw.updatedAt (500) -> ignored
        },
        {
          itemId: 'dl:dl-2',
          source: 'download',
          uri: 'content://downloads/ep2.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-2-src',
          positionMs: 300000,
          durationMs: 1800000,
          updatedAt: 2500,
        },
        {
          itemId: 'dl:dl-2',
          source: 'download',
          uri: 'content://downloads/ep2.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-2-src',
          positionMs: 420000,
          durationMs: 1800000,
          updatedAt: 3000,
        },
      ],
      {
        continueWatching: [makeCw({updatedAt: 500})],
        localTitles: [],
        downloads: {'dl-2': dlEp2},
        updateContinueWatchingProgress: updateCW,
        upsertContinueWatchingItem: upsertCW,
        saveLocalPlayback: saveLocal,
        setStoredProgress: setStored,
        onApplied,
      },
    );

    expect(applied).toBe(2);
    expect(upsertCW).toHaveBeenCalledTimes(1);
    expect(upsertCW).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'cw-1',
        episodeTitle: 'Episode 2',
        seasonTitle: 'Season 2',
        episode: {
          title: 'Episode 2',
          link: 'content://downloads/ep2.mp4',
          sourceLink: 'ep-2-src',
        },
        position: 300,
        duration: 1800,
        updatedAt: 2500,
      }),
    );
    expect(updateCW).toHaveBeenCalledTimes(1);
    expect(updateCW).toHaveBeenCalledWith(
      'cw-1',
      420,
      1800,
      expect.objectContaining({sourceLink: 'ep-2-src'}),
    );
    expect(setStored).toHaveBeenCalledTimes(2);
    expect(onApplied).toHaveBeenCalledTimes(2);
  });

  test('buildCarCatalog omits watched continueWatching movies and resets watched resume positions', () => {
    const snapshot = buildCarCatalog({
      downloads: {
        dlDone: makeDownload({
          id: 'dl-done',
          sourceLink: 'ep-done',
          finalDocumentUri: 'content://downloads/done.mp4',
        }),
      },
      localTitles: [
        makeLocalTitle({
          playback: {
            episodeUri: 'content://tree/show/s01e01.mkv',
            position: 600,
            duration: 600,
            updatedAt: 900,
          },
        }),
      ],
      continueWatching: [
        makeCw({
          id: 'cw-movie-done',
          type: 'movie',
          infoUrl: 'movie-1',
          episode: {title: 'Movie', link: 'https://cdn.example/movie.mp4'},
          position: 5400,
          duration: 5400,
          updatedAt: 1000,
        }),
        makeCw({
          id: 'cw-series-done',
          type: 'series',
          infoUrl: 'show-2',
          episode: {title: 'Ep Last', link: 'https://cdn.example/last.mp4'},
          position: 1800,
          duration: 1800,
          updatedAt: 1100,
        }),
      ],
      readProgress: key =>
        key === 'ep-done' ? {position: 1750, duration: 1800} : null,
      now: 2000,
    });

    expect(snapshot.items.map(i => i.id)).toEqual([
      'dl:dl-done',
      'local:local-show:content://tree/show/s01e01.mkv',
      'cw:cw-series-done:https://cdn.example/last.mp4',
    ]);
    expect(snapshot.items.map(i => i.positionMs)).toEqual([0, 0, 0]);
  });

  test('reconcileCarProgress advances completed series episodes via finishContinueWatchingEpisode', () => {
    const updateCW = jest.fn();
    const finishCW = jest.fn(() => true);
    const saveLocal = jest.fn();
    const setStored = jest.fn();

    const dlEp1 = makeDownload({
      id: 'dl-1',
      episodeName: 'Episode 1',
      seasonTitle: 'Season 1',
      sourceLink: 'ep-1-src',
      finalDocumentUri: 'content://downloads/ep1.mp4',
    });
    const dlEp2 = makeDownload({
      id: 'dl-2',
      episodeName: 'Episode 2',
      seasonTitle: 'Season 1',
      sourceLink: 'ep-2-src',
      finalDocumentUri: 'content://downloads/ep2.mp4',
    });

    const applied = reconcileCarProgress(
      [
        {
          itemId: 'dl:dl-1',
          source: 'download',
          uri: 'content://downloads/ep1.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-1-src',
          positionMs: 1800000,
          durationMs: 1800000,
          updatedAt: 2000,
        },
        {
          itemId: 'dl:dl-2',
          source: 'download',
          uri: 'content://downloads/ep2.mp4',
          providerValue: 'safe-provider',
          infoUrl: 'show-1',
          episodeIdentity: 'ep-2-src',
          positionMs: 120000,
          durationMs: 1800000,
          updatedAt: 2500,
        },
      ],
      {
        continueWatching: [makeCw({updatedAt: 500})],
        localTitles: [],
        downloads: {'dl-1': dlEp1, 'dl-2': dlEp2},
        updateContinueWatchingProgress: updateCW,
        finishContinueWatchingEpisode: finishCW,
        readProgress: key =>
          key === 'ep-2-src' ? {position: 45, duration: 1800} : null,
        saveLocalPlayback: saveLocal,
        setStoredProgress: setStored,
      },
    );

    expect(applied).toBe(2);
    expect(finishCW).toHaveBeenCalledTimes(1);
    expect(finishCW).toHaveBeenCalledWith(
      'cw-1',
      expect.objectContaining({sourceLink: 'ep-1-src'}),
      expect.objectContaining({
        title: 'Episode 2',
        link: 'content://downloads/ep2.mp4',
        sourceLink: 'ep-2-src',
      }),
      {position: 45, duration: 1800},
    );
    expect(updateCW).toHaveBeenCalledTimes(2);
    expect(updateCW).toHaveBeenLastCalledWith(
      'cw-1',
      120,
      1800,
      expect.objectContaining({sourceLink: 'ep-2-src'}),
    );
  });

  test('buildCarCatalog namespaces downloaded series groupId by provider and infoUrl', () => {
    const snapshot = buildCarCatalog({
      downloads: {
        a1: makeDownload({
          id: 'a1',
          provider: 'provider-a',
          infoUrl: 'show-1',
          showName: 'Dune',
          episodeName: 'Ep 1',
        }),
        a2: makeDownload({
          id: 'a2',
          provider: 'provider-a',
          infoUrl: 'show-1',
          showName: 'Dune',
          episodeName: 'Ep 2',
        }),
        b1: makeDownload({
          id: 'b1',
          provider: 'provider-b',
          infoUrl: 'show-1',
          showName: 'Dune',
          episodeName: 'Ep 1',
        }),
        aOther: makeDownload({
          id: 'a-other',
          provider: 'provider-a',
          infoUrl: 'show-2',
          showName: 'Dune',
          episodeName: 'Ep 1',
        }),
      },
      localTitles: [],
      continueWatching: [],
      readProgress: () => null,
      now: 1000,
    });

    const byId = new Map(snapshot.items.map(item => [item.id, item.groupId]));
    expect(byId.get('dl:a1')).toBeTruthy();
    expect(byId.get('dl:a1')).toBe(byId.get('dl:a2'));
    expect(byId.get('dl:b1')).not.toBe(byId.get('dl:a1'));
    expect(byId.get('dl:a-other')).not.toBe(byId.get('dl:a1'));
    expect(byId.get('dl:b1')).not.toBe(byId.get('dl:a-other'));
  });

  test('propagates and applies configured watchedFraction in snapshots', () => {
    const highThreshold = buildCarCatalog({
      downloads: {
        d1: makeDownload({id: 'd1', sourceLink: 'ep-90'}),
      },
      localTitles: [],
      continueWatching: [],
      readProgress: key =>
        key === 'ep-90' ? {position: 900, duration: 1000} : null,
      watchedFraction: 0.95,
      now: 1000,
    });
    expect(highThreshold.watchedFraction).toBe(0.95);
    expect(highThreshold.items[0].positionMs).toBe(900_000);

    const clamped = buildCarCatalog({
      downloads: {},
      localTitles: [],
      continueWatching: [],
      readProgress: () => null,
      watchedFraction: 1.5,
      now: 1000,
    });
    expect(clamped.watchedFraction).toBe(0.95);
  });

  test('reconciles normalized file:// local progress updates against raw path entries', () => {
    const saveLocalPlayback = jest.fn();
    const setStoredProgress = jest.fn();
    const applied = reconcileCarProgress(
      [
        {
          itemId: 'local:t1:file:///storage/emulated/0/Movies/ep1.mp4',
          source: 'local',
          uri: 'file:///storage/emulated/0/Movies/ep1.mp4',
          localTitleId: 't1',
          positionMs: 120_000,
          durationMs: 1_200_000,
          updatedAt: 2000,
        },
      ],
      {
        continueWatching: [],
        localTitles: [
          {
            id: 't1',
            name: 'Local Show',
            folderName: 'Local Show',
            episodes: [
              {
                name: 'ep1.mp4',
                uri: '/storage/emulated/0/Movies/ep1.mp4',
                folder: 'Default',
                size: 1000,
              },
            ],
            playback: {
              episodeUri: '/storage/emulated/0/Movies/ep1.mp4',
              position: 10,
              duration: 1200,
              updatedAt: 1000,
            },
          },
        ] as any,
        updateContinueWatchingProgress: jest.fn(),
        saveLocalPlayback,
        setStoredProgress,
      },
    );

    expect(applied).toBe(1);
    expect(saveLocalPlayback).toHaveBeenCalledWith(
      't1',
      '/storage/emulated/0/Movies/ep1.mp4',
      120,
      1200,
    );
    expect(setStoredProgress).toHaveBeenCalledWith(
      '/storage/emulated/0/Movies/ep1.mp4',
      120,
      1200,
    );
  });

  test('handoff payload preserves series group metadata matching the catalog and omits it for movies', () => {
    const dlSeries = makeDownload({
      id: 'dl-ep1',
      provider: 'provider-a',
      infoUrl: 'show-1',
      showName: 'Dune',
      episodeName: 'Ep 1',
      type: 'series',
    });
    const localSeries = makeLocalTitle({
      id: 'local-1',
      name: 'Local Series',
      episodes: [
        {
          uri: 'content://tree/show/s01e01.mp4',
          name: 'S01E01.mp4',
          folder: 'Season 1',
          season: 1,
          episode: 1,
        },
        {
          uri: 'content://tree/show/s01e02.mp4',
          name: 'S01E02.mp4',
          folder: 'Season 1',
          season: 1,
          episode: 2,
        },
      ],
    });
    const catalog = buildCarCatalog({
      downloads: {dl: dlSeries},
      localTitles: [localSeries],
      continueWatching: [],
      readProgress: () => null,
      now: 1000,
    });
    const dlCatalogItem = catalog.items.find(i => i.id === 'dl:dl-ep1');
    const localCatalogItem = catalog.items.find(
      i => i.id === 'local:local-1:content://tree/show/s01e01.mp4',
    );

    const dlGroup = getDownloadCarGroup(dlSeries);
    const dlHandoff = buildCarHandoffPayload({
      itemId: 'dl:dl-ep1',
      groupId: dlGroup.groupId,
      groupTitle: dlGroup.groupTitle,
      title: 'Ep 1',
      uri: dlSeries.filePath,
      type: dlGroup.type,
      source: 'download',
      positionSeconds: 30,
      durationSeconds: 1800,
    });
    expect(dlHandoff?.groupId).toBe(dlCatalogItem?.groupId);
    expect(dlHandoff?.groupTitle).toBe(dlCatalogItem?.groupTitle);

    const localGroup = getLocalCarGroup(localSeries);
    const localHandoff = buildCarHandoffPayload({
      itemId: 'local:local-1:content://tree/show/s01e01.mp4',
      groupId: localGroup.groupId,
      groupTitle: localGroup.groupTitle,
      title: 'S01E01.mp4',
      uri: 'content://tree/show/s01e01.mp4',
      type: localGroup.type,
      source: 'local',
      positionSeconds: 15,
      durationSeconds: 1200,
    });
    expect(localHandoff?.groupId).toBe(localCatalogItem?.groupId);
    expect(localHandoff?.groupTitle).toBe(localCatalogItem?.groupTitle);

    const movieHandoff = buildCarHandoffPayload({
      itemId: 'dl:movie-1',
      groupId: 'should-be-dropped',
      groupTitle: 'Should Be Dropped',
      title: 'Movie',
      uri: '/storage/emulated/0/Download/movie.mp4',
      type: 'movie',
      source: 'download',
      positionSeconds: 10,
      durationSeconds: 5400,
    });
    expect(movieHandoff?.groupId).toBeUndefined();
    expect(movieHandoff?.groupTitle).toBeUndefined();
  });

  test('buildCarCatalog scopes download progress matching and CW deduplication by provider and infoUrl', () => {
    const reusedIdentity = 'shared-ep-1';
    const otherProviderCw = makeCw({
      id: 'cw-other-provider',
      providerValue: 'provider-b',
      infoUrl: 'show-1',
      poster: 'https://cdn.example/other-provider.jpg',
      episode: {
        title: 'Episode 1',
        link: 'https://cdn.example/provider-b/ep1.mp4',
        sourceLink: reusedIdentity,
      },
      position: 900,
      duration: 1800,
      updatedAt: 900,
    });
    const otherShowCw = makeCw({
      id: 'cw-other-show',
      providerValue: 'provider-a',
      infoUrl: 'show-2',
      poster: 'https://cdn.example/other-show.jpg',
      episode: {
        title: 'Episode 1',
        link: 'https://cdn.example/provider-a/show2-ep1.mp4',
        sourceLink: reusedIdentity,
      },
      position: 600,
      duration: 1800,
      updatedAt: 800,
    });

    const noExactMatch = buildCarCatalog({
      downloads: {
        exactMissing: makeDownload({
          id: 'dl-no-match',
          provider: 'provider-a',
          infoUrl: 'show-1',
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
        partialProvider: makeDownload({
          id: 'dl-provider-only',
          provider: 'provider-a',
          infoUrl: undefined,
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
        partialInfoUrl: makeDownload({
          id: 'dl-info-only',
          provider: undefined,
          infoUrl: 'show-1',
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
        legacyAmbiguous: makeDownload({
          id: 'dl-legacy-ambiguous',
          provider: undefined,
          infoUrl: undefined,
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
      },
      localTitles: [],
      continueWatching: [otherProviderCw, otherShowCw],
      readProgress: () => null,
      now: 1000,
    });

    for (const id of [
      'dl:dl-no-match',
      'dl:dl-provider-only',
      'dl:dl-info-only',
      'dl:dl-legacy-ambiguous',
    ]) {
      const item = noExactMatch.items.find(i => i.id === id);
      expect(item?.positionMs).toBe(0);
      expect(item?.poster).toBeUndefined();
    }
    expect(
      noExactMatch.items
        .filter(i => i.source === 'continueWatching')
        .map(i => i.id),
    ).toEqual([
      `cw:cw-other-provider:${reusedIdentity}`,
      `cw:cw-other-show:${reusedIdentity}`,
    ]);

    const exactMatch = buildCarCatalog({
      downloads: {
        a1: makeDownload({
          id: 'dl-a1',
          provider: 'provider-a',
          infoUrl: 'show-1',
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
      },
      localTitles: [],
      continueWatching: [
        makeCw({
          id: 'cw-a1',
          providerValue: 'provider-a',
          infoUrl: 'show-1',
          poster: 'https://cdn.example/show-1.jpg',
          episode: {
            title: 'Episode 1',
            link: 'https://cdn.example/provider-a/show1-ep1.mp4',
            sourceLink: reusedIdentity,
          },
          position: 300,
          duration: 1800,
          updatedAt: 1000,
        }),
        otherProviderCw,
        otherShowCw,
      ],
      readProgress: () => null,
      now: 1000,
    });

    const dl = exactMatch.items.find(i => i.id === 'dl:dl-a1');
    expect(dl?.positionMs).toBe(300_000);
    expect(dl?.poster).toBe('https://cdn.example/show-1.jpg');
    expect(
      exactMatch.items
        .filter(i => i.source === 'continueWatching')
        .map(i => i.id),
    ).toEqual([
      `cw:cw-other-provider:${reusedIdentity}`,
      `cw:cw-other-show:${reusedIdentity}`,
    ]);

    const legacyUnique = buildCarCatalog({
      downloads: {
        legacy: makeDownload({
          id: 'dl-legacy',
          provider: undefined,
          infoUrl: undefined,
          sourceLink: reusedIdentity,
          poster: undefined,
        }),
      },
      localTitles: [],
      continueWatching: [otherProviderCw],
      readProgress: () => null,
      now: 1000,
    });
    const legacyItem = legacyUnique.items.find(i => i.id === 'dl:dl-legacy');
    expect(legacyItem?.positionMs).toBe(900_000);
    expect(legacyItem?.poster).toBe('https://cdn.example/other-provider.jpg');
    expect(
      legacyUnique.items.filter(i => i.source === 'continueWatching'),
    ).toEqual([]);
  });
});
