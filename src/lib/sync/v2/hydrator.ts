import type {FeedCatalog, FeedDisplaySettings} from '../../feed/feedTypes';
import type {LibraryCollection, WatchListItem} from '../../storage/WatchListStorage';
import type {ContinueWatchingItem} from '../../zustand/continueWatchingStore';
import type {SyncCategory} from './lanSettings';
import type {HistoryRecord, ProgressRecord, SyncLibraryRepository} from './types';

export interface MobileSkippedProviderItem {
  author: string;
  value: string;
  reason: string;
}

export interface MobileHydrationReport {
  hydratedCategories: SyncCategory[];
  installedProviders: string[];
  uninstalledProviders: string[];
  providerMetadata?: Array<{sourceAuthor: string; providerValue: string; installed: boolean}>;
  skippedProviders: MobileSkippedProviderItem[];
}

export interface MobileHydrationDeps {
  applyHistory(
    items: ContinueWatchingItem[],
    progressUpdates: Record<string, {position: number; duration: number}>,
    clearedAtMs?: number | null,
  ): void;
  applyWatchlist(collections: LibraryCollection[], watchlist: WatchListItem[]): void;
  applyFeed(catalogs: FeedCatalog[], settings: FeedDisplaySettings | null): void;
}

const VALID_FEED_SERVICES = new Set([
  'tmdb',
  'trakt',
  'anilist',
  'myanimelist',
  'library',
  'provider',
]);

function isValidCatalogEntry(value: unknown): value is FeedCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const c = value as Partial<FeedCatalog>;
  return (
    typeof c.id === 'string' &&
    c.id.length > 0 &&
    typeof c.name === 'string' &&
    c.name.trim().length > 0 &&
    typeof c.service === 'string' &&
    VALID_FEED_SERVICES.has(c.service) &&
    Boolean(c.source && typeof c.source === 'object' && !Array.isArray(c.source) && typeof c.source.kind === 'string')
  );
}

function historyRecordToContinueWatching(
  row: HistoryRecord,
  progressByKey: Map<string, ProgressRecord>,
  locators: Record<string, string>,
): ContinueWatchingItem {
  const prog = progressByKey.get(row.playableKey);
  const posMs = prog?.positionMs ?? row.positionMs ?? 0;
  const durMs = prog?.durationMs ?? row.durationMs ?? 0;
  const resolvedLink = locators[row.link] || row.link;
  const resolvedPlayable = locators[row.playableKey] || row.playableKey;
  let episode: ContinueWatchingItem['episode'] = {
    id: row.entryKey,
    title: row.episodeTitle || row.title,
    link: resolvedPlayable,
    sourceLink: resolvedPlayable,
  };
  if (row.episodeJson) {
    try {
      const parsed = JSON.parse(row.episodeJson) as Partial<ContinueWatchingItem['episode']>;
      if (parsed && typeof parsed.link === 'string' && typeof parsed.title === 'string') {
        episode = {
          ...episode,
          ...parsed,
          link: locators[parsed.link] || parsed.link,
        };
      }
    } catch {
      // Keep fallback episode metadata.
    }
  }
  return {
    id: resolvedLink,
    title: row.title,
    episodeTitle: row.episodeTitle ?? undefined,
    seasonTitle: row.seasonTitle ?? undefined,
    episode,
    type: row.mediaType ?? (row.isSeries ? 'series' : 'movie'),
    poster: row.poster ?? undefined,
    background: row.background ?? undefined,
    providerValue: row.provider,
    infoUrl: resolvedLink,
    position: posMs > 0 ? posMs / 1000 : 0,
    duration: durMs > 0 ? durMs / 1000 : 0,
    updatedAt: row.lastPlayedMs,
  };
}

export async function hydrateMobileLibraryFromSyncV2(
  repo: SyncLibraryRepository,
  categories: SyncCategory[],
  deps: MobileHydrationDeps,
  options?: {allowProviderSync?: boolean; fullProgressScan?: boolean},
): Promise<MobileHydrationReport> {
  const report: MobileHydrationReport = {
    hydratedCategories: [],
    installedProviders: [],
    uninstalledProviders: [],
    skippedProviders: [],
  };

  for (const category of categories) {
    if (category === 'history') {
      const [recent, markers] = await Promise.all([
        repo.readContinueWatching(30),
        repo.readClearMarkers ? repo.readClearMarkers() : Promise.resolve([]),
      ]);
      const clearMarker = markers.find(m => m.scope === 'progress' || m.scope === 'all');
      const clearedAtMs = clearMarker ? clearMarker.clearedAtMs : null;

      const progressByKey = new Map<string, ProgressRecord>();
      const progressUpdates: Record<string, {position: number; duration: number}> = {};
      const recordProgress = (p: ProgressRecord) => {
        progressByKey.set(p.playableKey, p);
        if (clearedAtMs !== null && p.lastPlayedMs <= clearedAtMs) return;
        // Skip 1-second progress-only markers from overwriting real resume durations.
        if (p.durationMs !== null && p.durationMs > 1000) {
          progressUpdates[p.playableKey] = {
            position: p.positionMs / 1000,
            duration: p.durationMs / 1000,
          };
        }
      };

      // Always read committed progress state via keyset paging so delayed offline
      // playback records, rewinds, and clock offsets are never skipped by event-time windows.
      let afterKey: string | undefined;
      while (true) {
        const page = await repo.readProgressPage(afterKey, 250);
        for (const p of page.items) recordProgress(p);
        if (!page.hasMore || page.items.length === 0) break;
        afterKey = page.items[page.items.length - 1].playableKey;
      }

      const locatorKeys = [...new Set([
        ...recent.flatMap(r => [r.link, r.playableKey]),
        ...Object.keys(progressUpdates),
      ])];
      const locators = repo.getLocalLocators ? await repo.getLocalLocators(locatorKeys) : {};
      for (const [key, prog] of Object.entries({...progressUpdates})) {
        const localKey = locators[key];
        if (localKey && localKey !== key) {
          progressUpdates[localKey] = prog;
        }
      }

      deps.applyHistory(
        recent.map(row => historyRecordToContinueWatching(row, progressByKey, locators)),
        progressUpdates,
        clearedAtMs,
      );
      report.hydratedCategories.push('history');
    } else if (category === 'watchlist') {
      const colRows = await repo.readCollections();
      const collections: LibraryCollection[] = colRows.map(c => ({
        id: c.id,
        name: c.name,
        icon: c.icon,
        ...(c.color ? {color: c.color} : {}),
        createdAt: c.createdAtMs,
        updatedAt: c.updatedAtMs,
      }));
      const watchlist: WatchListItem[] = [];
      let cursor: {updatedAtMs: number; link: string} | undefined;
      while (true) {
        const page = await repo.readWatchlistPage(cursor, 250);
        for (const w of page.items) {
          let externalItem: WatchListItem['externalItem'];
          if (w.externalItemJson) {
            try {
              externalItem = JSON.parse(w.externalItemJson) as WatchListItem['externalItem'];
            } catch {
              externalItem = undefined;
            }
          }
          watchlist.push({
            link: w.link,
            title: w.title,
            poster: w.poster,
            provider: w.provider,
            collections: w.collectionIds,
            ...(externalItem ? {externalItem} : {}),
            updatedAt: w.updatedAtMs,
          });
        }
        if (!page.hasMore || page.items.length === 0) break;
        const last = page.items[page.items.length - 1];
        cursor = {updatedAtMs: last.updatedAtMs, link: last.link};
      }
      const rawLinks = watchlist.map(w => w.link);
      const locators =
        repo.getLocalLocators && rawLinks.length > 0
          ? await repo.getLocalLocators([...new Set(rawLinks)])
          : {};
      deps.applyWatchlist(
        collections,
        watchlist.map(w => ({...w, link: locators[w.link] || w.link})),
      );
      report.hydratedCategories.push('watchlist');
    } else if (category === 'feed') {
      const [rows, settings] = await Promise.all([
        repo.readFeedCatalogs(),
        repo.readFeedSettings(),
      ]);
      const catalogs: FeedCatalog[] = [];
      for (const row of rows) {
        try {
          const candidate: unknown = {
            id: row.id,
            name: row.name,
            service: row.service,
            source: JSON.parse(row.sourceJson),
            ...(row.filtersJson ? {filters: JSON.parse(row.filtersJson)} : {}),
            hidden: row.hidden,
            createdAt: row.createdAtMs,
            updatedAt: row.updatedAtMs,
          };
          if (isValidCatalogEntry(candidate)) {
            catalogs.push(candidate);
          }
        } catch {
          // Skip malformed feed rows.
        }
      }
      deps.applyFeed(
        catalogs,
        settings ? {showHero: settings.showHero, showSearch: settings.showSearch} : null,
      );
      report.hydratedCategories.push('feed');
    } else if (category === 'providers' && options?.allowProviderSync === true) {
      report.providerMetadata = (await repo.readProviderStates()).map(
        ({sourceAuthor, providerValue, installed}) => ({sourceAuthor, providerValue, installed}),
      );
      report.hydratedCategories.push('providers');
    }
  }

  return report;
}

export function createDefaultMobileHydrationDeps(): MobileHydrationDeps {
  return {
    applyHistory(items, progressUpdates, clearedAtMs) {
      const {watchProgressStorage} = require('../../storage') as typeof import('../../storage');
      const {mainStorage} = require('../../storage/StorageService') as typeof import('../../storage/StorageService');
      const useContinueWatchingStore = (
        require('../../zustand/continueWatchingStore') as typeof import('../../zustand/continueWatchingStore')
      ).default;
      const PROGRESS_CLEARED_KEY = 'vega-sync-progress-cleared-at';
      const localClearedAt = mainStorage.getNumber(PROGRESS_CLEARED_KEY) || 0;
      if (typeof clearedAtMs === 'number' && clearedAtMs > localClearedAt) {
        watchProgressStorage?.clearAllProgress?.();
        mainStorage.setNumber(PROGRESS_CLEARED_KEY, clearedAtMs);
      }
      if (Object.keys(progressUpdates).length > 0) {
        if (typeof watchProgressStorage?.setAllProgress === 'function') {
          watchProgressStorage.setAllProgress(progressUpdates);
        } else {
          for (const [key, prog] of Object.entries(progressUpdates)) {
            watchProgressStorage?.setProgress?.(key, prog.position, prog.duration);
          }
        }
      }
      useContinueWatchingStore.setState({items});
    },
    applyWatchlist(collections, watchlist) {
      const {watchListStorage} = require('../../storage/WatchListStorage') as typeof import('../../storage/WatchListStorage');
      const useWatchListStore = (
        require('../../zustand/watchListStore') as typeof import('../../zustand/watchListStore')
      ).default;
      watchListStorage.saveCollections(collections);
      watchListStorage.saveWatchList(watchlist);
      useWatchListStore.setState({collections, watchList: watchlist});
    },
    applyFeed(catalogs, settings) {
      const {mainStorage} = require('../../storage/StorageService') as typeof import('../../storage/StorageService');
      const {
        FEED_CATALOGS_KEY,
        FEED_DEFAULTS_SEEDED_KEY,
        FEED_SETTINGS_KEY,
      } = require('../../feed/feedTypes') as typeof import('../../feed/feedTypes');
      const useFeedStore = (
        require('../../zustand/feedStore') as typeof import('../../zustand/feedStore')
      ).default;
      mainStorage.setArray(FEED_CATALOGS_KEY, catalogs);
      mainStorage.setBool(FEED_DEFAULTS_SEEDED_KEY, true);
      if (settings) {
        mainStorage.setObject(FEED_SETTINGS_KEY, settings);
      }
      useFeedStore.getState().reloadFromStorage();
    },
  };
}
