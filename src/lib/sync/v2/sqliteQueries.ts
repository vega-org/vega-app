import {opaqueId, portable, wireChange} from './wirePrivacy';
import {utf8ToBytes} from './lanCrypto';
import {membershipEntityKey} from './sqliteMutations';
import {SCHEMA_VERSION, type SqliteDriver} from './schema';
import type {
  AssetRecord,
  AssetWithLocalFile,
  ChangePage,
  CollectionRecord,
  ContinueWatchingRecord,
  DeviceRecord,
  FeedCatalogRecord,
  FeedSettingsRecord,
  HistoryCursor,
  HistoryPageOptions,
  HistoryRecord,
  LibraryCounts,
  LocalFileRecord,
  MigrationStateRecord,
  NetworkUsageRecord,
  PageResult,
  PeerStateRecord,
  ProgressRecord,
  ProviderSourceRecord,
  ProviderStateRecord,
  SnapshotPage,
  StoreMeta,
  SyncChange,
  TransferDirection,
  TransferRecord,
  VerifiedRangeRecord,
  WatchlistCursor,
  WatchlistRecord,
} from './types';

export const DEFAULT_PAGE_SIZE = 250;
export const DEFAULT_MAX_BATCH_BYTES = 262_144;

function serializedChangeBytes(change: SyncChange): number {
  return utf8ToBytes(JSON.stringify(change)).length + 1;
}

function clampPageSize(limit?: number): number {
  const n = limit ?? DEFAULT_PAGE_SIZE;
  return Math.min(Math.max(Math.trunc(n), 1), DEFAULT_PAGE_SIZE);
}

interface RawHistoryRow {
  entry_key: string;
  title_key: string;
  playable_key: string;
  provider: string;
  link: string;
  title: string;
  poster: string | null;
  background: string | null;
  episode_title: string | null;
  season_title: string | null;
  episode_json: string | null;
  media_type: string | null;
  is_series: number;
  playback_rate: number | null;
  last_played_ms: number;
  visible: number;
  progress_only: number;
  version_hlc: string;
  position_ms: number | null;
  duration_ms: number | null;
  completed: number | null;
}

function mapHistoryRow(row: RawHistoryRow): HistoryRecord {
  return {
    entryKey: row.entry_key,
    titleKey: row.title_key,
    playableKey: row.playable_key,
    provider: row.provider,
    link: row.link,
    title: row.title,
    poster: row.poster ?? null,
    background: row.background ?? null,
    episodeTitle: row.episode_title ?? null,
    seasonTitle: row.season_title ?? null,
    episodeJson: row.episode_json ?? null,
    mediaType: row.media_type ?? null,
    isSeries: row.is_series !== 0,
    playbackRate: row.playback_rate ?? null,
    lastPlayedMs: row.last_played_ms,
    visible: row.visible !== 0,
    progressOnly: row.progress_only !== 0,
    versionHlc: row.version_hlc,
    positionMs: row.position_ms ?? null,
    durationMs: row.duration_ms ?? null,
    completed: row.completed == null ? null : row.completed !== 0,
  };
}

interface RawProgressRow {
  playable_key: string;
  title_key: string;
  provider: string | null;
  position_ms: number;
  duration_ms: number | null;
  completed: number;
  session_id: string | null;
  session_started_hlc: string | null;
  last_played_ms: number;
  version_hlc: string;
}

function mapProgressRow(row: RawProgressRow): ProgressRecord {
  return {
    playableKey: row.playable_key,
    titleKey: row.title_key,
    provider: row.provider ?? null,
    positionMs: row.position_ms,
    durationMs: row.duration_ms ?? null,
    completed: row.completed !== 0,
    sessionId: row.session_id ?? null,
    sessionStartedHlc: row.session_started_hlc ?? null,
    lastPlayedMs: row.last_played_ms,
    versionHlc: row.version_hlc,
  };
}

export async function getStoreMeta(driver: SqliteDriver): Promise<StoreMeta> {
  const rows = await driver.getAll<{key: string; value: string}>('SELECT key, value FROM meta');
  const map = new Map(rows.map(r => [r.key, r.value]));
  return {
    schemaVersion: SCHEMA_VERSION,
    installationId: map.get('installation_id') || '',
    dbGeneration: map.get('db_generation') || '',
    hlcPhysicalMs: Number(map.get('hlc_physical_ms') || 0),
    hlcLogical: Number(map.get('hlc_logical') || 0),
  };
}

export async function readHistoryPage(
  driver: SqliteDriver,
  options: HistoryPageOptions = {},
): Promise<PageResult<HistoryRecord>> {
  const limit = clampPageSize(options.limit);
  const fetchLimit = limit + 1;
  const conditions: string[] = [];
  const params: Array<string | number | null> = [];
  if (!options.includeHidden) conditions.push('h.visible = 1');
  if (!options.includeProgressOnly) conditions.push('h.progress_only = 0');
  if (options.after) {
    conditions.push('(h.last_played_ms, h.entry_key) < (?, ?)');
    params.push(options.after.lastPlayedMs, options.after.entryKey);
  }
  params.push(fetchLimit);
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await driver.getAll<RawHistoryRow>(
    `SELECT h.entry_key, h.title_key, h.playable_key, h.provider, h.link, h.title,
            h.poster, h.background, h.episode_title, h.season_title, h.episode_json,
            h.media_type, h.is_series, h.playback_rate, h.last_played_ms, h.visible,
            h.progress_only, h.version_hlc, p.position_ms, p.duration_ms, p.completed
     FROM history h
     LEFT JOIN progress p ON p.playable_key = h.playable_key
     ${where}
     ORDER BY h.last_played_ms DESC, h.entry_key DESC
     LIMIT ?`,
    params,
  );
  const hasMore = rows.length > limit;
  const items = (hasMore ? rows.slice(0, limit) : rows).map(mapHistoryRow);
  return {items, hasMore};
}

export async function readContinueWatching(
  driver: SqliteDriver,
  limit: number,
): Promise<ContinueWatchingRecord[]> {
  const clamped = clampPageSize(limit);
  const rows = await driver.getAll<RawHistoryRow>(
    `WITH ranked AS (
       SELECT h.entry_key, h.title_key, h.playable_key, h.provider, h.link, h.title,
              h.poster, h.background, h.episode_title, h.season_title, h.episode_json,
              h.media_type, h.is_series, h.playback_rate, h.last_played_ms, h.visible,
              h.progress_only, h.version_hlc, p.position_ms, p.duration_ms, p.completed,
              ROW_NUMBER() OVER (
                PARTITION BY h.title_key
                ORDER BY h.last_played_ms DESC, h.entry_key DESC
              ) AS rn
       FROM history h
       LEFT JOIN progress p ON p.playable_key = h.playable_key
       WHERE h.visible = 1 AND h.progress_only = 0
     )
     SELECT entry_key, title_key, playable_key, provider, link, title,
            poster, background, episode_title, season_title, episode_json,
            media_type, is_series, playback_rate, last_played_ms, visible,
            progress_only, version_hlc, position_ms, duration_ms, completed
     FROM ranked WHERE rn = 1
     ORDER BY last_played_ms DESC, entry_key DESC
     LIMIT ?`,
    [clamped],
  );
  return rows.map(mapHistoryRow);
}

export async function readCollections(driver: SqliteDriver): Promise<CollectionRecord[]> {
  const rows = await driver.getAll<{
    id: string;
    name: string;
    icon: string;
    color: string | null;
    created_at_ms: number;
    updated_at_ms: number;
    version_hlc: string;
  }>(
    'SELECT id, name, icon, color, created_at_ms, updated_at_ms, version_hlc FROM collections ORDER BY created_at_ms ASC, id ASC',
  );
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    icon: r.icon,
    color: r.color ?? null,
    createdAtMs: r.created_at_ms,
    updatedAtMs: r.updated_at_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function readWatchlistPage(
  driver: SqliteDriver,
  after?: WatchlistCursor,
  limit?: number,
  collectionId?: string,
): Promise<PageResult<WatchlistRecord>> {
  const pageLimit = clampPageSize(limit);
  const fetchLimit = pageLimit + 1;
  type RawWl = {
    link: string;
    title: string;
    poster: string;
    provider: string;
    external_item_json: string | null;
    updated_at_ms: number;
    version_hlc: string;
  };
  let rows: RawWl[];
  if (collectionId && after) {
    rows = await driver.getAll<RawWl>(
      `SELECT w.link, w.title, w.poster, w.provider, w.external_item_json, w.updated_at_ms, w.version_hlc
       FROM watchlist w
       INNER JOIN memberships m ON m.watchlist_link = w.link AND m.collection_id = ?
       WHERE (w.updated_at_ms, w.link) < (?, ?)
       ORDER BY w.updated_at_ms DESC, w.link DESC LIMIT ?`,
      [collectionId, after.updatedAtMs, after.link, fetchLimit],
    );
  } else if (collectionId) {
    rows = await driver.getAll<RawWl>(
      `SELECT w.link, w.title, w.poster, w.provider, w.external_item_json, w.updated_at_ms, w.version_hlc
       FROM watchlist w
       INNER JOIN memberships m ON m.watchlist_link = w.link AND m.collection_id = ?
       ORDER BY w.updated_at_ms DESC, w.link DESC LIMIT ?`,
      [collectionId, fetchLimit],
    );
  } else if (after) {
    rows = await driver.getAll<RawWl>(
      `SELECT link, title, poster, provider, external_item_json, updated_at_ms, version_hlc
       FROM watchlist WHERE (updated_at_ms, link) < (?, ?)
       ORDER BY updated_at_ms DESC, link DESC LIMIT ?`,
      [after.updatedAtMs, after.link, fetchLimit],
    );
  } else {
    rows = await driver.getAll<RawWl>(
      `SELECT link, title, poster, provider, external_item_json, updated_at_ms, version_hlc
       FROM watchlist ORDER BY updated_at_ms DESC, link DESC LIMIT ?`,
      [fetchLimit],
    );
  }
  const hasMore = rows.length > pageLimit;
  const trimmed = hasMore ? rows.slice(0, pageLimit) : rows;
  const items: WatchlistRecord[] = [];
  for (const row of trimmed) {
    const memRows = await driver.getAll<{collection_id: string}>(
      'SELECT collection_id FROM memberships WHERE watchlist_link = ? ORDER BY collection_id ASC',
      [row.link],
    );
    items.push({
      link: row.link,
      title: row.title,
      poster: row.poster,
      provider: row.provider,
      externalItemJson: row.external_item_json ?? null,
      updatedAtMs: row.updated_at_ms,
      versionHlc: row.version_hlc,
      collectionIds: memRows.map(m => m.collection_id),
    });
  }
  return {items, hasMore};
}

export async function readProgressForKeys(
  driver: SqliteDriver,
  playableKeys: string[],
): Promise<ProgressRecord[]> {
  const out: ProgressRecord[] = [];
  for (const key of playableKeys) {
    const row = await driver.getFirst<RawProgressRow>(
      `SELECT playable_key, title_key, provider, position_ms, duration_ms,
              completed, session_id, session_started_hlc, last_played_ms, version_hlc
       FROM progress WHERE playable_key = ?`,
      [key],
    );
    if (row) out.push(mapProgressRow(row));
  }
  return out;
}

export async function readProgressPage(
  driver: SqliteDriver,
  afterKey?: string,
  limit?: number,
): Promise<PageResult<ProgressRecord>> {
  const pageLimit = clampPageSize(limit);
  const fetchLimit = pageLimit + 1;
  const rows = afterKey
    ? await driver.getAll<RawProgressRow>(
        `SELECT playable_key, title_key, provider, position_ms, duration_ms,
                completed, session_id, session_started_hlc, last_played_ms, version_hlc
         FROM progress WHERE playable_key > ? ORDER BY playable_key ASC LIMIT ?`,
        [afterKey, fetchLimit],
      )
    : await driver.getAll<RawProgressRow>(
        `SELECT playable_key, title_key, provider, position_ms, duration_ms,
                completed, session_id, session_started_hlc, last_played_ms, version_hlc
         FROM progress ORDER BY playable_key ASC LIMIT ?`,
        [fetchLimit],
      );
  const hasMore = rows.length > pageLimit;
  return {
    items: (hasMore ? rows.slice(0, pageLimit) : rows).map(mapProgressRow),
    hasMore,
  };
}

export async function readAssetsPage(
  driver: SqliteDriver,
  afterKey?: string,
  limit?: number,
): Promise<PageResult<AssetWithLocalFile>> {
  const pageLimit = clampPageSize(limit);
  const fetchLimit = pageLimit + 1;
  type RawAssetRow = {
    media_key: string;
    asset_id: string;
    title: string;
    show_name: string | null;
    episode_name: string | null;
    season_title: string | null;
    media_type: string;
    is_subtitle: number;
    imdb_id: string | null;
    poster: string | null;
    background: string | null;
    synopsis: string | null;
    provider: string | null;
    info_url: string | null;
    source_link: string | null;
    suggested_file_name: string | null;
    digest_sha256: string | null;
    total_bytes: number;
    variant: string | null;
    subtitle_parent_key: string | null;
    skip_json: string | null;
    completed_at_ms: number;
    updated_at_ms: number;
    version_hlc: string;
    local_uri: string | null;
    display_file_name: string | null;
    availability: string | null;
    suppressed_auto_download: number | null;
    verified_at_ms: number | null;
    local_updated_at_ms: number | null;
  };
  const cols = `a.media_key, a.asset_id, a.title, a.show_name, a.episode_name, a.season_title,
                a.media_type, a.is_subtitle, a.imdb_id, a.poster, a.background, a.synopsis,
                a.provider, a.info_url, a.source_link, a.suggested_file_name, a.digest_sha256,
                a.total_bytes, a.variant, a.subtitle_parent_key, a.skip_json,
                a.completed_at_ms, a.updated_at_ms, a.version_hlc,
                l.local_uri, l.display_file_name, l.availability,
                l.suppressed_auto_download, l.verified_at_ms, l.updated_at_ms AS local_updated_at_ms`;
  const rows = afterKey
    ? await driver.getAll<RawAssetRow>(
        `SELECT ${cols} FROM assets a LEFT JOIN local_files l ON l.media_key = a.media_key
         WHERE a.media_key > ? ORDER BY a.media_key ASC LIMIT ?`,
        [afterKey, fetchLimit],
      )
    : await driver.getAll<RawAssetRow>(
        `SELECT ${cols} FROM assets a LEFT JOIN local_files l ON l.media_key = a.media_key
         ORDER BY a.media_key ASC LIMIT ?`,
        [fetchLimit],
      );
  const hasMore = rows.length > pageLimit;
  const trimmed = hasMore ? rows.slice(0, pageLimit) : rows;
  const items: AssetWithLocalFile[] = trimmed.map(r => {
    const asset: AssetRecord = {
      mediaKey: r.media_key,
      assetId: r.asset_id,
      title: r.title,
      showName: r.show_name ?? null,
      episodeName: r.episode_name ?? null,
      seasonTitle: r.season_title ?? null,
      mediaType: r.media_type,
      isSubtitle: r.is_subtitle !== 0,
      imdbId: r.imdb_id ?? null,
      poster: r.poster ?? null,
      background: r.background ?? null,
      synopsis: r.synopsis ?? null,
      provider: r.provider ?? null,
      infoUrl: r.info_url ?? null,
      sourceLink: r.source_link ?? null,
      suggestedFileName: r.suggested_file_name ?? null,
      digestSha256: r.digest_sha256 ?? null,
      totalBytes: r.total_bytes,
      variant: r.variant ?? null,
      subtitleParentKey: r.subtitle_parent_key ?? null,
      skipJson: r.skip_json ?? null,
      completedAtMs: r.completed_at_ms,
      updatedAtMs: r.updated_at_ms,
      versionHlc: r.version_hlc,
    };
    const localFile: LocalFileRecord | null =
      r.local_uri == null
        ? null
        : {
            mediaKey: r.media_key,
            localUri: r.local_uri,
            displayFileName: r.display_file_name ?? null,
            availability: r.availability ?? 'available',
            suppressedAutoDownload: (r.suppressed_auto_download ?? 0) !== 0,
            verifiedAtMs: r.verified_at_ms ?? null,
            updatedAtMs: r.local_updated_at_ms ?? 0,
          };
    return {asset, localFile};
  });
  return {items, hasMore};
}

export async function readChangesSince(
  driver: SqliteDriver,
  category: string,
  afterSeq: number,
  limit?: number,
  maxBytes?: number,
  excludeOriginPeer?: string,
): Promise<ChangePage> {
  const pageLimit = clampPageSize(limit);
  const budget = Math.min(DEFAULT_MAX_BATCH_BYTES, Math.max(1, maxBytes ?? DEFAULT_MAX_BATCH_BYTES));
  const stateRow = await driver.getFirst<{latest_seq: number; compacted_through_seq: number}>(
    'SELECT latest_seq, compacted_through_seq FROM category_state WHERE category = ?',
    [category],
  );
  const maxRow = await driver.getFirst<{wm: number}>(
    'SELECT COALESCE(MAX(seq), 0) AS wm FROM changes WHERE category = ?',
    [category],
  );
  const latestSeq = Math.max(stateRow?.latest_seq ?? 0, maxRow?.wm ?? 0);
  const compactedThrough = stateRow?.compacted_through_seq ?? 0;
  if (afterSeq < compactedThrough || afterSeq > latestSeq) {
    return {
      changes: [],
      nextCursor: latestSeq,
      hasMore: false,
      baselineRequired: true,
      latestSeq,
    };
  }
  const rows = await driver.getAll<{
    seq: number;
    op_id: string;
    category: string;
    entity_kind: string;
    entity_key: string;
    op_type: string;
    version_hlc: string;
    payload_json: string;
    created_at_ms: number;
  }>(
    `SELECT seq, op_id, category, entity_kind, entity_key, op_type, version_hlc, payload_json, created_at_ms
     FROM changes WHERE category = ? AND seq > ?
       AND entity_kind <> 'provider_source'
       AND (category <> 'providers' OR entity_kind = 'provider_state')
       AND (? IS NULL OR origin_peer_id IS NULL OR origin_peer_id <> ?)
     ORDER BY seq ASC LIMIT ?`,
    [category, afterSeq, excludeOriginPeer ?? null, excludeOriginPeer ?? null, pageLimit + 1],
  );
  const changes: SyncChange[] = [];
  let bytesUsed = 1;
  let hasMore = false;
  let nextCursor = afterSeq;
  for (let i = 0; i < rows.length; i += 1) {
    if (i >= pageLimit) {
      hasMore = true;
      break;
    }
    const r = rows[i];
    if (r.entity_kind === 'provider_state') {
      const {sourceAuthor, providerValue, installed, updatedAtMs} = JSON.parse(r.payload_json);
      r.payload_json = JSON.stringify({sourceAuthor, providerValue, installed, updatedAtMs});
    }
    const change = wireChange({
      seq: r.seq,
      opId: r.op_id,
      category: r.category,
      entityKind: r.entity_kind,
      entityKey: r.entity_key,
      opType: r.op_type,
      versionHlc: r.version_hlc,
      payloadJson: r.payload_json,
      createdAtMs: r.created_at_ms,
    });
    const bytes = serializedChangeBytes(change);
    if (bytesUsed + bytes > budget) {
      if (!changes.length) throw new Error('Sync record exceeds the page byte limit');
      hasMore = true;
      break;
    }
    bytesUsed += bytes;
    nextCursor = r.seq;
    changes.push(change);
  }
  return {changes, nextCursor, hasMore, baselineRequired: false, latestSeq};
}

function subCursor(cursor: string, prefix: string): string | null {
  if (cursor.length === 0 || cursor < prefix) return '';
  if (cursor.startsWith(prefix)) return cursor.slice(prefix.length);
  return null;
}

interface RawDeviceRow {
  device_id: string;
  display_name: string;
  public_identity: string | null;
  pairing_state: string;
  allowed_categories_json: string;
  last_contact_ms: number | null;
  last_sync_ms?: number | null;
  asset_share_mode?: string | null;
  created_at_ms: number;
}

function mapDeviceRow(row: RawDeviceRow): DeviceRecord {
  let allowedCategories: string[] = [];
  try {
    const parsed = JSON.parse(row.allowed_categories_json);
    if (Array.isArray(parsed)) {
      allowedCategories = parsed.filter((v): v is string => typeof v === 'string');
    }
  } catch {
    allowedCategories = [];
  }
  return {
    deviceId: row.device_id,
    displayName: row.display_name,
    publicIdentity: row.public_identity ?? null,
    pairingState: row.pairing_state,
    allowedCategories,
    lastContactMs: row.last_contact_ms ?? null,
    lastSyncMs: row.last_sync_ms ?? null,
    assetShareMode: row.asset_share_mode === 'all' ? 'all' : 'selected',
    createdAtMs: row.created_at_ms,
  };
}

function makeSnapshotOp(
  category: string,
  entityKind: string,
  opType: string,
  entityKey: string,
  versionHlc: string,
  payload: unknown,
  createdAtMs: number,
  cursorKey: string,
): {cursorKey: string; change: SyncChange} {
  return {
    cursorKey,
    change: {
      seq: null,
      opId: `snap:${entityKind}:${opType}:${entityKey}:${versionHlc}`,
      category,
      entityKind,
      entityKey,
      opType,
      versionHlc,
      payloadJson: JSON.stringify(payload),
      createdAtMs,
    },
  };
}

export async function readSnapshotPage(
  driver: SqliteDriver,
  category: string,
  afterKey?: string,
  limit?: number,
  maxBytes?: number,
): Promise<SnapshotPage> {
  const pageLimit = clampPageSize(limit);
  const budget = Math.min(DEFAULT_MAX_BATCH_BYTES, Math.max(1, maxBytes ?? DEFAULT_MAX_BATCH_BYTES));
  const meta = await getStoreMeta(driver);
  const stateWm = await driver.getFirst<{latest_seq: number}>(
    'SELECT latest_seq FROM category_state WHERE category = ?',
    [category],
  );
  const wm = await driver.getFirst<{wm: number}>(
    'SELECT COALESCE(MAX(seq), 0) AS wm FROM changes WHERE category = ?',
    [category],
  );
  const watermarkSeq = Math.max(stateWm?.latest_seq ?? 0, wm?.wm ?? 0);
  let cursor = afterKey ?? '';
  if (cursor.startsWith('portable:')) {
    const row = await driver.getFirst<{raw: string}>(
      'SELECT raw FROM private_snapshot_cursors WHERE token = ? AND category = ?', [cursor, category],
    );
    if (!row) throw new Error('Unknown snapshot cursor');
    cursor = row.raw;
  }
  const items: SyncChange[] = [];
  let lastCursor: string | null = null;
  let bytesUsed = 1;
  let hasMore = false;

  const emit = (entries: Array<{cursorKey: string; change: SyncChange}>): void => {
    for (const entry of entries) {
      if (items.length >= pageLimit) {
        hasMore = true;
        return;
      }
      const change = wireChange(entry.change);
      const bytes = serializedChangeBytes(change);
      if (bytesUsed + bytes > budget) {
        if (!items.length) throw new Error('Sync record exceeds the page byte limit');
        hasMore = true;
        return;
      }
      bytesUsed += bytes;
      lastCursor = entry.cursorKey;
      items.push(change);
    }
  };

  const remaining = (): number => Math.max(0, pageLimit - items.length) + 1;

  if (category === 'history') {
    if ((cursor.length === 0 || cursor < '0:progress') && !hasMore) {
      const marker = await driver.getFirst<{cleared_at_ms: number; version_hlc: string}>(
        "SELECT cleared_at_ms, version_hlc FROM clear_markers WHERE scope = 'progress'",
      );
      if (marker) {
        emit([
          makeSnapshotOp(
            'history',
            'clear_marker',
            'clear',
            'progress',
            marker.version_hlc,
            {scope: 'progress', clearedAtMs: marker.cleared_at_ms, versionHlc: marker.version_hlc},
            marker.cleared_at_ms,
            '0:progress',
          ),
        ]);
      }
    }
    const delSub = subCursor(cursor, '1:');
    if (delSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        entity_kind: string;
        entity_key: string;
        deleted_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT entity_kind, entity_key, deleted_at_ms, version_hlc
         FROM deletions
         WHERE entity_kind IN ('history', 'progress')
           AND (entity_kind || ':' || entity_key) > ?
         ORDER BY (entity_kind || ':' || entity_key) ASC
         LIMIT ?`,
        [delSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'history',
            r.entity_kind,
            'delete',
            r.entity_key,
            r.version_hlc,
            {deletedAtMs: r.deleted_at_ms, versionHlc: r.version_hlc},
            r.deleted_at_ms,
            `1:${r.entity_kind}:${r.entity_key}`,
          ),
        ),
      );
    }
    const histSub = subCursor(cursor, '2:');
    if (histSub !== null && !hasMore) {
      const rows = await driver.getAll<RawHistoryRow>(
        `SELECT entry_key, title_key, playable_key, provider, link, title,
                poster, background, episode_title, season_title, episode_json,
                media_type, is_series, playback_rate, last_played_ms, visible,
                progress_only, version_hlc, NULL AS position_ms, NULL AS duration_ms, NULL AS completed
         FROM history WHERE entry_key > ? ORDER BY entry_key ASC LIMIT ?`,
        [histSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'history',
            'history',
            'upsert',
            r.entry_key,
            r.version_hlc,
            {
              entryKey: r.entry_key,
              titleKey: r.title_key,
              playableKey: r.playable_key,
              provider: r.provider,
              link: r.link,
              title: r.title,
              poster: r.poster,
              background: r.background,
              episodeTitle: r.episode_title,
              seasonTitle: r.season_title,
              episodeJson: r.episode_json,
              mediaType: r.media_type,
              isSeries: r.is_series !== 0,
              playbackRate: r.playback_rate,
              lastPlayedMs: r.last_played_ms,
              visible: r.visible !== 0,
              progressOnly: r.progress_only !== 0,
              versionHlc: r.version_hlc,
            },
            r.last_played_ms,
            `2:${r.entry_key}`,
          ),
        ),
      );
    }
    const progSub = subCursor(cursor, '3:');
    if (progSub !== null && !hasMore) {
      const rows = await driver.getAll<RawProgressRow>(
        `SELECT playable_key, title_key, provider, position_ms, duration_ms,
                completed, session_id, session_started_hlc, last_played_ms, version_hlc
         FROM progress WHERE playable_key > ? ORDER BY playable_key ASC LIMIT ?`,
        [progSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'history',
            'progress',
            'upsert',
            r.playable_key,
            r.version_hlc,
            {
              playableKey: r.playable_key,
              titleKey: r.title_key,
              provider: r.provider,
              positionMs: r.position_ms,
              durationMs: r.duration_ms,
              completed: r.completed !== 0,
              sessionId: r.session_id,
              sessionStartedHlc: r.session_started_hlc,
              lastPlayedMs: r.last_played_ms,
              versionHlc: r.version_hlc,
            },
            r.last_played_ms,
            `3:${r.playable_key}`,
          ),
        ),
      );
    }
  } else if (category === 'watchlist') {
    const delSub = subCursor(cursor, '0:');
    if (delSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        entity_kind: string;
        entity_key: string;
        deleted_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT entity_kind, entity_key, deleted_at_ms, version_hlc
         FROM deletions
         WHERE entity_kind IN ('watchlist', 'collection', 'membership')
           AND (entity_kind || ':' || entity_key) > ?
         ORDER BY (entity_kind || ':' || entity_key) ASC
         LIMIT ?`,
        [delSub, remaining()],
      );
      emit(
        rows.map(r => {
          let payload: Record<string, unknown> = {
            deletedAtMs: r.deleted_at_ms,
            versionHlc: r.version_hlc,
          };
          if (r.entity_kind === 'membership') {
            try {
              const pair = JSON.parse(r.entity_key) as [string, string];
              if (Array.isArray(pair) && pair.length === 2) {
                payload = {
                  watchlistLink: pair[0],
                  collectionId: pair[1],
                  deletedAtMs: r.deleted_at_ms,
                  versionHlc: r.version_hlc,
                };
              }
            } catch {
              // Keep minimal deletion payload when key cannot parse as pair.
            }
          }
          return makeSnapshotOp(
            'watchlist',
            r.entity_kind,
            'delete',
            r.entity_key,
            r.version_hlc,
            payload,
            r.deleted_at_ms,
            `0:${r.entity_kind}:${r.entity_key}`,
          );
        }),
      );
    }
    const colSub = subCursor(cursor, '1:');
    if (colSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        id: string;
        name: string;
        icon: string;
        color: string | null;
        created_at_ms: number;
        updated_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT id, name, icon, color, created_at_ms, updated_at_ms, version_hlc
         FROM collections WHERE id > ? ORDER BY id ASC LIMIT ?`,
        [colSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'watchlist',
            'collection',
            'upsert',
            r.id,
            r.version_hlc,
            {
              id: r.id,
              name: r.name,
              icon: r.icon,
              color: r.color,
              createdAtMs: r.created_at_ms,
              updatedAtMs: r.updated_at_ms,
              versionHlc: r.version_hlc,
            },
            r.updated_at_ms,
            `1:${r.id}`,
          ),
        ),
      );
    }
    const wlSub = subCursor(cursor, '2:');
    if (wlSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        link: string;
        title: string;
        poster: string;
        provider: string;
        external_item_json: string | null;
        updated_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT link, title, poster, provider, external_item_json, updated_at_ms, version_hlc
         FROM watchlist WHERE link > ? ORDER BY link ASC LIMIT ?`,
        [wlSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'watchlist',
            'watchlist',
            'upsert',
            r.link,
            r.version_hlc,
            {
              link: r.link,
              title: r.title,
              poster: r.poster,
              provider: r.provider,
              externalItemJson: r.external_item_json,
              updatedAtMs: r.updated_at_ms,
              versionHlc: r.version_hlc,
            },
            r.updated_at_ms,
            `2:${r.link}`,
          ),
        ),
      );
    }
    const memSub = subCursor(cursor, '3:');
    if (memSub !== null && !hasMore) {
      let afterWl: string | null = null;
      let afterCol: string | null = null;
      if (memSub.length > 0) {
        try {
          const parsed = JSON.parse(memSub) as unknown;
          if (Array.isArray(parsed) && parsed.length === 2 && typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
            afterWl = parsed[0];
            afterCol = parsed[1];
          }
        } catch {
          const sep = memSub.indexOf('\u0000');
          if (sep >= 0) {
            afterWl = memSub.slice(0, sep);
            afterCol = memSub.slice(sep + 1);
          }
        }
      }
      const rows =
        afterWl !== null && afterCol !== null
          ? await driver.getAll<{
              watchlist_link: string;
              collection_id: string;
              version_hlc: string;
            }>(
              `SELECT watchlist_link, collection_id, version_hlc
               FROM memberships
               WHERE watchlist_link > ? OR (watchlist_link = ? AND collection_id > ?)
               ORDER BY watchlist_link ASC, collection_id ASC
               LIMIT ?`,
              [afterWl, afterWl, afterCol, remaining()],
            )
          : await driver.getAll<{
              watchlist_link: string;
              collection_id: string;
              version_hlc: string;
            }>(
              `SELECT watchlist_link, collection_id, version_hlc
               FROM memberships
               ORDER BY watchlist_link ASC, collection_id ASC
               LIMIT ?`,
              [remaining()],
            );
      emit(
        rows.map(r => {
          const entityKey = membershipEntityKey(r.watchlist_link, r.collection_id);
          return makeSnapshotOp(
            'watchlist',
            'membership',
            'upsert',
            entityKey,
            r.version_hlc,
            {
              watchlistLink: r.watchlist_link,
              collectionId: r.collection_id,
              versionHlc: r.version_hlc,
            },
            0,
            `3:${entityKey}`,
          );
        }),
      );
    }
  } else if (category === 'assets') {
    const delSub = subCursor(cursor, '0:');
    if (delSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        entity_key: string;
        deleted_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT entity_key, deleted_at_ms, version_hlc
         FROM deletions WHERE entity_kind = 'asset' AND entity_key > ?
         ORDER BY entity_key ASC LIMIT ?`,
        [delSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'assets',
            'asset',
            'delete',
            r.entity_key,
            r.version_hlc,
            {deletedAtMs: r.deleted_at_ms, versionHlc: r.version_hlc},
            r.deleted_at_ms,
            `0:${r.entity_key}`,
          ),
        ),
      );
    }
    const assetSub = subCursor(cursor, '1:');
    if (assetSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        media_key: string;
        asset_id: string;
        title: string;
        show_name: string | null;
        episode_name: string | null;
        season_title: string | null;
        media_type: string;
        is_subtitle: number;
        imdb_id: string | null;
        poster: string | null;
        background: string | null;
        synopsis: string | null;
        provider: string | null;
        info_url: string | null;
        source_link: string | null;
        suggested_file_name: string | null;
        digest_sha256: string | null;
        total_bytes: number;
        variant: string | null;
        subtitle_parent_key: string | null;
        skip_json: string | null;
        completed_at_ms: number;
        updated_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT media_key, asset_id, title, show_name, episode_name, season_title,
                media_type, is_subtitle, imdb_id, poster, background, synopsis,
                provider, info_url, source_link, suggested_file_name, digest_sha256,
                total_bytes, variant, subtitle_parent_key, skip_json,
                completed_at_ms, updated_at_ms, version_hlc
         FROM assets WHERE media_key > ? ORDER BY media_key ASC LIMIT ?`,
        [assetSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'assets',
            'asset',
            'upsert',
            r.media_key,
            r.version_hlc,
            {
              mediaKey: r.media_key,
              assetId: r.asset_id,
              title: r.title,
              showName: r.show_name,
              episodeName: r.episode_name,
              seasonTitle: r.season_title,
              mediaType: r.media_type,
              isSubtitle: r.is_subtitle !== 0,
              imdbId: r.imdb_id,
              poster: r.poster,
              background: r.background,
              synopsis: r.synopsis,
              provider: r.provider,
              infoUrl: r.info_url,
              sourceLink: r.source_link,
              suggestedFileName: r.suggested_file_name,
              digestSha256: r.digest_sha256,
              totalBytes: r.total_bytes,
              variant: r.variant,
              subtitleParentKey: r.subtitle_parent_key,
              skipJson: r.skip_json,
              completedAtMs: r.completed_at_ms,
              updatedAtMs: r.updated_at_ms,
              versionHlc: r.version_hlc,
            },
            r.updated_at_ms,
            `1:${r.media_key}`,
          ),
        ),
      );
    }
  } else if (category === 'feed') {
    if ((cursor.length === 0 || cursor < '0:display') && !hasMore) {
      const row = await driver.getFirst<{
        show_hero: number;
        show_search: number;
        updated_at_ms: number;
        version_hlc: string;
      }>("SELECT show_hero, show_search, updated_at_ms, version_hlc FROM feed_settings WHERE scope = 'display'");
      if (row) {
        emit([
          makeSnapshotOp(
            'feed',
            'feed_settings',
            'upsert',
            'display',
            row.version_hlc,
            {
              showHero: row.show_hero !== 0,
              showSearch: row.show_search !== 0,
              updatedAtMs: row.updated_at_ms,
              versionHlc: row.version_hlc,
            },
            row.updated_at_ms,
            '0:display',
          ),
        ]);
      }
    }
    const delSub = subCursor(cursor, '1:');
    if (delSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        entity_key: string;
        deleted_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT entity_key, deleted_at_ms, version_hlc
         FROM deletions WHERE entity_kind = 'feed_catalog' AND entity_key > ?
         ORDER BY entity_key ASC LIMIT ?`,
        [delSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'feed',
            'feed_catalog',
            'delete',
            r.entity_key,
            r.version_hlc,
            {id: r.entity_key, deletedAtMs: r.deleted_at_ms, versionHlc: r.version_hlc},
            r.deleted_at_ms,
            `1:${r.entity_key}`,
          ),
        ),
      );
    }
    const catSub = subCursor(cursor, '2:');
    if (catSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        id: string;
        name: string;
        service: string;
        source_json: string;
        filters_json: string | null;
        hidden: number;
        sort_order: number;
        created_at_ms: number;
        updated_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT id, name, service, source_json, filters_json, hidden,
                sort_order, created_at_ms, updated_at_ms, version_hlc
         FROM feed_catalogs WHERE id > ? ORDER BY id ASC LIMIT ?`,
        [catSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'feed',
            'feed_catalog',
            'upsert',
            r.id,
            r.version_hlc,
            {
              id: r.id,
              name: r.name,
              service: r.service,
              sourceJson: r.source_json,
              filtersJson: r.filters_json,
              hidden: r.hidden !== 0,
              sortOrder: r.sort_order,
              createdAtMs: r.created_at_ms,
              updatedAtMs: r.updated_at_ms,
              versionHlc: r.version_hlc,
            },
            r.updated_at_ms,
            `2:${r.id}`,
          ),
        ),
      );
    }
  } else if (category === 'providers') {
    const stateSub = subCursor(cursor, '2:');
    if (stateSub !== null && !hasMore) {
      const rows = await driver.getAll<{
        provider_key: string;
        source_author: string;
        provider_value: string;
        installed: number;
        disabled: number;
        updated_at_ms: number;
        version_hlc: string;
      }>(
        `SELECT provider_key, source_author, provider_value, installed, disabled, updated_at_ms, version_hlc
         FROM provider_states WHERE provider_key > ? ORDER BY provider_key ASC LIMIT ?`,
        [stateSub, remaining()],
      );
      emit(
        rows.map(r =>
          makeSnapshotOp(
            'providers',
            'provider_state',
            'upsert',
            r.provider_key,
            r.version_hlc,
            {
              sourceAuthor: r.source_author,
              providerValue: r.provider_value,
              installed: r.installed !== 0,
              updatedAtMs: r.updated_at_ms,
              versionHlc: r.version_hlc,
            },
            r.updated_at_ms,
            `2:${r.provider_key}`,
          ),
        ),
      );
    }
  } else {
    throw new Error(`Unsupported snapshot category: ${category}`);
  }

  if (lastCursor && portable(lastCursor) !== lastCursor) {
    const token = opaqueId(lastCursor);
    await driver.exec('CREATE TABLE IF NOT EXISTS private_snapshot_cursors (category TEXT, token TEXT, raw TEXT, PRIMARY KEY(category, token))');
    await driver.run('INSERT OR IGNORE INTO private_snapshot_cursors VALUES (?, ?, ?)', [category, token, lastCursor]);
    lastCursor = token;
  }
  return {
    category,
    dbGeneration: meta.dbGeneration,
    watermarkSeq,
    items,
    nextCursor: lastCursor,
    hasMore,
  };
}

export async function getDevice(
  driver: SqliteDriver,
  deviceId: string,
): Promise<DeviceRecord | null> {
  const row = await driver.getFirst<RawDeviceRow>(
    `SELECT device_id, display_name, public_identity, pairing_state,
            allowed_categories_json, last_contact_ms, last_sync_ms, asset_share_mode, created_at_ms
     FROM devices WHERE device_id = ?`,
    [deviceId],
  );
  return row ? mapDeviceRow(row) : null;
}

export async function listDevices(driver: SqliteDriver): Promise<DeviceRecord[]> {
  const rows = await driver.getAll<RawDeviceRow>(
    `SELECT device_id, display_name, public_identity, pairing_state,
            allowed_categories_json, last_contact_ms, last_sync_ms, asset_share_mode, created_at_ms
     FROM devices ORDER BY created_at_ms ASC, device_id ASC`,
  );
  return rows.map(mapDeviceRow);
}

export async function getPeerState(
  driver: SqliteDriver,
  peerDeviceId: string,
  category: string,
): Promise<PeerStateRecord | null> {
  const row = await driver.getFirst<{
    peer_device_id: string;
    category: string;
    db_generation: string | null;
    receive_cursor: number;
    acked_send_cursor: number;
    updated_at_ms: number;
  }>(
    `SELECT peer_device_id, category, db_generation, receive_cursor, acked_send_cursor, updated_at_ms
     FROM peer_state WHERE peer_device_id = ? AND category = ?`,
    [peerDeviceId, category],
  );
  if (!row) return null;
  return {
    peerDeviceId: row.peer_device_id,
    category: row.category,
    dbGeneration: row.db_generation ?? null,
    receiveCursor: row.receive_cursor,
    ackedSendCursor: row.acked_send_cursor,
    updatedAtMs: row.updated_at_ms,
  };
}

export async function compactChanges(driver: SqliteDriver, category: string): Promise<number> {
  const devices = await listDevices(driver);
  const eligible = devices.filter(
    d => d.pairingState === 'trusted' && d.allowedCategories.includes(category),
  );
  let cutoff: number | null = null;
  if (eligible.length === 0) {
    const keepRow = await driver.getFirst<{seq: number}>(
      'SELECT seq FROM changes WHERE category = ? ORDER BY seq DESC LIMIT 1 OFFSET 1000',
      [category],
    );
    cutoff = keepRow?.seq ?? null;
  } else {
    let minAck: number | null = null;
    for (const dev of eligible) {
      const peerRow = await driver.getFirst<{acked_send_cursor: number}>(
        'SELECT acked_send_cursor FROM peer_state WHERE peer_device_id = ? AND category = ?',
        [dev.deviceId, category],
      );
      if (!peerRow) {
        minAck = null;
        break;
      }
      minAck = minAck === null ? peerRow.acked_send_cursor : Math.min(minAck, peerRow.acked_send_cursor);
    }
    cutoff = minAck;
  }
  let deleted = 0;
  if (cutoff !== null && cutoff > 0) {
    const res = await driver.run('DELETE FROM changes WHERE category = ? AND seq <= ?', [
      category,
      cutoff,
    ]);
    deleted = res.changes;
    await driver.run(
      `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
       VALUES (?, 0, ?, 0, 0)
       ON CONFLICT(category) DO UPDATE SET
         compacted_through_seq = MAX(category_state.compacted_through_seq, excluded.compacted_through_seq)`,
      [category, cutoff],
    );
  }
  const appliedCutoff = Math.max(0, Date.now() - 30 * 86_400 * 1000);
  await driver.run('DELETE FROM applied_ops WHERE applied_at_ms < ?', [appliedCutoff]);
  return deleted;
}

export async function readFeedCatalogs(driver: SqliteDriver): Promise<FeedCatalogRecord[]> {
  const rows = await driver.getAll<{
    id: string;
    name: string;
    service: string;
    source_json: string;
    filters_json: string | null;
    hidden: number;
    sort_order: number;
    created_at_ms: number;
    updated_at_ms: number;
    version_hlc: string;
  }>(
    `SELECT id, name, service, source_json, filters_json, hidden,
            sort_order, created_at_ms, updated_at_ms, version_hlc
     FROM feed_catalogs ORDER BY sort_order ASC, id ASC`,
  );
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    service: r.service,
    sourceJson: r.source_json,
    filtersJson: r.filters_json ?? null,
    hidden: r.hidden !== 0,
    sortOrder: r.sort_order,
    createdAtMs: r.created_at_ms,
    updatedAtMs: r.updated_at_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function readFeedSettings(
  driver: SqliteDriver,
): Promise<FeedSettingsRecord | null> {
  const row = await driver.getFirst<{
    scope: string;
    show_hero: number;
    show_search: number;
    updated_at_ms: number;
    version_hlc: string;
  }>(
    "SELECT scope, show_hero, show_search, updated_at_ms, version_hlc FROM feed_settings WHERE scope = 'display'",
  );
  if (!row) return null;
  return {
    scope: row.scope,
    showHero: row.show_hero !== 0,
    showSearch: row.show_search !== 0,
    updatedAtMs: row.updated_at_ms,
    versionHlc: row.version_hlc,
  };
}

export async function readProviderSources(
  driver: SqliteDriver,
): Promise<ProviderSourceRecord[]> {
  const rows = await driver.getAll<{
    author: string;
    url: string;
    manifest_url: string | null;
    name: string | null;
    is_default: number;
    updated_at_ms: number;
    version_hlc: string;
  }>(
    'SELECT author, url, manifest_url, name, is_default, updated_at_ms, version_hlc FROM provider_sources ORDER BY author ASC',
  );
  return rows.map(r => ({
    author: r.author,
    url: r.url,
    manifestUrl: r.manifest_url ?? null,
    name: r.name ?? null,
    isDefault: r.is_default !== 0,
    updatedAtMs: r.updated_at_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function readProviderStates(
  driver: SqliteDriver,
): Promise<ProviderStateRecord[]> {
  const rows = await driver.getAll<{
    provider_key: string;
    source_author: string;
    provider_value: string;
    installed: number;
    disabled: number;
    updated_at_ms: number;
    version_hlc: string;
  }>(
    `SELECT provider_key, source_author, provider_value, installed, disabled, updated_at_ms, version_hlc
     FROM provider_states ORDER BY source_author ASC, provider_value ASC`,
  );
  return rows.map(r => ({
    providerKey: r.provider_key,
    sourceAuthor: r.source_author,
    providerValue: r.provider_value,
    installed: r.installed !== 0,
    disabled: r.disabled !== 0,
    updatedAtMs: r.updated_at_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function getLibraryCounts(driver: SqliteDriver): Promise<LibraryCounts> {
  const count = async (sql: string): Promise<number> => {
    const row = await driver.getFirst<{c: number}>(sql);
    return row?.c ?? 0;
  };
  return {
    historyTotal: await count('SELECT COUNT(*) AS c FROM history'),
    historyVisible: await count(
      'SELECT COUNT(*) AS c FROM history WHERE visible = 1 AND progress_only = 0',
    ),
    historyProgressOnly: await count('SELECT COUNT(*) AS c FROM history WHERE progress_only = 1'),
    progress: await count('SELECT COUNT(*) AS c FROM progress'),
    watchlist: await count('SELECT COUNT(*) AS c FROM watchlist'),
    collections: await count('SELECT COUNT(*) AS c FROM collections'),
    memberships: await count('SELECT COUNT(*) AS c FROM memberships'),
    assets: await count('SELECT COUNT(*) AS c FROM assets'),
    localFiles: await count('SELECT COUNT(*) AS c FROM local_files'),
    deletions: await count('SELECT COUNT(*) AS c FROM deletions'),
    clearMarkers: await count('SELECT COUNT(*) AS c FROM clear_markers'),
    changes: await count('SELECT COUNT(*) AS c FROM changes WHERE is_remote = 0'),
    unrecognized: await count('SELECT COUNT(*) AS c FROM migration_unrecognized'),
    feedCatalogs: await count('SELECT COUNT(*) AS c FROM feed_catalogs'),
    providerSources: await count('SELECT COUNT(*) AS c FROM provider_sources'),
    providerStates: await count('SELECT COUNT(*) AS c FROM provider_states'),
  };
}

export async function getMigrationState(
  driver: SqliteDriver,
  migrationId: string,
): Promise<MigrationStateRecord | null> {
  const row = await driver.getFirst<{
    migration_id: string;
    source_kind: string;
    status: string;
    checkpoint_json: string;
    inventory_json: string | null;
    validation_json: string | null;
    source_fingerprint: string | null;
    schema_version: number | null;
    baseline_json: string | null;
    updated_at_ms: number;
    completed_at_ms: number | null;
  }>(
    `SELECT migration_id, source_kind, status, checkpoint_json, inventory_json,
            validation_json, source_fingerprint, schema_version, baseline_json,
            updated_at_ms, completed_at_ms
     FROM migration_state WHERE migration_id = ?`,
    [migrationId],
  );
  if (!row) return null;
  return {
    migrationId: row.migration_id,
    sourceKind: row.source_kind,
    status: row.status,
    checkpointJson: row.checkpoint_json,
    inventoryJson: row.inventory_json ?? null,
    validationJson: row.validation_json ?? null,
    sourceFingerprint: row.source_fingerprint ?? null,
    schemaVersion: row.schema_version ?? null,
    baselineJson: row.baseline_json ?? null,
    updatedAtMs: row.updated_at_ms,
    completedAtMs: row.completed_at_ms ?? null,
  };
}

type RawAssetWithLocalRow = {
  media_key: string;
  asset_id: string;
  title: string;
  show_name: string | null;
  episode_name: string | null;
  season_title: string | null;
  media_type: string;
  is_subtitle: number;
  imdb_id: string | null;
  poster: string | null;
  background: string | null;
  synopsis: string | null;
  provider: string | null;
  info_url: string | null;
  source_link: string | null;
  suggested_file_name: string | null;
  digest_sha256: string | null;
  total_bytes: number;
  variant: string | null;
  subtitle_parent_key: string | null;
  skip_json: string | null;
  completed_at_ms: number;
  updated_at_ms: number;
  version_hlc: string;
  local_uri: string | null;
  display_file_name: string | null;
  availability: string | null;
  suppressed_auto_download: number | null;
  verified_at_ms: number | null;
  local_updated_at_ms: number | null;
};

const ASSET_WITH_LOCAL_COLS = `a.media_key, a.asset_id, a.title, a.show_name, a.episode_name, a.season_title,
  a.media_type, a.is_subtitle, a.imdb_id, a.poster, a.background, a.synopsis,
  a.provider, a.info_url, a.source_link, a.suggested_file_name, a.digest_sha256,
  a.total_bytes, a.variant, a.subtitle_parent_key, a.skip_json,
  a.completed_at_ms, a.updated_at_ms, a.version_hlc,
  l.local_uri, l.display_file_name, l.availability,
  l.suppressed_auto_download, l.verified_at_ms, l.updated_at_ms AS local_updated_at_ms`;

function mapAssetWithLocal(r: RawAssetWithLocalRow): AssetWithLocalFile {
  const asset: AssetRecord = {
    mediaKey: r.media_key,
    assetId: r.asset_id,
    title: r.title,
    showName: r.show_name ?? null,
    episodeName: r.episode_name ?? null,
    seasonTitle: r.season_title ?? null,
    mediaType: r.media_type,
    isSubtitle: r.is_subtitle !== 0,
    imdbId: r.imdb_id ?? null,
    poster: r.poster ?? null,
    background: r.background ?? null,
    synopsis: r.synopsis ?? null,
    provider: r.provider ?? null,
    infoUrl: r.info_url ?? null,
    sourceLink: r.source_link ?? null,
    suggestedFileName: r.suggested_file_name ?? null,
    digestSha256: r.digest_sha256 ?? null,
    totalBytes: r.total_bytes,
    variant: r.variant ?? null,
    subtitleParentKey: r.subtitle_parent_key ?? null,
    skipJson: r.skip_json ?? null,
    completedAtMs: r.completed_at_ms,
    updatedAtMs: r.updated_at_ms,
    versionHlc: r.version_hlc,
  };
  const localFile: LocalFileRecord | null =
    r.local_uri == null
      ? null
      : {
          mediaKey: r.media_key,
          localUri: r.local_uri,
          displayFileName: r.display_file_name ?? null,
          availability: r.availability ?? 'available',
          suppressedAutoDownload: (r.suppressed_auto_download ?? 0) !== 0,
          verifiedAtMs: r.verified_at_ms ?? null,
          updatedAtMs: r.local_updated_at_ms ?? 0,
        };
  return {asset, localFile};
}

const TRANSFER_COLS = `transfer_id, peer_device_id, media_key, digest_sha256, direction,
  destination_uri, temp_uri, total_bytes, verified_bytes, state,
  pause_reason, attempts, initiation_mode, user_intent,
  source_fingerprint, receipt_json, download_root, updated_at_ms`;

type RawTransferRow = {
  transfer_id: string;
  peer_device_id: string;
  media_key: string;
  digest_sha256: string | null;
  direction: string;
  destination_uri: string | null;
  temp_uri: string | null;
  total_bytes: number;
  verified_bytes: number;
  state: string;
  pause_reason: string | null;
  attempts: number;
  initiation_mode?: string | null;
  user_intent?: string | null;
  source_fingerprint?: string | null;
  receipt_json?: string | null;
  download_root?: string | null;
  updated_at_ms: number;
};

function mapTransferRow(r: RawTransferRow): TransferRecord {
  return {
    transferId: r.transfer_id,
    peerDeviceId: r.peer_device_id,
    mediaKey: r.media_key,
    digestSha256: r.digest_sha256 ?? null,
    direction: r.direction === 'upload' ? 'upload' : 'download',
    destinationUri: r.destination_uri ?? null,
    tempUri: r.temp_uri ?? null,
    totalBytes: r.total_bytes,
    verifiedBytes: r.verified_bytes,
    state: r.state,
    pauseReason: r.pause_reason ?? null,
    attempts: r.attempts,
    initiationMode: r.initiation_mode === 'automatic' ? 'automatic' : 'manual',
    userIntent:
      r.user_intent === 'user_paused' || r.user_intent === 'user_cancelled'
        ? r.user_intent
        : 'active',
    sourceFingerprint: r.source_fingerprint ?? null,
    receiptJson: r.receipt_json ?? null,
    downloadRoot: r.download_root ?? null,
    updatedAtMs: r.updated_at_ms,
  };
}

export async function getAssetWithLocalFile(
  driver: SqliteDriver,
  mediaKey: string,
): Promise<AssetWithLocalFile | null> {
  const row = await driver.getFirst<RawAssetWithLocalRow>(
    `SELECT ${ASSET_WITH_LOCAL_COLS} FROM assets a
     LEFT JOIN local_files l ON l.media_key = a.media_key
     WHERE a.media_key = ?`,
    [mediaKey],
  );
  return row ? mapAssetWithLocal(row) : null;
}

export async function getLocalFile(
  driver: SqliteDriver,
  mediaKey: string,
): Promise<LocalFileRecord | null> {
  const row = await driver.getFirst<{
    media_key: string;
    local_uri: string;
    display_file_name: string | null;
    availability: string;
    suppressed_auto_download: number;
    verified_at_ms: number | null;
    updated_at_ms: number;
  }>(
    `SELECT media_key, local_uri, display_file_name, availability,
            suppressed_auto_download, verified_at_ms, updated_at_ms
     FROM local_files WHERE media_key = ?`,
    [mediaKey],
  );
  if (!row) return null;
  return {
    mediaKey: row.media_key,
    localUri: row.local_uri,
    displayFileName: row.display_file_name ?? null,
    availability: row.availability,
    suppressedAutoDownload: row.suppressed_auto_download !== 0,
    verifiedAtMs: row.verified_at_ms ?? null,
    updatedAtMs: row.updated_at_ms,
  };
}

export async function listAvailableLocalAssets(
  driver: SqliteDriver,
): Promise<AssetWithLocalFile[]> {
  const rows = await driver.getAll<RawAssetWithLocalRow>(
    `SELECT ${ASSET_WITH_LOCAL_COLS} FROM assets a
     INNER JOIN local_files l ON l.media_key = a.media_key
     WHERE l.availability = 'available' AND l.local_uri <> ''
     ORDER BY a.media_key ASC`,
  );
  return rows.map(mapAssetWithLocal);
}

export async function listSubtitlesForAsset(
  driver: SqliteDriver,
  parentMediaKey: string,
): Promise<AssetWithLocalFile[]> {
  const parent = await driver.getFirst<{info_url: string | null; source_link: string | null}>(
    'SELECT info_url, source_link FROM assets WHERE media_key = ?',
    [parentMediaKey],
  );
  const infoUrl = parent?.info_url || null;
  const sourceLink = parent?.source_link || null;
  const rows = await driver.getAll<RawAssetWithLocalRow>(
    `SELECT ${ASSET_WITH_LOCAL_COLS} FROM assets a
     LEFT JOIN local_files l ON l.media_key = a.media_key
     WHERE a.is_subtitle = 1
       AND (
         a.subtitle_parent_key = ?
         OR (? IS NOT NULL AND ? IS NOT NULL AND a.info_url = ? AND a.source_link = ?)
       )
     ORDER BY a.media_key ASC`,
    [parentMediaKey, infoUrl, sourceLink, infoUrl, sourceLink],
  );
  return rows.map(mapAssetWithLocal);
}

export async function findLocalFileByDigest(
  driver: SqliteDriver,
  digestSha256: string,
): Promise<AssetWithLocalFile | null> {
  const normalized = digestSha256.trim().toLowerCase();
  const row = await driver.getFirst<RawAssetWithLocalRow>(
    `SELECT ${ASSET_WITH_LOCAL_COLS} FROM assets a
     INNER JOIN local_files l ON l.media_key = a.media_key
     WHERE a.digest_sha256 = ? AND l.availability = 'available' AND l.local_uri <> ''
     LIMIT 1`,
    [normalized],
  );
  return row ? mapAssetWithLocal(row) : null;
}

export async function getTransfer(
  driver: SqliteDriver,
  transferId: string,
): Promise<TransferRecord | null> {
  const row = await driver.getFirst<RawTransferRow>(
    `SELECT ${TRANSFER_COLS} FROM transfers WHERE transfer_id = ?`,
    [transferId],
  );
  return row ? mapTransferRow(row) : null;
}

export async function findActiveTransfer(
  driver: SqliteDriver,
  peerDeviceId: string,
  mediaKey: string,
  direction: TransferDirection,
): Promise<TransferRecord | null> {
  const row = await driver.getFirst<RawTransferRow>(
    `SELECT ${TRANSFER_COLS}
     FROM transfers
     WHERE peer_device_id = ? AND media_key = ? AND direction = ?
       AND state NOT IN ('completed', 'cancelled')
     ORDER BY updated_at_ms DESC, transfer_id ASC
     LIMIT 1`,
    [peerDeviceId, mediaKey, direction],
  );
  return row ? mapTransferRow(row) : null;
}

export async function listTransfers(
  driver: SqliteDriver,
  peerDeviceId?: string,
  states?: string[],
): Promise<TransferRecord[]> {
  const conditions: string[] = [];
  const params: Array<string | number | null> = [];
  if (peerDeviceId) {
    conditions.push('peer_device_id = ?');
    params.push(peerDeviceId);
  }
  if (states && states.length > 0) {
    conditions.push(`state IN (${states.map(() => '?').join(', ')})`);
    params.push(...states);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const rows = await driver.getAll<RawTransferRow>(
    `SELECT ${TRANSFER_COLS} FROM transfers ${where}
     ORDER BY updated_at_ms DESC, transfer_id ASC`,
    params,
  );
  return rows.map(mapTransferRow);
}

export async function listVerifiedRanges(
  driver: SqliteDriver,
  transferId: string,
): Promise<VerifiedRangeRecord[]> {
  const rows = await driver.getAll<{
    transfer_id: string;
    start_byte: number;
    end_byte: number;
    chunk_sha256: string | null;
    verified_at_ms: number;
  }>(
    `SELECT transfer_id, start_byte, end_byte, chunk_sha256, verified_at_ms
     FROM verified_ranges WHERE transfer_id = ? ORDER BY start_byte ASC`,
    [transferId],
  );
  return rows.map(r => ({
    transferId: r.transfer_id,
    startByte: r.start_byte,
    endByte: r.end_byte,
    chunkSha256: r.chunk_sha256 ?? null,
    verifiedAtMs: r.verified_at_ms,
  }));
}

export async function listNetworkUsage(
  driver: SqliteDriver,
  periodKey?: string,
): Promise<NetworkUsageRecord[]> {
  const sql = periodKey
    ? `SELECT period_key, interface_kind, category, direction, bytes, updated_at_ms
       FROM network_usage WHERE period_key = ?
       ORDER BY interface_kind ASC, category ASC, direction ASC`
    : `SELECT period_key, interface_kind, category, direction, bytes, updated_at_ms
       FROM network_usage
       ORDER BY period_key DESC, interface_kind ASC, category ASC, direction ASC`;
  const rows = await driver.getAll<{
    period_key: string;
    interface_kind: string;
    category: string;
    direction: string;
    bytes: number;
    updated_at_ms: number;
  }>(sql, periodKey ? [periodKey] : []);
  return rows.map(r => ({
    periodKey: r.period_key,
    interfaceKind: r.interface_kind,
    category: r.category,
    direction: r.direction,
    bytes: r.bytes,
    updatedAtMs: r.updated_at_ms,
  }));
}

export async function readProgressUpdatedSince(
  driver: SqliteDriver,
  sinceMs: number,
): Promise<ProgressRecord[]> {
  const rows = await driver.getAll<{
    playable_key: string;
    title_key: string;
    provider: string | null;
    position_ms: number;
    duration_ms: number | null;
    completed: number;
    session_id: string | null;
    session_started_hlc: string | null;
    last_played_ms: number;
    version_hlc: string;
  }>(
    `SELECT playable_key, title_key, provider, position_ms, duration_ms,
            completed, session_id, session_started_hlc, last_played_ms, version_hlc
     FROM progress WHERE last_played_ms >= ? ORDER BY last_played_ms DESC`,
    [Math.max(0, Math.trunc(sinceMs))],
  );
  return rows.map(r => ({
    playableKey: r.playable_key,
    titleKey: r.title_key,
    provider: r.provider ?? null,
    positionMs: r.position_ms,
    durationMs: r.duration_ms ?? null,
    completed: r.completed !== 0,
    sessionId: r.session_id ?? null,
    sessionStartedHlc: r.session_started_hlc ?? null,
    lastPlayedMs: r.last_played_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function readClearMarkers(
  driver: SqliteDriver,
): Promise<import('./types').ClearMarkerRecord[]> {
  const rows = await driver.getAll<{scope: string; cleared_at_ms: number; version_hlc: string}>(
    'SELECT scope, cleared_at_ms, version_hlc FROM clear_markers ORDER BY scope ASC',
  );
  return rows.map(r => ({
    scope: r.scope,
    clearedAtMs: r.cleared_at_ms,
    versionHlc: r.version_hlc,
  }));
}

export async function listRejectedOps(
  driver: SqliteDriver,
  peerDeviceId?: string,
): Promise<import('./types').RejectedOpRecord[]> {
  const sql = peerDeviceId
    ? `SELECT peer_device_id, category, op_id, entity_kind, entity_key, reason, retryable, rejected_at_ms
       FROM rejected_ops WHERE peer_device_id = ? ORDER BY rejected_at_ms DESC`
    : `SELECT peer_device_id, category, op_id, entity_kind, entity_key, reason, retryable, rejected_at_ms
       FROM rejected_ops ORDER BY rejected_at_ms DESC`;
  const rows = await driver.getAll<{
    peer_device_id: string;
    category: string;
    op_id: string;
    entity_kind: string;
    entity_key: string;
    reason: string;
    retryable: number;
    rejected_at_ms: number;
  }>(sql, peerDeviceId ? [peerDeviceId] : []);
  return rows.map(r => ({
    peerDeviceId: r.peer_device_id,
    category: r.category,
    opId: r.op_id,
    entityKind: r.entity_kind,
    entityKey: r.entity_key,
    reason: r.reason,
    retryable: r.retryable !== 0,
    rejectedAtMs: r.rejected_at_ms,
  }));
}

export async function readDirtyHydrationCategories(
  driver: SqliteDriver,
): Promise<import('./types').DirtyCategoryRevision[]> {
  const rows = await driver.getAll<{
    category: string;
    view_revision: number;
    hydrated_revision: number;
  }>(
    `SELECT category, view_revision, hydrated_revision
     FROM category_state WHERE view_revision > hydrated_revision
     ORDER BY category ASC`,
  );
  return rows.map(r => ({
    category: r.category,
    viewRevision: r.view_revision,
    hydratedRevision: r.hydrated_revision,
  }));
}

export async function countPendingChanges(
  driver: SqliteDriver,
  peerDeviceId?: string,
): Promise<number> {
  if (peerDeviceId) {
    const row = await driver.getFirst<{cnt: number}>(
      `SELECT COUNT(*) AS cnt FROM changes c
       LEFT JOIN peer_state p ON p.peer_device_id = ? AND p.category = c.category
       WHERE c.seq > COALESCE(p.acked_send_cursor, 0)`,
      [peerDeviceId],
    );
    return Number(row?.cnt ?? 0);
  }
  const row = await driver.getFirst<{cnt: number}>('SELECT COUNT(*) AS cnt FROM changes');
  return Number(row?.cnt ?? 0);
}

export async function getLocalLocators(
  driver: SqliteDriver,
  portableKeys: string[],
): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (portableKeys.length === 0) return out;
  for (let i = 0; i < portableKeys.length; i += 200) {
    const slice = portableKeys.slice(i, i + 200);
    const placeholders = slice.map(() => '?').join(',');
    const rows = await driver.getAll<{portable_key: string; local_value: string}>(
      `SELECT portable_key, local_value FROM local_locators WHERE portable_key IN (${placeholders})`,
      slice,
    );
    for (const r of rows) {
      out[r.portable_key] = r.local_value;
    }
  }
  return out;
}
