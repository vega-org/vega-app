import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {afterEach, describe, expect, it, jest} from '@jest/globals';

jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri?: string) => uri?.split('/').pop() || '',
  isSafDownloadLocation: () => true,
}));
import {
  buildMobileV1ImportPlan,
  hlcReceive,
  parseHlc,
  compareHlc,
  runV1Migration,
  SqliteSyncLibraryRepository,
  type SqliteDriver,
  type SqlParam,
  type SyncChange,
} from '../src/lib/sync/v2';

const fixtures = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'fixtures', 'sync-v2-fixtures.json'), 'utf8'),
);

type NodeDatabaseSync = {
  exec(sql: string): void;
  prepare(sql: string): {
    run(...params: Array<string | number | null>): {changes: number};
    get(...params: Array<string | number | null>): unknown;
    all(...params: Array<string | number | null>): unknown[];
  };
  close(): void;
};

function createNodeSqliteDriver(dbPath: string): () => Promise<SqliteDriver> {
  return async () => {
    const sqlite = (process as unknown as {
      getBuiltinModule?: (id: string) => {DatabaseSync: new (p: string) => NodeDatabaseSync};
    }).getBuiltinModule?.('node:sqlite');
    if (!sqlite?.DatabaseSync) {
      throw new Error('node:sqlite DatabaseSync unavailable');
    }
    const db = new sqlite.DatabaseSync(dbPath);
    const normalize = (params?: SqlParam[]) =>
      (params ?? []).map(p => (p === undefined ? null : p));
    return {
      exec: async sql => {
        db.exec(sql);
      },
      run: async (sql, params) => {
        const res = db.prepare(sql).run(...normalize(params));
        return {changes: Number(res.changes || 0)};
      },
      getFirst: async <T>(sql: string, params?: SqlParam[]) => {
        const row = db.prepare(sql).get(...normalize(params));
        return row == null ? null : (row as T);
      },
      getAll: async <T>(sql: string, params?: SqlParam[]) =>
        db.prepare(sql).all(...normalize(params)) as T[],
      close: async () => {
        db.close();
      },
    };
  };
}

function toChange(raw: {
  opId: string;
  category: string;
  entityKind: string;
  entityKey: string;
  opType: string;
  versionHlc: string;
  payload: unknown;
}): SyncChange {
  return {
    opId: raw.opId,
    category: raw.category,
    entityKind: raw.entityKind,
    entityKey: raw.entityKey,
    opType: raw.opType,
    versionHlc: raw.versionHlc,
    payloadJson: JSON.stringify(raw.payload),
    createdAtMs: 0,
  };
}

const tempDirs: string[] = [];
function makeDbPath(name = 'vega-sync.sqlite'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vega-sync-v2-'));
  tempDirs.push(dir);
  return path.join(dir, name);
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    try {
      fs.rmSync(dir, {recursive: true, force: true});
    } catch {
      // Ignore cleanup errors on Windows.
    }
  }
});

describe('mobile Sync V2 SQLite repository', () => {
  it('matches shared HLC ordering and clock-skew fixtures', () => {
    const ascending: string[] = fixtures.hlc.strictlyAscending;
    for (let i = 0; i < ascending.length - 1; i += 1) {
      expect(parseHlc(ascending[i])).toBeTruthy();
      expect(parseHlc(ascending[i + 1])).toBeTruthy();
      expect(compareHlc(ascending[i], ascending[i + 1])).toBe(-1);
    }

    const state = {physicalMs: 0, logical: 0};
    const accepted = hlcReceive(
      state,
      fixtures.hlc.skew.acceptedRemote,
      fixtures.hlc.skew.nowMs,
      fixtures.hlc.maxDriftMs,
    );
    expect(accepted.physicalMs).toBe(fixtures.hlc.skew.acceptedPhysicalMs);
    expect(() =>
      hlcReceive(
        state,
        fixtures.hlc.skew.rejectedRemote,
        fixtures.hlc.skew.nowMs,
        fixtures.hlc.maxDriftMs,
      ),
    ).toThrow(/clock_skew/);
  });

  it('keeps uncapped history through rotation and rolls back malformed replacements', async () => {
    const repo = new SqliteSyncLibraryRepository({openDriver: createNodeSqliteDriver(makeDbPath())});
    try {
      for (let i = 0; i < 155; i++) {
        await repo.upsertHistory({
          entryKey: String(i), titleKey: String(i), playableKey: String(i), provider: 'p',
          link: '/show/' + i, title: 'Show ' + i, isSeries: false, lastPlayedMs: i,
          visible: true, progressOnly: false,
        });
      }
      const before = await repo.getMeta();
      const rows = await repo.exportBackupRows(['history']);
      expect(rows.history).toHaveLength(155);
      await expect(repo.exportBackupRows(['devices'])).rejects.toThrow();
      const invalid = {history: [...rows.history, {entry_key: 'incomplete'}]};
      await expect(repo.resetForBackupRestore(invalid, true, ['history'])).rejects.toThrow();
      expect(await repo.getMeta()).toEqual(before);
      expect(await repo.exportBackupRows(['history'])).toEqual(rows);
      const partial = await repo.resetForBackupRestore({history: rows.history.slice(0, 2)}, false);
      expect(partial.installationId).toBe(before.installationId);
      const rotated = await repo.resetForBackupRestore();
      expect(rotated.installationId).not.toBe(before.installationId);
      expect(rotated.dbGeneration).not.toBe(before.dbGeneration);
      expect((await repo.getLibraryCounts()).historyTotal).toBe(155);
      await repo.eraseAllData();
      await repo.resetForBackupRestore(rows, true, ['history']);
      expect(await repo.exportBackupRows(['history'])).toEqual(rows);
    } finally {
      await repo.close();
    }
  });

  it('converges on every shared conflict vector without echoing remote changes', async () => {
    const c = fixtures.conflicts;
    const nowMs: number = c.nowMs;
    const maxDrift: number = fixtures.hlc.maxDriftMs;

    const makeRepo = () =>
      new SqliteSyncLibraryRepository({
        openDriver: createNodeSqliteDriver(makeDbPath()),
        now: () => nowMs,
      });

    // Concurrent different episodes
    {
      const repo = makeRepo();
      try {
        const phone = c.concurrentDifferentEpisodes.phoneChanges.map(toChange);
        const desktop = c.concurrentDifferentEpisodes.desktopChanges.map(toChange);
        const r1 = await repo.applyRemoteChanges('phone', 'history', phone, undefined, maxDrift);
        const r2 = await repo.applyRemoteChanges('desktop', 'history', desktop, undefined, maxDrift);
        expect(r1.applied + r2.applied).toBe(4);
        expect((await repo.getLibraryCounts()).changes).toBe(0);

        const cw = await repo.readContinueWatching(10);
        expect(cw).toHaveLength(1);
        expect(cw[0].entryKey).toBe(c.concurrentDifferentEpisodes.expectedContinueWatchingEntryKey);

        const progs = await repo.readProgressForKeys(['prov-a:ep-3', 'prov-a:ep-4']);
        expect(progs).toHaveLength(2);
        for (const p of progs) {
          expect(p.positionMs).toBe(
            c.concurrentDifferentEpisodes.expectedProgressPositions[p.playableKey],
          );
        }
      } finally {
        await repo.close();
      }
    }

    // Deliberate rewind
    {
      const repo = makeRepo();
      try {
        await repo.applyRemoteChanges(
          'peer',
          'history',
          c.deliberateRewind.changes.map(toChange),
          undefined,
          maxDrift,
        );
        const progs = await repo.readProgressForKeys(['prov-a:movie-1']);
        expect(progs[0].positionMs).toBe(c.deliberateRewind.expectedPositionMs);
      } finally {
        await repo.close();
      }
    }

    // Stale playback session
    {
      const repo = makeRepo();
      try {
        const changes = c.stalePlaybackSession.changes.map(toChange);
        const r1 = await repo.applyRemoteChanges('peer', 'history', changes.slice(0, 3), undefined, maxDrift);
        expect(r1.applied).toBe(2);
        expect(r1.skippedStale).toBe(1);
        const mid = await repo.readProgressForKeys(['prov-a:ep-9']);
        expect(mid[0].positionMs).toBe(c.stalePlaybackSession.expectedAfterLateS1PositionMs);
        expect(mid[0].sessionId).toBe(c.stalePlaybackSession.expectedAfterLateS1SessionId);

        const r2 = await repo.applyRemoteChanges('peer', 'history', changes.slice(3), undefined, maxDrift);
        expect(r2.applied).toBe(1);
        const final = await repo.readProgressForKeys(['prov-a:ep-9']);
        expect(final[0].positionMs).toBe(c.stalePlaybackSession.expectedFinalPositionMs);
      } finally {
        await repo.close();
      }
    }

    // Concurrent collections in both orders + duplicate replay
    {
      const phone = c.concurrentDifferentCollections.phoneChanges.map(toChange);
      const desktop = c.concurrentDifferentCollections.desktopChanges.map(toChange);
      const a = makeRepo();
      const b = makeRepo();
      try {
        await a.applyRemoteChanges('phone', 'watchlist', phone, undefined, maxDrift);
        await a.applyRemoteChanges('desktop', 'watchlist', desktop, undefined, maxDrift);
        const dup = await a.applyRemoteChanges('phone', 'watchlist', phone, undefined, maxDrift);
        expect(dup.skippedDuplicate).toBe(phone.length);

        await b.applyRemoteChanges('desktop', 'watchlist', desktop, undefined, maxDrift);
        await b.applyRemoteChanges('phone', 'watchlist', phone, undefined, maxDrift);

        const wlA = await a.readWatchlistPage();
        const wlB = await b.readWatchlistPage();
        expect(wlA.items[0].collectionIds).toEqual(c.concurrentDifferentCollections.expectedCollectionIds);
        expect(wlB.items[0].collectionIds).toEqual(c.concurrentDifferentCollections.expectedCollectionIds);
        expect((await a.getLibraryCounts()).changes).toBe(0);
      } finally {
        await a.close();
        await b.close();
      }
    }

    // Deletions, re-add, and collection delete keeping saved title
    {
      const d = c.deletionAndReadd;
      const repo = makeRepo();
      try {
        await repo.applyRemoteChanges('phone', 'watchlist', [toChange(d.watchlistAddT1)], undefined, maxDrift);
        await repo.applyRemoteChanges('desktop', 'watchlist', [toChange(d.watchlistDeleteT2)], undefined, maxDrift);
        await repo.applyRemoteChanges('phone', 'watchlist', [toChange(d.watchlistOldReplayT1)], undefined, maxDrift);
        expect((await repo.readWatchlistPage()).items).toHaveLength(0);
        await repo.applyRemoteChanges('phone', 'watchlist', [toChange(d.watchlistReaddT3)], undefined, maxDrift);
        expect((await repo.readWatchlistPage()).items).toHaveLength(1);

        await repo.applyRemoteChanges('phone', 'history', [toChange(d.historyAddT1)], undefined, maxDrift);
        await repo.applyRemoteChanges('desktop', 'history', [toChange(d.historyDeleteT2)], undefined, maxDrift);
        await repo.applyRemoteChanges('phone', 'history', [toChange(d.historyOldReplayT1)], undefined, maxDrift);
        expect((await repo.getLibraryCounts()).historyTotal).toBe(0);
        await repo.applyRemoteChanges('phone', 'history', [toChange(d.historyReaddT3)], undefined, maxDrift);
        expect((await repo.getLibraryCounts()).historyTotal).toBe(1);

        await repo.applyRemoteChanges('phone', 'watchlist', d.collectionDelete.seed.map(toChange), undefined, maxDrift);
        await repo.applyRemoteChanges('desktop', 'watchlist', [toChange(d.collectionDelete.deleteCollection)], undefined, maxDrift);
        expect(await repo.readCollections()).toHaveLength(0);
        const stay = (await repo.readWatchlistPage()).items.find(w => w.link === '/movie/stay');
        expect(stay?.collectionIds).toEqual([]);
        await repo.applyRemoteChanges('desktop', 'watchlist', [toChange(d.collectionDelete.membershipDelete)], undefined, maxDrift);
        await repo.applyRemoteChanges('phone', 'watchlist', [toChange(d.collectionDelete.membershipReadd)], undefined, maxDrift);
        expect((await repo.getLibraryCounts()).memberships).toBe(1);
      } finally {
        await repo.close();
      }
    }

    // Progress clear and rewatch
    {
      const pc = c.progressClearAndRewatch;
      const repo = makeRepo();
      try {
        await repo.applyRemoteChanges('phone', 'history', pc.initial.map(toChange), undefined, maxDrift);
        await repo.applyRemoteChanges('desktop', 'history', [toChange(pc.clearT2)], undefined, maxDrift);
        expect((await repo.getLibraryCounts()).progress).toBe(0);
        expect((await repo.getLibraryCounts()).historyProgressOnly).toBe(0);
        expect((await repo.getLibraryCounts()).historyVisible).toBe(1);
        await repo.applyRemoteChanges('phone', 'history', [toChange(pc.staleReplayT1)], undefined, maxDrift);
        expect((await repo.getLibraryCounts()).progress).toBe(0);
        await repo.applyRemoteChanges('phone', 'history', [toChange(pc.rewatchT3)], undefined, maxDrift);
        expect((await repo.readProgressForKeys(['prov-a:ep-pc']))[0].positionMs).toBe(90000);
      } finally {
        await repo.close();
      }
    }

    // Metadata preservation
    {
      const mp = c.historyMetadataPreservation;
      const repo = makeRepo();
      try {
        await repo.applyRemoteChanges('peer', 'history', mp.changes.map(toChange), undefined, maxDrift);
        const row = (await repo.readHistoryPage()).items[0];
        expect(row.poster).toBe(mp.expected.poster);
        expect(row.background).toBe(mp.expected.background);
        expect(row.episodeTitle).toBe(mp.expected.episodeTitle);
        expect(row.seasonTitle).toBe(mp.expected.seasonTitle);
        expect(row.episodeJson).toBe(mp.expected.episodeJson);
      } finally {
        await repo.close();
      }
    }

    // Forbidden local records
    {
      const repo = makeRepo();
      try {
        for (const change of c.forbiddenLocalRecords.map(toChange)) {
          const res = await repo.applyRemoteChanges('peer', change.category, [change], undefined, maxDrift);
          expect(res.rejected[0].reason).toBe('forbidden_local_record');
        }
        expect((await repo.getLibraryCounts()).historyTotal).toBe(0);
        expect((await repo.getLibraryCounts()).watchlist).toBe(0);
      } finally {
        await repo.close();
      }
    }
  });

  it('retains 10000 history entries across reopen, resumes mid-migration, and logs 1 incremental change', async () => {
    const dbPath = makeDbPath();
    const baseTs = 1700000000000;
    const localHistory = Object.fromEntries(
      Array.from({length: 10000}, (_, i) => [
        `ep-${i}`,
        {
          id: `ep-${i}`,
          title: `Show ${Math.floor(i / 10)}`,
          link: `/show/${Math.floor(i / 10)}`,
          provider: 'prov-a',
          duration: 1800,
          progress: 60,
          isSeries: true,
          updatedAt: baseTs + i,
          cachedInfoData: {raw: fixtures.v1Migration.privateCachedInfoSentinel},
        },
      ]),
    );
    const plan = buildMobileV1ImportPlan({
      sourceDeviceId: 'phone-1',
      localHistory,
      continueWatching: [],
      standaloneProgress: {'standalone-ep': {position: 120, duration: 900}},
      watchlist: [],
      collections: [],
      completedDownloads: [],
      tombstones: {},
      progressClearedAt: 0,
    });

    const repo1 = new SqliteSyncLibraryRepository({
      openDriver: createNodeSqliteDriver(dbPath),
      now: () => baseTs + 20000,
    });
    const partial = await runV1Migration(repo1, plan, {stopAfterBatches: 2});
    expect(partial.status).toBe('failed');
    expect(partial.committedBatches).toBe(2);
    await repo1.close();

    const repo2 = new SqliteSyncLibraryRepository({
      openDriver: createNodeSqliteDriver(dbPath),
      now: () => baseTs + 30000,
    });
    try {
      const resumed = await runV1Migration(repo2, plan, {resume: true});
      expect(resumed.status).toBe('completed');
      expect(resumed.resumedFromBatch).toBe(2);
      expect(resumed.validation.counts.historyTotal).toBe(10000);
      expect(resumed.validation.counts.changes).toBe(0);
      expect(JSON.stringify(resumed)).not.toContain('Show 0');

      const seen = new Set<string>();
      let cursor: {lastPlayedMs: number; entryKey: string} | undefined;
      let pages = 0;
      while (true) {
        const page = await repo2.readHistoryPage({after: cursor, limit: 250});
        expect(page.items).toHaveLength(250);
        pages += 1;
        for (const item of page.items) seen.add(item.entryKey);
        if (!page.hasMore) break;
        const last = page.items[page.items.length - 1];
        cursor = {lastPlayedMs: last.lastPlayedMs, entryKey: last.entryKey};
      }
      expect(pages).toBe(40);
      expect(seen.size).toBe(10000);

      await repo2.upsertProgress({
        playableKey: 'prov-a:ep-42',
        titleKey: 'prov-a:/show/4',
        provider: 'prov-a',
        positionMs: 123456,
        durationMs: 1800000,
        completed: false,
        sessionId: 's1',
        lastPlayedMs: baseTs + 50000,
      });
      const diff = await repo2.readChangesSince('history', 0);
      expect(diff.changes).toHaveLength(1);
      expect(diff.changes[0].entityKey).toBe('prov-a:ep-42');
      expect(diff.changes[0].payloadJson.length).toBeLessThan(1024);
    } finally {
      await repo2.close();
    }
  });

  it('imports raw 75-entry V1 manifests, handles duration=1 markers, strips secrets, and compacts safely', async () => {
    const vm = fixtures.v1Migration;
    const dbPath = makeDbPath();
    const manifestHistory = Object.fromEntries(
      Array.from({length: vm.manifestHistoryCount}, (_, i) => [
        `mf-${i}`,
        {
          id: `mf-${i}`,
          title: `PrivateTitle-${i}`,
          link: `/show/p-${i}`,
          provider: 'prov-a',
          progress: 30,
          duration: 120,
          updatedAt: 1700000001000 + i,
          cachedInfoData: {secret: vm.privateCachedInfoSentinel},
        },
      ]),
    );
    const plan = buildMobileV1ImportPlan({
      sourceDeviceId: 'phone-1',
      localHistory: {
        marker: {
          id: 'https://cdn.invalid/play?sig=PRIVATE_MARKER',
          episode: {title: 'Marker', link: 'content://docs/PRIVATE_MARKER',
            skip: [{start: 1, end: 3, headers: {cookie: 'PRIVATE_MARKER'}}]},
          title: 'Watched Marker Show',
          link: '/show/marker',
          provider: 'prov-a',
          progress: 1,
          duration: 1,
          updatedAt: 1700000002000,
        },
        bad: {id: '', link: '', title: ''},
      },
      continueWatching: [
        {
          id: 'vega-local:secret',
          title: vm.localTitleSentinel,
          providerValue: 'local',
          infoUrl: 'vega-local:secret',
          episode: {title: 'Ep 1', link: 'vega-local:ep1'},
          type: 'movie',
          position: 10,
          duration: 100,
          updatedAt: 1700000002000,
        },
      ],
      standaloneProgress: {'ep-standalone': {position: 45, duration: 90}},
      watchlist: [],
      collections: [],
      completedDownloads: [
        {
          id: 'dl-1',
          title: 'Secret Movie',
          type: 'movie',
          provider: 'prov-a',
          infoUrl: '/movie/1',
          filePath: 'content://tree/Secret/movie.mp4',
          finalDocumentUri: 'content://tree/Secret/movie.mp4',
          url: vm.privateUrlSentinel,
          headers: {Authorization: vm.secretSentinel},
          totalBytes: 2048,
          completedAt: 1700000002000,
          updatedAt: 1700000002000,
        },
      ],
      tombstones: {},
      progressClearedAt: vm.progressClearedAt,
      manifests: [
        {
          schemaVersion: 1,
          deviceId: 'desktop-1',
          revision: 2,
          generatedAt: 1700000002000,
          downloads: {},
          history: manifestHistory,
          tombstones: {},
        },
      ],
    });

    const serializedPlan = JSON.stringify(plan);
    expect(serializedPlan).not.toContain('PRIVATE_MARKER');
    expect(serializedPlan).not.toContain(vm.secretSentinel);
    expect(serializedPlan).not.toContain(vm.privateUrlSentinel);
    expect(serializedPlan).not.toContain(vm.privateCachedInfoSentinel);
    expect(serializedPlan).not.toContain(vm.localTitleSentinel);

    const repo = new SqliteSyncLibraryRepository({
      openDriver: createNodeSqliteDriver(dbPath),
      now: () => 1700000010000,
    });
    try {
      const report = await runV1Migration(repo, plan);
      expect(report.status).toBe('completed');
      expect(report.validation.counts.historyVisible).toBe(vm.manifestHistoryCount);
      expect(report.validation.counts.historyProgressOnly).toBe(1);
      expect(report.validation.counts.assets).toBe(1);
      expect(report.validation.counts.localFiles).toBe(1);
      expect(report.validation.counts.unrecognized).toBe(1);
      expect(report.inventory.excludedLocalItems).toBe(1);

      // Privacy check on migration report.
      const reportJson = JSON.stringify(report);
      expect(reportJson).not.toContain('PrivateTitle');
      expect(reportJson).not.toContain('Secret Movie');
      expect(reportJson).not.toContain('Watched Marker Show');

      // Local file removal keeps asset intact and emits 0 outgoing changes.
      const beforeChanges = (await repo.getLibraryCounts()).changes;
      const assetKey = (await repo.readAssetsPage()).items[0].asset.mediaKey;
      await repo.removeLocalFile(assetKey);
      expect((await repo.getLibraryCounts()).changes).toBe(beforeChanges);
      const afterAsset = (await repo.readAssetsPage()).items[0];
      expect(afterAsset.asset.mediaKey).toBe(assetKey);
      expect(afterAsset.localFile?.suppressedAutoDownload).toBe(true);

      // Compaction deletes acknowledged changes while keeping deletions and clear_markers.
      await repo.upsertDevice({
        deviceId: 'desktop-1',
        displayName: 'Desktop',
        pairingState: 'trusted',
        allowedCategories: ['history'],
        createdAtMs: 1_700_000_000_000,
      });
      await repo.deleteHistory('prov-a:mf-0');
      await repo.clearProgress();
      const changes = await repo.readChangesSince('history', 0);
      expect(changes.changes).toHaveLength(2);
      await repo.updatePeerAck('desktop-1', 'history', changes.nextCursor);
      expect(await repo.compactChanges('history')).toBe(2);
      expect((await repo.getLibraryCounts()).deletions).toBe(1);
      expect((await repo.getLibraryCounts()).clearMarkers).toBe(1);
    } finally {
      await repo.close();
    }
  });
});

it('protects legacy locators in delta and snapshot keys, nested JSON and pagination', async () => {
  const repo = new SqliteSyncLibraryRepository({openDriver: createNodeSqliteDriver(makeDbPath())});
  try {
    for (const id of ['https://cdn.invalid/a?sig=PRIVATE', 'content://docs/PRIVATE']) {
      await repo.upsertHistory({
        entryKey: id, playableKey: id, titleKey: id, link: id, provider: 'p', title: 'Pilot',
        lastPlayedMs: 1700000000000, visible: true, progressOnly: false, isSeries: true,
        episodeJson: JSON.stringify({
          title: 'Pilot', link: id, sourceLink: 'C:\\PRIVATE\\movie.mp4',
          skip: [{start: 1, end: 2, headers: {token: 'PRIVATE'}, image: '/storage/PRIVATE'}],
        }),
      });
    }
    const delta = await repo.readChangesSince('history', 0);
    const first = await repo.readSnapshotPage('history', undefined, 1);
    const second = await repo.readSnapshotPage('history', first.nextCursor!, 1);
    expect(JSON.stringify([first, second, delta])).not.toContain('PRIVATE');
    expect(first.nextCursor).toMatch(/^portable:/);
    const rows = [...first.items, ...second.items];
    expect(rows).toHaveLength(2);
    expect(rows[0].entityKey).not.toBe(rows[1].entityKey);
    expect(rows.map(row => row.entityKey).sort()).toEqual(delta.changes.map(row => row.entityKey).sort());
    for (const row of rows) {
      const payload = JSON.parse(row.payloadJson);
      expect(payload.playableKey).toBe(row.entityKey);
      expect(JSON.parse(payload.episodeJson).skip[0].start).toBe(1);
    }
  } finally {
    await repo.close();
  }
});

it('paginates Unicode deltas and snapshots by serialized UTF-8 bytes', async () => {
  const repo = new SqliteSyncLibraryRepository({openDriver: createNodeSqliteDriver(makeDbPath())});
  const budget = 4096;
  try {
    for (let i = 0; i < 3; i += 1) {
      const key = `p:unicode-${i}`;
      await repo.upsertHistory({
        entryKey: key, playableKey: key, titleKey: key, link: '/show/unicode',
        provider: 'p', title: '東京🎬'.repeat(260),
        lastPlayedMs: 1700000000000, visible: true, progressOnly: false, isSeries: true,
      });
    }
    const changes = await repo.readChangesSince('history', 0, undefined, budget);
    const snapshot = await repo.readSnapshotPage('history', undefined, undefined, budget);
    for (const [page, records] of [[changes, changes.changes], [snapshot, snapshot.items]] as const) {
      expect(page.hasMore).toBe(true);
      expect(records).toHaveLength(1);
      expect(Buffer.byteLength(JSON.stringify(records), 'utf8')).toBeLessThanOrEqual(budget);
    }
    const next = await repo.readChangesSince('history', changes.nextCursor, undefined, budget);
    expect(next.changes[0].entityKey).not.toBe(changes.changes[0].entityKey);
    await expect(repo.readChangesSince('history', 0, undefined, 100))
      .rejects.toThrow('Sync record exceeds the page byte limit');
  } finally {
    await repo.close();
  }
});
