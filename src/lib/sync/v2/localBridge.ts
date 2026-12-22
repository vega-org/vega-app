import {hlcTick} from './hlc';
import {downloadKey, portable, wireRecord} from './wirePrivacy';
import {type SyncedDownload} from '../manifest';
import {getSafEntryName} from '../../downloadLocation';
import {
  createDownloadDirectoryName,
  createDownloadSeasonDirectoryName,
  isSubtitleDownloadItem,
} from '../../downloadId';
import type {FeedCatalog} from '../../feed/feedTypes';
import {sameHistoryItem} from '../../player/historyTitles';
import type {ProviderExtension, ProviderSource} from '../../storage/extensionStorage';
import type {LibraryCollection, WatchListItem} from '../../storage/WatchListStorage';
import type {ContinueWatchingItem} from '../../zustand/continueWatchingStore';
import type {DownloadItem} from '../../zustand/downloadsStore';
import type {
  AssetInput,
  HistoryInput,
  ProgressInput,
  SyncLibraryRepository,
} from './types';

export const MOBILE_CONTINUE_WATCHING_CAPACITY = 30;

export interface MobileFeedDisplaySnapshot {
  showHero: boolean;
  showSearch: boolean;
}

function isForbiddenProviderId(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim().toLowerCase();
  return !trimmed || trimmed === 'local' || /[:?#\\]|\/\//.test(trimmed);
}

function feedCatalogSignature(catalog: FeedCatalog, sortOrder: number): string {
  return JSON.stringify([
    catalog.id,
    catalog.name,
    catalog.service,
    catalog.source,
    catalog.filters ?? null,
    Boolean(catalog.hidden),
    sortOrder,
    catalog.createdAt,
    catalog.updatedAt,
  ]);
}

const SUPPORTED_MEDIA_EXTS = new Set(['mp4', 'mkv', 'webm', 'mov', 'avi', 'm4v', 'ts']);
const SUPPORTED_SUB_EXTS = new Set(['srt', 'vtt', 'ass']);

function isSupportedTransferAsset(localUri: string, isSubtitle: boolean): boolean {
  const clean = localUri.split(/[?#]/, 1)[0] ?? '';
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return true;
  const ext = clean.slice(dot + 1).toLowerCase();
  if (ext === 'm3u8' || ext === 'mpd' || ext === 'ism') return false;
  return isSubtitle ? SUPPORTED_SUB_EXTS.has(ext) : SUPPORTED_MEDIA_EXTS.has(ext);
}

export async function captureFeedSnapshotToV2(
  repo: SyncLibraryRepository,
  catalogs: FeedCatalog[],
  settings: MobileFeedDisplaySnapshot,
  nowMs = Date.now(),
  options?: {force?: boolean},
): Promise<void> {
  const metaKey = 'feed_initial_captured';
  if (!options?.force && repo.getMetaValue && (await repo.getMetaValue(metaKey)) === '1') {
    return;
  }
  const ts = Math.max(0, Math.trunc(nowMs));
  const existingSettings = await repo.readFeedSettings();
  if (
    !existingSettings ||
    existingSettings.showHero !== Boolean(settings.showHero) ||
    existingSettings.showSearch !== Boolean(settings.showSearch)
  ) {
    await repo.upsertFeedSettings({
      showHero: Boolean(settings.showHero),
      showSearch: Boolean(settings.showSearch),
      updatedAtMs: ts,
    });
  }
  const existingCatalogs = await repo.readFeedCatalogs();
  const existingMap = new Map(existingCatalogs.map(c => [c.id, c]));
  const seenIds = new Set<string>();
  for (let i = 0; i < catalogs.length; i += 1) {
    const c = catalogs[i];
    if (!c.id || !c.name?.trim() || !c.service) continue;
    const wired = wireRecord({
      id: c.id,
      name: c.name,
      service: c.service,
      sourceJson: JSON.stringify(c.source),
      filtersJson: c.filters ? JSON.stringify(c.filters) : null,
      hidden: Boolean(c.hidden),
      sortOrder: i,
      createdAtMs: Math.max(0, Math.trunc(c.createdAt || ts)),
      updatedAtMs: Math.max(0, Math.trunc(c.updatedAt || ts)),
    });
    seenIds.add(wired.id);
    const prev = existingMap.get(wired.id);
    if (
      prev &&
      prev.name === wired.name &&
      prev.service === wired.service &&
      prev.sourceJson === wired.sourceJson &&
      (prev.filtersJson ?? null) === (wired.filtersJson ?? null) &&
      prev.hidden === Boolean(wired.hidden) &&
      prev.sortOrder === wired.sortOrder
    ) {
      continue;
    }
    await repo.upsertFeedCatalog(wired);
  }
  if (options?.force) {
    for (const prev of existingCatalogs) {
      if (!seenIds.has(prev.id)) {
        await repo.deleteFeedCatalog(prev.id);
      }
    }
  }
  await repo.setMetaValue?.(metaKey, '1');
}

export async function captureProvidersSnapshotToV2(
  repo: SyncLibraryRepository,
  _sources: ProviderSource[],
  installed: ProviderExtension[],
  nowMs = Date.now(),
  options?: {force?: boolean},
): Promise<void> {
  const metaKey = 'providers_initial_captured';
  if (!options?.force && repo.getMetaValue && (await repo.getMetaValue(metaKey)) === '1') {
    return;
  }
  const ts = Math.max(0, Math.trunc(nowMs));
  const existing = await repo.readProviderStates();
  const existingMap = new Map(existing.map(s => [`${s.sourceAuthor}::${s.providerValue}`, s]));
  const currentKeys = new Set<string>();
  for (const prov of installed) {
    const author = prov.source?.author;
    if (isForbiddenProviderId(author) || isForbiddenProviderId(prov.value)) continue;
    const safeAuthor = author!.trim();
    const safeValue = prov.value.trim();
    const key = `${safeAuthor}::${safeValue}`;
    currentKeys.add(key);
    const prev = existingMap.get(key);
    if (prev && prev.installed === true) continue;
    await repo.upsertProviderState({
      sourceAuthor: safeAuthor,
      providerValue: safeValue,
      installed: true,
      updatedAtMs: Math.max(0, Math.trunc(prov.lastUpdated || prov.installedAt || ts)),
    });
  }
  if (options?.force) {
    for (const prev of existing) {
      const key = `${prev.sourceAuthor}::${prev.providerValue}`;
      if (!currentKeys.has(key) && prev.installed) {
        await repo.upsertProviderState({
          sourceAuthor: prev.sourceAuthor,
          providerValue: prev.providerValue,
          installed: false,
          updatedAtMs: ts,
        });
      }
    }
  }
  await repo.setMetaValue?.(metaKey, '1');
}

function isLocalItem(provider?: string, link?: string): boolean {
  if (typeof provider === 'string' && provider.trim().toLowerCase() === 'local') {
    return true;
  }
  return typeof link === 'string' && link.trim().startsWith('vega-local:');
}

function secondsToMs(value?: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  const ms = Math.round(value * 1000);
  return Number.isSafeInteger(ms) && ms >= 0 ? ms : null;
}

function safeBaseName(pathValue?: string): string | null {
  if (!pathValue) return null;
  const last = pathValue.replace(/\\/g, '/').split('/').pop();
  return last || null;
}

function sanitizeEpisodeJson(episode?: ContinueWatchingItem['episode']): string | null {
  if (!episode || typeof episode.title !== 'string' || typeof episode.link !== 'string') {
    return null;
  }
  const clean: Record<string, unknown> = {
    title: episode.title,
    link: episode.link,
  };
  if (typeof episode.id === 'string') clean.id = episode.id;
  if (typeof episode.sourceLink === 'string') clean.sourceLink = episode.sourceLink;
  if (typeof episode.description === 'string') clean.description = episode.description;
  if (typeof episode.image === 'string') clean.image = episode.image;
  return JSON.stringify(clean);
}

export function mobileHistoryId(item: ContinueWatchingItem): string {
  return item.episode.sourceLink || item.episode.id || item.episode.link || item.id;
}

export function mobileHistoryEntryKey(item: ContinueWatchingItem): string {
  const id = mobileHistoryId(item);
  return portable(item.providerValue ? `${item.providerValue}:${id}` : id);
}

function historySignature(item: ContinueWatchingItem): string {
  return JSON.stringify([
    item.id,
    item.title,
    item.episodeTitle || '',
    item.seasonTitle || '',
    item.providerValue,
    item.infoUrl,
    item.poster || '',
    item.background || '',
    sanitizeEpisodeJson(item.episode) || '',
    item.type,
    item.position,
    item.duration,
    item.updatedAt,
  ]);
}

function toDownloadRelativePath(item: DownloadItem): string {
  const dirs =
    item.showName || item.seasonTitle
      ? [
          createDownloadDirectoryName(item.showName || item.title),
          ...(item.seasonTitle ? [createDownloadSeasonDirectoryName(item.seasonTitle)!].filter(Boolean) : []),
        ]
      : [];
  const fileName =
    getSafEntryName(item.finalDocumentUri || item.filePath) ||
    item.displayFileName ||
    item.id;
  return [...dirs, fileName].join('/');
}

function toDownloadMediaKey(item: DownloadItem): string {
  if (item.syncMediaKey) {
    return item.syncMediaKey;
  }
  const isSubtitle = Boolean(
    item.isSubtitle || item.id.includes('_subtitle_') || isSubtitleDownloadItem(item),
  );
  const synced: SyncedDownload & {variant?: string | null} = {
    id: item.id,
    title: item.title,
    showName: item.showName,
    episodeName: item.episodeName,
    seasonTitle: item.seasonTitle,
    type: item.type,
    isSubtitle,
    imdbId: item.imdbId,
    provider: item.provider,
    infoUrl: item.infoUrl,
    sourceLink: item.sourceLink,
    relativePath: toDownloadRelativePath(item),
    totalBytes: item.totalBytes,
    completedAt: item.completedAt || item.updatedAt,
    updatedAt: item.updatedAt,
    variant: item.syncVariant ?? item.quality ?? null,
  };
  return downloadKey(synced);
}

function findSubtitleParentMediaKey(
  item: DownloadItem,
  allDownloads: Record<string, DownloadItem>,
): string | null {
  if (item.id.includes('_subtitle_')) {
    const parentId = item.id.split('_subtitle_')[0];
    const parent = allDownloads[parentId];
    if (
      parent &&
      parent.status === 'completed' &&
      !parent.isSubtitle &&
      !parent.id.includes('_subtitle_') &&
      !isSubtitleDownloadItem(parent)
    ) {
      return toDownloadMediaKey(parent);
    }
  }
  if (item.infoUrl && item.sourceLink) {
    for (const candidate of Object.values(allDownloads)) {
      if (candidate.id === item.id || candidate.status !== 'completed') continue;
      if (
        candidate.isSubtitle ||
        candidate.id.includes('_subtitle_') ||
        isSubtitleDownloadItem(candidate)
      ) {
        continue;
      }
      if (candidate.infoUrl === item.infoUrl && candidate.sourceLink === item.sourceLink) {
        return toDownloadMediaKey(candidate);
      }
    }
  }
  return null;
}

export function isCapacityEviction<T>(
  previous: readonly T[],
  next: readonly T[],
  capacity: number,
  keyOf: (item: T) => string,
): boolean {
  if (previous.length < capacity || next.length < capacity) return false;
  const prevKeys = new Set(previous.map(keyOf));
  return next.some(item => !prevKeys.has(keyOf(item)));
}

export interface MobileEpisodeProgressEvent {
  episode: ContinueWatchingItem['episode'];
  title: string;
  poster?: string;
  background?: string;
  provider: string;
  infoUrl: string;
  type: string;
  position: number;
  duration: number;
  seasonTitle?: string;
  updatedAt: number;
}

export interface MobileSyncBridge {
  startPlaybackSession(playableKey: string): string;
  onContinueWatchingChanged(
    previous: ContinueWatchingItem[],
    next: ContinueWatchingItem[],
  ): void;
  onEpisodeProgressSaved(event: MobileEpisodeProgressEvent): void;
  onProgressCleared(): void;
  onWatchListChanged(
    prevWatchList: WatchListItem[],
    nextWatchList: WatchListItem[],
    prevCollections: LibraryCollection[],
    nextCollections: LibraryCollection[],
  ): void;
  onDownloadsChanged(
    prevDownloads: Record<string, DownloadItem>,
    nextDownloads: Record<string, DownloadItem>,
  ): void;
  onFeedChanged(
    prevCatalogs: FeedCatalog[],
    nextCatalogs: FeedCatalog[],
    prevSettings: MobileFeedDisplaySnapshot,
    nextSettings: MobileFeedDisplaySnapshot,
  ): void;
  onProvidersChanged(
    prevSources: ProviderSource[],
    nextSources: ProviderSource[],
    prevInstalled: ProviderExtension[],
    nextInstalled: ProviderExtension[],
  ): void;
  flush(): Promise<void>;
}

export interface MobileSyncBridgeOptions {
  onError?: (error: unknown) => void;
  providersSyncEnabled?: () => boolean;
}

export function createMobileSyncBridge(
  repo: SyncLibraryRepository,
  onErrorOrOptions?: ((error: unknown) => void) | MobileSyncBridgeOptions,
): MobileSyncBridge {
  const onError =
    typeof onErrorOrOptions === 'function' ? onErrorOrOptions : onErrorOrOptions?.onError;
  const providersSyncEnabled =
    typeof onErrorOrOptions === 'function'
      ? () => false
      : (onErrorOrOptions?.providersSyncEnabled ?? (() => false));
  let queue: Promise<void> = Promise.resolve();
  let sessionCounter = 0;
  const playbackSessions = new Map<string, {sessionId: string; sessionStartedHlc: string}>();

  const reportError = (error: unknown) => {
    if (onError) onError(error);
    else console.warn('[VegaSyncV2] Local bridge operation failed:', error);
  };

  const runWithRetry = async (task: () => Promise<void>) => {
    const delays = [150, 400];
    let lastError: unknown;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        await task();
        return;
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise(resolve => setTimeout(resolve, delays[attempt]));
        }
      }
    }
    reportError(lastError);
  };

  const enqueue = (task: () => Promise<void>) => {
    queue = queue.then(() => runWithRetry(task));
  };

  const startPlaybackSession = (playableKey: string): string => {
    sessionCounter += 1;
    const key = portable(playableKey);
    const id = `sess-${Date.now().toString(36)}-${sessionCounter}`;
    const state = {physicalMs: 0, logical: sessionCounter};
    const startedHlc = hlcTick(state, Date.now(), id);
    playbackSessions.set(key, {sessionId: id, sessionStartedHlc: startedHlc});
    return id;
  };

  const getSession = (playableKey: string): {sessionId: string; sessionStartedHlc: string} => {
    const key = portable(playableKey);
    const existing = playbackSessions.get(key);
    if (existing) return existing;
    startPlaybackSession(key);
    return playbackSessions.get(key)!;
  };

  return {
    startPlaybackSession,

    onContinueWatchingChanged(previous, next) {
      enqueue(async () => {
        const prevMap = new Map(previous.map(item => [mobileHistoryEntryKey(item), item]));
        const nextIds = new Set(next.map(item => item.id));
        const trimmedAtCapacity = isCapacityEviction(
          previous,
          next,
          MOBILE_CONTINUE_WATCHING_CAPACITY,
          item => item.id,
        );

        for (const item of next) {
          if (isLocalItem(item.providerValue, item.infoUrl)) continue;
          const entryKey = mobileHistoryEntryKey(item);
          const prev = prevMap.get(entryKey);
          if (prev && historySignature(prev) === historySignature(item)) continue;

          const provider = item.providerValue || '';
          const titleKey = provider ? `${provider}:${item.infoUrl}` : item.infoUrl;
          const progressOnly = item.duration === 1;
          const lastPlayedMs = Math.max(0, Math.trunc(item.updatedAt || Date.now()));
          const historyInput: HistoryInput = wireRecord({
            entryKey,
            titleKey,
            playableKey: entryKey,
            provider,
            link: item.infoUrl,
            title: item.title,
            poster: item.poster || null,
            background: item.background || null,
            episodeTitle:
              item.episodeTitle ||
              (item.episode?.title && item.episode.title !== item.title
                ? item.episode.title
                : null),
            seasonTitle: item.seasonTitle || null,
            episodeJson: sanitizeEpisodeJson(item.episode),
            mediaType: item.type || null,
            isSeries: item.type === 'series',
            lastPlayedMs,
            visible: !progressOnly,
            progressOnly,
          });

          const posMs = secondsToMs(item.position);
          const durMs = secondsToMs(item.duration);
          let progressInput: ProgressInput | null = null;
          if (posMs !== null || durMs !== null) {
            const sess = getSession(entryKey);
            progressInput = wireRecord({
              playableKey: entryKey,
              titleKey,
              provider: provider || null,
              positionMs: posMs ?? 0,
              durationMs: durMs,
              completed: progressOnly
                ? (posMs ?? 0) >= 1000
                : durMs !== null && durMs > 0 && (posMs ?? 0) / durMs >= 0.9,
              sessionId: sess.sessionId,
              sessionStartedHlc: sess.sessionStartedHlc,
              lastPlayedMs,
            });
          }
          const locators: Array<{portableKey: string; kind: string; provider: string; localValue: string; updatedAtMs: number}> = [];
          const rawEntryId = item.providerValue ? `${item.providerValue}:${mobileHistoryId(item)}` : mobileHistoryId(item);
          if (entryKey !== rawEntryId) {
            locators.push({portableKey: entryKey, kind: 'playable', provider, localValue: item.episode.link || rawEntryId, updatedAtMs: lastPlayedMs});
          }
          const pLink = portable(item.infoUrl);
          if (pLink !== item.infoUrl) {
            locators.push({portableKey: pLink, kind: 'link', provider, localValue: item.infoUrl, updatedAtMs: lastPlayedMs});
          }
          if (repo.upsertHistoryAndProgress) {
            await repo.upsertHistoryAndProgress(historyInput, progressInput, locators);
          } else {
            await repo.upsertHistory(historyInput);
            if (progressInput) await repo.upsertProgress(progressInput);
          }
        }

        if (!trimmedAtCapacity) {
          for (const item of previous) {
            if (isLocalItem(item.providerValue, item.infoUrl)) continue;
            if (nextIds.has(item.id)) continue;
            if (next.some(other => sameHistoryItem(other, item))) continue;
            const entryKey = mobileHistoryEntryKey(item);
            const provider = item.providerValue || '';
            const titleKey = portable(provider ? `${provider}:${item.infoUrl}` : item.infoUrl);
            playbackSessions.delete(entryKey);
            if (repo.hideTitleFromContinueWatching) {
              await repo.hideTitleFromContinueWatching(titleKey);
            } else {
              await repo.hideHistoryFromContinueWatching(entryKey);
            }
          }
        }
      });
    },

    onEpisodeProgressSaved(event) {
      enqueue(async () => {
        if (isLocalItem(event.provider, event.infoUrl)) return;
        const id = event.episode.sourceLink || event.episode.id || event.episode.link;
        if (!id || !event.infoUrl || !event.title?.trim()) return;
        const rawEntryKey = event.provider ? `${event.provider}:${id}` : id;
        const entryKey = portable(rawEntryKey);
        const titleKey = event.provider ? `${event.provider}:${event.infoUrl}` : event.infoUrl;
        const progressOnly = event.duration === 1;
        const lastPlayedMs = Math.max(0, Math.trunc(event.updatedAt || Date.now()));

        const historyInput = wireRecord({
          entryKey,
          titleKey,
          playableKey: entryKey,
          provider: event.provider,
          link: event.infoUrl,
          title: event.title,
          poster: event.poster || null,
          background: event.background || null,
          episodeTitle:
            event.episode.title && event.episode.title !== event.title
              ? event.episode.title
              : null,
          seasonTitle: event.seasonTitle || null,
          episodeJson: sanitizeEpisodeJson(event.episode),
          mediaType: event.type || null,
          isSeries: event.type === 'series',
          lastPlayedMs,
          visible: !progressOnly,
          progressOnly,
        });

        const posMs = secondsToMs(event.position);
        const durMs = secondsToMs(event.duration);
        let progressInput: ProgressInput | null = null;
        if (posMs !== null || durMs !== null) {
          const sess = getSession(entryKey);
          progressInput = wireRecord({
            playableKey: entryKey,
            titleKey,
            provider: event.provider || null,
            positionMs: posMs ?? 0,
            durationMs: durMs,
            completed: progressOnly
              ? (posMs ?? 0) >= 1000
              : durMs !== null && durMs > 0 && (posMs ?? 0) / durMs >= 0.9,
            sessionId: sess.sessionId,
            sessionStartedHlc: sess.sessionStartedHlc,
            lastPlayedMs,
          });
        }
        const locators: Array<{portableKey: string; kind: string; provider: string; localValue: string; updatedAtMs: number}> = [];
        if (entryKey !== rawEntryKey && event.episode.link) {
          locators.push({portableKey: entryKey, kind: 'playable', provider: event.provider, localValue: event.episode.link, updatedAtMs: lastPlayedMs});
        }
        if (repo.upsertHistoryAndProgress) {
          await repo.upsertHistoryAndProgress(historyInput, progressInput, locators);
        } else {
          await repo.upsertHistory(historyInput);
          if (progressInput) await repo.upsertProgress(progressInput);
        }
      });
    },

    onProgressCleared() {
      enqueue(async () => {
        playbackSessions.clear();
        await repo.clearProgress();
      });
    },

    onWatchListChanged(prevWatchList, nextWatchList, prevCollections, nextCollections) {
      enqueue(async () => {
        const prevColMap = new Map(prevCollections.map(c => [c.id, c]));
        const nextColIds = new Set(nextCollections.map(c => c.id));

        for (const col of nextCollections) {
          const prev = prevColMap.get(col.id);
          if (
            !prev ||
            prev.name !== col.name ||
            prev.icon !== col.icon ||
            (prev.color || '') !== (col.color || '') ||
            prev.updatedAt !== col.updatedAt
          ) {
            await repo.upsertCollection(wireRecord({
              id: col.id,
              name: col.name,
              icon: col.icon,
              color: col.color || null,
              createdAtMs: Math.max(0, Math.trunc(col.createdAt || 0)),
              updatedAtMs: Math.max(0, Math.trunc(col.updatedAt || Date.now())),
            }));
          }
        }
        for (const col of prevCollections) {
          if (!nextColIds.has(col.id)) {
            await repo.deleteCollection(portable(col.id));
          }
        }

        const prevWlMap = new Map(prevWatchList.map(item => [item.link, item]));
        const nextWlLinks = new Set(nextWatchList.map(item => item.link));

        for (const item of nextWatchList) {
          if (isLocalItem(item.provider, item.link)) continue;
          const prev = prevWlMap.get(item.link);
          const itemChanged =
            !prev ||
            prev.title !== item.title ||
            prev.poster !== item.poster ||
            prev.provider !== item.provider ||
            prev.updatedAt !== item.updatedAt;
          if (itemChanged) {
            await repo.upsertWatchlist(wireRecord({
              link: item.link,
              title: item.title,
              poster: item.poster || '',
              provider: item.provider,
              externalItemJson: item.externalItem ? JSON.stringify(item.externalItem) : null,
              updatedAtMs: Math.max(0, Math.trunc(item.updatedAt || Date.now())),
            }));
          }

          const prevIds = new Set(prev?.collections || []);
          const nextIds = new Set(item.collections || []);
          for (const cid of nextIds) {
            if (!prevIds.has(cid)) {
              await repo.addMembership(portable(item.link), portable(cid));
            }
          }
          for (const cid of prevIds) {
            if (!nextIds.has(cid) && nextColIds.has(cid)) {
              await repo.removeMembership(portable(item.link), portable(cid));
            }
          }
        }

        for (const item of prevWatchList) {
          if (isLocalItem(item.provider, item.link)) continue;
          if (!nextWlLinks.has(item.link)) {
            await repo.deleteWatchlist(portable(item.link));
          }
        }
      });
    },

    onDownloadsChanged(prevDownloads, nextDownloads) {
      enqueue(async () => {
        for (const [id, item] of Object.entries(nextDownloads)) {
          if (item.status !== 'completed') continue;
          if (isLocalItem(item.provider, item.infoUrl)) continue;
          const prev = prevDownloads[id];
          const localUri = item.finalDocumentUri || item.filePath || '';
          const prevLocalUri = prev ? prev.finalDocumentUri || prev.filePath || '' : '';
          const changed =
            !prev ||
            prev.status !== 'completed' ||
            prev.updatedAt !== item.updatedAt ||
            prev.totalBytes !== item.totalBytes ||
            prevLocalUri !== localUri ||
            prev.title !== item.title;
          if (!changed) continue;

          const mediaKey = toDownloadMediaKey(item);
          const updatedAtMs = Math.max(0, Math.trunc(item.updatedAt || item.completedAt || Date.now()));
          const completedAtMs = Math.max(0, Math.trunc(item.completedAt || updatedAtMs));
          const isSubtitle = Boolean(
            item.isSubtitle || item.id.includes('_subtitle_') || isSubtitleDownloadItem(item),
          );
          if (localUri && !isSupportedTransferAsset(localUri, isSubtitle)) continue;
          const subtitleParentKey = isSubtitle
            ? item.syncSubtitleParentKey ?? findSubtitleParentMediaKey(item, nextDownloads)
            : null;
          const asset: AssetInput = wireRecord({
            mediaKey,
            assetId: item.id,
            title: item.title,
            showName: item.showName || null,
            episodeName: item.episodeName || null,
            seasonTitle: item.seasonTitle || null,
            mediaType: item.type,
            isSubtitle,
            imdbId: item.imdbId || null,
            poster: item.poster || null,
            background: item.background || null,
            synopsis: item.synopsis || null,
            provider: item.provider || null,
            infoUrl: item.infoUrl || null,
            sourceLink: item.sourceLink || null,
            suggestedFileName: item.displayFileName || safeBaseName(localUri),
            totalBytes: Math.max(0, Math.trunc(item.totalBytes || 0)),
            subtitleParentKey,
            skipJson: Array.isArray(item.skip) ? JSON.stringify(item.skip) : null,
            completedAtMs,
            updatedAtMs,
          });
          const localFile = localUri
            ? {
                mediaKey: asset.mediaKey,
                localUri,
                displayFileName: item.displayFileName || safeBaseName(localUri),
                availability: 'available',
                suppressedAutoDownload: false,
                updatedAtMs,
              }
            : null;
          if (repo.upsertAssetAndLocalFile) {
            await repo.upsertAssetAndLocalFile(asset, localFile);
          } else {
            await repo.upsertAsset(asset);
            if (localFile) await repo.upsertLocalFile(localFile);
          }
        }

        for (const [id, prev] of Object.entries(prevDownloads)) {
          if (prev.status !== 'completed') continue;
          if (isLocalItem(prev.provider, prev.infoUrl)) continue;
          const next = nextDownloads[id];
          if (!next || next.status !== 'completed') {
            await repo.removeLocalFile(toDownloadMediaKey(prev));
          }
        }
      });
    },

    onFeedChanged(prevCatalogs, nextCatalogs, prevSettings, nextSettings) {
      enqueue(async () => {
        const now = Date.now();
        if (
          prevSettings.showHero !== nextSettings.showHero ||
          prevSettings.showSearch !== nextSettings.showSearch
        ) {
          await repo.upsertFeedSettings({
            showHero: Boolean(nextSettings.showHero),
            showSearch: Boolean(nextSettings.showSearch),
            updatedAtMs: now,
          });
        }
        const prevMap = new Map(
          prevCatalogs.map((c, idx) => [c.id, feedCatalogSignature(c, idx)]),
        );
        const nextIds = new Set(nextCatalogs.map(c => c.id));
        for (let i = 0; i < nextCatalogs.length; i += 1) {
          const c = nextCatalogs[i];
          if (!c.id || !c.name?.trim() || !c.service) continue;
          if (prevMap.get(c.id) === feedCatalogSignature(c, i)) continue;
          await repo.upsertFeedCatalog(wireRecord({
            id: c.id,
            name: c.name,
            service: c.service,
            sourceJson: JSON.stringify(c.source),
            filtersJson: c.filters ? JSON.stringify(c.filters) : null,
            hidden: Boolean(c.hidden),
            sortOrder: i,
            createdAtMs: Math.max(0, Math.trunc(c.createdAt || now)),
            updatedAtMs: Math.max(0, Math.trunc(c.updatedAt || now)),
          }));
        }
        for (const prev of prevCatalogs) {
          if (!nextIds.has(prev.id)) {
            await repo.deleteFeedCatalog(portable(prev.id));
          }
        }
      });
    },

    onProvidersChanged(_prevSources, _nextSources, prevInstalled, nextInstalled) {
      enqueue(async () => {
        if (!providersSyncEnabled()) return;
        const now = Date.now();
        const keyOf = (p: ProviderExtension) => `${p.source?.author ?? ''}::${p.value}`;
        const prevInstMap = new Map(prevInstalled.map(p => [keyOf(p), p]));
        const nextInstMap = new Map(nextInstalled.map(p => [keyOf(p), p]));
        for (const [key, prov] of nextInstMap.entries()) {
          const author = prov.source?.author;
          if (isForbiddenProviderId(author) || isForbiddenProviderId(prov.value)) continue;
          const prev = prevInstMap.get(key);
          if (prev) continue;
          await repo.upsertProviderState({
            sourceAuthor: author!.trim(),
            providerValue: prov.value.trim(),
            installed: true,
            updatedAtMs: now,
          });
        }
        for (const [key, prev] of prevInstMap.entries()) {
          if (nextInstMap.has(key)) continue;
          const author = prev.source?.author;
          if (isForbiddenProviderId(author) || isForbiddenProviderId(prev.value)) continue;
          await repo.upsertProviderState({
            sourceAuthor: author!.trim(),
            providerValue: prev.value.trim(),
            installed: false,
            updatedAtMs: now,
          });
        }
      });
    },

    flush() {
      return queue;
    },
  };
}
