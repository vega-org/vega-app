import type {ExternalListItem, ImportedListTarget} from '../library/externalListTypes';
import type {WatchListItem} from '../storage/WatchListStorage';
import type {
  CatalogCustomFilter,
  CatalogFilterConfig,
} from '../providers/types';

export const FEED_CATALOGS_KEY = 'feed-catalogs-v1';
export const FEED_DEFAULTS_SEEDED_KEY = 'feed-defaults-seeded-v1';
export const FEED_SETTINGS_KEY = 'feed-settings-v1';

export interface FeedDisplaySettings {
  showHero: boolean;
  showSearch: boolean;
}

export const DEFAULT_FEED_SETTINGS: FeedDisplaySettings = {
  showHero: false,
  showSearch: false,
};

export type FeedService =
  | 'tmdb'
  | 'trakt'
  | 'anilist'
  | 'myanimelist'
  | 'library'
  | 'provider';

export type FeedContentType = 'all' | 'movie' | 'series';

export type FeedTimePeriod = 'day' | 'week' | 'month' | 'year' | 'all';

export type FeedSeason = 'WINTER' | 'SPRING' | 'SUMMER' | 'FALL';

export interface FeedCatalogFilters {
  contentType?: FeedContentType;
  genre?: string;
  year?: number;
  language?: string;
  sortBy?: string;
  timePeriod?: FeedTimePeriod;
  season?: FeedSeason;
  seasonYear?: number;
  custom?: Record<string, string | boolean>;
}

export type TmdbPresetKind =
  | 'trending'
  | 'popular'
  | 'top_rated'
  | 'upcoming'
  | 'new_movies'
  | 'new_series'
  | 'upcoming_series'
  | 'now_playing'
  | 'airing_today'
  | 'on_the_air'
  | 'discover';

export type TraktPresetKind =
  | 'trending'
  | 'popular'
  | 'watched'
  | 'played'
  | 'collected'
  | 'favorited'
  | 'boxoffice'
  | 'anticipated';

export type AniListPresetKind =
  | 'trending'
  | 'popular'
  | 'top_rated'
  | 'seasonal'
  | 'seasonal_sequels'
  | 'upcoming_sequels'
  | 'next_season'
  | 'airing'
  | 'favorites'
  | 'movies'
  | 'tv'
  | 'finished'
  | 'upcoming'
  | 'discover';

export type MalPresetKind =
  | 'all'
  | 'bypopularity'
  | 'favorite'
  | 'airing'
  | 'upcoming'
  | 'tv'
  | 'movie'
  | 'ova'
  | 'special'
  | 'next_season'
  | 'seasonal';

export type TraktPublicListTarget = Extract<
  ImportedListTarget,
  {type: 'trakt-user' | 'trakt-user-list' | 'trakt-list-id'}
>;

export type FeedCatalogSource =
  | {kind: 'tmdb-preset'; preset: TmdbPresetKind}
  | {kind: 'tmdb-list'; listId: string}
  | {kind: 'trakt-preset'; preset: TraktPresetKind}
  | {kind: 'trakt-personal'; tabId: string; listId?: string; username?: string}
  | {kind: 'trakt-public-list'; target: TraktPublicListTarget; tabId?: string}
  | {kind: 'anilist-preset'; preset: AniListPresetKind}
  | {kind: 'anilist-sequels'}
  | {kind: 'anilist-personal'; tabId: string}
  | {kind: 'anilist-public-list'; username: string; listFilter?: string; tabId?: string}
  | {kind: 'mal-preset'; preset: MalPresetKind}
  | {kind: 'mal-personal'; tabId: string}
  | {kind: 'mal-public-list'; username: string; tabId?: string}
  | {kind: 'library-continue-watching'}
  | {kind: 'library-local'; collectionId: string}
  | {kind: 'library-imported'; importedListId: string; tabId?: string}
  | {
      kind: 'provider-catalog';
      providerValue: string;
      providerName: string;
      providerIcon?: string;
      filter: string;
      categoryType: 'catalog' | 'genre';
      catalogOnly?: boolean;
      hero?: boolean;
      filterConfig?: CatalogFilterConfig;
      customFilters?: CatalogCustomFilter[];
    };

export interface FeedCatalog {
  id: string;
  name: string;
  service: FeedService;
  source: FeedCatalogSource;
  filters?: FeedCatalogFilters;
  hidden?: boolean;
  createdAt: number;
  updatedAt: number;
}

export type FeedItem =
  | {
      kind: 'external';
      key: string;
      item: ExternalListItem;
    }
  | {
      kind: 'library';
      key: string;
      title: string;
      poster?: string;
      link: string;
      provider: string;
      subtitle?: string;
    }
  | {
      kind: 'provider';
      heroItem?: ExternalListItem;
      key: string;
      title: string;
      poster?: string;
      link: string;
      provider: string;
      subtitle?: string;
      aspectRatio?: number | string;
      borderRadius?: number;
      cornerTag?: string;
    };

export function libraryFeedItem(item: WatchListItem): FeedItem {
  const key = `library:${item.provider}:${item.link}`;
  if (item.externalItem) return {kind: 'external', key, item: item.externalItem};
  return {
    kind: 'library', key, title: item.title, poster: item.poster || undefined,
    link: item.link, provider: item.provider,
  };
}

export interface FeedCatalogPage {
  items: FeedItem[];
  page: number;
  hasNextPage: boolean;
  /** Next upstream page after skipping empty relation results. */
  nextPage?: number;
}

export type FeedCatalogDraft = Omit<FeedCatalog, 'id' | 'createdAt' | 'updatedAt'>;

export function feedServiceLabel(service: FeedService): string {
  switch (service) {
    case 'tmdb':
      return 'TMDB';
    case 'trakt':
      return 'Trakt';
    case 'anilist':
      return 'AniList';
    case 'myanimelist':
      return 'MyAnimeList';
    case 'library':
      return 'Library';
    case 'provider':
      return 'Provider';
  }
}

export function feedCatalogSourceLabel(catalog: FeedCatalog): string {
  if (catalog.source.kind === 'provider-catalog') {
    return catalog.source.providerName;
  }
  return feedServiceLabel(catalog.service);
}

export function isPersonalFeedCatalog(catalog: FeedCatalog): boolean {
  return (
    catalog.source.kind === 'trakt-personal' ||
    catalog.source.kind === 'anilist-personal' ||
    catalog.source.kind === 'anilist-sequels' ||
    catalog.source.kind === 'mal-personal'
  );
}

export function effectiveProviderFilters(
  definitions?: CatalogCustomFilter[],
  filters?: FeedCatalogFilters,
): FeedCatalogFilters | undefined {
  const custom = {...filters?.custom};
  for (const field of definitions ?? []) {
    if (field.default !== undefined) custom[field.key] ??= field.default;
  }
  return normalizeFeedFilters({...filters, custom});
}

export function normalizeFeedFilters(
  filters?: FeedCatalogFilters,
): FeedCatalogFilters | undefined {
  if (!filters) return undefined;
  const cleaned: FeedCatalogFilters = {};
  if (filters.contentType) cleaned.contentType = filters.contentType;
  if (filters.genre?.trim()) cleaned.genre = filters.genre.trim();
  if (
    typeof filters.year === 'number' &&
    Number.isInteger(filters.year) &&
    filters.year >= 1900 &&
    filters.year <= 2100
  ) {
    cleaned.year = filters.year;
  }
  if (filters.language?.trim()) cleaned.language = filters.language.trim().toLowerCase();
  if (filters.sortBy?.trim()) cleaned.sortBy = filters.sortBy.trim();
  if (filters.timePeriod) cleaned.timePeriod = filters.timePeriod;
  if (filters.season) cleaned.season = filters.season;
  if (
    typeof filters.seasonYear === 'number' &&
    Number.isInteger(filters.seasonYear) &&
    filters.seasonYear >= 1900 &&
    filters.seasonYear <= 2100
  ) {
    cleaned.seasonYear = filters.seasonYear;
  }
  if (filters.custom && typeof filters.custom === 'object') {
    const custom: Record<string, string | boolean> = {};
    for (const [key, value] of Object.entries(filters.custom)) {
      if (typeof value === 'boolean') {
        custom[key] = value;
      } else if (typeof value === 'string' && value.trim()) {
        custom[key] = value.trim();
      }
    }
    if (Object.keys(custom).length > 0) {
      cleaned.custom = custom;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export function feedCatalogFingerprint(catalog: FeedCatalog): string {
  return JSON.stringify([
    catalog.service,
    catalog.source,
    normalizeFeedFilters(catalog.filters) ?? null,
  ]);
}
