import {isSubtitleDownloadItem} from '../downloadId';
import {sortDownloadedEpisodes} from '../downloadLibrary';
import {getEpisodeLabel, type LocalTitle} from '../localContent/model';
import {matchesHistoryTitle} from '../player/historyTitles';
import {needsContainerCompatibility} from '../player/iosPlaybackRoute';
import {
  getNextEpisode,
  getUpNextItem,
  getWatchedFraction,
  isWatched,
  WATCHED_FRACTION,
} from '../player/upNext';
import type {EpisodeLink} from '../providers/types';
import {isTorrentUrl} from '../torrentStream';
import {getEpisodeIdentity} from '../utils/episodeIdentity';
import type {ContinueWatchingItem} from '../zustand/continueWatchingStore';
import type {DownloadItem} from '../zustand/downloadsStore';

export type CarCatalogSource = 'download' | 'local' | 'continueWatching';

export interface CarCatalogItem {
  id: string;
  groupId?: string;
  groupTitle?: string;
  title: string;
  subtitle?: string;
  uri: string;
  mimeType?: string;
  headers?: Record<string, string>;
  poster?: string;
  type: 'movie' | 'series';
  source: CarCatalogSource;
  positionMs: number;
  durationMs: number;
  updatedAt: number;
  providerValue?: string;
  infoUrl?: string;
  episodeIdentity?: string;
  localTitleId?: string;
}

export interface CarCatalogSnapshot {
  version: 1;
  generatedAt: number;
  watchedFraction?: number;
  items: CarCatalogItem[];
}

export interface CarProgressUpdate {
  itemId: string;
  source: CarCatalogSource;
  uri: string;
  providerValue?: string;
  infoUrl?: string;
  episodeIdentity?: string;
  localTitleId?: string;
  positionMs: number;
  durationMs: number;
  updatedAt: number;
}

export interface CarCatalogInputs {
  downloads: Record<string, DownloadItem>;
  localTitles: LocalTitle[];
  continueWatching: ContinueWatchingItem[];
  readProgress: (
    key: string,
  ) => {position: number; duration: number} | null | undefined;
  isAdultProvider?: (providerValue?: string | null) => boolean;
  hideAdult?: boolean;
  excludeCompatibilityFormats?: boolean;
  watchedFraction?: number;
  now?: number;
}

export interface CarProgressReconcileDeps {
  continueWatching: ContinueWatchingItem[];
  localTitles: LocalTitle[];
  downloads?: Record<string, DownloadItem>;
  updateContinueWatchingProgress: (
    id: string,
    position: number,
    duration: number,
    episode?: ContinueWatchingItem['episode'],
  ) => void;
  upsertContinueWatchingItem?: (item: ContinueWatchingItem) => void;
  finishContinueWatchingEpisode?: (
    id: string,
    episode: EpisodeLink,
    next?: EpisodeLink,
    nextProgress?: {position: number; duration: number},
  ) => boolean;
  readProgress?: (
    key: string,
  ) => {position: number; duration: number} | null | undefined;
  saveLocalPlayback: (
    id: string,
    uri: string,
    position: number,
    duration: number,
  ) => void;
  setStoredProgress: (key: string, position: number, duration: number) => void;
  onApplied?: (update: CarProgressUpdate) => void;
}

const MAX_CATALOG_ITEMS = 500;
const MAX_HEADERS = 32;
const DIRECT_MEDIA_EXT_RE =
  /\.(mp4|m4v|mkv|webm|mov|avi|ts|m2ts|m3u8|mpd|mp3|m4a|aac|flac|ogg|opus)(?:[?#]|$)/i;

const slugify = (value: string): string =>
  value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function normalizePlayableUri(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value || /[\r\n]/.test(value)) {
    return null;
  }
  if (value.startsWith('/')) {
    return `file://${value}`;
  }
  const match = value.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):/);
  if (!match) {
    return null;
  }
  const scheme = match[1].toLowerCase();
  if (
    scheme === 'file' ||
    scheme === 'content' ||
    scheme === 'http' ||
    scheme === 'https'
  ) {
    return value;
  }
  return null;
}

export function isDirectMediaUri(uri: string): boolean {
  if (/^(file|content):\/\//i.test(uri)) {
    return true;
  }
  return /^https?:\/\//i.test(uri) && DIRECT_MEDIA_EXT_RE.test(uri);
}

export function sanitizeHeaders(
  headers?: Record<string, string>,
): Record<string, string> | undefined {
  if (!headers) {
    return undefined;
  }
  const out: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawValue] of Object.entries(headers)) {
    if (count >= MAX_HEADERS) {
      break;
    }
    const key = rawKey?.trim();
    const value = typeof rawValue === 'string' ? rawValue.trim() : '';
    if (!key || !value || /[\r\n]/.test(key) || /[\r\n]/.test(value)) {
      continue;
    }
    out[key] = value;
    count++;
  }
  return count > 0 ? out : undefined;
}

function sanitizePoster(raw?: string | null): string | undefined {
  const uri = normalizePlayableUri(raw);
  return uri ?? undefined;
}

function toMs(seconds?: number | null): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return 0;
  }
  return Math.round(seconds * 1000);
}

function inferMimeType(uri: string, videoType?: string | null): string | undefined {
  const hint = videoType?.trim().toLowerCase();
  if (hint === 'm3u8' || /\.m3u8(?:[?#]|$)/i.test(uri)) {
    return 'application/x-mpegURL';
  }
  if (hint === 'mpd' || /\.mpd(?:[?#]|$)/i.test(uri)) {
    return 'application/dash+xml';
  }
  return undefined;
}

function continueWatchingEpisodeKey(
  providerValue: string | undefined,
  infoUrl: string | undefined,
  episodeIdentity: string,
): string {
  return [providerValue || '', infoUrl || '', episodeIdentity]
    .map(part => encodeURIComponent(part))
    .join('|');
}

function buildContinueWatchingLookup(
  items: ContinueWatchingItem[],
  hideAdult: boolean,
  isAdultProvider: (providerValue?: string | null) => boolean,
): {
  byExactKey: Map<string, ContinueWatchingItem>;
  byUniqueIdentity: Map<string, ContinueWatchingItem | null>;
} {
  const byExactKey = new Map<string, ContinueWatchingItem>();
  const byUniqueIdentity = new Map<string, ContinueWatchingItem | null>();
  for (const item of items) {
    if (hideAdult && isAdultProvider(item.providerValue)) {
      continue;
    }
    const identity = getEpisodeIdentity(item.episode);
    if (!identity) {
      continue;
    }
    byExactKey.set(
      continueWatchingEpisodeKey(item.providerValue, item.infoUrl, identity),
      item,
    );
    if (!byUniqueIdentity.has(identity)) {
      byUniqueIdentity.set(identity, item);
    } else {
      byUniqueIdentity.set(identity, null);
    }
  }
  return {byExactKey, byUniqueIdentity};
}

export function getDownloadCarGroup(item: DownloadItem): {
  type: 'movie' | 'series';
  groupId?: string;
  groupTitle?: string;
} {
  const type: 'movie' | 'series' = item.type === 'series' ? 'series' : 'movie';
  if (type !== 'series') {
    return {type};
  }
  const groupTitle = item.showName || item.title;
  const groupSlug = slugify(groupTitle);
  const groupIdentity = item.infoUrl || groupSlug || groupTitle;
  const groupId = groupIdentity
    ? [item.provider || '', groupIdentity]
        .map(part => encodeURIComponent(part))
        .join('|')
    : undefined;
  return {
    type,
    groupId,
    groupTitle,
  };
}

export function getLocalCarGroup(title: LocalTitle): {
  type: 'movie' | 'series';
  groupId?: string;
  groupTitle?: string;
} {
  const showTitle = title.metadata?.title || title.name;
  const groupSlug = slugify(`${title.id}-${showTitle}`);
  const type: 'movie' | 'series' =
    title.metadata?.type === 'movie' ||
    (!title.metadata &&
      title.episodes.length === 1 &&
      title.episodes[0].episode === undefined)
      ? 'movie'
      : 'series';
  return {
    type,
    groupId: type === 'series' && groupSlug ? groupSlug : undefined,
    groupTitle: type === 'series' ? showTitle : undefined,
  };
}

export function buildCarCatalog(inputs: CarCatalogInputs): CarCatalogSnapshot {
  const hideAdult = inputs.hideAdult ?? true;
  const excludeCompatibility = inputs.excludeCompatibilityFormats ?? false;
  const isAdult = inputs.isAdultProvider ?? (() => false);
  const rawWatched =
    typeof inputs.watchedFraction === 'number' &&
    Number.isFinite(inputs.watchedFraction) &&
    inputs.watchedFraction > 0
      ? inputs.watchedFraction
      : getWatchedFraction();
  const watchedFraction = Math.max(
    0.5,
    Math.min(0.95, Number.isFinite(rawWatched) ? rawWatched : WATCHED_FRACTION),
  );
  const isItemWatched = (position = 0, duration = 0): boolean =>
    Number.isFinite(position) &&
    Number.isFinite(duration) &&
    duration > 0 &&
    position / duration > watchedFraction;
  const items: CarCatalogItem[] = [];
  const seenIds = new Set<string>();
  const matchedCwKeys = new Set<string>();
  const cwLookup = buildContinueWatchingLookup(
    inputs.continueWatching,
    hideAdult,
    isAdult,
  );

  const pushItem = (item: CarCatalogItem) => {
    if (items.length >= MAX_CATALOG_ITEMS || seenIds.has(item.id)) {
      return;
    }
    seenIds.add(item.id);
    items.push(item);
  };

  // 1. Completed, non-subtitle, non-torrent downloads (100% offline playable)
  const completedDownloads = sortDownloadedEpisodes(
    Object.values(inputs.downloads).filter(
      item =>
        item.status === 'completed' &&
        !item.isSubtitle &&
        !isSubtitleDownloadItem(item) &&
        item.sourceType !== 'torrent' &&
        !(hideAdult && isAdult(item.provider)),
    ),
  );

  for (const item of completedDownloads) {
    const uri = normalizePlayableUri(item.finalDocumentUri || item.filePath);
    if (
      !uri ||
      (excludeCompatibility &&
        needsContainerCompatibility({uri, type: item.videoType}))
    ) {
      continue;
    }
    const episodeIdentity = item.sourceLink || item.id || item.filePath;
    const cwMatch =
      item.provider && item.infoUrl
        ? cwLookup.byExactKey.get(
            continueWatchingEpisodeKey(
              item.provider,
              item.infoUrl,
              episodeIdentity,
            ),
          )
        : !item.provider && !item.infoUrl
          ? cwLookup.byUniqueIdentity.get(episodeIdentity) ?? undefined
          : undefined;
    if (cwMatch) {
      const matchedIdentity = getEpisodeIdentity(cwMatch.episode);
      if (matchedIdentity) {
        matchedCwKeys.add(
          continueWatchingEpisodeKey(
            cwMatch.providerValue,
            cwMatch.infoUrl,
            matchedIdentity,
          ),
        );
      }
    }
    const stored =
      inputs.readProgress(episodeIdentity) ||
      inputs.readProgress(item.filePath) ||
      undefined;
    const rawPos = cwMatch?.position ?? stored?.position ?? 0;
    const rawDur = cwMatch?.duration ?? stored?.duration ?? 0;
    const durationMs = toMs(rawDur);
    const positionMs =
      durationMs > 0 && !isItemWatched(rawPos, rawDur)
        ? Math.min(toMs(rawPos), durationMs)
        : 0;
    const {type, groupId, groupTitle} = getDownloadCarGroup(item);
    const title = item.episodeName || item.title;
    const subtitle =
      item.seasonTitle && item.showName
        ? item.seasonTitle
        : item.showName && item.showName !== title
          ? item.showName
          : undefined;

    pushItem({
      id: `dl:${item.id}`,
      groupId,
      groupTitle,
      title,
      subtitle,
      uri,
      mimeType: inferMimeType(uri, item.videoType),
      headers: /^https?:/i.test(uri) ? sanitizeHeaders(item.headers) : undefined,
      poster: sanitizePoster(item.poster || cwMatch?.poster),
      type,
      source: 'download',
      positionMs: durationMs > 0 ? Math.min(positionMs, durationMs) : 0,
      durationMs,
      updatedAt: cwMatch?.updatedAt || item.completedAt || item.updatedAt || 0,
      providerValue: item.provider,
      infoUrl: item.infoUrl,
      episodeIdentity,
    });
  }

  // 2. Local Library titles (persisted SAF content:// URIs)
  for (const title of inputs.localTitles) {
    const {type, groupId, groupTitle} = getLocalCarGroup(title);
    for (const episode of title.episodes) {
      const uri = normalizePlayableUri(episode.uri);
      if (!uri || (excludeCompatibility && needsContainerCompatibility({uri}))) {
        continue;
      }
      const saved =
        title.playback?.episodeUri === episode.uri ? title.playback : undefined;
      const stored = saved ? undefined : inputs.readProgress(episode.uri);
      const rawPos = saved?.position ?? stored?.position ?? 0;
      const rawDur = saved?.duration ?? stored?.duration ?? 0;
      const durationMs = toMs(rawDur);
      const positionMs =
        durationMs > 0 && !isItemWatched(rawPos, rawDur)
          ? Math.min(toMs(rawPos), durationMs)
          : 0;
      const subtitle =
        type === 'series' && episode.folder && episode.folder !== 'Default'
          ? episode.folder
          : undefined;

      pushItem({
        id: `local:${title.id}:${episode.uri}`,
        groupId,
        groupTitle,
        title: getEpisodeLabel(episode, title),
        subtitle,
        uri,
        mimeType: inferMimeType(uri),
        poster: sanitizePoster(title.metadata?.poster),
        type,
        source: 'local',
        positionMs: durationMs > 0 ? Math.min(positionMs, durationMs) : 0,
        durationMs,
        updatedAt: saved?.updatedAt || 0,
        providerValue: 'local',
        episodeIdentity: episode.uri,
        localTitleId: title.id,
      });
    }
  }

  // 3. Continue Watching entries that are already directly playable without JS provider resolution
  const sortedCw = [...inputs.continueWatching].sort(
    (a, b) => b.updatedAt - a.updatedAt,
  );
  for (const cw of sortedCw) {
    if (cw.providerValue === 'local') {
      continue;
    }
    if (hideAdult && isAdult(cw.providerValue)) {
      continue;
    }
    const episodeIdentity = getEpisodeIdentity(cw.episode);
    if (
      !episodeIdentity ||
      matchedCwKeys.has(
        continueWatchingEpisodeKey(
          cw.providerValue,
          cw.infoUrl,
          episodeIdentity,
        ),
      )
    ) {
      continue;
    }
    const uri = normalizePlayableUri(cw.episode.link);
    if (
      !uri ||
      !isDirectMediaUri(uri) ||
      (excludeCompatibility && needsContainerCompatibility({uri}))
    ) {
      continue;
    }
    if (cw.type === 'movie' && isItemWatched(cw.position, cw.duration)) {
      continue;
    }
    const durationMs = toMs(cw.duration);
    const positionMs =
      durationMs > 0 && !isItemWatched(cw.position, cw.duration)
        ? Math.min(toMs(cw.position), durationMs)
        : 0;
    const isSeries = cw.type === 'series';

    pushItem({
      id: `cw:${cw.id}:${episodeIdentity}`,
      groupId: isSeries ? slugify(cw.title) || undefined : undefined,
      groupTitle: isSeries ? cw.title : undefined,
      title: cw.episodeTitle || cw.episode.title || cw.title,
      subtitle: isSeries ? cw.seasonTitle || cw.title : undefined,
      uri,
      mimeType: inferMimeType(uri),
      poster: sanitizePoster(cw.poster),
      type: isSeries ? 'series' : 'movie',
      source: 'continueWatching',
      positionMs,
      durationMs,
      updatedAt: cw.updatedAt || 0,
      providerValue: cw.providerValue,
      infoUrl: cw.infoUrl,
      episodeIdentity,
    });
  }

  return {
    version: 1,
    generatedAt: inputs.now ?? Date.now(),
    watchedFraction,
    items,
  };
}

export function buildCarHandoffPayload(input: {
  itemId: string;
  groupId?: string;
  groupTitle?: string;
  title: string;
  subtitle?: string;
  uri?: string | null;
  mimeType?: string | null;
  headers?: Record<string, string>;
  poster?: string | null;
  type?: string;
  source: CarCatalogSource;
  positionSeconds: number;
  durationSeconds: number;
  providerValue?: string;
  infoUrl?: string;
  episodeIdentity?: string;
  localTitleId?: string;
  isLive?: boolean;
  isAdult?: boolean;
  hasDrm?: boolean;
  now?: number;
}): CarCatalogItem | null {
  if (input.isLive || input.isAdult || input.hasDrm) {
    return null;
  }
  const uri = normalizePlayableUri(input.uri);
  if (!uri || isTorrentUrl(uri) || !input.itemId.trim() || !input.title.trim()) {
    return null;
  }
  const durationMs = toMs(input.durationSeconds);
  const positionMs =
    durationMs > 0
      ? Math.min(toMs(input.positionSeconds), durationMs)
      : toMs(input.positionSeconds);
  const type: 'movie' | 'series' = input.type === 'series' ? 'series' : 'movie';
  return {
    id: input.itemId,
    groupId: type === 'series' ? input.groupId?.trim() || undefined : undefined,
    groupTitle:
      type === 'series' ? input.groupTitle?.trim() || undefined : undefined,
    title: input.title.trim(),
    subtitle: input.subtitle?.trim() || undefined,
    uri,
    mimeType: inferMimeType(uri, input.mimeType),
    headers: /^https?:/i.test(uri) ? sanitizeHeaders(input.headers) : undefined,
    poster: sanitizePoster(input.poster),
    type,
    source: input.source,
    positionMs,
    durationMs,
    updatedAt: input.now ?? Date.now(),
    providerValue: input.providerValue,
    infoUrl: input.infoUrl,
    episodeIdentity: input.episodeIdentity,
    localTitleId: input.localTitleId,
  };
}

export function parseCarProgressUpdates(raw: string): CarProgressUpdate[] {
  if (!raw || raw === '[]') {
    return [];
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const updates: CarProgressUpdate[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const item = entry as Partial<CarProgressUpdate>;
      if (
        typeof item.itemId !== 'string' ||
        !item.itemId ||
        typeof item.uri !== 'string' ||
        typeof item.positionMs !== 'number' ||
        typeof item.durationMs !== 'number' ||
        typeof item.updatedAt !== 'number' ||
        !Number.isFinite(item.positionMs) ||
        !Number.isFinite(item.durationMs) ||
        !Number.isFinite(item.updatedAt) ||
        item.durationMs <= 0
      ) {
        continue;
      }
      if (
        item.source !== 'download' &&
        item.source !== 'local' &&
        item.source !== 'continueWatching'
      ) {
        continue;
      }
      updates.push(item as CarProgressUpdate);
    }
    return updates;
  } catch {
    return [];
  }
}

function findMatchingDownload(
  update: CarProgressUpdate,
  identity: string,
  downloads?: Record<string, DownloadItem>,
): DownloadItem | undefined {
  if (!downloads) {
    return undefined;
  }
  if (update.itemId.startsWith('dl:')) {
    const byId = downloads[update.itemId.slice(3)];
    if (byId) {
      return byId;
    }
  }
  return Object.values(downloads).find(item => {
    const dlIdentity = item.sourceLink || item.id || item.filePath;
    return (
      dlIdentity === identity &&
      (!update.providerValue || item.provider === update.providerValue) &&
      (!update.infoUrl || item.infoUrl === update.infoUrl)
    );
  });
}

function buildEpisodeLinkFromDownload(
  dl: DownloadItem,
  fallbackTitle: string,
  fallbackUri?: string,
  identity?: string,
): EpisodeLink {
  const effectiveIdentity = identity ?? (dl.sourceLink || dl.id || dl.filePath);
  return {
    title: dl.episodeName || dl.title || fallbackTitle,
    link: dl.finalDocumentUri || dl.filePath || fallbackUri || '',
    ...(dl.sourceLink ? {sourceLink: dl.sourceLink} : {}),
    ...(!dl.sourceLink && dl.id === effectiveIdentity ? {id: dl.id} : {}),
  };
}

function findNextDownloadedEpisode(
  downloads: Record<string, DownloadItem> | undefined,
  showItem: ContinueWatchingItem,
  finishedEpisode: EpisodeLink,
): {episode: EpisodeLink; download: DownloadItem} | undefined {
  if (!downloads || !showItem.providerValue || !showItem.infoUrl) {
    return undefined;
  }
  const siblings = sortDownloadedEpisodes(
    Object.values(downloads).filter(
      item =>
        item.status === 'completed' &&
        !item.isSubtitle &&
        !isSubtitleDownloadItem(item) &&
        item.sourceType !== 'torrent' &&
        item.type === 'series' &&
        item.provider === showItem.providerValue &&
        item.infoUrl === showItem.infoUrl,
    ),
  );
  if (siblings.length < 2) {
    return undefined;
  }
  const pairs = siblings.map(download => ({
    download,
    episode: buildEpisodeLinkFromDownload(download, showItem.title),
  }));
  const nextEpisode = getNextEpisode(
    pairs.map(pair => pair.episode),
    finishedEpisode,
  );
  if (!nextEpisode) {
    return undefined;
  }
  return pairs.find(pair => pair.episode === nextEpisode);
}

function advanceFinishedContinueWatching(
  index: number,
  cwEntries: ContinueWatchingItem[],
  cwLatestUpdatedAt: Map<string, number>,
  deps: CarProgressReconcileDeps,
  updatedAt: number,
): void {
  const entry = cwEntries[index];
  if (
    !deps.finishContinueWatchingEpisode ||
    entry.type === 'movie' ||
    !isWatched(entry.position, entry.duration)
  ) {
    return;
  }
  const nextMatch = findNextDownloadedEpisode(
    deps.downloads,
    entry,
    entry.episode,
  );
  if (!nextMatch) {
    return;
  }
  const nextId = getEpisodeIdentity(nextMatch.episode);
  const saved =
    deps.readProgress?.(nextId) ||
    (nextMatch.download.filePath
      ? deps.readProgress?.(nextMatch.download.filePath)
      : undefined) ||
    undefined;
  const nextProgress = saved
    ? {position: saved.position, duration: saved.duration}
    : {position: 0, duration: 0};
  if (
    deps.finishContinueWatchingEpisode(
      entry.id,
      entry.episode,
      nextMatch.episode,
      nextProgress,
    )
  ) {
    const nextItem = getUpNextItem(
      entry,
      entry.episode,
      nextMatch.episode,
      nextProgress,
      updatedAt,
    );
    cwEntries[index] = nextItem;
    cwLatestUpdatedAt.set(
      entry.id,
      Math.max(cwLatestUpdatedAt.get(entry.id) ?? 0, nextItem.updatedAt),
    );
  }
}

export function reconcileCarProgress(
  updates: CarProgressUpdate[],
  deps: CarProgressReconcileDeps,
): number {
  let applied = 0;
  const localLatestUpdatedAt = new Map<string, number>();
  const externalLatestUpdatedAt = new Map<string, number>();
  const cwEntries = [...deps.continueWatching];
  const cwLatestUpdatedAt = new Map<string, number>();

  for (const update of updates) {
    const position = Math.max(0, Math.min(update.positionMs, update.durationMs)) / 1000;
    const duration = update.durationMs / 1000;

    if (update.source === 'local') {
      const normalizedUpdateUri = normalizePlayableUri(update.uri);
      if (!normalizedUpdateUri) {
        continue;
      }
      if (!update.localTitleId) {
        // Files opened from another app have progress keyed by URI.
        const latestUpdatedAt = externalLatestUpdatedAt.get(normalizedUpdateUri);
        if (latestUpdatedAt !== undefined && update.updatedAt <= latestUpdatedAt) {
          continue;
        }
        deps.setStoredProgress(normalizedUpdateUri, position, duration);
        externalLatestUpdatedAt.set(normalizedUpdateUri, update.updatedAt);
        deps.onApplied?.(update);
        applied++;
        continue;
      }
      const title = deps.localTitles.find(t => t.id === update.localTitleId);
      const matchedEpisode = title?.episodes.find(
        ep => normalizePlayableUri(ep.uri) === normalizedUpdateUri,
      );
      if (!title || !matchedEpisode) {
        continue;
      }
      // Compare against the title's latest playback timestamp regardless of URI
      // so an older update for episode A never regresses a newer resume on episode B.
      const existingUpdatedAt =
        localLatestUpdatedAt.get(title.id) ?? (title.playback?.updatedAt || 0);
      if (update.updatedAt <= existingUpdatedAt) {
        continue;
      }
      deps.saveLocalPlayback(title.id, matchedEpisode.uri, position, duration);
      deps.setStoredProgress(matchedEpisode.uri, position, duration);
      localLatestUpdatedAt.set(title.id, update.updatedAt);
      deps.onApplied?.(update);
      applied++;
      continue;
    }

    const identity = update.episodeIdentity;
    if (!identity) {
      continue;
    }
    const exactIndex = cwEntries.findIndex(
      item =>
        getEpisodeIdentity(item.episode) === identity &&
        (!update.infoUrl || item.infoUrl === update.infoUrl) &&
        (!update.providerValue || item.providerValue === update.providerValue),
    );
    if (exactIndex >= 0) {
      const existing = cwEntries[exactIndex];
      const existingUpdatedAt =
        cwLatestUpdatedAt.get(existing.id) ?? (existing.updatedAt || 0);
      if (update.updatedAt <= existingUpdatedAt) {
        continue;
      }
      deps.updateContinueWatchingProgress(
        existing.id,
        position,
        duration,
        existing.episode,
      );
      deps.setStoredProgress(identity, position, duration);
      cwLatestUpdatedAt.set(existing.id, update.updatedAt);
      cwEntries[exactIndex] = {
        ...existing,
        position,
        duration,
        updatedAt: update.updatedAt,
      };
      advanceFinishedContinueWatching(
        exactIndex,
        cwEntries,
        cwLatestUpdatedAt,
        deps,
        update.updatedAt,
      );
      deps.onApplied?.(update);
      applied++;
      continue;
    }

    const showIndex =
      update.providerValue && update.infoUrl
        ? cwEntries.findIndex(item =>
            matchesHistoryTitle(
              item,
              update.providerValue!,
              update.infoUrl!,
              identity,
            ),
          )
        : -1;
    if (showIndex >= 0) {
      const showMatch = cwEntries[showIndex];
      const existingUpdatedAt =
        cwLatestUpdatedAt.get(showMatch.id) ?? (showMatch.updatedAt || 0);
      if (update.updatedAt <= existingUpdatedAt) {
        continue;
      }
      if (deps.upsertContinueWatchingItem) {
        const dl = findMatchingDownload(update, identity, deps.downloads);
        const nextEpisode: EpisodeLink = dl
          ? buildEpisodeLinkFromDownload(dl, showMatch.title, update.uri, identity)
          : {
              title: showMatch.title,
              link: update.uri,
              ...(identity !== update.uri ? {sourceLink: identity} : {}),
            };
        const updatedItem: ContinueWatchingItem = {
          ...showMatch,
          episode: nextEpisode,
          episodeTitle: nextEpisode.title || showMatch.episodeTitle,
          seasonTitle: dl?.seasonTitle || showMatch.seasonTitle,
          position,
          duration,
          updatedAt: update.updatedAt,
        };
        deps.upsertContinueWatchingItem(updatedItem);
        deps.setStoredProgress(identity, position, duration);
        cwLatestUpdatedAt.set(showMatch.id, update.updatedAt);
        cwEntries[showIndex] = updatedItem;
        advanceFinishedContinueWatching(
          showIndex,
          cwEntries,
          cwLatestUpdatedAt,
          deps,
          update.updatedAt,
        );
        deps.onApplied?.(update);
        applied++;
      } else if (update.source === 'download') {
        deps.setStoredProgress(identity, position, duration);
        deps.onApplied?.(update);
        applied++;
      }
      continue;
    }

    if (update.source === 'download') {
      deps.setStoredProgress(identity, position, duration);
      deps.onApplied?.(update);
      applied++;
    }
  }
  return applied;
}
