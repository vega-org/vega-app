import {hlcFromLegacyTimestamp, hlcTick, MAX_CLOCK_DRIFT_MS, parseHlc, type HlcState} from './hlc';
import {
  createExpoSqliteDriver,
  initializeSchema,
  loadHlcState,
  readMetaValue,
  saveHlcState,
  writeMetaValue,
  type SqliteDriver,
} from './schema';
import {
  applyAssetDelete,
  applyAssetUpsert,
  applyCollectionDelete,
  applyCollectionUpsert,
  applyFeedCatalogDelete,
  applyFeedCatalogUpsert,
  applyFeedSettingsUpsert,
  applyHistoryDelete,
  applyHistoryUpsert,
  applyLocalFileUpsert,
  applyMembershipDelete,
  applyMembershipUpsert,
  applyProgressClear,
  applyProgressUpsert,
  applyProviderSourceDelete,
  applyProviderSourceUpsert,
  applyProviderStateUpsert,
  applyRawDeletion,
  applyWatchlistDelete,
  applyWatchlistUpsert,
  membershipEntityKey,
  providerStateKey,
} from './sqliteMutations';
import * as queries from './sqliteQueries';
import {applyRemoteChangesTx} from './sqliteRemote';
import type {
  BackupRows,
  ApplyBatchResult,
  AssetInput,
  AssetWithLocalFile,
  ChangePage,
  CollectionInput,
  CollectionRecord,
  ContinueWatchingRecord,
  DeviceInput,
  DeviceRecord,
  FeedCatalogInput,
  FeedCatalogRecord,
  FeedSettingsInput,
  FeedSettingsRecord,
  HistoryInput,
  HistoryPageOptions,
  HistoryRecord,
  LibraryCounts,
  LocalFileInput,
  LocalFileRecord,
  MigrationBatchPayload,
  MigrationStateRecord,
  NetworkUsageInput,
  NetworkUsageRecord,
  PageResult,
  PeerStateRecord,
  ProgressInput,
  ProgressRecord,
  ProviderSourceInput,
  ProviderSourceRecord,
  ProviderStateInput,
  ProviderStateRecord,
  SnapshotPage,
  StoreMeta,
  SyncChange,
  SyncLibraryRepository,
  TransferDirection,
  TransferInput,
  TransferRecord,
  VerifiedRangeInput,
  VerifiedRangeRecord,
  WatchlistCursor,
  WatchlistInput,
  WatchlistRecord,
} from './types';

const backupTables = new Set([
  'titles', 'title_aliases', 'episodes', 'history', 'progress', 'watchlist',
  'collections', 'memberships', 'assets', 'deletions', 'clear_markers',
  'feed_catalogs', 'feed_settings', 'provider_states',
]);

function isValidSha256Hex(value: string): boolean {
  return value.length === 64 && /^[0-9a-fA-F]{64}$/.test(value);
}

function advanceHlcSafely(state: HlcState, candidateHlc: string, nowMs: number): void {
  try {
    const parsed = parseHlc(candidateHlc);
    if (parsed.physicalMs <= nowMs + MAX_CLOCK_DRIFT_MS) {
      if (parsed.physicalMs > state.physicalMs) {
        state.physicalMs = parsed.physicalMs;
        state.logical = parsed.logical;
      } else if (parsed.physicalMs === state.physicalMs && parsed.logical > state.logical) {
        state.logical = parsed.logical;
      }
    }
  } catch {
    // Ignore malformed HLCs while advancing clock.
  }
}

export class SqliteSyncLibraryRepository implements SyncLibraryRepository {
  private readonly openDriver: () => Promise<SqliteDriver>;
  private readonly now: () => number;
  private driver: SqliteDriver | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options?: {openDriver?: () => Promise<SqliteDriver>; now?: () => number}) {
    this.openDriver = options?.openDriver ?? createExpoSqliteDriver();
    this.now = options?.now ?? (() => Date.now());
  }

  private async ensureDriver(): Promise<SqliteDriver> {
    if (!this.driver) {
      const driver = await this.openDriver();
      try {
        await initializeSchema(driver);
        this.driver = driver;
      } catch (err) {
        try {
          await driver.close();
        } catch {
          // Ignore close failure after init error.
        }
        throw err;
      }
    }
    return this.driver;
  }

  private enqueue<T>(fn: (driver: SqliteDriver) => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => fn(await this.ensureDriver()));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private withTx<T>(fn: (driver: SqliteDriver) => Promise<T>): Promise<T> {
    return this.enqueue(async driver => {
      await driver.exec('BEGIN IMMEDIATE');
      try {
        const out = await fn(driver);
        await driver.exec('COMMIT');
        return out;
      } catch (err) {
        try {
          await driver.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure if SQLite already rolled back.
        }
        throw err;
      }
    });
  }

  private async nextLocalHlc(driver: SqliteDriver, nowMs: number): Promise<string> {
    const deviceId = await readMetaValue(driver, 'installation_id');
    const state = await loadHlcState(driver);
    const version = hlcTick(state, nowMs, deviceId);
    await saveHlcState(driver, state);
    return version;
  }

  private async recordChange(
    driver: SqliteDriver,
    category: string,
    entityKind: string,
    entityKey: string,
    opType: string,
    versionHlc: string,
    payload: unknown,
    nowMs: number,
  ): Promise<void> {
    const opId = `${entityKind}:${opType}:${versionHlc}`;
    await driver.run(
      `INSERT INTO changes (op_id, category, entity_kind, entity_key, op_type, version_hlc, payload_json, created_at_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [opId, category, entityKind, entityKey, opType, versionHlc, JSON.stringify(payload), Math.max(0, Math.trunc(nowMs))],
    );
    const row = await driver.getFirst<{seq: number}>('SELECT seq FROM changes WHERE op_id = ?', [opId]);
    if (row) {
      await driver.run(
        `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
         VALUES (?, ?, 0, 0, 0)
         ON CONFLICT(category) DO UPDATE SET latest_seq = MAX(category_state.latest_seq, excluded.latest_seq)`,
        [category, row.seq],
      );
    }
  }

  async close(): Promise<void> {
    await this.queue;
    if (this.driver) {
      const target = this.driver;
      this.driver = null;
      await target.close();
    }
  }

  getMeta(): Promise<StoreMeta> {
    return this.enqueue(driver => queries.getStoreMeta(driver));
  }

  getLibraryCounts(): Promise<LibraryCounts> {
    return this.enqueue(driver => queries.getLibraryCounts(driver));
  }

  getMigrationState(migrationId: string): Promise<MigrationStateRecord | null> {
    return this.enqueue(driver => queries.getMigrationState(driver, migrationId));
  }

  upsertHistory(input: HistoryInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: HistoryInput = {...input, versionHlc: version};
      const outcome = await applyHistoryUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot be stored in sync library');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'history', 'history', next.entryKey, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  deleteHistory(entryKey: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyHistoryDelete(driver, entryKey, nowMs, version);
      await this.recordChange(
        driver,
        'history',
        'history',
        entryKey,
        'delete',
        version,
        {entryKey, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  hideHistoryFromContinueWatching(entryKey: string): Promise<string | null> {
    return this.withTx(async driver => {
      const existing = await driver.getFirst<{
        title_key: string;
        playable_key: string;
        provider: string;
        link: string;
        title: string;
        is_series: number;
        progress_only: number;
        last_played_ms: number;
      }>(
        'SELECT title_key, playable_key, provider, link, title, is_series, progress_only, last_played_ms FROM history WHERE entry_key = ?',
        [entryKey],
      );
      if (!existing) return null;
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const input: HistoryInput = {
        entryKey,
        titleKey: existing.title_key,
        playableKey: existing.playable_key,
        provider: existing.provider,
        link: existing.link,
        title: existing.title,
        isSeries: existing.is_series !== 0,
        lastPlayedMs: existing.last_played_ms,
        visible: false,
        progressOnly: existing.progress_only !== 0,
        versionHlc: version,
      };
      if ((await applyHistoryUpsert(driver, input, version)) === 'applied') {
        await this.recordChange(driver, 'history', 'history', entryKey, 'upsert', version, input, nowMs);
      }
      return version;
    });
  }

  upsertProgress(input: ProgressInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: ProgressInput = {...input, versionHlc: version};
      const outcome = await applyProgressUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder progress cannot be stored in sync library');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'history', 'progress', next.playableKey, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  clearProgress(): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const marker = {scope: 'progress', clearedAtMs: nowMs, versionHlc: version};
      if ((await applyProgressClear(driver, marker)) === 'applied') {
        await this.recordChange(driver, 'history', 'clear_marker', 'progress', 'clear', version, marker, nowMs);
      }
      return version;
    });
  }

  upsertWatchlist(input: WatchlistInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: WatchlistInput = {...input, versionHlc: version};
      const outcome = await applyWatchlistUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot be stored in sync watchlist');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'watchlist', 'watchlist', next.link, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  deleteWatchlist(link: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyWatchlistDelete(driver, link, nowMs, version);
      await this.recordChange(
        driver,
        'watchlist',
        'watchlist',
        link,
        'delete',
        version,
        {link, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  upsertCollection(input: CollectionInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: CollectionInput = {...input, versionHlc: version};
      if ((await applyCollectionUpsert(driver, next, version)) === 'applied') {
        await this.recordChange(driver, 'watchlist', 'collection', next.id, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  deleteCollection(id: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyCollectionDelete(driver, id, nowMs, version);
      await this.recordChange(
        driver,
        'watchlist',
        'collection',
        id,
        'delete',
        version,
        {id, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  addMembership(watchlistLink: string, collectionId: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const input = {watchlistLink, collectionId, versionHlc: version};
      const outcome = await applyMembershipUpsert(driver, input, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot have sync memberships');
      }
      if (outcome === 'applied') {
        await this.recordChange(
          driver,
          'watchlist',
          'membership',
          membershipEntityKey(watchlistLink, collectionId),
          'upsert',
          version,
          input,
          nowMs,
        );
      }
      return version;
    });
  }

  removeMembership(watchlistLink: string, collectionId: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyMembershipDelete(driver, watchlistLink, collectionId, nowMs, version);
      await this.recordChange(
        driver,
        'watchlist',
        'membership',
        membershipEntityKey(watchlistLink, collectionId),
        'delete',
        version,
        {watchlistLink, collectionId, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  upsertAsset(input: AssetInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: AssetInput = {...input, versionHlc: version};
      const outcome = await applyAssetUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot be stored as sync assets');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'assets', 'asset', next.mediaKey, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  deleteAsset(mediaKey: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyAssetDelete(driver, mediaKey, nowMs, version);
      await this.recordChange(
        driver,
        'assets',
        'asset',
        mediaKey,
        'delete',
        version,
        {mediaKey, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  upsertLocalFile(input: LocalFileInput): Promise<void> {
    return this.withTx(driver => applyLocalFileUpsert(driver, input));
  }

  removeLocalFile(mediaKey: string): Promise<void> {
    return this.withTx(async driver => {
      await driver.run(
        `INSERT INTO local_files (
           media_key, local_uri, display_file_name, availability,
           suppressed_auto_download, verified_at_ms, updated_at_ms
         ) VALUES (?, '', NULL, 'suppressed', 1, NULL, ?)
         ON CONFLICT(media_key) DO UPDATE SET
           availability = 'suppressed',
           suppressed_auto_download = 1,
           updated_at_ms = excluded.updated_at_ms`,
        [mediaKey, Math.max(0, Math.trunc(this.now()))],
      );
    });
  }

  upsertFeedCatalog(input: FeedCatalogInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: FeedCatalogInput = {...input, versionHlc: version};
      const outcome = await applyFeedCatalogUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Invalid feed catalog');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'feed', 'feed_catalog', next.id, 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  deleteFeedCatalog(id: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      await applyFeedCatalogDelete(driver, id, nowMs, version);
      await this.recordChange(
        driver,
        'feed',
        'feed_catalog',
        id,
        'delete',
        version,
        {id, deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  upsertFeedSettings(input: FeedSettingsInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: FeedSettingsInput = {...input, versionHlc: version};
      if ((await applyFeedSettingsUpsert(driver, next, version)) === 'applied') {
        await this.recordChange(driver, 'feed', 'feed_settings', 'display', 'upsert', version, next, nowMs);
      }
      return version;
    });
  }

  readFeedCatalogs(): Promise<FeedCatalogRecord[]> {
    return this.enqueue(driver => queries.readFeedCatalogs(driver));
  }

  readFeedSettings(): Promise<FeedSettingsRecord | null> {
    return this.enqueue(driver => queries.readFeedSettings(driver));
  }

  upsertProviderSource(input: ProviderSourceInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: ProviderSourceInput = {...input, versionHlc: version};
      const outcome = await applyProviderSourceUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Provider source must be a valid remote HTTPS URL');
      }
      if (outcome === 'applied') {
        await this.recordChange(
          driver,
          'providers',
          'provider_source',
          next.author.trim(),
          'upsert',
          version,
          next,
          nowMs,
        );
      }
      return version;
    });
  }

  deleteProviderSource(author: string): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const outcome = await applyProviderSourceDelete(driver, author, nowMs, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Invalid provider source author');
      }
      await this.recordChange(
        driver,
        'providers',
        'provider_source',
        author.trim(),
        'delete',
        version,
        {author: author.trim(), deletedAtMs: nowMs, versionHlc: version},
        nowMs,
      );
      return version;
    });
  }

  upsertProviderState(input: ProviderStateInput): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const next: ProviderStateInput = {...input, versionHlc: version};
      const outcome = await applyProviderStateUpsert(driver, next, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Invalid provider state identifier');
      }
      if (outcome === 'applied') {
        const key = providerStateKey(next.sourceAuthor.trim(), next.providerValue.trim());
        await this.recordChange(
          driver,
          'providers',
          'provider_state',
          key,
          'upsert',
          version,
          next,
          nowMs,
        );
      }
      return version;
    });
  }

  readProviderSources(): Promise<ProviderSourceRecord[]> {
    return this.enqueue(driver => queries.readProviderSources(driver));
  }

  readProviderStates(): Promise<ProviderStateRecord[]> {
    return this.enqueue(driver => queries.readProviderStates(driver));
  }

  readHistoryPage(options?: HistoryPageOptions): Promise<PageResult<HistoryRecord>> {
    return this.enqueue(driver => queries.readHistoryPage(driver, options));
  }

  readContinueWatching(limit: number): Promise<ContinueWatchingRecord[]> {
    return this.enqueue(driver => queries.readContinueWatching(driver, limit));
  }

  readWatchlistPage(
    after?: WatchlistCursor,
    limit?: number,
    collectionId?: string,
  ): Promise<PageResult<WatchlistRecord>> {
    return this.enqueue(driver => queries.readWatchlistPage(driver, after, limit, collectionId));
  }

  readCollections(): Promise<CollectionRecord[]> {
    return this.enqueue(driver => queries.readCollections(driver));
  }

  readProgressForKeys(playableKeys: string[]): Promise<ProgressRecord[]> {
    return this.enqueue(driver => queries.readProgressForKeys(driver, playableKeys));
  }

  readProgressPage(afterKey?: string, limit?: number): Promise<PageResult<ProgressRecord>> {
    return this.enqueue(driver => queries.readProgressPage(driver, afterKey, limit));
  }

  readAssetsPage(afterKey?: string, limit?: number): Promise<PageResult<AssetWithLocalFile>> {
    return this.enqueue(driver => queries.readAssetsPage(driver, afterKey, limit));
  }

  readChangesSince(
    category: string,
    afterSeq: number,
    limit?: number,
    maxBytes?: number,
  ): Promise<ChangePage> {
    return this.enqueue(driver => queries.readChangesSince(driver, category, afterSeq, limit, maxBytes));
  }

  readChangesSinceForPeer(
    peerDeviceId: string,
    category: string,
    afterSeq: number,
    limit?: number,
    maxBytes?: number,
  ): Promise<ChangePage> {
    return this.enqueue(driver =>
      queries.readChangesSince(driver, category, afterSeq, limit, maxBytes, peerDeviceId),
    );
  }

  readSnapshotPage(
    category: string,
    afterKey?: string,
    limit?: number,
    maxBytes?: number,
  ): Promise<SnapshotPage> {
    return this.enqueue(driver => queries.readSnapshotPage(driver, category, afterKey, limit, maxBytes));
  }

  applyRemoteChanges(
    peerDeviceId: string,
    category: string,
    changes: SyncChange[],
    nextCursor?: number,
    maxDriftMs = MAX_CLOCK_DRIFT_MS,
  ): Promise<ApplyBatchResult> {
    return this.withTx(driver =>
      applyRemoteChangesTx(driver, peerDeviceId, category, changes, nextCursor, this.now(), maxDriftMs),
    );
  }

  updatePeerAck(peerDeviceId: string, category: string, ackedSeq: number): Promise<void> {
    return this.enqueue(async driver => {
      await driver.run(
        `INSERT INTO peer_state (peer_device_id, category, receive_cursor, acked_send_cursor, updated_at_ms)
         VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(peer_device_id, category) DO UPDATE SET
           acked_send_cursor = MAX(peer_state.acked_send_cursor, excluded.acked_send_cursor),
           updated_at_ms = excluded.updated_at_ms`,
        [peerDeviceId, category, Math.max(0, Math.trunc(ackedSeq)), Math.max(0, Math.trunc(this.now()))],
      );
    });
  }

  compactChanges(category: string): Promise<number> {
    return this.enqueue(driver => queries.compactChanges(driver, category));
  }

  upsertDevice(input: DeviceInput): Promise<void> {
    const shareMode = input.assetShareMode === 'all' ? 'all' : 'selected';
    return this.withTx(async driver => {
      await driver.run(
        `INSERT INTO devices (
           device_id, display_name, public_identity, pairing_state,
           allowed_categories_json, last_contact_ms, last_sync_ms, asset_share_mode, created_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(device_id) DO UPDATE SET
           display_name = excluded.display_name,
           public_identity = COALESCE(excluded.public_identity, devices.public_identity),
           pairing_state = excluded.pairing_state,
           allowed_categories_json = excluded.allowed_categories_json,
           last_contact_ms = COALESCE(excluded.last_contact_ms, devices.last_contact_ms),
           last_sync_ms = COALESCE(excluded.last_sync_ms, devices.last_sync_ms),
           asset_share_mode = excluded.asset_share_mode`,
        [
          input.deviceId,
          input.displayName,
          input.publicIdentity || null,
          input.pairingState,
          JSON.stringify(input.allowedCategories),
          input.lastContactMs == null ? null : Math.max(0, Math.trunc(input.lastContactMs)),
          input.lastSyncMs == null ? null : Math.max(0, Math.trunc(input.lastSyncMs)),
          shareMode,
          Math.max(0, Math.trunc(input.createdAtMs)),
        ],
      );
    });
  }

  touchDeviceSync(deviceId: string): Promise<void> {
    const ts = Math.max(0, Math.trunc(this.now()));
    return this.enqueue(async driver => {
      await driver.run(
        'UPDATE devices SET last_contact_ms = ?, last_sync_ms = ? WHERE device_id = ?',
        [ts, ts, deviceId],
      );
    });
  }

  getDevice(deviceId: string): Promise<DeviceRecord | null> {
    return this.enqueue(driver => queries.getDevice(driver, deviceId));
  }

  listDevices(): Promise<DeviceRecord[]> {
    return this.enqueue(driver => queries.listDevices(driver));
  }

  removeDevice(deviceId: string): Promise<void> {
    return this.withTx(async driver => {
      await this.cancelTransfersForPeerTx(driver, deviceId, 'unpaired', this.now());
      await driver.run('DELETE FROM devices WHERE device_id = ?', [deviceId]);
      await driver.run('DELETE FROM peer_state WHERE peer_device_id = ?', [deviceId]);
    });
  }

  private async cancelTransfersForPeerTx(
    driver: SqliteDriver,
    peerDeviceId: string,
    pauseReason: string | null,
    nowMs: number,
  ): Promise<TransferRecord[]> {
    const active = await queries.listTransfers(driver, peerDeviceId);
    const pending = active.filter(t => t.state !== 'completed' && t.state !== 'cancelled');
    const ts = Math.max(0, Math.trunc(nowMs));
    for (const rec of pending) {
      await driver.run('DELETE FROM verified_ranges WHERE transfer_id = ?', [rec.transferId]);
      await driver.run(
        `UPDATE transfers SET state = 'cancelled', pause_reason = ?, updated_at_ms = ?
         WHERE transfer_id = ?`,
        [pauseReason, ts, rec.transferId],
      );
      rec.state = 'cancelled';
      rec.pauseReason = pauseReason;
      rec.updatedAtMs = ts;
    }
    return pending;
  }

  getAssetWithLocalFile(mediaKey: string): Promise<AssetWithLocalFile | null> {
    return this.enqueue(driver => queries.getAssetWithLocalFile(driver, mediaKey));
  }

  getLocalFile(mediaKey: string): Promise<LocalFileRecord | null> {
    return this.enqueue(driver => queries.getLocalFile(driver, mediaKey));
  }

  listAvailableLocalAssets(): Promise<AssetWithLocalFile[]> {
    return this.enqueue(driver => queries.listAvailableLocalAssets(driver));
  }

  listSubtitlesForAsset(parentMediaKey: string): Promise<AssetWithLocalFile[]> {
    return this.enqueue(driver => queries.listSubtitlesForAsset(driver, parentMediaKey));
  }

  findLocalFileByDigest(digestSha256: string): Promise<AssetWithLocalFile | null> {
    return this.enqueue(driver => queries.findLocalFileByDigest(driver, digestSha256));
  }

  updateAssetLocalDigest(
    mediaKey: string,
    digestSha256: string,
    totalBytes: number,
    verifiedAtMs: number,
  ): Promise<void> {
    const digest = digestSha256.trim().toLowerCase();
    if (!isValidSha256Hex(digest)) {
      return Promise.reject(new Error('Invalid SHA-256 hex digest'));
    }
    if (totalBytes < 0) {
      return Promise.reject(new Error('totalBytes must be non-negative'));
    }
    return this.withTx(async driver => {
      const ts = Math.max(0, Math.trunc(verifiedAtMs));
      await driver.run(
        'UPDATE assets SET digest_sha256 = ?, total_bytes = ? WHERE media_key = ?',
        [digest, Math.trunc(totalBytes), mediaKey],
      );
      await driver.run(
        'UPDATE local_files SET verified_at_ms = ?, updated_at_ms = ? WHERE media_key = ?',
        [ts, ts, mediaKey],
      );
    });
  }

  upsertTransfer(input: TransferInput): Promise<TransferRecord> {
    if (!input.transferId.trim()) {
      return Promise.reject(new Error('transferId is required'));
    }
    if (input.direction !== 'download' && input.direction !== 'upload') {
      return Promise.reject(new Error(`Unsupported transfer direction: ${input.direction}`));
    }
    if (input.totalBytes < 0 || input.verifiedBytes < 0) {
      return Promise.reject(new Error('Transfer byte counts must be non-negative'));
    }
    const digest = input.digestSha256?.trim().toLowerCase() || null;
    if (digest && !isValidSha256Hex(digest)) {
      return Promise.reject(new Error('Invalid transfer SHA-256 digest'));
    }
    const record: TransferRecord = {
      transferId: input.transferId,
      peerDeviceId: input.peerDeviceId,
      mediaKey: input.mediaKey,
      digestSha256: digest,
      direction: input.direction,
      destinationUri: input.destinationUri || null,
      tempUri: input.tempUri || null,
      totalBytes: Math.trunc(input.totalBytes),
      verifiedBytes: Math.trunc(input.verifiedBytes),
      state: input.state,
      pauseReason: input.pauseReason || null,
      attempts: Math.max(0, Math.trunc(input.attempts)),
      initiationMode: input.initiationMode === 'automatic' ? 'automatic' : 'manual',
      userIntent:
        input.userIntent === 'user_paused' || input.userIntent === 'user_cancelled'
          ? input.userIntent
          : 'active',
      sourceFingerprint: input.sourceFingerprint || null,
      receiptJson: input.receiptJson || null,
      downloadRoot: input.downloadRoot || null,
      updatedAtMs: Math.max(0, Math.trunc(input.updatedAtMs)),
    };
    return this.withTx(async driver => {
      const existing = await driver.getFirst<{state: string}>(
        'SELECT state FROM transfers WHERE transfer_id = ?',
        [record.transferId],
      );
      if (
        existing &&
        (existing.state === 'completed' || existing.state === 'cancelled') &&
        existing.state !== record.state
      ) {
        throw new Error(
          `Cannot transition terminal transfer state from ${existing.state} to ${record.state}`,
        );
      }
      await driver.run(
        `INSERT INTO transfers (
           transfer_id, peer_device_id, media_key, digest_sha256, direction,
           destination_uri, temp_uri, total_bytes, verified_bytes, state,
           pause_reason, attempts, initiation_mode, user_intent,
           source_fingerprint, receipt_json, download_root, updated_at_ms
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(transfer_id) DO UPDATE SET
           peer_device_id = excluded.peer_device_id,
           media_key = excluded.media_key,
           digest_sha256 = excluded.digest_sha256,
           direction = excluded.direction,
           destination_uri = excluded.destination_uri,
           temp_uri = excluded.temp_uri,
           total_bytes = excluded.total_bytes,
           verified_bytes = excluded.verified_bytes,
           state = excluded.state,
           pause_reason = excluded.pause_reason,
           attempts = excluded.attempts,
           initiation_mode = excluded.initiation_mode,
           user_intent = excluded.user_intent,
           source_fingerprint = COALESCE(excluded.source_fingerprint, transfers.source_fingerprint),
           receipt_json = COALESCE(excluded.receipt_json, transfers.receipt_json),
           download_root = COALESCE(excluded.download_root, transfers.download_root),
           updated_at_ms = excluded.updated_at_ms`,
        [
          record.transferId,
          record.peerDeviceId,
          record.mediaKey,
          record.digestSha256,
          record.direction,
          record.destinationUri,
          record.tempUri,
          record.totalBytes,
          record.verifiedBytes,
          record.state,
          record.pauseReason,
          record.attempts,
          record.initiationMode ?? 'manual',
          record.userIntent ?? 'active',
          record.sourceFingerprint ?? null,
          record.receiptJson ?? null,
          record.downloadRoot ?? null,
          record.updatedAtMs,
        ],
      );
      return record;
    });
  }

  getTransfer(transferId: string): Promise<TransferRecord | null> {
    return this.enqueue(driver => queries.getTransfer(driver, transferId));
  }

  findActiveTransfer(
    peerDeviceId: string,
    mediaKey: string,
    direction: TransferDirection,
  ): Promise<TransferRecord | null> {
    return this.enqueue(driver =>
      queries.findActiveTransfer(driver, peerDeviceId, mediaKey, direction),
    );
  }

  listTransfers(peerDeviceId?: string, states?: string[]): Promise<TransferRecord[]> {
    return this.enqueue(driver => queries.listTransfers(driver, peerDeviceId, states));
  }

  deleteTransfer(transferId: string): Promise<void> {
    return this.withTx(async driver => {
      await driver.run('DELETE FROM verified_ranges WHERE transfer_id = ?', [transferId]);
      await driver.run('DELETE FROM transfers WHERE transfer_id = ?', [transferId]);
    });
  }

  cancelTransfersForPeer(
    peerDeviceId: string,
    pauseReason: string | null = 'unpaired',
  ): Promise<TransferRecord[]> {
    return this.withTx(driver =>
      this.cancelTransfersForPeerTx(driver, peerDeviceId, pauseReason, this.now()),
    );
  }

  recordVerifiedRange(input: VerifiedRangeInput): Promise<number> {
    if (input.startByte < 0 || input.endByte <= input.startByte) {
      return Promise.reject(new Error('Invalid verified byte range'));
    }
    const chunkSha = input.chunkSha256?.trim().toLowerCase() || null;
    if (chunkSha && !isValidSha256Hex(chunkSha)) {
      return Promise.reject(new Error('Invalid chunk SHA-256 digest'));
    }
    return this.withTx(async driver => {
      const stateRow = await driver.getFirst<{state: string}>(
        'SELECT state FROM transfers WHERE transfer_id = ?',
        [input.transferId],
      );
      if (!stateRow) {
        throw new Error('Transfer not found');
      }
      if (stateRow.state === 'completed' || stateRow.state === 'cancelled') {
        throw new Error('Cannot record verified range on terminal transfer');
      }
      const ts = Math.max(0, Math.trunc(input.verifiedAtMs));
      await driver.run(
        `INSERT INTO verified_ranges (transfer_id, start_byte, end_byte, chunk_sha256, verified_at_ms)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(transfer_id, start_byte) DO UPDATE SET
           end_byte = MAX(verified_ranges.end_byte, excluded.end_byte),
           chunk_sha256 = COALESCE(excluded.chunk_sha256, verified_ranges.chunk_sha256),
           verified_at_ms = excluded.verified_at_ms`,
        [
          input.transferId,
          Math.trunc(input.startByte),
          Math.trunc(input.endByte),
          chunkSha,
          ts,
        ],
      );
      const sumRow = await driver.getFirst<{total: number}>(
        'SELECT COALESCE(SUM(end_byte - start_byte), 0) AS total FROM verified_ranges WHERE transfer_id = ?',
        [input.transferId],
      );
      const totalVerified = Number(sumRow?.total ?? 0);
      await driver.run(
        'UPDATE transfers SET verified_bytes = ?, updated_at_ms = ? WHERE transfer_id = ?',
        [totalVerified, ts, input.transferId],
      );
      return totalVerified;
    });
  }

  listVerifiedRanges(transferId: string): Promise<VerifiedRangeRecord[]> {
    return this.enqueue(driver => queries.listVerifiedRanges(driver, transferId));
  }

  clearVerifiedRanges(transferId: string): Promise<void> {
    return this.withTx(async driver => {
      await driver.run('DELETE FROM verified_ranges WHERE transfer_id = ?', [transferId]);
      await driver.run(
        'UPDATE transfers SET verified_bytes = 0, updated_at_ms = ? WHERE transfer_id = ?',
        [Math.max(0, Math.trunc(this.now())), transferId],
      );
    });
  }

  addNetworkUsage(input: NetworkUsageInput): Promise<NetworkUsageRecord> {
    if (input.bytes < 0) {
      return Promise.reject(new Error('bytes must be non-negative'));
    }
    const ts = Math.max(0, Math.trunc(input.updatedAtMs));
    return this.withTx(async driver => {
      await driver.run(
        `INSERT INTO network_usage (period_key, interface_kind, category, direction, bytes, updated_at_ms)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(period_key, interface_kind, category, direction) DO UPDATE SET
           bytes = network_usage.bytes + excluded.bytes,
           updated_at_ms = excluded.updated_at_ms`,
        [
          input.periodKey,
          input.interfaceKind,
          input.category,
          input.direction,
          Math.trunc(input.bytes),
          ts,
        ],
      );
      const row = await driver.getFirst<{
        period_key: string;
        interface_kind: string;
        category: string;
        direction: string;
        bytes: number;
        updated_at_ms: number;
      }>(
        `SELECT period_key, interface_kind, category, direction, bytes, updated_at_ms
         FROM network_usage
         WHERE period_key = ? AND interface_kind = ? AND category = ? AND direction = ?`,
        [input.periodKey, input.interfaceKind, input.category, input.direction],
      );
      return {
        periodKey: row?.period_key ?? input.periodKey,
        interfaceKind: row?.interface_kind ?? input.interfaceKind,
        category: row?.category ?? input.category,
        direction: row?.direction ?? input.direction,
        bytes: row?.bytes ?? input.bytes,
        updatedAtMs: row?.updated_at_ms ?? ts,
      };
    });
  }

  listNetworkUsage(periodKey?: string): Promise<NetworkUsageRecord[]> {
    return this.enqueue(driver => queries.listNetworkUsage(driver, periodKey));
  }

  touchDeviceContact(deviceId: string): Promise<void> {
    return this.enqueue(async driver => {
      await driver.run('UPDATE devices SET last_contact_ms = ? WHERE device_id = ?', [
        Math.max(0, Math.trunc(this.now())),
        deviceId,
      ]);
    });
  }

  getPeerState(peerDeviceId: string, category: string): Promise<PeerStateRecord | null> {
    return this.enqueue(driver => queries.getPeerState(driver, peerDeviceId, category));
  }

  async receiveSnapshot(
    peerDeviceId: string, category: string, generation: string,
    fetchPage: (cursor?: string) => Promise<SnapshotPage>,
    checkAccess: () => void,
  ): Promise<ApplyBatchResult & {watermarkSeq: number}> {
    // Do not hold the database write lock over the network. Only publish a
    // complete set of pages. Temp rows disappear when the connection closes.
    const stage = await this.enqueue(async driver => {
      await driver.exec(`CREATE TEMP TABLE IF NOT EXISTS incoming_pages (
        stage TEXT NOT NULL, page INTEGER NOT NULL, items TEXT NOT NULL,
        PRIMARY KEY (stage, page)
      ) WITHOUT ROWID`);
      return (await driver.getFirst<{id: string}>('SELECT hex(randomblob(16)) AS id'))!.id;
    });
    let cursor: string | undefined;
    let watermarkSeq = 0;
    let count = 0;
    const seen = new Set<string>();
    try {
      while (true) {
        checkAccess();
        const page = await fetchPage(cursor);
        if (page.dbGeneration !== generation || page.category !== category ||
            !Number.isSafeInteger(page.watermarkSeq) || page.watermarkSeq < 0) {
          throw new Error('Snapshot identity changed. Retry sync.');
        }
        if (count === 0) watermarkSeq = page.watermarkSeq;
        else if (page.watermarkSeq !== watermarkSeq) {
          throw new Error('Snapshot changed during transfer. Retry sync.');
        }
        await this.enqueue(driver => driver.run(
          'INSERT INTO incoming_pages VALUES (?, ?, ?)', [stage, count++, JSON.stringify(page.items)],
        ));
        if (!page.hasMore) break;
        if (!page.nextCursor || seen.has(page.nextCursor)) throw new Error('Invalid snapshot cursor');
        cursor = page.nextCursor;
        seen.add(cursor);
      }
      return await this.withTx(async driver => {
        const total = {applied: 0, skippedDuplicate: 0, skippedStale: 0, rejected: [], watermarkSeq};
        for (let i = 0; i < count; i++) {
          checkAccess();
          const row = await driver.getFirst<{items: string}>(
            'SELECT items FROM incoming_pages WHERE stage = ? AND page = ?', [stage, i],
          );
          if (!row) throw new Error('Incomplete snapshot');
          const res = await applyRemoteChangesTx(driver, peerDeviceId, category,
            JSON.parse(row.items), undefined, this.now(), MAX_CLOCK_DRIFT_MS);
          if (res.rejected.some(r => r.retryable)) throw new Error('Snapshot contains retryable rejected records. Retry sync.');
          total.applied += res.applied;
          total.skippedDuplicate += res.skippedDuplicate;
          total.skippedStale += res.skippedStale;
          (total.rejected as Array<{opId: string; reason: string; retryable?: boolean}>).push(...res.rejected);
        }
        checkAccess();
        await driver.run('DELETE FROM snapshot_pushes WHERE peer_device_id = ? AND category = ?', [peerDeviceId, category]);
        await driver.run(`INSERT INTO peer_state
          (peer_device_id, category, db_generation, receive_cursor, acked_send_cursor, updated_at_ms)
          VALUES (?, ?, ?, ?, 0, ?) ON CONFLICT(peer_device_id, category) DO UPDATE SET
          db_generation = excluded.db_generation, receive_cursor = excluded.receive_cursor,
          acked_send_cursor = 0, updated_at_ms = excluded.updated_at_ms`,
          [peerDeviceId, category, generation, watermarkSeq, this.now()]);
        return total;
      });
    } finally {
      await this.enqueue(driver => driver.run('DELETE FROM incoming_pages WHERE stage = ?', [stage]));
    }
  }

  hasPushedSnapshot(peerDeviceId: string, category: string, generation: string): Promise<boolean> {
    return this.enqueue(async driver => Boolean(await driver.getFirst(
      'SELECT 1 FROM snapshot_pushes WHERE peer_device_id = ? AND category = ? AND db_generation = ?',
      [peerDeviceId, category, generation],
    )));
  }

  finishSnapshotPush(peerDeviceId: string, category: string, generation: string, seq: number): Promise<void> {
    return this.withTx(async driver => {
      const state = await queries.getPeerState(driver, peerDeviceId, category);
      if (state?.dbGeneration !== generation) throw new Error('Peer changed during snapshot');
      await driver.run('INSERT OR REPLACE INTO snapshot_pushes VALUES (?, ?, ?)', [peerDeviceId, category, generation]);
      await driver.run(`UPDATE peer_state SET acked_send_cursor = ?, updated_at_ms = ?
        WHERE peer_device_id = ? AND category = ?`, [seq, this.now(), peerDeviceId, category]);
    });
  }

  setPeerReceiveState(
    peerDeviceId: string,
    category: string,
    dbGeneration: string | null,
    receiveCursor: number,
  ): Promise<void> {
    return this.withTx(async driver => {
      await driver.run(
        `INSERT INTO peer_state (
           peer_device_id, category, db_generation, receive_cursor, acked_send_cursor, updated_at_ms
         ) VALUES (?, ?, ?, ?, 0, ?)
         ON CONFLICT(peer_device_id, category) DO UPDATE SET
           db_generation = excluded.db_generation,
           receive_cursor = excluded.receive_cursor,
           updated_at_ms = excluded.updated_at_ms`,
        [
          peerDeviceId,
          category,
          dbGeneration,
          Math.max(0, Math.trunc(receiveCursor)),
          Math.max(0, Math.trunc(this.now())),
        ],
      );
    });
  }

  commitMigrationBatch(
    migrationId: string,
    sourceKind: string,
    checkpointJson: string,
    inventoryJson: string | null,
    batch: MigrationBatchPayload,
    meta?: {sourceFingerprint?: string; schemaVersion?: number; baselineJson?: string | null},
  ): Promise<void> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const deviceId = await readMetaValue(driver, 'installation_id');
      const hlcState = await loadHlcState(driver);

      for (const marker of batch.clearMarkers) {
        await applyProgressClear(driver, marker);
        advanceHlcSafely(hlcState, marker.versionHlc, nowMs);
      }
      for (const del of batch.deletions) {
        await applyRawDeletion(driver, del);
        advanceHlcSafely(hlcState, del.versionHlc, nowMs);
      }
      for (const title of batch.titles ?? []) {
        const version = title.versionHlc || hlcFromLegacyTimestamp(title.updatedAtMs, deviceId);
        await driver.run(
          `INSERT INTO titles (title_key, media_type, provider, link, external_ids_json, display_title, poster, background, updated_at_ms, version_hlc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(title_key) DO UPDATE SET
             media_type = COALESCE(excluded.media_type, titles.media_type),
             provider = COALESCE(excluded.provider, titles.provider),
             link = COALESCE(excluded.link, titles.link),
             external_ids_json = COALESCE(excluded.external_ids_json, titles.external_ids_json),
             display_title = excluded.display_title,
             poster = COALESCE(excluded.poster, titles.poster),
             background = COALESCE(excluded.background, titles.background),
             updated_at_ms = excluded.updated_at_ms,
             version_hlc = excluded.version_hlc
           WHERE excluded.version_hlc > titles.version_hlc`,
          [title.titleKey, title.mediaType ?? null, title.provider ?? null, title.link ?? null, title.externalIdsJson ?? null, title.displayTitle, title.poster ?? null, title.background ?? null, Math.max(0, Math.trunc(title.updatedAtMs)), version],
        );
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const alias of batch.titleAliases ?? []) {
        await driver.run(
          `INSERT OR IGNORE INTO title_aliases (alias_key, title_key, provider, created_at_ms)
           VALUES (?, ?, ?, ?)`,
          [alias.aliasKey, alias.titleKey, alias.provider ?? null, Math.max(0, Math.trunc(alias.createdAtMs))],
        );
      }
      for (const ep of batch.episodes ?? []) {
        const version = ep.versionHlc || hlcFromLegacyTimestamp(nowMs, deviceId);
        await driver.run(
          `INSERT INTO episodes (episode_key, title_key, season_number, episode_number, season_title, episode_title, provider_episode_id, edition, version_hlc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(episode_key) DO UPDATE SET
             season_number = COALESCE(excluded.season_number, episodes.season_number),
             episode_number = COALESCE(excluded.episode_number, episodes.episode_number),
             season_title = COALESCE(excluded.season_title, episodes.season_title),
             episode_title = COALESCE(excluded.episode_title, episodes.episode_title),
             provider_episode_id = COALESCE(excluded.provider_episode_id, episodes.provider_episode_id),
             edition = COALESCE(excluded.edition, episodes.edition),
             version_hlc = excluded.version_hlc
           WHERE excluded.version_hlc > episodes.version_hlc`,
          [ep.episodeKey, ep.titleKey, ep.seasonNumber ?? null, ep.episodeNumber ?? null, ep.seasonTitle ?? null, ep.episodeTitle ?? null, ep.providerEpisodeId ?? null, ep.edition ?? null, version],
        );
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const col of batch.collections) {
        const version = col.versionHlc || hlcFromLegacyTimestamp(col.updatedAtMs, deviceId);
        await applyCollectionUpsert(driver, col, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const item of batch.watchlist) {
        const version = item.versionHlc || hlcFromLegacyTimestamp(item.updatedAtMs, deviceId);
        await applyWatchlistUpsert(driver, item, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const mem of batch.memberships) {
        const version = mem.versionHlc || hlcFromLegacyTimestamp(0, deviceId);
        await applyMembershipUpsert(driver, mem, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const entry of batch.history) {
        const version = entry.versionHlc || hlcFromLegacyTimestamp(entry.lastPlayedMs, deviceId);
        await applyHistoryUpsert(driver, entry, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const prog of batch.progress) {
        const version = prog.versionHlc || hlcFromLegacyTimestamp(prog.lastPlayedMs, deviceId);
        await applyProgressUpsert(driver, prog, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const asset of batch.assets) {
        const version = asset.versionHlc || hlcFromLegacyTimestamp(asset.updatedAtMs, deviceId);
        await applyAssetUpsert(driver, asset, version);
        advanceHlcSafely(hlcState, version, nowMs);
      }
      for (const lf of batch.localFiles) {
        await applyLocalFileUpsert(driver, lf);
      }
      for (const loc of batch.localLocators ?? []) {
        await driver.run(
          `INSERT INTO local_locators (portable_key, kind, provider, local_value, updated_at_ms)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(portable_key) DO UPDATE SET
             local_value = excluded.local_value,
             updated_at_ms = MAX(local_locators.updated_at_ms, excluded.updated_at_ms)`,
          [loc.portableKey, loc.kind, loc.provider ?? '', loc.localValue, Math.max(0, Math.trunc(loc.updatedAtMs))],
        );
      }
      for (const bad of batch.unrecognized) {
        await driver.run(
          `INSERT OR IGNORE INTO migration_unrecognized (migration_id, record_kind, reason, raw_json, created_at_ms)
           VALUES (?, ?, ?, ?, ?)`,
          [migrationId, bad.recordKind, bad.reason, bad.rawJson, Math.max(0, Math.trunc(nowMs))],
        );
      }

      await saveHlcState(driver, hlcState);

      await driver.run(
        `INSERT INTO migration_state (
           migration_id, source_kind, status, checkpoint_json, inventory_json,
           source_fingerprint, schema_version, baseline_json, updated_at_ms
         ) VALUES (?, ?, 'in_progress', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(migration_id) DO UPDATE SET
           source_kind = excluded.source_kind,
           status = 'in_progress',
           checkpoint_json = excluded.checkpoint_json,
           inventory_json = COALESCE(excluded.inventory_json, migration_state.inventory_json),
           source_fingerprint = COALESCE(excluded.source_fingerprint, migration_state.source_fingerprint),
           schema_version = COALESCE(excluded.schema_version, migration_state.schema_version),
           baseline_json = COALESCE(excluded.baseline_json, migration_state.baseline_json),
           updated_at_ms = excluded.updated_at_ms`,
        [
          migrationId,
          sourceKind,
          checkpointJson,
          inventoryJson ?? null,
          meta?.sourceFingerprint ?? null,
          meta?.schemaVersion ?? null,
          meta?.baselineJson ?? null,
          Math.max(0, Math.trunc(nowMs)),
        ],
      );
    });
  }

  finalizeMigration(
    migrationId: string,
    validationJson: string,
    status: 'completed' | 'failed',
  ): Promise<void> {
    return this.enqueue(async driver => {
      const nowMs = Math.max(0, Math.trunc(this.now()));
      const completedAt = status === 'completed' ? nowMs : null;
      const res = await driver.run(
        `UPDATE migration_state
         SET status = ?, validation_json = ?, updated_at_ms = ?, completed_at_ms = ?
         WHERE migration_id = ?`,
        [status, validationJson, nowMs, completedAt, migrationId],
      );
      if (res.changes === 0) {
        await driver.run(
          `INSERT INTO migration_state (
             migration_id, source_kind, status, checkpoint_json, validation_json, updated_at_ms, completed_at_ms
           ) VALUES (?, 'v1', ?, '{}', ?, ?, ?)`,
          [migrationId, status, validationJson, nowMs, completedAt],
        );
      }
    });
  }

  private async resetAllTables(driver: SqliteDriver): Promise<void> {
    await driver.exec('DROP TABLE IF EXISTS private_snapshot_cursors');
    const tables = [
      'devices',
      'titles',
      'title_aliases',
      'episodes',
      'progress',
      'history',
      'watchlist',
      'collections',
      'memberships',
      'feed_catalogs',
      'feed_settings',
      'provider_sources',
      'provider_states',
      'assets',
      'local_files',
      'deletions',
      'clear_markers',
      'changes',
      'applied_ops',
      'rejected_ops',
      'category_state',
      'peer_state',
      'snapshot_pushes',
      'transfers',
      'verified_ranges',
      'local_locators',
      'peer_shared_assets',
      'network_usage',
      'migration_state',
      'migration_unrecognized',
    ];
    for (const table of tables) {
      await driver.run(`DELETE FROM ${table}`);
    }
    await driver.run(
      "UPDATE meta SET value = lower(hex(randomblob(16))) WHERE key = 'installation_id'",
    );
    await driver.run(
      "UPDATE meta SET value = lower(hex(randomblob(16))) WHERE key = 'db_generation'",
    );
    await driver.run("UPDATE meta SET value = '0' WHERE key = 'hlc_physical_ms'");
    await driver.run("UPDATE meta SET value = '0' WHERE key = 'hlc_logical'");
  }

  exportBackupRows(tables: string[]): Promise<BackupRows> {
    return this.withTx(async driver => {
      const rows: BackupRows = {};
      for (const table of tables) {
        if (!backupTables.has(table)) throw new Error('Invalid backup table');
        rows[table] = await driver.getAll<BackupRows[string][number]>(`SELECT * FROM ${table}`);
      }
      return rows;
    });
  }

  resetForBackupRestore(rows: BackupRows = {}, rotate = true, replace: string[] = []): Promise<StoreMeta> {
    return this.withTx(async driver => {
      await driver.exec('DROP TABLE IF EXISTS private_snapshot_cursors');
      const state = await loadHlcState(driver);
      const deviceId = await readMetaValue(driver, 'installation_id');
      const nowMs = this.now();
      const pkCols: Record<string, string[]> = {
        titles: ['title_key'],
        title_aliases: ['alias_key'],
        episodes: ['episode_key'],
        progress: ['playable_key'],
        history: ['entry_key'],
        watchlist: ['link'],
        collections: ['id'],
        memberships: ['watchlist_link', 'collection_id'],
        assets: ['media_key'],
        deletions: ['entity_kind', 'entity_key'],
        clear_markers: ['scope'],
        feed_catalogs: ['id'],
        feed_settings: ['scope'],
        provider_states: ['provider_key'],
      };
      const catKind: Record<string, [string, string]> = {
        history: ['history', 'history'],
        progress: ['history', 'progress'],
        clear_markers: ['history', 'clear_marker'],
        watchlist: ['watchlist', 'watchlist'],
        collections: ['watchlist', 'collection'],
        memberships: ['watchlist', 'membership'],
        assets: ['assets', 'asset'],
        feed_catalogs: ['feed', 'feed_catalog'],
        feed_settings: ['feed', 'feed_settings'],
        provider_states: ['providers', 'provider_state'],
      };
      const boolCols = new Set([
        'completed', 'visible', 'progress_only', 'is_series', 'is_subtitle',
        'hidden', 'show_hero', 'show_search', 'installed', 'disabled',
      ]);
      const snakeToCamel = (s: string) => s.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
      const deletableKinds = new Set([
        'history', 'progress', 'watchlist', 'collection', 'membership', 'asset', 'feed_catalog',
      ]);
      const entityKeyOf = (table: string, row: Record<string, unknown>): string => {
        const pk = pkCols[table] ?? [];
        if (table === 'memberships') {
          return JSON.stringify([String(row.watchlist_link ?? ''), String(row.collection_id ?? '')]);
        }
        return String(row[pk[0]] ?? '');
      };

      const replaceSet = new Set<string>();
      for (const table of replace) {
        if (!backupTables.has(table)) throw new Error('Invalid backup table');
        // An omitted table is preserved; only an explicitly provided array (including []) replaces it.
        if (Object.prototype.hasOwnProperty.call(rows, table)) {
          if (!Array.isArray(rows[table])) throw new Error('Invalid backup table');
          replaceSet.add(table);
        }
      }

      const validatedEntries: Array<{
        table: string;
        columns: Array<{name: string; type: string; notnull: number}>;
        records: Array<{row: Record<string, string | number | null>; values: Array<string | number | null>}>;
      }> = [];
      for (const [table, records] of Object.entries(rows)) {
        if (!backupTables.has(table) || !Array.isArray(records)) throw new Error('Invalid backup table');
        const columns = await driver.getAll<{name: string; type: string; notnull: number}>(
          `PRAGMA table_info(${table})`,
        );
        const validatedRecords: Array<{row: Record<string, string | number | null>; values: Array<string | number | null>}> = [];
        for (const row of records) {
          if (!row || Object.keys(row).length !== columns.length) throw new Error('Invalid backup row');
          const values: Array<string | number | null> = columns.map(({name, type, notnull}) => {
            const value = row[name];
            if (value === null && !notnull) return null;
            if (type === 'TEXT' ? typeof value !== 'string' :
                type === 'INTEGER' ? !Number.isSafeInteger(value) : !Number.isFinite(value)) {
              throw new Error(`Invalid backup field ${table}.${name}`);
            }
            if (name.endsWith('_json') && typeof value === 'string') JSON.parse(value);
            if (name === 'version_hlc') {
              const hlc = parseHlc(String(value));
              if (hlc.physicalMs > nowMs + MAX_CLOCK_DRIFT_MS) throw new Error('Invalid backup clock');
              advanceHlcSafely(state, String(value), nowMs);
            }
            return value;
          });
          validatedRecords.push({row, values});
        }
        validatedEntries.push({table, columns, records: validatedRecords});
      }

      const pendingChanges: Array<[string, string, string, string, string, Record<string, unknown>]> = [];
      const compactCategories = new Set<string>();
      for (const table of replaceSet) {
        if (!rotate && catKind[table]) {
          const [cat, kind] = catKind[table];
          const pk = pkCols[table] ?? [];
          if (pk.length > 0) {
            const incomingKeys = new Set(
              (rows[table] ?? []).map(r => entityKeyOf(table, r)),
            );
            const existingRows = await driver.getAll<Record<string, unknown>>(
              `SELECT ${pk.join(', ')} FROM ${table}`,
            );
            for (const existingRow of existingRows) {
              const existingKey = entityKeyOf(table, existingRow);
              if (incomingKeys.has(existingKey)) continue;
              if (deletableKinds.has(kind)) {
                const delVer = hlcTick(state, nowMs, deviceId);
                const payload: Record<string, unknown> = {deletedAtMs: nowMs};
                if (table === 'memberships') {
                  payload.watchlistLink = String(existingRow.watchlist_link ?? '');
                  payload.collectionId = String(existingRow.collection_id ?? '');
                }
                pendingChanges.push([cat, kind, existingKey, 'delete', delVer, payload]);
                await driver.run(
                  `INSERT OR REPLACE INTO deletions (entity_kind, entity_key, deleted_at_ms, version_hlc)
                   VALUES (?, ?, ?, ?)`,
                  [kind, existingKey, nowMs, delVer],
                );
              } else {
                compactCategories.add(cat);
              }
            }
          }
        }
        await driver.run(`DELETE FROM ${table}`);
      }
      if (rotate) {
        const clearTransient = [
          'devices', 'peer_state', 'snapshot_pushes', 'changes', 'applied_ops', 'rejected_ops',
          'category_state', 'transfers', 'verified_ranges', 'local_locators', 'peer_shared_assets',
        ];
        for (const table of clearTransient) {
          await driver.run(`DELETE FROM ${table}`);
        }
      }

      for (const {table, columns, records} of validatedEntries) {
        const overwrite = replaceSet.has(table);
        const sql = `INSERT ${overwrite ? '' : 'OR REPLACE'} INTO ${table} VALUES (${columns.map(() => '?').join(',')})`;
        const pk = pkCols[table] ?? [];
        for (const {row, values} of records) {
          let shouldInsert = true;
          if (!overwrite && 'version_hlc' in row && pk.length > 0) {
            const cond = pk.map(c => `${c} = ?`).join(' AND ');
            const existing = await driver.getFirst<{version_hlc: string}>(
              `SELECT version_hlc FROM ${table} WHERE ${cond}`,
              pk.map(c => row[c] ?? null),
            );
            if (existing && existing.version_hlc >= String(row.version_hlc ?? '')) {
              shouldInsert = false;
            }
          }
          if (!shouldInsert) continue;
          if (!rotate && catKind[table]) {
            const [cat, kind] = catKind[table];
            const newVer = hlcTick(state, nowMs, deviceId);
            const hlcIdx = columns.findIndex(c => c.name === 'version_hlc');
            const copy: Record<string, unknown> = {};
            for (const [k, v] of Object.entries(row)) {
              copy[snakeToCamel(k)] = boolCols.has(k) && typeof v === 'number' ? v !== 0 : v;
            }
            if (hlcIdx >= 0) {
              values[hlcIdx] = newVer;
              copy.versionHlc = newVer;
            }
            const entityKey = entityKeyOf(table, row);
            const opType = kind === 'clear_marker' ? 'clear' : 'upsert';
            pendingChanges.push([cat, kind, entityKey, opType, newVer, copy]);
          }
          await driver.run(sql, values);
        }
      }
      await saveHlcState(driver, state);
      if (!rotate) {
        for (const [cat, kind, entityKey, opType, ver, payload] of pendingChanges) {
          await this.recordChange(driver, cat, kind, entityKey, opType, ver, payload, nowMs);
          await driver.run(
            `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
             VALUES (?, 0, 0, 1, 0)
             ON CONFLICT(category) DO UPDATE SET view_revision = category_state.view_revision + 1`,
            [cat],
          );
        }
        for (const cat of compactCategories) {
          await driver.run(
            `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
             VALUES (?, 0, 0, 1, 0)
             ON CONFLICT(category) DO UPDATE SET
               compacted_through_seq = MAX(category_state.compacted_through_seq, category_state.latest_seq),
               view_revision = category_state.view_revision + 1`,
            [cat],
          );
        }
      }
      if (rotate) {
        await driver.run("UPDATE meta SET value = lower(hex(randomblob(16))) WHERE key IN ('installation_id', 'db_generation')");
      }
      return queries.getStoreMeta(driver);
    });
  }

  eraseAllData(): Promise<StoreMeta> {
    return this.enqueue(async driver => {
      await driver.exec('BEGIN IMMEDIATE');
      try {
        await this.resetAllTables(driver);
        await driver.exec('COMMIT');
      } catch (err) {
        try {
          await driver.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure if SQLite already rolled back.
        }
        throw err;
      }
      try {
        await driver.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      } catch {
        // Ignore checkpoint error on non-WAL or read-only test modes.
      }
      return queries.getStoreMeta(driver);
    });
  }

  upsertHistoryAndProgress(
    history: HistoryInput,
    progress?: ProgressInput | null,
    locators: Array<{portableKey: string; kind: string; provider?: string; localValue: string; updatedAtMs: number}> = [],
    title?: {titleKey: string; mediaType?: string | null; provider?: string | null; link?: string | null; externalIdsJson?: string | null; displayTitle: string; poster?: string | null; background?: string | null; updatedAtMs: number; versionHlc?: string | null} | null,
    episode?: {episodeKey: string; titleKey: string; seasonNumber?: number | null; episodeNumber?: number | null; seasonTitle?: string | null; episodeTitle?: string | null; providerEpisodeId?: string | null; edition?: string | null; versionHlc?: string | null} | null,
  ): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const histVer = await this.nextLocalHlc(driver, nowMs);
      const nextHist: HistoryInput = {...history, versionHlc: histVer};
      const outcome = await applyHistoryUpsert(driver, nextHist, histVer);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot be stored in sync library');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'history', 'history', nextHist.entryKey, 'upsert', histVer, nextHist, nowMs);
      }
      if (progress) {
        const progVer = await this.nextLocalHlc(driver, nowMs);
        const nextProg: ProgressInput = {...progress, versionHlc: progVer};
        const progOutcome = await applyProgressUpsert(driver, nextProg, progVer);
        if (progOutcome === 'rejected_forbidden') {
          throw new Error('Local folder progress cannot be stored in sync library');
        }
        if (progOutcome === 'applied') {
          await this.recordChange(driver, 'history', 'progress', nextProg.playableKey, 'upsert', progVer, nextProg, nowMs);
        }
      }
      if (title) {
        const ver = title.versionHlc || (await this.nextLocalHlc(driver, nowMs));
        await driver.run(
          `INSERT INTO titles (title_key, media_type, provider, link, external_ids_json, display_title, poster, background, updated_at_ms, version_hlc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(title_key) DO UPDATE SET
             display_title = excluded.display_title,
             poster = COALESCE(excluded.poster, titles.poster),
             background = COALESCE(excluded.background, titles.background),
             updated_at_ms = excluded.updated_at_ms,
             version_hlc = excluded.version_hlc
           WHERE excluded.version_hlc > titles.version_hlc`,
          [title.titleKey, title.mediaType ?? null, title.provider ?? null, title.link ?? null, title.externalIdsJson ?? null, title.displayTitle, title.poster ?? null, title.background ?? null, Math.max(0, Math.trunc(title.updatedAtMs)), ver],
        );
      }
      if (episode) {
        const ver = episode.versionHlc || (await this.nextLocalHlc(driver, nowMs));
        await driver.run(
          `INSERT INTO episodes (episode_key, title_key, season_number, episode_number, season_title, episode_title, provider_episode_id, edition, version_hlc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(episode_key) DO UPDATE SET
             season_number = COALESCE(excluded.season_number, episodes.season_number),
             episode_number = COALESCE(excluded.episode_number, episodes.episode_number),
             season_title = COALESCE(excluded.season_title, episodes.season_title),
             episode_title = COALESCE(excluded.episode_title, episodes.episode_title),
             provider_episode_id = COALESCE(excluded.provider_episode_id, episodes.provider_episode_id),
             edition = COALESCE(excluded.edition, episodes.edition),
             version_hlc = excluded.version_hlc
           WHERE excluded.version_hlc > episodes.version_hlc`,
          [episode.episodeKey, episode.titleKey, episode.seasonNumber ?? null, episode.episodeNumber ?? null, episode.seasonTitle ?? null, episode.episodeTitle ?? null, episode.providerEpisodeId ?? null, episode.edition ?? null, ver],
        );
      }
      for (const loc of locators) {
        await driver.run(
          `INSERT INTO local_locators (portable_key, kind, provider, local_value, updated_at_ms)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(portable_key) DO UPDATE SET
             local_value = excluded.local_value,
             updated_at_ms = MAX(local_locators.updated_at_ms, excluded.updated_at_ms)`,
          [loc.portableKey, loc.kind, loc.provider ?? '', loc.localValue, Math.max(0, Math.trunc(loc.updatedAtMs))],
        );
      }
      return histVer;
    });
  }

  hideTitleFromContinueWatching(titleKey: string): Promise<number> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const rows = await driver.getAll<{
        entry_key: string;
        title_key: string;
        playable_key: string;
        provider: string;
        link: string;
        title: string;
        is_series: number;
        progress_only: number;
        last_played_ms: number;
      }>(
        `SELECT entry_key, title_key, playable_key, provider, link, title, is_series, progress_only, last_played_ms
         FROM history WHERE title_key = ? AND visible = 1`,
        [titleKey],
      );
      let count = 0;
      for (const row of rows) {
        const version = await this.nextLocalHlc(driver, nowMs);
        const input: HistoryInput = {
          entryKey: row.entry_key,
          titleKey: row.title_key,
          playableKey: row.playable_key,
          provider: row.provider,
          link: row.link,
          title: row.title,
          poster: null,
          background: null,
          episodeTitle: null,
          seasonTitle: null,
          episodeJson: null,
          mediaType: null,
          isSeries: row.is_series !== 0,
          playbackRate: null,
          lastPlayedMs: row.last_played_ms,
          visible: false,
          progressOnly: row.progress_only !== 0,
          versionHlc: version,
        };
        if ((await applyHistoryUpsert(driver, input, version)) === 'applied') {
          await this.recordChange(driver, 'history', 'history', input.entryKey, 'upsert', version, input, nowMs);
          count += 1;
        }
      }
      return count;
    });
  }

  upsertAssetAndLocalFile(
    asset: AssetInput,
    localFile?: LocalFileInput | null,
    locators: Array<{portableKey: string; kind: string; provider?: string; localValue: string; updatedAtMs: number}> = [],
  ): Promise<string> {
    return this.withTx(async driver => {
      const nowMs = this.now();
      const version = await this.nextLocalHlc(driver, nowMs);
      const nextAsset: AssetInput = {...asset, versionHlc: version};
      const outcome = await applyAssetUpsert(driver, nextAsset, version);
      if (outcome === 'rejected_forbidden') {
        throw new Error('Local folder items cannot be stored as sync assets');
      }
      if (outcome === 'applied') {
        await this.recordChange(driver, 'assets', 'asset', nextAsset.mediaKey, 'upsert', version, nextAsset, nowMs);
      }
      if (localFile) {
        await applyLocalFileUpsert(driver, localFile);
      }
      for (const loc of locators) {
        await driver.run(
          `INSERT INTO local_locators (portable_key, kind, provider, local_value, updated_at_ms)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(portable_key) DO UPDATE SET
             local_value = excluded.local_value,
             updated_at_ms = MAX(local_locators.updated_at_ms, excluded.updated_at_ms)`,
          [loc.portableKey, loc.kind, loc.provider ?? '', loc.localValue, Math.max(0, Math.trunc(loc.updatedAtMs))],
        );
      }
      return version;
    });
  }

  readProgressUpdatedSince(sinceMs: number): Promise<ProgressRecord[]> {
    return this.enqueue(driver => queries.readProgressUpdatedSince(driver, sinceMs));
  }

  readClearMarkers(): Promise<import('./types').ClearMarkerRecord[]> {
    return this.enqueue(driver => queries.readClearMarkers(driver));
  }

  listRejectedOps(peerDeviceId?: string): Promise<import('./types').RejectedOpRecord[]> {
    return this.enqueue(driver => queries.listRejectedOps(driver, peerDeviceId));
  }

  clearRejectedOps(peerDeviceId?: string): Promise<void> {
    return this.withTx(async driver => {
      if (peerDeviceId) {
        await driver.run('DELETE FROM rejected_ops WHERE peer_device_id = ?', [peerDeviceId]);
      } else {
        await driver.run('DELETE FROM rejected_ops');
      }
    });
  }

  readDirtyHydrationCategories(): Promise<import('./types').DirtyCategoryRevision[]> {
    return this.enqueue(driver => queries.readDirtyHydrationCategories(driver));
  }

  markCategoryHydrated(category: string, revision: number): Promise<void> {
    return this.withTx(async driver => {
      await driver.run(
        `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
         VALUES (?, 0, 0, ?, ?)
         ON CONFLICT(category) DO UPDATE SET
           hydrated_revision = MAX(category_state.hydrated_revision, excluded.hydrated_revision)`,
        [category, Math.max(0, Math.trunc(revision)), Math.max(0, Math.trunc(revision))],
      );
    });
  }

  countPendingChanges(peerDeviceId?: string): Promise<number> {
    return this.enqueue(driver => queries.countPendingChanges(driver, peerDeviceId));
  }

  upsertLocalLocators(locators: import('./types').LocalLocatorInput[]): Promise<void> {
    return this.withTx(async driver => {
      for (const loc of locators) {
        await driver.run(
          `INSERT INTO local_locators (portable_key, kind, provider, local_value, updated_at_ms)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(portable_key) DO UPDATE SET
             local_value = excluded.local_value,
             updated_at_ms = MAX(local_locators.updated_at_ms, excluded.updated_at_ms)`,
          [loc.portableKey, loc.kind, loc.provider ?? '', loc.localValue, Math.max(0, Math.trunc(loc.updatedAtMs))],
        );
      }
    });
  }

  getLocalLocators(portableKeys: string[]): Promise<Record<string, string>> {
    return this.enqueue(driver => queries.getLocalLocators(driver, portableKeys));
  }

  getMetaValue(key: string): Promise<string | null> {
    return this.enqueue(async driver => {
      const row = await driver.getFirst<{value: string}>('SELECT value FROM meta WHERE key = ?', [key]);
      return row?.value ?? null;
    });
  }

  setMetaValue(key: string, value: string): Promise<void> {
    return this.withTx(driver => writeMetaValue(driver, key, value));
  }
}

let sharedMobileRepo: SqliteSyncLibraryRepository | null = null;

export function getMobileSyncRepository(): SqliteSyncLibraryRepository {
  if (!sharedMobileRepo) {
    sharedMobileRepo = new SqliteSyncLibraryRepository();
  }
  return sharedMobileRepo;
}
