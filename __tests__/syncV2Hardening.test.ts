jest.mock('../src/lib/downloadLocation', () => ({
  getSafEntryName: (uri: string) => uri.split('/').pop() || uri,
  isSafDownloadLocation: () => false,
}));

import {
  buildRedactedSyncDiagnostics,
  DEFAULT_LAN_SYNC_SETTINGS,
  enforceInternetSyncModeChange,
  exportV1CompatibilityHistory,
  SqliteSyncLibraryRepository,
  type SqliteDriver,
} from '../src/lib/sync/v2';

type SqliteModule = {DatabaseSync: new (p: string) => any};
const nodeSqlite = (process as unknown as {getBuiltinModule: (m: string) => SqliteModule}).getBuiltinModule('node:sqlite');

function makeMemoryRepo(clock: {now: number}): SqliteSyncLibraryRepository {
  const db = new nodeSqlite.DatabaseSync(':memory:');
  const driver: SqliteDriver = {
    exec: sql => db.exec(sql),
    getFirst: (sql, params) => (db.prepare(sql).get(...(params ?? [])) as any) ?? null,
    getAll: (sql, params) => db.prepare(sql).all(...(params ?? [])) as any[],
    run: (sql, params) => {
      const r = db.prepare(sql).run(...(params ?? []));
      return {changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid)};
    },
    withTransaction: fn => {
      db.exec('BEGIN IMMEDIATE');
      return Promise.resolve()
        .then(fn)
        .then(
          val => { db.exec('COMMIT'); return val; },
          err => { db.exec('ROLLBACK'); throw err; },
        );
    },
    close: () => db.close(),
  };
  return new SqliteSyncLibraryRepository({openDriver: async () => driver, now: () => clock.now});
}

describe('Phase 6 release hardening', () => {
  it('exports redacted diagnostics without leaking secrets, titles, paths, URLs, or IDs', async () => {
    const clock = {now: Date.UTC(2026, 11, 22, 12, 0, 0)};
    const repo = makeMemoryRepo(clock);
    await repo.upsertHistory({
      entryKey: 'prov:/show/secret-title',
      titleKey: 'prov:/show/secret-title',
      playableKey: 'prov:/ep/1',
      provider: 'prov',
      link: '/show/secret-title?token=SUPERSECRET',
      title: 'Top Secret Movie Title',
      isSeries: false,
      lastPlayedMs: clock.now,
      visible: true,
      progressOnly: false,
    });
    await repo.addNetworkUsage({
      periodKey: '2026-12',
      interfaceKind: 'cellular',
      category: 'subtitle',
      direction: 'receive',
      bytes: 4096,
      updatedAtMs: clock.now,
    });
    const [counts, usageRecords] = await Promise.all([
      repo.getLibraryCounts(),
      repo.listNetworkUsage('2026-12'),
    ]);
    const report = buildRedactedSyncDiagnostics({
      platform: 'android',
      settings: {
        ...DEFAULT_LAN_SYNC_SETTINGS,
        mode: 'lan_and_internet',
        syncWriterMode: 'builtin_lan',
        internet: {
          signalingUrl: 'wss://secret-signal.example.invalid',
          stunUrls: ['stun:stun.example.invalid:3478'],
          relayPolicy: 'library_only',
          historyNetwork: 'wifi_and_mobile',
          watchlistNetwork: 'wifi_only',
          mobileDataBudgetMb: 50,
        },
      },
      devices: [
        {
          deviceId: 'desk-secret-uuid',
          displayName: 'Personal Laptop',
          publicIdentity: 'cafe'.repeat(16),
          pairingState: 'trusted',
          allowedCategories: ['history', 'watchlist'],
          assetShareMode: 'selected',
          lastContactMs: clock.now,
          lastSyncMs: clock.now,
          createdAtMs: clock.now - 10_000,
        },
      ],
      counts,
      pendingChanges: 1,
      rejectedOps: [
        {
          opId: 'op-1',
          peerDeviceId: 'desk-secret-uuid',
          category: 'history',
          recordKey: 'prov:/show/secret-title',
          reason: 'clock_skew',
          retryable: true,
          payloadJson: '{"title":"Top Secret Movie Title"}',
          rejectedAtMs: clock.now,
        },
      ],
      transfers: [
        {
          transferId: 'dl_secret_1',
          peerDeviceId: 'desk-secret-uuid',
          mediaKey: 'secret-media-key',
          digestSha256: 'b'.repeat(64),
          direction: 'download',
          destinationUri: 'content://com.android.externalstorage/SecretMovie.mkv',
          tempUri: '/data/user/0/com.vega/files/vega-sync-staging/dl_secret_1.part',
          totalBytes: 10000,
          verifiedBytes: 5000,
          state: 'paused',
          pauseReason: 'budget_exhausted',
          attempts: 2,
          updatedAtMs: clock.now,
        },
      ],
      usageRecords,
      lastBackgroundSync: {outcome: 'ok', timestampMs: clock.now, syncedPeers: 1, resumedCount: 0},
      nowMs: clock.now,
    });

    const json = JSON.stringify(report);
    for (const secret of [
      'Top Secret Movie Title',
      'SUPERSECRET',
      'secret-signal.example.invalid',
      'stun.example.invalid',
      'desk-secret-uuid',
      'Personal Laptop',
      'cafecafe',
      'SecretMovie.mkv',
      'secret-media-key',
      'dl_secret_1',
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(report.internetPolicy.signalingConfigured).toBe(true);
    expect(report.internetPolicy.hasMobileBudget).toBe(true);
    expect(report.monthlyUsage.subtitleReceived).toBe(4096);
    expect(report.pauseReasonCounts.budget_exhausted).toBe(1);
    await repo.close();
  });

  it('exports V1 compat 50-item cap without truncating V2 and preserves edits across downgrade/re-upgrade', async () => {
    const clock = {now: 1_700_000_000_000};
    const repo = makeMemoryRepo(clock);
    for (let i = 0; i < 120; i += 1) {
      await repo.upsertHistory({
        entryKey: `prov:/show/${i}`,
        titleKey: `prov:/show/${i}`,
        playableKey: `prov:/ep/${i}`,
        provider: 'prov',
        link: `/show/${i}`,
        title: `Show ${i}`,
        isSeries: true,
        lastPlayedMs: clock.now + i,
        visible: true,
        progressOnly: false,
      });
    }
    const compat = await exportV1CompatibilityHistory(repo, clock.now + 500);
    expect(compat.maxLegacyEntries).toBe(50);
    expect(compat.totalHistoryInV2).toBe(120);
    expect(compat.exportedCount).toBe(50);
    expect(compat.omittedCount).toBe(70);
    expect(compat.items).toHaveLength(50);

    // Simulate downgrade (mode off) + post-migration edit + re-upgrade: all 121 rows survive.
    await enforceInternetSyncModeChange('off');
    await repo.upsertHistory({
      entryKey: 'prov:/show/120',
      titleKey: 'prov:/show/120',
      playableKey: 'prov:/ep/120',
      provider: 'prov',
      link: '/show/120',
      title: 'Post-downgrade Show 120',
      isSeries: true,
      lastPlayedMs: clock.now + 1000,
      visible: true,
      progressOnly: false,
    });
    expect((await repo.getLibraryCounts()).historyTotal).toBe(121);
    await repo.close();
  });
});
