import {isSubtitleDownloadItem} from '../downloadId';
import {sortDownloadedEpisodes} from '../downloadLibrary';
import {getEpisodeLabel, type LocalTitle} from '../localContent/model';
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
  now?: number;
}

export interface CarProgressReconcileDeps {
  continueWatching: ContinueWatchingItem[];
  localTitles: LocalTitle[];
  updateContinueWatchingProgress: (
    id: string,
    position: number,
    duration: number,
    episode?: ContinueWatchingItem['episode'],
  ) => void;
  saveLocalPlayback: (
    id: string,
    uri: string,
    position: number,
    duration: number,
  ) => void;
  setStoredProgress: (key: string, position: number, duration: number) => void;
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

function buildContinueWatchingLookup(
  items: ContinueWatchingItem[],
  hideAdult: boolean,
  isAdultProvider: (providerValue?: string | null) => boolean,
): Map<string, ContinueWatchingItem> {
  const byEpisodeKey = new Map<string, ContinueWatchingItem>();
  for (const item of items) {
    if (hideAdult && isAdultProvider(item.providerValue)) {
      continue;
    }
    const identity = getEpisodeIdentity(item.episode);
    if (identity) {
      byEpisodeKey.set(`${item.providerValue}|${item.infoUrl}|${identity}`, item);
      if (!byEpisodeKey.has(identity)) {
        byEpisodeKey.set(identity, item);
      }
    }
  }
  return byEpisodeKey;
}

export function buildCarCatalog(inputs: CarCatalogInputs): CarCatalogSnapshot {
  const hideAdult = inputs.hideAdult ?? true;
  const isAdult = inputs.isAdultProvider ?? (() => false);
  const items: CarCatalogItem[] = [];
  const seenIds = new Set<string>();
  const matchedEpisodeIdentities = new Set<string>();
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
    if (!uri) {
      continue;
    }
    const episodeIdentity = item.sourceLink || item.id || item.filePath;
    const cwMatch =
      (item.provider && item.infoUrl
        ? cwLookup.get(`${item.provider}|${item.infoUrl}|${episodeIdentity}`)
        : undefined) || cwLookup.get(episodeIdentity);
    if (cwMatch) {
      matchedEpisodeIdentities.add(getEpisodeIdentity(cwMatch.episode));
    }
    const stored =
      inputs.readProgress(episodeIdentity) ||
      inputs.readProgress(item.filePath) ||
      undefined;
    const positionMs = toMs(cwMatch?.position ?? stored?.position);
    const durationMs = toMs(cwMatch?.duration ?? stored?.duration);
    const groupTitle = item.showName || item.title;
    const groupSlug = slugify(groupTitle);
    const title = item.episodeName || item.title;
    const subtitle =
      item.seasonTitle && item.showName
        ? item.seasonTitle
        : item.showName && item.showName !== title
          ? item.showName
          : undefined;

    pushItem({
      id: `dl:${item.id}`,
      groupId: item.type === 'series' && groupSlug ? groupSlug : undefined,
      groupTitle: item.type === 'series' ? groupTitle : undefined,
      title,
      subtitle,
      uri,
      mimeType: inferMimeType(uri, item.videoType),
      headers: /^https?:/i.test(uri) ? sanitizeHeaders(item.headers) : undefined,
      poster: sanitizePoster(item.poster || cwMatch?.poster),
      type: item.type === 'series' ? 'series' : 'movie',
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
    const showTitle = title.metadata?.title || title.name;
    const groupSlug = slugify(`${title.id}-${showTitle}`);
    const type: 'movie' | 'series' =
      title.metadata?.type === 'movie' ||
      (!title.metadata &&
        title.episodes.length === 1 &&
        title.episodes[0].episode === undefined)
        ? 'movie'
        : 'series';
    for (const episode of title.episodes) {
      const uri = normalizePlayableUri(episode.uri);
      if (!uri) {
        continue;
      }
      const saved =
        title.playback?.episodeUri === episode.uri ? title.playback : undefined;
      const stored = saved ? undefined : inputs.readProgress(episode.uri);
      const positionMs = toMs(saved?.position ?? stored?.position);
      const durationMs = toMs(saved?.duration ?? stored?.duration);
      const subtitle =
        type === 'series' && episode.folder && episode.folder !== 'Default'
          ? episode.folder
          : undefined;

      pushItem({
        id: `local:${title.id}:${episode.uri}`,
        groupId: type === 'series' && groupSlug ? groupSlug : undefined,
        groupTitle: type === 'series' ? showTitle : undefined,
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
    if (!episodeIdentity || matchedEpisodeIdentities.has(episodeIdentity)) {
      continue;
    }
    const uri = normalizePlayableUri(cw.episode.link);
    if (!uri || !isDirectMediaUri(uri)) {
      continue;
    }
    const durationMs = toMs(cw.duration);
    const positionMs = durationMs > 0 ? Math.min(toMs(cw.position), durationMs) : 0;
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
    items,
  };
}

export function buildCarHandoffPayload(input: {
  itemId: string;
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
  now?: number;
}): CarCatalogItem | null {
  if (input.isLive || input.isAdult) {
    return null;
  }
  const uri = normalizePlayableUri(input.uri);
  if (!uri || !input.itemId.trim() || !input.title.trim()) {
    return null;
  }
  const durationMs = toMs(input.durationSeconds);
  const positionMs =
    durationMs > 0
      ? Math.min(toMs(input.positionSeconds), durationMs)
      : toMs(input.positionSeconds);
  return {
    id: input.itemId,
    title: input.title.trim(),
    subtitle: input.subtitle?.trim() || undefined,
    uri,
    mimeType: inferMimeType(uri, input.mimeType),
    headers: /^https?:/i.test(uri) ? sanitizeHeaders(input.headers) : undefined,
    poster: sanitizePoster(input.poster),
    type: input.type === 'series' ? 'series' : 'movie',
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

export function reconcileCarProgress(
  updates: CarProgressUpdate[],
  deps: CarProgressReconcileDeps,
): number {
  let applied = 0;
  for (const update of updates) {
    const position = Math.max(0, Math.min(update.positionMs, update.durationMs)) / 1000;
    const duration = update.durationMs / 1000;

    if (update.source === 'local' && update.localTitleId) {
      const title = deps.localTitles.find(t => t.id === update.localTitleId);
      if (!title || !title.episodes.some(ep => ep.uri === update.uri)) {
        continue;
      }
      const existingUpdatedAt =
        title.playback?.episodeUri === update.uri
          ? title.playback.updatedAt || 0
          : 0;
      if (update.updatedAt <= existingUpdatedAt) {
        continue;
      }
      deps.saveLocalPlayback(title.id, update.uri, position, duration);
      deps.setStoredProgress(update.uri, position, duration);
      applied++;
      continue;
    }

    const identity = update.episodeIdentity;
    if (!identity) {
      continue;
    }
    const existing = deps.continueWatching.find(
      item =>
        getEpisodeIdentity(item.episode) === identity &&
        (!update.infoUrl || item.infoUrl === update.infoUrl) &&
        (!update.providerValue || item.providerValue === update.providerValue),
    );
    if (existing) {
      if (update.updatedAt <= (existing.updatedAt || 0)) {
        continue;
      }
      deps.updateContinueWatchingProgress(
        existing.id,
        position,
        duration,
        existing.episode,
      );
      deps.setStoredProgress(identity, position, duration);
      applied++;
    } else if (update.source === 'download') {
      deps.setStoredProgress(identity, position, duration);
      applied++;
    }
  }
  return applied;
}
