import {bytesToHex, sha256, utf8ToBytes} from './lanCrypto';
import {downloadKey, portable, wireRecord} from './wirePrivacy';
import {SCHEMA_VERSION} from './schema';
import {
  type SyncTombstone,
  type SyncedDownload,
  type SyncedHistory,
  type SyncedLibraryCollection,
  type SyncedWatchListItem,
  type VegaSyncManifest,
} from '../manifest';
import {hlcFromLegacyTimestamp} from './hlc';
import type {
  AssetInput,
  ClearMarkerInput,
  CollectionInput,
  DeletionInput,
  HistoryInput,
  LocalFileInput,
  MembershipInput,
  MigrationBatchPayload,
  ProgressInput,
  SyncLibraryRepository,
  UnrecognizedRecordInput,
  V1MigrationBatch,
  V1MigrationExpectedCounts,
  V1MigrationInventory,
  V1MigrationPlan,
  V1MigrationReport,
  V1MigrationValidation,
  WatchlistInput,
} from './types';

export const DEFAULT_MIGRATION_BATCH_SIZE = 250;
export const DEFAULT_MIGRATION_ID = 'mobile-v1-initial';

export interface MobileV1Snapshot {
  migrationId?: string;
  sourceDeviceId: string;
  localHistory: Record<string, unknown>;
  continueWatching: unknown[];
  standaloneProgress: Record<string, {position: number; duration: number}>;
  watchlist: unknown[];
  collections: unknown[];
  completedDownloads: unknown[];
  tombstones: Record<string, unknown>;
  progressClearedAt: number;
  manifests?: VegaSyncManifest[];
}

function emptyBatchPayload(): MigrationBatchPayload {
  return {
    clearMarkers: [],
    deletions: [],
    titles: [],
    titleAliases: [],
    episodes: [],
    collections: [],
    watchlist: [],
    memberships: [],
    history: [],
    progress: [],
    assets: [],
    localFiles: [],
    localLocators: [],
    unrecognized: [],
  };
}

function scrubDeletionKey(kind: string, key: string): string {
  if (kind === 'membership') {
    try {
      const pair = JSON.parse(key);
      if (Array.isArray(pair) && pair.length === 2 && pair.every(v => typeof v === 'string')) {
        return JSON.stringify(pair.map(portable));
      }
    } catch {
      // Fall through to portable().
    }
  }
  return portable(key);
}

function findSubtitleParentForMigration(
  d: Partial<SyncedDownload>,
  byId: Map<string, SyncedDownload>,
  byLinks: Map<string, SyncedDownload>,
): string | null {
  if (!d.id) return null;
  if (d.id.includes('_subtitle_')) {
    const parentId = d.id.split('_subtitle_')[0];
    const parent = byId.get(parentId);
    if (parent && !parent.isSubtitle && !parent.id.includes('_subtitle_')) {
      return downloadKey(parent);
    }
  }
  if (d.infoUrl && d.sourceLink) {
    const parent = byLinks.get(`${d.infoUrl}\u0001${d.sourceLink}`);
    if (parent && parent.id !== d.id) {
      return downloadKey(parent);
    }
  }
  return null;
}

function fingerprintPlan(plan: Omit<V1MigrationPlan, 'sourceFingerprint'> & {sourceFingerprint?: string}): string {
  const digestInput = JSON.stringify({
    migrationId: plan.migrationId,
    sourceKind: plan.sourceKind,
    inventory: plan.inventory,
    expectedMinCounts: plan.expectedMinCounts,
    keys: plan.batches.map(b => ({
      stage: b.stage,
      h: b.payload.history.map(x => `${x.entryKey}@${x.versionHlc ?? ''}`),
      p: b.payload.progress.map(x => `${x.playableKey}@${x.positionMs}@${x.versionHlc ?? ''}`),
      w: b.payload.watchlist.map(x => `${x.link}@${x.versionHlc ?? ''}`),
      c: b.payload.collections.map(x => `${x.id}@${x.versionHlc ?? ''}`),
      m: b.payload.memberships.map(x => `${x.watchlistLink}:${x.collectionId}@${x.versionHlc ?? ''}`),
      a: b.payload.assets.map(x => `${x.mediaKey}@${x.versionHlc ?? ''}`),
      d: b.payload.deletions.map(x => `${x.entityKind}:${x.entityKey}@${x.versionHlc}`),
    })),
  });
  return bytesToHex(sha256(utf8ToBytes(digestInput)));
}

function isLocalItem(provider?: string, link?: string): boolean {
  if (typeof provider === 'string' && provider.trim().toLowerCase() === 'local') {
    return true;
  }
  if (typeof link === 'string' && link.trim().startsWith('vega-local:')) {
    return true;
  }
  return false;
}

function toSafeMs(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.trunc(value);
}

function secondsToMs(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const ms = Math.round(value * 1000);
  return Number.isSafeInteger(ms) && ms >= 0 ? ms : null;
}

function safeBaseName(pathValue?: string): string | null {
  if (!pathValue) return null;
  const normalized = pathValue.replace(/\\/g, '/');
  const last = normalized.split('/').pop();
  return last ? last : null;
}

function sanitizeEpisodeJson(episode: unknown): string | null {
  if (!episode || typeof episode !== 'object') return null;
  const ep = episode as Record<string, unknown>;
  if (typeof ep.title !== 'string' || typeof ep.link !== 'string') return null;
  const clean: Record<string, unknown> = {title: ep.title, link: ep.link};
  if (typeof ep.id === 'string') clean.id = ep.id;
  if (typeof ep.sourceLink === 'string') clean.sourceLink = ep.sourceLink;
  if (typeof ep.description === 'string') clean.description = ep.description;
  if (typeof ep.image === 'string') clean.image = ep.image;
  if (Array.isArray(ep.skip)) clean.skip = ep.skip;
  return JSON.stringify(clean);
}

function redactRaw(recordKind: string): string {
  return JSON.stringify({kind: recordKind, redacted: true});
}

function chunkIntoBatches<T>(
  items: T[],
  batchSize: number,
  stageIndex: number,
  stage: string,
  assign: (payload: MigrationBatchPayload, chunk: T[]) => void,
): V1MigrationBatch[] {
  const out: V1MigrationBatch[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const payload = emptyBatchPayload();
    assign(payload, items.slice(i, i + batchSize));
    out.push({stageIndex, batchIndex: out.length, stage, payload});
  }
  return out;
}

function mapTombstoneKind(kind: string): string | null {
  if (kind === 'download') return 'asset';
  if (kind === 'history' || kind === 'watchlist' || kind === 'collection') return kind;
  return null;
}

function normalizeHistoryEntry(
  raw: unknown,
  defaultDeviceId: string,
  sourceTag: string,
): {
  history?: HistoryInput;
  progress?: ProgressInput;
  excluded?: boolean;
  unrecognized?: UnrecognizedRecordInput;
} {
  if (!raw || typeof raw !== 'object') {
    return {
      unrecognized: {
        recordKind: `${sourceTag}:history`,
        reason: 'not_object',
        rawJson: redactRaw('history'),
      },
    };
  }
  const entry = raw as Partial<SyncedHistory> & {
    providerValue?: string;
    infoUrl?: string;
    position?: number;
  };
  const provider =
    typeof entry.provider === 'string' && entry.provider.trim()
      ? entry.provider.trim()
      : typeof entry.providerValue === 'string'
        ? entry.providerValue.trim()
        : '';
  const ep = entry.episode as {id?: string; link?: string; sourceLink?: string; title?: string} | undefined;
  const id =
    typeof entry.id === 'string' && entry.id.trim()
      ? entry.id.trim()
      : ep?.sourceLink || ep?.id || ep?.link || '';
  const link =
    typeof entry.link === 'string' && entry.link.trim()
      ? entry.link.trim()
      : typeof entry.infoUrl === 'string' && entry.infoUrl.trim()
        ? entry.infoUrl.trim()
        : id;
  const title = typeof entry.title === 'string' ? entry.title.trim() : '';

  if (isLocalItem(provider, link) || isLocalItem(provider, id)) {
    return {excluded: true};
  }
  if (!id || !link || !title) {
    return {
      unrecognized: {
        recordKind: `${sourceTag}:history`,
        reason: 'missing_required_fields',
        rawJson: redactRaw('history'),
      },
    };
  }
  const updatedAtMs = toSafeMs(entry.updatedAt ?? entry.lastPlayed);
  if (updatedAtMs === null) {
    return {
      unrecognized: {
        recordKind: `${sourceTag}:history`,
        reason: 'invalid_timestamp',
        rawJson: redactRaw('history'),
      },
    };
  }

  const versionHlc = hlcFromLegacyTimestamp(updatedAtMs, defaultDeviceId);
  const progressOnly = entry.duration === 1;
  const entryKey = provider ? `${provider}:${id}` : id;
  const titleKey = provider ? `${provider}:${link}` : link;
  const playableKey = entryKey;

  const history: HistoryInput = {
    entryKey,
    titleKey,
    playableKey,
    provider,
    link,
    title,
    poster: typeof entry.poster === 'string' && entry.poster ? entry.poster : null,
    background: typeof entry.background === 'string' && entry.background ? entry.background : null,
    episodeTitle:
      typeof entry.episodeTitle === 'string' && entry.episodeTitle
        ? entry.episodeTitle
        : ep?.title && ep.title !== title
          ? ep.title
          : null,
    seasonTitle: typeof entry.seasonTitle === 'string' && entry.seasonTitle ? entry.seasonTitle : null,
    episodeJson: sanitizeEpisodeJson(entry.episode),
    mediaType: typeof entry.type === 'string' && entry.type ? entry.type : null,
    isSeries: Boolean(entry.isSeries || entry.type === 'series'),
    playbackRate:
      typeof entry.playbackRate === 'number' && Number.isFinite(entry.playbackRate)
        ? entry.playbackRate
        : null,
    lastPlayedMs: updatedAtMs,
    visible: !progressOnly,
    progressOnly,
    versionHlc,
  };

  const posMs = secondsToMs(entry.progress ?? entry.position ?? entry.currentTime);
  const durMs = secondsToMs(entry.duration);
  let progress: ProgressInput | undefined;
  if (posMs !== null || durMs !== null) {
    progress = {
      playableKey,
      titleKey,
      provider: provider || null,
      positionMs: posMs ?? 0,
      durationMs: durMs,
      completed: progressOnly
        ? (posMs ?? 0) >= 1000
        : durMs !== null && durMs > 0 && (posMs ?? 0) / durMs >= 0.9,
      lastPlayedMs: updatedAtMs,
      versionHlc,
    };
  }
  return {history, progress};
}

function buildPlanInternal(
  snapshot: MobileV1Snapshot,
  batchSize = DEFAULT_MIGRATION_BATCH_SIZE,
): V1MigrationPlan {
  const migrationId = snapshot.migrationId || DEFAULT_MIGRATION_ID;
  const deviceId = snapshot.sourceDeviceId || 'mobile-v1';

  const inventory: V1MigrationInventory = {
    localHistory: Object.keys(snapshot.localHistory || {}).length + snapshot.continueWatching.length,
    manifestHistory: 0,
    standaloneProgress: Object.keys(snapshot.standaloneProgress || {}).length,
    progressOnlyMarkers: 0,
    watchlist: snapshot.watchlist.length,
    collections: snapshot.collections.length,
    memberships: 0,
    completedDownloads: snapshot.completedDownloads.length,
    tombstones: Object.keys(snapshot.tombstones || {}).length,
    hasProgressClear: false,
    excludedLocalItems: 0,
    duplicateCollapses: 0,
    unrecognized: 0,
  };

  let progressClearedAt = toSafeMs(snapshot.progressClearedAt) ?? 0;
  for (const manifest of snapshot.manifests || []) {
    if (
      typeof manifest.progressClearedAt === 'number' &&
      Number.isFinite(manifest.progressClearedAt)
    ) {
      progressClearedAt = Math.max(progressClearedAt, Math.trunc(manifest.progressClearedAt));
    }
  }
  inventory.hasProgressClear = progressClearedAt > 0;

  const clearMarkers: ClearMarkerInput[] = [];
  let clearHlc = '';
  if (progressClearedAt > 0) {
    clearHlc = hlcFromLegacyTimestamp(progressClearedAt, deviceId);
    clearMarkers.push({scope: 'progress', clearedAtMs: progressClearedAt, versionHlc: clearHlc});
  }

  const deletionsMap = new Map<string, DeletionInput>();
  const rawHistoryDeletions: Array<{rawKey: string; deletedAtMs: number; versionHlc: string; provider?: string}> = [];
  const unrecognized: UnrecognizedRecordInput[] = [];
  const pushDeletion = (raw: unknown, fallbackDeviceId: string) => {
    if (!raw || typeof raw !== 'object') {
      unrecognized.push({recordKind: 'tombstone', reason: 'not_object', rawJson: redactRaw('tombstone')});
      return;
    }
    const t = raw as Partial<SyncTombstone> & {provider?: string};
    const entityKind = typeof t.kind === 'string' ? mapTombstoneKind(t.kind) : null;
    const deletedAtMs = toSafeMs(t.deletedAt);
    const key = t.kind === 'download' ? t.mediaKey || t.id : t.id;
    if (!entityKind || typeof key !== 'string' || !key || deletedAtMs === null) {
      unrecognized.push({
        recordKind: 'tombstone',
        reason: 'invalid_tombstone',
        rawJson: redactRaw('tombstone'),
      });
      return;
    }
    if (isLocalItem(undefined, key)) {
      inventory.excludedLocalItems += 1;
      return;
    }
    const versionHlc = hlcFromLegacyTimestamp(deletedAtMs, fallbackDeviceId);
    if (entityKind === 'history') {
      rawHistoryDeletions.push({rawKey: key, deletedAtMs, versionHlc, provider: t.provider});
      return;
    }
    const mapKey = `${entityKind}:${key}`;
    const prev = deletionsMap.get(mapKey);
    if (!prev || versionHlc > prev.versionHlc) {
      deletionsMap.set(mapKey, {entityKind, entityKey: key, deletedAtMs, versionHlc});
    } else {
      inventory.duplicateCollapses += 1;
    }
  };

  for (const raw of Object.values(snapshot.tombstones || {})) pushDeletion(raw, deviceId);

  const collectionsMap = new Map<string, CollectionInput>();
  const pushCollection = (raw: unknown, fallbackDeviceId: string) => {
    if (!raw || typeof raw !== 'object') {
      unrecognized.push({recordKind: 'collection', reason: 'not_object', rawJson: redactRaw('collection')});
      return;
    }
    const c = raw as Partial<SyncedLibraryCollection>;
    const createdAtMs = toSafeMs(c.createdAt ?? 0) ?? 0;
    const updatedAtMs = toSafeMs(c.updatedAt ?? createdAtMs) ?? createdAtMs;
    if (typeof c.id !== 'string' || !c.id || typeof c.name !== 'string' || !c.name.trim()) {
      unrecognized.push({
        recordKind: 'collection',
        reason: 'invalid_collection',
        rawJson: redactRaw('collection'),
      });
      return;
    }
    const versionHlc = hlcFromLegacyTimestamp(updatedAtMs, fallbackDeviceId);
    const prev = collectionsMap.get(c.id);
    if (!prev) {
      collectionsMap.set(c.id, {
        id: c.id,
        name: c.name.trim(),
        icon: typeof c.icon === 'string' && c.icon ? c.icon : 'bookmark',
        color: typeof c.color === 'string' && c.color ? c.color : null,
        createdAtMs,
        updatedAtMs,
        versionHlc,
      });
    } else {
      inventory.duplicateCollapses += 1;
      if (versionHlc > (prev.versionHlc || '')) {
        collectionsMap.set(c.id, {
          id: c.id,
          name: c.name.trim(),
          icon: typeof c.icon === 'string' && c.icon ? c.icon : prev.icon,
          color: typeof c.color === 'string' && c.color ? c.color : null,
          createdAtMs: Math.min(prev.createdAtMs, createdAtMs),
          updatedAtMs,
          versionHlc,
        });
      }
    }
  };

  for (const raw of snapshot.collections) pushCollection(raw, deviceId);

  const watchlistMap = new Map<string, WatchlistInput>();
  const membershipsMap = new Map<string, MembershipInput>();
  const pushWatchlist = (raw: unknown, fallbackDeviceId: string) => {
    if (!raw || typeof raw !== 'object') {
      unrecognized.push({recordKind: 'watchlist', reason: 'not_object', rawJson: redactRaw('watchlist')});
      return;
    }
    const w = raw as Partial<SyncedWatchListItem> & {externalItem?: unknown};
    const link = typeof w.link === 'string' ? w.link.trim() : '';
    const provider = typeof w.provider === 'string' ? w.provider.trim() : '';
    const title = typeof w.title === 'string' ? w.title.trim() : '';
    if (isLocalItem(provider, link)) {
      inventory.excludedLocalItems += 1;
      return;
    }
    if (!link || !title || !provider) {
      unrecognized.push({
        recordKind: 'watchlist',
        reason: 'invalid_watchlist',
        rawJson: redactRaw('watchlist'),
      });
      return;
    }
    const updatedAtMs = toSafeMs(w.updatedAt ?? 0) ?? 0;
    const versionHlc = hlcFromLegacyTimestamp(updatedAtMs, fallbackDeviceId);
    const externalItemJson = w.externalItem ? JSON.stringify(w.externalItem) : null;
    const prev = watchlistMap.get(link);
    if (!prev) {
      watchlistMap.set(link, {
        link,
        title,
        poster: typeof w.poster === 'string' ? w.poster : '',
        provider,
        externalItemJson,
        updatedAtMs,
        versionHlc,
      });
    } else {
      inventory.duplicateCollapses += 1;
      if (versionHlc > (prev.versionHlc || '')) {
        watchlistMap.set(link, {
          link,
          title,
          poster: typeof w.poster === 'string' ? w.poster : prev.poster,
          provider,
          externalItemJson: externalItemJson ?? prev.externalItemJson,
          updatedAtMs,
          versionHlc,
        });
      }
    }
    if (Array.isArray(w.collections)) {
      for (const cid of w.collections) {
        if (typeof cid !== 'string' || !cid) continue;
        inventory.memberships += 1;
        const mKey = JSON.stringify([link, cid]);
        const prevMem = membershipsMap.get(mKey);
        if (!prevMem) {
          membershipsMap.set(mKey, {watchlistLink: link, collectionId: cid, versionHlc});
        } else {
          inventory.duplicateCollapses += 1;
          if (versionHlc > (prevMem.versionHlc || '')) {
            membershipsMap.set(mKey, {watchlistLink: link, collectionId: cid, versionHlc});
          }
        }
      }
    }
  };

  for (const raw of snapshot.watchlist) pushWatchlist(raw, deviceId);

  const historyMap = new Map<string, HistoryInput>();
  const progressMap = new Map<string, ProgressInput>();
  const pushHistory = (raw: unknown, fallbackDeviceId: string, sourceTag: string) => {
    const normalized = normalizeHistoryEntry(raw, fallbackDeviceId, sourceTag);
    if (normalized.excluded) {
      inventory.excludedLocalItems += 1;
      return;
    }
    if (normalized.unrecognized) {
      unrecognized.push(normalized.unrecognized);
      return;
    }
    if (normalized.history) {
      if (normalized.history.progressOnly) inventory.progressOnlyMarkers += 1;
      const prev = historyMap.get(normalized.history.entryKey);
      if (!prev) {
        historyMap.set(normalized.history.entryKey, normalized.history);
      } else {
        inventory.duplicateCollapses += 1;
        if ((normalized.history.versionHlc || '') >= (prev.versionHlc || '')) {
          historyMap.set(normalized.history.entryKey, {
            ...normalized.history,
            poster: normalized.history.poster || prev.poster,
            background: normalized.history.background || prev.background,
            episodeTitle: normalized.history.episodeTitle || prev.episodeTitle,
            seasonTitle: normalized.history.seasonTitle || prev.seasonTitle,
            episodeJson: normalized.history.episodeJson || prev.episodeJson,
          });
        }
      }
    }
    if (normalized.progress) {
      const prev = progressMap.get(normalized.progress.playableKey);
      if (!prev || (normalized.progress.versionHlc || '') >= (prev.versionHlc || '')) {
        progressMap.set(normalized.progress.playableKey, normalized.progress);
      }
    }
  };

  for (const raw of Object.values(snapshot.localHistory || {})) {
    pushHistory(raw, deviceId, 'local-history');
  }
  for (const raw of snapshot.continueWatching) {
    pushHistory(raw, deviceId, 'continue-watching');
  }

  const assetsMap = new Map<string, AssetInput>();
  const localFilesMap = new Map<string, LocalFileInput>();
  const downloadsById = new Map<string, SyncedDownload>();
  const downloadsByLinks = new Map<string, SyncedDownload>();
  const pendingSubtitleParents = new Map<string, Partial<SyncedDownload>>();
  const pushDownload = (raw: unknown, fallbackDeviceId: string, isLocal: boolean) => {
    if (!raw || typeof raw !== 'object') {
      unrecognized.push({recordKind: 'download', reason: 'not_object', rawJson: redactRaw('download')});
      return;
    }
    const d = raw as Partial<SyncedDownload> & {
      filePath?: string;
      finalDocumentUri?: string;
      displayFileName?: string;
      stagingPath?: string;
      url?: string;
      headers?: unknown;
      variant?: string;
    };
    if (typeof d.id !== 'string' || !d.id || typeof d.title !== 'string' || !d.title.trim()) {
      unrecognized.push({
        recordKind: 'download',
        reason: 'invalid_download',
        rawJson: redactRaw('download'),
      });
      return;
    }
    if (isLocalItem(d.provider, d.infoUrl)) {
      inventory.excludedLocalItems += 1;
      return;
    }
    const updatedAtMs = toSafeMs(d.updatedAt ?? d.completedAt ?? 0) ?? 0;
    const completedAtMs = toSafeMs(d.completedAt ?? updatedAtMs) ?? updatedAtMs;
    const localUri = d.finalDocumentUri || d.filePath || '';
    const isSub = Boolean(d.isSubtitle || d.id.includes('_subtitle_'));
    const syncedForKey: SyncedDownload = {
      id: d.id,
      title: d.title,
      showName: d.showName,
      episodeName: d.episodeName,
      seasonTitle: d.seasonTitle,
      type: d.type === 'series' ? 'series' : 'movie',
      isSubtitle: isSub,
      imdbId: d.imdbId,
      provider: d.provider,
      infoUrl: d.infoUrl,
      sourceLink: d.sourceLink,
      relativePath: d.relativePath || d.displayFileName || safeBaseName(localUri) || d.id,
      totalBytes:
        typeof d.totalBytes === 'number' && Number.isFinite(d.totalBytes)
          ? Math.max(0, Math.trunc(d.totalBytes))
          : 0,
      completedAt: completedAtMs,
      updatedAt: updatedAtMs,
    };
    downloadsById.set(d.id, syncedForKey);
    if (!isSub && d.infoUrl && d.sourceLink) {
      downloadsByLinks.set(`${d.infoUrl}\u0001${d.sourceLink}`, syncedForKey);
    }
    const mediaKey = downloadKey(syncedForKey);
    if (isSub) {
      pendingSubtitleParents.set(mediaKey, d);
    }
    const versionHlc = hlcFromLegacyTimestamp(updatedAtMs, fallbackDeviceId);
    const prev = assetsMap.get(mediaKey);
    if (!prev || versionHlc > (prev.versionHlc || '')) {
      if (prev) inventory.duplicateCollapses += 1;
      assetsMap.set(mediaKey, {
        mediaKey,
        assetId: d.id,
        title: d.title,
        showName: d.showName || null,
        episodeName: d.episodeName || null,
        seasonTitle: d.seasonTitle || null,
        mediaType: syncedForKey.type,
        isSubtitle: isSub,
        imdbId: d.imdbId || null,
        poster: typeof d.poster === 'string' && d.poster ? d.poster : null,
        background: typeof d.background === 'string' && d.background ? d.background : null,
        synopsis: typeof d.synopsis === 'string' && d.synopsis ? d.synopsis : null,
        provider: typeof d.provider === 'string' && d.provider ? d.provider : null,
        infoUrl: typeof d.infoUrl === 'string' && d.infoUrl ? d.infoUrl : null,
        sourceLink: typeof d.sourceLink === 'string' && d.sourceLink ? d.sourceLink : null,
        suggestedFileName: d.displayFileName || safeBaseName(d.relativePath || localUri),
        totalBytes: syncedForKey.totalBytes,
        variant: typeof d.variant === 'string' && d.variant ? d.variant : null,
        subtitleParentKey: null,
        skipJson: Array.isArray(d.skip) ? JSON.stringify(d.skip) : null,
        completedAtMs,
        updatedAtMs,
        versionHlc,
      });
    } else {
      inventory.duplicateCollapses += 1;
    }

    if (isLocal && localUri) {
      localFilesMap.set(mediaKey, {
        mediaKey,
        localUri,
        displayFileName: d.displayFileName || safeBaseName(localUri),
        availability: 'available',
        suppressedAutoDownload: false,
        updatedAtMs,
      });
    }
  };

  for (const raw of snapshot.completedDownloads) pushDownload(raw, deviceId, true);

  // Import raw V1 folder manifests BEFORE any 50-item truncation.
  for (const manifest of snapshot.manifests || []) {
    const manifestDevice = manifest.deviceId || deviceId;
    for (const raw of Object.values(manifest.history || {})) {
      inventory.manifestHistory += 1;
      pushHistory(raw, manifestDevice, 'manifest');
    }
    for (const raw of Object.values(manifest.collections || {})) {
      pushCollection(raw, manifestDevice);
    }
    for (const raw of Object.values(manifest.watchlist || {})) {
      pushWatchlist(raw, manifestDevice);
    }
    for (const raw of Object.values(manifest.downloads || {})) {
      pushDownload(raw, manifestDevice, false);
    }
    for (const raw of Object.values(manifest.tombstones || {})) {
      pushDeletion(raw, manifestDevice);
    }
  }

  // Deterministic timestamp for timestamp-less standalone progress entries.
  const deterministicFallbackMs = Math.max(1, progressClearedAt + 1);
  for (const [key, entry] of Object.entries(snapshot.standaloneProgress || {})) {
    if (!key || !entry || isLocalItem(undefined, key)) {
      if (key && isLocalItem(undefined, key)) inventory.excludedLocalItems += 1;
      continue;
    }
    const posMs = secondsToMs(entry.position);
    const durMs = secondsToMs(entry.duration);
    if (posMs === null || durMs === null) {
      unrecognized.push({recordKind: 'progress', reason: 'invalid_progress', rawJson: redactRaw('progress')});
      continue;
    }
    const versionHlc = hlcFromLegacyTimestamp(deterministicFallbackMs, deviceId);
    const prev = progressMap.get(key);
    if (!prev || versionHlc > (prev.versionHlc || '')) {
      progressMap.set(key, {
        playableKey: key,
        titleKey: key,
        provider: null,
        positionMs: posMs,
        durationMs: durMs,
        completed: durMs > 0 && posMs / durMs >= 0.9,
        lastPlayedMs: deterministicFallbackMs,
        versionHlc,
      });
    }
  }

  for (const [mediaKey, d] of pendingSubtitleParents.entries()) {
    const asset = assetsMap.get(mediaKey);
    if (asset) {
      asset.subtitleParentKey = findSubtitleParentForMigration(d, downloadsById, downloadsByLinks);
    }
  }

  // Build plain V1 history ID alias map before comparing tombstone HLCs (Finding 12).
  const plainIdToScopedEntries = new Map<string, Set<string>>();
  const titlesMap = new Map<string, {titleKey: string; mediaType: string | null; provider: string | null; link: string | null; displayTitle: string; poster: string | null; background: string | null; updatedAtMs: number; versionHlc: string}>();
  const titleAliasesMap = new Map<string, {aliasKey: string; titleKey: string; provider: string | null; createdAtMs: number}>();
  const episodesMap = new Map<string, {episodeKey: string; titleKey: string; seasonTitle: string | null; episodeTitle: string | null; providerEpisodeId: string | null; versionHlc: string}>();
  const localLocatorsMap = new Map<string, {portableKey: string; kind: string; provider: string; localValue: string; updatedAtMs: number}>();
  const recordAlias = (plain: string | undefined, scoped: string) => {
    if (!plain || plain === scoped) return;
    let set = plainIdToScopedEntries.get(plain);
    if (!set) {
      set = new Set();
      plainIdToScopedEntries.set(plain, set);
    }
    set.add(scoped);
  };
  for (const h of historyMap.values()) {
    const plain = h.provider && h.entryKey.startsWith(`${h.provider}:`)
      ? h.entryKey.slice(h.provider.length + 1)
      : h.entryKey;
    recordAlias(plain, h.entryKey);
    if (h.episodeJson) {
      try {
        const ep = JSON.parse(h.episodeJson) as {id?: string; link?: string; sourceLink?: string};
        recordAlias(ep.id, h.entryKey);
        recordAlias(ep.link, h.entryKey);
        recordAlias(ep.sourceLink, h.entryKey);
      } catch {
        // Ignore malformed episodeJson.
      }
    }
    const pTitleKey = portable(h.titleKey);
    const pEntryKey = portable(h.entryKey);
    const pLink = portable(h.link);
    const prevT = titlesMap.get(pTitleKey);
    if (!prevT || (h.versionHlc || '') >= prevT.versionHlc) {
      titlesMap.set(pTitleKey, {
        titleKey: pTitleKey,
        mediaType: h.mediaType ?? null,
        provider: h.provider || null,
        link: pLink,
        displayTitle: h.title,
        poster: h.poster ? portable(h.poster) : null,
        background: h.background ? portable(h.background) : null,
        updatedAtMs: h.lastPlayedMs,
        versionHlc: h.versionHlc || '',
      });
    }
    titleAliasesMap.set(portable(h.entryKey), {aliasKey: portable(h.entryKey), titleKey: pTitleKey, provider: h.provider || null, createdAtMs: h.lastPlayedMs});
    if (plain && plain !== h.entryKey) {
      titleAliasesMap.set(portable(plain), {aliasKey: portable(plain), titleKey: pTitleKey, provider: h.provider || null, createdAtMs: h.lastPlayedMs});
    }
    episodesMap.set(pEntryKey, {
      episodeKey: pEntryKey,
      titleKey: pTitleKey,
      seasonTitle: h.seasonTitle ?? null,
      episodeTitle: h.episodeTitle ?? null,
      providerEpisodeId: portable(plain),
      versionHlc: h.versionHlc || '',
    });
  }
  for (const rawDel of rawHistoryDeletions) {
    let resolvedKey = rawDel.provider ? `${rawDel.provider}:${rawDel.rawKey}` : rawDel.rawKey;
    if (!rawDel.provider) {
      const candidates = plainIdToScopedEntries.get(rawDel.rawKey);
      if (candidates && candidates.size === 1) {
        resolvedKey = [...candidates][0];
      } else if (candidates && candidates.size > 1) {
        unrecognized.push({
          recordKind: 'ambiguous_history_tombstone',
          reason: 'multiple_providers_for_unscoped_id',
          rawJson: redactRaw('ambiguous_history_tombstone'),
        });
      }
    }
    const mapKey = `history:${resolvedKey}`;
    const prev = deletionsMap.get(mapKey);
    if (!prev || rawDel.versionHlc > prev.versionHlc) {
      deletionsMap.set(mapKey, {
        entityKind: 'history',
        entityKey: resolvedKey,
        deletedAtMs: rawDel.deletedAtMs,
        versionHlc: rawDel.versionHlc,
      });
    } else {
      inventory.duplicateCollapses += 1;
    }
  }

  inventory.unrecognized = unrecognized.length;

  const isDeleted = (kind: string, key: string, hlc: string) => {
    const del = deletionsMap.get(`${kind}:${key}`);
    return Boolean(del && del.versionHlc >= hlc);
  };

  let expectedCollections = 0;
  for (const c of collectionsMap.values()) {
    if (!isDeleted('collection', c.id, c.versionHlc || '')) expectedCollections += 1;
  }
  let expectedWatchlist = 0;
  for (const w of watchlistMap.values()) {
    if (!isDeleted('watchlist', w.link, w.versionHlc || '')) expectedWatchlist += 1;
  }
  let expectedMemberships = 0;
  for (const m of membershipsMap.values()) {
    const mKey = JSON.stringify([m.watchlistLink, m.collectionId]);
    if (
      !isDeleted('membership', mKey, m.versionHlc || '') &&
      !isDeleted('watchlist', m.watchlistLink, m.versionHlc || '') &&
      !isDeleted('collection', m.collectionId, m.versionHlc || '')
    ) {
      expectedMemberships += 1;
    }
  }
  let expectedHistoryTotal = 0;
  let expectedHistoryVisible = 0;
  let expectedHistoryProgressOnly = 0;
  for (const h of historyMap.values()) {
    if (isDeleted('history', h.entryKey, h.versionHlc || '')) continue;
    if (h.progressOnly && clearHlc && clearHlc >= (h.versionHlc || '')) continue;
    expectedHistoryTotal += 1;
    if (h.progressOnly) expectedHistoryProgressOnly += 1;
    else if (h.visible) expectedHistoryVisible += 1;
  }
  let expectedProgress = 0;
  for (const p of progressMap.values()) {
    if (clearHlc && clearHlc >= (p.versionHlc || '')) continue;
    if (isDeleted('progress', p.playableKey, p.versionHlc || '')) continue;
    expectedProgress += 1;
  }
  let expectedAssets = 0;
  for (const a of assetsMap.values()) {
    if (!isDeleted('asset', a.mediaKey, a.versionHlc || '')) expectedAssets += 1;
  }

  const expectedMinCounts: V1MigrationExpectedCounts = {
    historyTotal: expectedHistoryTotal,
    historyVisible: expectedHistoryVisible,
    historyProgressOnly: expectedHistoryProgressOnly,
    progress: expectedProgress,
    watchlist: expectedWatchlist,
    collections: expectedCollections,
    memberships: expectedMemberships,
    assets: expectedAssets,
    localFiles: localFilesMap.size,
  };

  const batches: V1MigrationBatch[] = [];
  let stageIdx = 0;
  const append = (stage: string, chunks: V1MigrationBatch[]) => {
    for (const c of chunks) {
      batches.push({...c, stageIndex: stageIdx, stage});
    }
    if (chunks.length > 0) stageIdx += 1;
  };

  append('clearMarkers', chunkIntoBatches(clearMarkers, batchSize, stageIdx, 'clearMarkers', (p, c) => { p.clearMarkers = c; }));
  append('deletions', chunkIntoBatches([...deletionsMap.values()], batchSize, stageIdx, 'deletions', (p, c) => { p.deletions = c; }));
  append('titles', chunkIntoBatches([...titlesMap.values()], batchSize, stageIdx, 'titles', (p, c) => { p.titles = c; }));
  append('titleAliases', chunkIntoBatches([...titleAliasesMap.values()], batchSize, stageIdx, 'titleAliases', (p, c) => { p.titleAliases = c; }));
  append('episodes', chunkIntoBatches([...episodesMap.values()], batchSize, stageIdx, 'episodes', (p, c) => { p.episodes = c; }));
  append('collections', chunkIntoBatches([...collectionsMap.values()], batchSize, stageIdx, 'collections', (p, c) => { p.collections = c; }));
  append('watchlist', chunkIntoBatches([...watchlistMap.values()], batchSize, stageIdx, 'watchlist', (p, c) => { p.watchlist = c; }));
  append('memberships', chunkIntoBatches([...membershipsMap.values()], batchSize, stageIdx, 'memberships', (p, c) => { p.memberships = c; }));
  append('history', chunkIntoBatches([...historyMap.values()], batchSize, stageIdx, 'history', (p, c) => { p.history = c; }));
  append('progress', chunkIntoBatches([...progressMap.values()], batchSize, stageIdx, 'progress', (p, c) => { p.progress = c; }));
  append('assets', chunkIntoBatches([...assetsMap.values()], batchSize, stageIdx, 'assets', (p, c) => { p.assets = c; }));
  append('localFiles', chunkIntoBatches([...localFilesMap.values()], batchSize, stageIdx, 'localFiles', (p, c) => { p.localFiles = c; }));
  append('localLocators', chunkIntoBatches([...localLocatorsMap.values()], batchSize, stageIdx, 'localLocators', (p, c) => { p.localLocators = c; }));
  append('unrecognized', chunkIntoBatches(unrecognized, batchSize, stageIdx, 'unrecognized', (p, c) => { p.unrecognized = c; }));

  const builtPlan: V1MigrationPlan = {
    migrationId,
    sourceKind: 'mobile-v1',
    inventory,
    expectedMinCounts,
    batches: batches.map(batch => {
      const p = batch.payload;
      return {...batch, payload: {
        ...p,
        history: p.history.map(wireRecord),
        progress: p.progress.map(wireRecord),
        watchlist: p.watchlist.map(wireRecord),
        collections: p.collections.map(wireRecord),
        memberships: p.memberships.map(wireRecord),
        assets: p.assets.map(wireRecord),
        deletions: p.deletions.map(d => ({...wireRecord(d), entityKey: scrubDeletionKey(d.entityKind, d.entityKey)})),
        localFiles: p.localFiles.map(file => ({...file, mediaKey: portable(file.mediaKey)})),
      }};
    }),
  };
  return builtPlan;
}

export function inventoryMobileV1Snapshot(snapshot: MobileV1Snapshot): V1MigrationInventory {
  return buildPlanInternal(snapshot).inventory;
}

export function buildMobileV1ImportPlan(
  snapshot: MobileV1Snapshot,
  batchSize = DEFAULT_MIGRATION_BATCH_SIZE,
): V1MigrationPlan {
  return buildPlanInternal(snapshot, batchSize);
}

export async function runV1Migration(
  repo: SyncLibraryRepository,
  plan: V1MigrationPlan,
  options?: {resume?: boolean; stopAfterBatches?: number},
): Promise<V1MigrationReport> {
  const resume = options?.resume !== false;
  let activePlan = plan;
  let startIndex = 0;
  const planFingerprint = fingerprintPlan(plan);

  if (resume) {
    const existing = await repo.getMigrationState(plan.migrationId);
    if (existing?.status === 'in_progress') {
      try {
        const parsed = JSON.parse(existing.checkpointJson) as {nextBatchIndex?: number};
        if (
          existing.schemaVersion === SCHEMA_VERSION &&
          existing.baselineJson &&
          typeof parsed.nextBatchIndex === 'number' &&
          parsed.nextBatchIndex > 0
        ) {
          // Resume strictly against the immutable baseline snapshot captured at batch 0 (Finding 11).
          activePlan = JSON.parse(existing.baselineJson) as V1MigrationPlan;
          startIndex = Math.min(parsed.nextBatchIndex, activePlan.batches.length);
        } else {
          startIndex = 0;
        }
      } catch {
        startIndex = 0;
      }
    }
  }

  const activeFingerprint = fingerprintPlan(activePlan);
  const baselineJson = startIndex === 0 ? JSON.stringify(activePlan) : null;
  const inventoryJson = JSON.stringify(activePlan.inventory);
  let committed = 0;
  const maxToRun = options?.stopAfterBatches ?? activePlan.batches.length;

  for (let i = startIndex; i < activePlan.batches.length && committed < maxToRun; i += 1) {
    const batch = activePlan.batches[i];
    const checkpointJson = JSON.stringify({
      stage: batch.stage,
      stageIndex: batch.stageIndex,
      batchIndex: batch.batchIndex,
      nextBatchIndex: i + 1,
      totalBatches: activePlan.batches.length,
    });
    await repo.commitMigrationBatch(
      activePlan.migrationId,
      activePlan.sourceKind,
      checkpointJson,
      i === 0 ? inventoryJson : null,
      batch.payload,
      {
        sourceFingerprint: activeFingerprint,
        schemaVersion: SCHEMA_VERSION,
        baselineJson: i === 0 ? baselineJson : null,
      },
    );
    committed += 1;
  }

  const counts = await repo.getLibraryCounts();
  const mismatches: string[] = [];
  const keys: Array<keyof V1MigrationExpectedCounts> = [
    'historyTotal',
    'historyVisible',
    'historyProgressOnly',
    'progress',
    'watchlist',
    'collections',
    'memberships',
    'assets',
    'localFiles',
  ];
  for (const key of keys) {
    if (counts[key] < activePlan.expectedMinCounts[key]) {
      mismatches.push(`${key}: expected>=${activePlan.expectedMinCounts[key]} actual=${counts[key]}`);
    }
  }

  const allDone = startIndex + committed >= activePlan.batches.length;
  if (allDone) {
    const deletedHistoryKeys = new Set(
      activePlan.batches.flatMap(b => b.payload.deletions.filter(d => d.entityKind === 'history').map(d => d.entityKey)),
    );
    const sampleProgress = activePlan.batches
      .flatMap(b => b.payload.progress)
      .slice(0, 20);
    if (sampleProgress.length > 0) {
      const clearMs = Math.max(0, ...activePlan.batches.flatMap(b => b.payload.clearMarkers.map(m => m.clearedAtMs)));
      const stored = await repo.readProgressForKeys(sampleProgress.map(p => p.playableKey));
      const storedMap = new Map(stored.map(s => [s.playableKey, s]));
      for (const expected of sampleProgress) {
        if (clearMs > 0 && expected.lastPlayedMs <= clearMs) continue;
        const actual = storedMap.get(expected.playableKey);
        if (!actual) {
          mismatches.push(`progress_missing:${expected.playableKey}`);
        } else if (actual.versionHlc === expected.versionHlc && actual.positionMs !== expected.positionMs) {
          mismatches.push(`progress_mismatch:${expected.playableKey}`);
        }
      }
    }
    if (deletedHistoryKeys.size > 0) {
      const histSample = activePlan.batches.flatMap(b => b.payload.history);
      const delHlcByKey = new Map(
        activePlan.batches.flatMap(b => b.payload.deletions.filter(d => d.entityKind === 'history').map(d => [d.entityKey, d.versionHlc] as const)),
      );
      const page = await repo.readHistoryPage({limit: 250, includeHidden: true, includeProgressOnly: true});
      for (const row of page.items) {
        const delHlc = delHlcByKey.get(row.entryKey);
        if (delHlc && delHlc >= row.versionHlc && histSample.some(h => h.entryKey === row.entryKey)) {
          mismatches.push(`resurrected_history:${row.entryKey}`);
        }
      }
    }
    // If source changed while paused on the original baseline, record drift info in validation (do not mix versions).
    if (activeFingerprint !== planFingerprint) {
      // Baseline completed consistently; caller may run a normal incremental/delta pass for newer live edits.
    }
  }

  const validation: V1MigrationValidation = {
    passed: allDone && mismatches.length === 0,
    mismatches,
    counts,
    expectedMinCounts: activePlan.expectedMinCounts,
  };

  if (allDone) {
    await repo.finalizeMigration(
      activePlan.migrationId,
      JSON.stringify(validation),
      validation.passed ? 'completed' : 'failed',
    );
  }

  return {
    migrationId: activePlan.migrationId,
    status: validation.passed ? 'completed' : 'failed',
    resumedFromBatch: startIndex,
    committedBatches: committed,
    totalBatches: activePlan.batches.length,
    inventory: activePlan.inventory,
    validation,
  };
}
