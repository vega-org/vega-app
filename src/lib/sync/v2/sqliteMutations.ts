import type {SqliteDriver} from './schema';
import type {
  AssetInput,
  ClearMarkerInput,
  CollectionInput,
  DeletionInput,
  FeedCatalogInput,
  FeedSettingsInput,
  HistoryInput,
  LocalFileInput,
  MembershipInput,
  ProgressInput,
  ProviderSourceInput,
  ProviderStateInput,
  WatchlistInput,
} from './types';

export type ApplyOutcome = 'applied' | 'stale' | 'rejected_forbidden';

export function isForbiddenLocal(provider: string | null | undefined, link: string): boolean {
  if (typeof provider === 'string' && provider.trim().toLowerCase() === 'local') {
    return true;
  }
  return link.trim().startsWith('vega-local:');
}

export function membershipEntityKey(watchlistLink: string, collectionId: string): string {
  return JSON.stringify([watchlistLink, collectionId]);
}

export function providerStateKey(sourceAuthor: string, providerValue: string): string {
  return `${sourceAuthor}::${providerValue}`;
}

function isPrivateOrLocalHost(host: string): boolean {
  const lower = host.toLowerCase();
  if (
    !lower ||
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a > 255 || b > 255 || Number(v4[3]) > 255 || Number(v4[4]) > 255) return true;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  if (lower.includes(':')) {
    const expanded = lower;
    if (
      expanded === '::' ||
      expanded === '::1' ||
      expanded.startsWith('fc') ||
      expanded.startsWith('fd') ||
      expanded.startsWith('fe8') ||
      expanded.startsWith('fe9') ||
      expanded.startsWith('fea') ||
      expanded.startsWith('feb') ||
      expanded.startsWith('::ffff:127.') ||
      expanded.startsWith('::ffff:10.') ||
      expanded.startsWith('::ffff:192.168.') ||
      expanded.startsWith('::ffff:169.254.') ||
      expanded.startsWith('::ffff:172.')
    ) {
      return true;
    }
    return false;
  }
  return !lower.includes('.');
}

export function isAllowedProviderSourceUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('https://')) return false;
  if (trimmed.includes('?') || trimmed.includes('#')) return false;
  const rest = lower.slice('https://'.length);
  const authority = rest.split(/[/?#]/, 1)[0] ?? '';
  if (!authority || authority.includes('@')) return false;
  let host: string;
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end <= 1) return false;
    host = authority.slice(1, end);
  } else {
    host = authority.split(':', 1)[0] ?? '';
  }
  return !isPrivateOrLocalHost(host);
}

function isForbiddenProviderId(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower === 'local' || lower.startsWith('vega-local:')) return true;
  if (
    trimmed.startsWith('/') ||
    trimmed.includes('..') ||
    /[\\?#]/.test(trimmed) ||
    (trimmed.match(/\//g)?.length ?? 0) > 1
  ) {
    return true;
  }
  return /%[0-9a-f]{2}|(?:file|content|data|blob|https?|ph|assets-library):/i.test(trimmed);
}

function nonEmpty(value?: string | null): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

async function getDeletionHlc(
  driver: SqliteDriver,
  entityKind: string,
  entityKey: string,
): Promise<string | null> {
  const row = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM deletions WHERE entity_kind = ? AND entity_key = ?',
    [entityKind, entityKey],
  );
  return row?.version_hlc ?? null;
}

async function upsertDeletion(driver: SqliteDriver, input: DeletionInput): Promise<ApplyOutcome> {
  const existing = await getDeletionHlc(driver, input.entityKind, input.entityKey);
  if (existing && existing >= input.versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO deletions (entity_kind, entity_key, deleted_at_ms, version_hlc, extra_json)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(entity_kind, entity_key) DO UPDATE SET
       deleted_at_ms = excluded.deleted_at_ms,
       version_hlc = excluded.version_hlc,
       extra_json = COALESCE(excluded.extra_json, deletions.extra_json)
     WHERE excluded.version_hlc > deletions.version_hlc`,
    [
      input.entityKind,
      input.entityKey,
      Math.max(0, Math.trunc(input.deletedAtMs)),
      input.versionHlc,
      input.extraJson ?? null,
    ],
  );
  return 'applied';
}

async function getClearMarkerHlc(driver: SqliteDriver, scope: string): Promise<string | null> {
  const row = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM clear_markers WHERE scope = ?',
    [scope],
  );
  return row?.version_hlc ?? null;
}

export async function applyProgressClear(
  driver: SqliteDriver,
  input: ClearMarkerInput,
): Promise<ApplyOutcome> {
  const existing = await getClearMarkerHlc(driver, input.scope);
  if (existing && existing >= input.versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO clear_markers (scope, cleared_at_ms, version_hlc)
     VALUES (?, ?, ?)
     ON CONFLICT(scope) DO UPDATE SET
       cleared_at_ms = excluded.cleared_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > clear_markers.version_hlc`,
    [input.scope, Math.max(0, Math.trunc(input.clearedAtMs)), input.versionHlc],
  );
  if (input.scope === 'progress') {
    await driver.run('DELETE FROM progress WHERE version_hlc <= ?', [input.versionHlc]);
    await driver.run(
      'DELETE FROM history WHERE progress_only = 1 AND version_hlc <= ?',
      [input.versionHlc],
    );
  }
  return 'applied';
}

export async function applyProgressUpsert(
  driver: SqliteDriver,
  input: ProgressInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (
    isForbiddenLocal(input.provider, input.playableKey) ||
    isForbiddenLocal(input.provider, input.titleKey)
  ) {
    return 'rejected_forbidden';
  }
  const clearedHlc = await getClearMarkerHlc(driver, 'progress');
  if (clearedHlc && clearedHlc >= versionHlc) return 'stale';
  const deletedHlc = await getDeletionHlc(driver, 'progress', input.playableKey);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';

  const existing = await driver.getFirst<{
    version_hlc: string;
    session_id: string | null;
    session_started_hlc: string | null;
  }>(
    'SELECT version_hlc, session_id, session_started_hlc FROM progress WHERE playable_key = ?',
    [input.playableKey],
  );
  if (existing) {
    const iSess = nonEmpty(input.sessionId);
    const iStart = nonEmpty(input.sessionStartedHlc);
    const eSess = nonEmpty(existing.session_id);
    const eStart = nonEmpty(existing.session_started_hlc);
    if (iSess && iStart && eSess && eStart && iSess !== eSess) {
      if (iStart < eStart) return 'stale';
      if (iStart === eStart && versionHlc <= existing.version_hlc) return 'stale';
    } else if (versionHlc <= existing.version_hlc) {
      return 'stale';
    }
  }

  await driver.run(
    `INSERT INTO progress (
       playable_key, title_key, provider, position_ms, duration_ms,
       completed, session_id, session_started_hlc, last_played_ms, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(playable_key) DO UPDATE SET
       title_key = excluded.title_key,
       provider = COALESCE(NULLIF(excluded.provider, ''), progress.provider),
       position_ms = excluded.position_ms,
       duration_ms = excluded.duration_ms,
       completed = excluded.completed,
       session_id = excluded.session_id,
       session_started_hlc = excluded.session_started_hlc,
       last_played_ms = excluded.last_played_ms,
       version_hlc = excluded.version_hlc`,
    [
      input.playableKey,
      input.titleKey,
      input.provider ?? null,
      Math.max(0, Math.trunc(input.positionMs)),
      input.durationMs == null ? null : Math.max(0, Math.trunc(input.durationMs)),
      input.completed ? 1 : 0,
      nonEmpty(input.sessionId),
      nonEmpty(input.sessionStartedHlc),
      Math.max(0, Math.trunc(input.lastPlayedMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyHistoryUpsert(
  driver: SqliteDriver,
  input: HistoryInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (
    isForbiddenLocal(input.provider, input.link) ||
    isForbiddenLocal(null, input.entryKey) ||
    isForbiddenLocal(null, input.titleKey)
  ) {
    return 'rejected_forbidden';
  }
  const deletedHlc = await getDeletionHlc(driver, 'history', input.entryKey);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  if (input.progressOnly) {
    const clearedHlc = await getClearMarkerHlc(driver, 'progress');
    if (clearedHlc && clearedHlc >= versionHlc) return 'stale';
  }
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM history WHERE entry_key = ?',
    [input.entryKey],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';

  await driver.run(
    `INSERT INTO history (
       entry_key, title_key, playable_key, provider, link, title,
       poster, background, episode_title, season_title, episode_json,
       media_type, is_series, playback_rate, last_played_ms, visible,
       progress_only, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(entry_key) DO UPDATE SET
       title_key = excluded.title_key,
       playable_key = excluded.playable_key,
       provider = CASE WHEN excluded.provider <> '' THEN excluded.provider ELSE history.provider END,
       link = CASE WHEN excluded.link <> '' THEN excluded.link ELSE history.link END,
       title = CASE WHEN excluded.title <> '' THEN excluded.title ELSE history.title END,
       poster = COALESCE(NULLIF(excluded.poster, ''), history.poster),
       background = COALESCE(NULLIF(excluded.background, ''), history.background),
       episode_title = COALESCE(NULLIF(excluded.episode_title, ''), history.episode_title),
       season_title = COALESCE(NULLIF(excluded.season_title, ''), history.season_title),
       episode_json = COALESCE(NULLIF(excluded.episode_json, ''), history.episode_json),
       media_type = COALESCE(NULLIF(excluded.media_type, ''), history.media_type),
       is_series = excluded.is_series,
       playback_rate = COALESCE(excluded.playback_rate, history.playback_rate),
       last_played_ms = excluded.last_played_ms,
       visible = excluded.visible,
       progress_only = excluded.progress_only,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > history.version_hlc`,
    [
      input.entryKey,
      input.titleKey,
      input.playableKey,
      input.provider,
      input.link,
      input.title,
      nonEmpty(input.poster),
      nonEmpty(input.background),
      nonEmpty(input.episodeTitle),
      nonEmpty(input.seasonTitle),
      nonEmpty(input.episodeJson),
      nonEmpty(input.mediaType),
      input.isSeries ? 1 : 0,
      input.playbackRate ?? null,
      Math.max(0, Math.trunc(input.lastPlayedMs)),
      input.visible ? 1 : 0,
      input.progressOnly ? 1 : 0,
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyHistoryDelete(
  driver: SqliteDriver,
  entryKey: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const outcome = await upsertDeletion(driver, {
    entityKind: 'history',
    entityKey: entryKey,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run(
    'DELETE FROM history WHERE entry_key = ? AND version_hlc <= ?',
    [entryKey, versionHlc],
  );
  return 'applied';
}

export async function applyWatchlistUpsert(
  driver: SqliteDriver,
  input: WatchlistInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (isForbiddenLocal(input.provider, input.link)) {
    return 'rejected_forbidden';
  }
  const deletedHlc = await getDeletionHlc(driver, 'watchlist', input.link);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM watchlist WHERE link = ?',
    [input.link],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';

  await driver.run(
    `INSERT INTO watchlist (link, title, poster, provider, external_item_json, updated_at_ms, version_hlc)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(link) DO UPDATE SET
       title = excluded.title,
       poster = excluded.poster,
       provider = excluded.provider,
       external_item_json = COALESCE(excluded.external_item_json, watchlist.external_item_json),
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > watchlist.version_hlc`,
    [
      input.link,
      input.title,
      input.poster ?? '',
      input.provider,
      nonEmpty(input.externalItemJson),
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyWatchlistDelete(
  driver: SqliteDriver,
  link: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const outcome = await upsertDeletion(driver, {
    entityKind: 'watchlist',
    entityKey: link,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run('DELETE FROM watchlist WHERE link = ? AND version_hlc <= ?', [link, versionHlc]);
  await driver.run(
    'DELETE FROM memberships WHERE watchlist_link = ? AND version_hlc <= ?',
    [link, versionHlc],
  );
  return 'applied';
}

export async function applyCollectionUpsert(
  driver: SqliteDriver,
  input: CollectionInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const deletedHlc = await getDeletionHlc(driver, 'collection', input.id);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM collections WHERE id = ?',
    [input.id],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';

  await driver.run(
    `INSERT INTO collections (id, name, icon, color, created_at_ms, updated_at_ms, version_hlc)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       icon = excluded.icon,
       color = excluded.color,
       created_at_ms = MIN(collections.created_at_ms, excluded.created_at_ms),
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > collections.version_hlc`,
    [
      input.id,
      input.name,
      input.icon,
      nonEmpty(input.color),
      Math.max(0, Math.trunc(input.createdAtMs)),
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyCollectionDelete(
  driver: SqliteDriver,
  id: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const outcome = await upsertDeletion(driver, {
    entityKind: 'collection',
    entityKey: id,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run('DELETE FROM collections WHERE id = ? AND version_hlc <= ?', [id, versionHlc]);
  await driver.run(
    'DELETE FROM memberships WHERE collection_id = ? AND version_hlc <= ?',
    [id, versionHlc],
  );
  return 'applied';
}

export async function applyMembershipUpsert(
  driver: SqliteDriver,
  input: MembershipInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (isForbiddenLocal(null, input.watchlistLink)) return 'rejected_forbidden';
  const key = membershipEntityKey(input.watchlistLink, input.collectionId);
  const deletedHlc = await getDeletionHlc(driver, 'membership', key);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM memberships WHERE watchlist_link = ? AND collection_id = ?',
    [input.watchlistLink, input.collectionId],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';

  await driver.run(
    `INSERT INTO memberships (watchlist_link, collection_id, version_hlc)
     VALUES (?, ?, ?)
     ON CONFLICT(watchlist_link, collection_id) DO UPDATE SET
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > memberships.version_hlc`,
    [input.watchlistLink, input.collectionId, versionHlc],
  );
  return 'applied';
}

export async function applyMembershipDelete(
  driver: SqliteDriver,
  watchlistLink: string,
  collectionId: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const key = membershipEntityKey(watchlistLink, collectionId);
  const outcome = await upsertDeletion(driver, {
    entityKind: 'membership',
    entityKey: key,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run(
    'DELETE FROM memberships WHERE watchlist_link = ? AND collection_id = ? AND version_hlc <= ?',
    [watchlistLink, collectionId, versionHlc],
  );
  return 'applied';
}

export async function applyAssetUpsert(
  driver: SqliteDriver,
  input: AssetInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (isForbiddenLocal(input.provider, input.infoUrl ?? '')) return 'rejected_forbidden';
  const deletedHlc = await getDeletionHlc(driver, 'asset', input.mediaKey);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM assets WHERE media_key = ?',
    [input.mediaKey],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';

  await driver.run(
    `INSERT INTO assets (
       media_key, asset_id, title, show_name, episode_name, season_title,
       media_type, is_subtitle, imdb_id, poster, background, synopsis,
       provider, info_url, source_link, suggested_file_name, digest_sha256,
       total_bytes, variant, subtitle_parent_key, skip_json,
       completed_at_ms, updated_at_ms, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(media_key) DO UPDATE SET
       asset_id = excluded.asset_id,
       title = excluded.title,
       show_name = COALESCE(NULLIF(excluded.show_name, ''), assets.show_name),
       episode_name = COALESCE(NULLIF(excluded.episode_name, ''), assets.episode_name),
       season_title = COALESCE(NULLIF(excluded.season_title, ''), assets.season_title),
       media_type = excluded.media_type,
       is_subtitle = excluded.is_subtitle,
       imdb_id = COALESCE(NULLIF(excluded.imdb_id, ''), assets.imdb_id),
       poster = COALESCE(NULLIF(excluded.poster, ''), assets.poster),
       background = COALESCE(NULLIF(excluded.background, ''), assets.background),
       synopsis = COALESCE(NULLIF(excluded.synopsis, ''), assets.synopsis),
       provider = COALESCE(NULLIF(excluded.provider, ''), assets.provider),
       info_url = COALESCE(NULLIF(excluded.info_url, ''), assets.info_url),
       source_link = COALESCE(NULLIF(excluded.source_link, ''), assets.source_link),
       suggested_file_name = COALESCE(NULLIF(excluded.suggested_file_name, ''), assets.suggested_file_name),
       digest_sha256 = COALESCE(NULLIF(excluded.digest_sha256, ''), assets.digest_sha256),
       total_bytes = excluded.total_bytes,
       variant = COALESCE(NULLIF(excluded.variant, ''), assets.variant),
       subtitle_parent_key = COALESCE(NULLIF(excluded.subtitle_parent_key, ''), assets.subtitle_parent_key),
       skip_json = COALESCE(NULLIF(excluded.skip_json, ''), assets.skip_json),
       completed_at_ms = excluded.completed_at_ms,
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > assets.version_hlc`,
    [
      input.mediaKey,
      input.assetId,
      input.title,
      nonEmpty(input.showName),
      nonEmpty(input.episodeName),
      nonEmpty(input.seasonTitle),
      input.mediaType,
      input.isSubtitle ? 1 : 0,
      nonEmpty(input.imdbId),
      nonEmpty(input.poster),
      nonEmpty(input.background),
      nonEmpty(input.synopsis),
      nonEmpty(input.provider),
      nonEmpty(input.infoUrl),
      nonEmpty(input.sourceLink),
      nonEmpty(input.suggestedFileName),
      nonEmpty(input.digestSha256),
      Math.max(0, Math.trunc(input.totalBytes)),
      nonEmpty(input.variant),
      nonEmpty(input.subtitleParentKey),
      nonEmpty(input.skipJson),
      Math.max(0, Math.trunc(input.completedAtMs)),
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyAssetDelete(
  driver: SqliteDriver,
  mediaKey: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const outcome = await upsertDeletion(driver, {
    entityKind: 'asset',
    entityKey: mediaKey,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run('DELETE FROM assets WHERE media_key = ? AND version_hlc <= ?', [
    mediaKey,
    versionHlc,
  ]);
  return 'applied';
}

export async function applyFeedCatalogUpsert(
  driver: SqliteDriver,
  input: FeedCatalogInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (!input.id?.trim() || !input.name?.trim() || !input.service?.trim()) {
    return 'rejected_forbidden';
  }
  const deletedHlc = await getDeletionHlc(driver, 'feed_catalog', input.id);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM feed_catalogs WHERE id = ?',
    [input.id],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO feed_catalogs (
       id, name, service, source_json, filters_json, hidden,
       sort_order, created_at_ms, updated_at_ms, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       service = excluded.service,
       source_json = excluded.source_json,
       filters_json = excluded.filters_json,
       hidden = excluded.hidden,
       sort_order = excluded.sort_order,
       created_at_ms = MIN(feed_catalogs.created_at_ms, excluded.created_at_ms),
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > feed_catalogs.version_hlc`,
    [
      input.id,
      input.name,
      input.service,
      input.sourceJson,
      nonEmpty(input.filtersJson),
      input.hidden ? 1 : 0,
      Math.trunc(input.sortOrder ?? 0),
      Math.max(0, Math.trunc(input.createdAtMs)),
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyFeedCatalogDelete(
  driver: SqliteDriver,
  id: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const outcome = await upsertDeletion(driver, {
    entityKind: 'feed_catalog',
    entityKey: id,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run('DELETE FROM feed_catalogs WHERE id = ? AND version_hlc <= ?', [
    id,
    versionHlc,
  ]);
  return 'applied';
}

export async function applyFeedSettingsUpsert(
  driver: SqliteDriver,
  input: FeedSettingsInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  const existing = await driver.getFirst<{version_hlc: string}>(
    "SELECT version_hlc FROM feed_settings WHERE scope = 'display'",
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO feed_settings (scope, show_hero, show_search, updated_at_ms, version_hlc)
     VALUES ('display', ?, ?, ?, ?)
     ON CONFLICT(scope) DO UPDATE SET
       show_hero = excluded.show_hero,
       show_search = excluded.show_search,
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > feed_settings.version_hlc`,
    [
      input.showHero ? 1 : 0,
      input.showSearch ? 1 : 0,
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyProviderSourceUpsert(
  driver: SqliteDriver,
  input: ProviderSourceInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (isForbiddenProviderId(input.author) || !isAllowedProviderSourceUrl(input.url)) {
    return 'rejected_forbidden';
  }
  if (input.manifestUrl?.trim() && !isAllowedProviderSourceUrl(input.manifestUrl)) {
    return 'rejected_forbidden';
  }
  const author = input.author.trim();
  const deletedHlc = await getDeletionHlc(driver, 'provider_source', author);
  if (deletedHlc && deletedHlc >= versionHlc) return 'stale';
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM provider_sources WHERE author = ?',
    [author],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO provider_sources (
       author, url, manifest_url, name, is_default, updated_at_ms, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(author) DO UPDATE SET
       url = excluded.url,
       manifest_url = excluded.manifest_url,
       name = excluded.name,
       is_default = excluded.is_default,
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > provider_sources.version_hlc`,
    [
      author,
      input.url.trim().replace(/\/+$/, ''),
      input.manifestUrl?.trim() ? input.manifestUrl.trim() : null,
      nonEmpty(input.name),
      input.isDefault ? 1 : 0,
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyProviderSourceDelete(
  driver: SqliteDriver,
  author: string,
  deletedAtMs: number,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (isForbiddenProviderId(author)) return 'rejected_forbidden';
  const key = author.trim();
  const outcome = await upsertDeletion(driver, {
    entityKind: 'provider_source',
    entityKey: key,
    deletedAtMs,
    versionHlc,
  });
  if (outcome === 'stale') return 'stale';
  await driver.run('DELETE FROM provider_sources WHERE author = ? AND version_hlc <= ?', [
    key,
    versionHlc,
  ]);
  return 'applied';
}

export async function applyProviderStateUpsert(
  driver: SqliteDriver,
  input: ProviderStateInput,
  versionHlc: string,
): Promise<ApplyOutcome> {
  if (
    isForbiddenProviderId(input.sourceAuthor) ||
    isForbiddenProviderId(input.providerValue)
  ) {
    return 'rejected_forbidden';
  }
  const sourceAuthor = input.sourceAuthor.trim();
  const providerValue = input.providerValue.trim();
  const key = providerStateKey(sourceAuthor, providerValue);
  const existing = await driver.getFirst<{version_hlc: string}>(
    'SELECT version_hlc FROM provider_states WHERE provider_key = ?',
    [key],
  );
  if (existing && existing.version_hlc >= versionHlc) return 'stale';
  await driver.run(
    `INSERT INTO provider_states (
       provider_key, source_author, provider_value, installed, disabled, updated_at_ms, version_hlc
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(provider_key) DO UPDATE SET
       source_author = excluded.source_author,
       provider_value = excluded.provider_value,
       installed = excluded.installed,
       disabled = excluded.disabled,
       updated_at_ms = excluded.updated_at_ms,
       version_hlc = excluded.version_hlc
     WHERE excluded.version_hlc > provider_states.version_hlc`,
    [
      key,
      sourceAuthor,
      providerValue,
      input.installed ? 1 : 0,
      input.disabled ? 1 : 0,
      Math.max(0, Math.trunc(input.updatedAtMs)),
      versionHlc,
    ],
  );
  return 'applied';
}

export async function applyRawDeletion(
  driver: SqliteDriver,
  input: DeletionInput,
): Promise<ApplyOutcome> {
  switch (input.entityKind) {
    case 'history':
      return applyHistoryDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'watchlist':
      return applyWatchlistDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'collection':
      return applyCollectionDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'asset':
      return applyAssetDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'feed_catalog':
      return applyFeedCatalogDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'provider_source':
      return applyProviderSourceDelete(driver, input.entityKey, input.deletedAtMs, input.versionHlc);
    case 'membership': {
      try {
        const pair = JSON.parse(input.entityKey) as [string, string];
        if (Array.isArray(pair) && pair.length === 2) {
          return applyMembershipDelete(driver, pair[0], pair[1], input.deletedAtMs, input.versionHlc);
        }
      } catch {
        // Fall through to generic tombstone insert.
      }
      return upsertDeletion(driver, input);
    }
    case 'progress': {
      const outcome = await upsertDeletion(driver, input);
      if (outcome === 'applied') {
        await driver.run(
          'DELETE FROM progress WHERE playable_key = ? AND version_hlc <= ?',
          [input.entityKey, input.versionHlc],
        );
      }
      return outcome;
    }
    default:
      return upsertDeletion(driver, input);
  }
}

export async function applyLocalFileUpsert(
  driver: SqliteDriver,
  input: LocalFileInput,
): Promise<void> {
  await driver.run(
    `INSERT INTO local_files (
       media_key, local_uri, display_file_name, availability,
       suppressed_auto_download, verified_at_ms, updated_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(media_key) DO UPDATE SET
       local_uri = excluded.local_uri,
       display_file_name = COALESCE(NULLIF(excluded.display_file_name, ''), local_files.display_file_name),
       availability = excluded.availability,
       suppressed_auto_download = excluded.suppressed_auto_download,
       verified_at_ms = COALESCE(excluded.verified_at_ms, local_files.verified_at_ms),
       updated_at_ms = excluded.updated_at_ms`,
    [
      input.mediaKey,
      input.localUri,
      nonEmpty(input.displayFileName),
      input.availability,
      input.suppressedAutoDownload ? 1 : 0,
      input.verifiedAtMs == null ? null : Math.max(0, Math.trunc(input.verifiedAtMs)),
      Math.max(0, Math.trunc(input.updatedAtMs)),
    ],
  );
}
