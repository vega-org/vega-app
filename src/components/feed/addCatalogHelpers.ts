import {
  ANILIST_PRESET_CATALOGS,
  MAL_PRESET_CATALOGS,
  TMDB_PRESET_CATALOGS,
  TRAKT_PRESET_CATALOGS,
} from '../../lib/feed/feedFilterOptions';
import {
  feedServiceLabel,
  type FeedCatalogDraft,
  type FeedCatalogFilters,
  type FeedService,
} from '../../lib/feed/feedTypes';
import type {
  ExternalListService,
  ExternalListTab,
} from '../../lib/library/externalListTypes';

export type AddCatalogDbService = Exclude<FeedService, 'library' | 'provider'>;
export type AddCatalogTabId = AddCatalogDbService | 'provider';

export const SERVICE_TABS: ReadonlyArray<{id: AddCatalogTabId; label: string}> = [
  {id: 'tmdb', label: 'TMDB'},
  {id: 'trakt', label: 'Trakt'},
  {id: 'myanimelist', label: 'MyAnimeList'},
  {id: 'anilist', label: 'AniList'},
  {id: 'provider', label: 'Providers'},
];

const FALLBACK_PERSONAL_TABS: Record<
  ExternalListService,
  ReadonlyArray<{id: string; name: string}>
> = {
  trakt: [
    {id: 'watchlist', name: 'My Watchlist'},
    {id: 'favorites', name: 'My Favorites'},
    {id: 'watched', name: 'Watched'},
  ],
  anilist: [
    {id: 'Watching', name: 'Watching'},
    {id: 'Plan to watch', name: 'Plan to watch'},
    {id: 'Completed', name: 'Completed'},
    {id: 'On hold', name: 'On hold'},
    {id: 'Dropped', name: 'Dropped'},
    {id: 'Rewatching', name: 'Rewatching'},
  ],
  myanimelist: [
    {id: 'Watching', name: 'Watching'},
    {id: 'Plan to watch', name: 'Plan to watch'},
    {id: 'Completed', name: 'Completed'},
    {id: 'On hold', name: 'On hold'},
    {id: 'Dropped', name: 'Dropped'},
  ],
};

export interface AddCatalogPresetRow {
  key: string;
  title: string;
  subtitle: string;
  draft: FeedCatalogDraft;
}

export interface AddCatalogPersonalRow {
  id: string;
  name: string;
  count?: number;
  listId?: string;
  username?: string;
}

export function getPresetsForService(
  service: AddCatalogTabId,
): AddCatalogPresetRow[] {
  if (service === 'provider') return [];
  if (service === 'tmdb') {
    return TMDB_PRESET_CATALOGS.map(item => ({
      key: `tmdb-${item.preset}`,
      title: item.name,
      subtitle: item.description,
      draft: {
        name: item.name,
        service: 'tmdb',
        source: {kind: 'tmdb-preset', preset: item.preset},
        filters: item.defaultFilters as FeedCatalogFilters | undefined,
      },
    }));
  }
  if (service === 'trakt') {
    return TRAKT_PRESET_CATALOGS.map(item => ({
      key: `trakt-${item.preset}`,
      title: item.name,
      subtitle: item.description,
      draft: {
        name: `Trakt ${item.name}`,
        service: 'trakt',
        source: {kind: 'trakt-preset', preset: item.preset},
        filters: item.defaultFilters as FeedCatalogFilters | undefined,
      },
    }));
  }
  if (service === 'anilist') {
    return ANILIST_PRESET_CATALOGS.map(item => ({
      key: `anilist-${item.preset}`,
      title: item.name,
      subtitle: item.description,
      draft: {
        name: item.name,
        service: 'anilist',
        source: {kind: 'anilist-preset', preset: item.preset},
        filters: item.defaultFilters as FeedCatalogFilters | undefined,
      },
    }));
  }
  return MAL_PRESET_CATALOGS.map(item => ({
    key: `mal-${item.preset}`,
    title: item.name,
    subtitle: item.description,
    draft: {
      name: `MAL ${item.name}`,
      service: 'myanimelist',
      source: {kind: 'mal-preset', preset: item.preset},
    },
  }));
}

export function buildPersonalRows(
  service: AddCatalogTabId,
  remoteTabs: Partial<Record<ExternalListService, ExternalListTab[]>>,
): AddCatalogPersonalRow[] {
  if (service === 'tmdb' || service === 'provider') return [];
  const loaded = remoteTabs[service];
  if (loaded?.length) {
    return loaded
      .filter(tab => tab.id !== '__all__')
      .map(tab => ({
        id: tab.id,
        name: tab.name,
        count: tab.count,
        listId: tab.lazyLoader?.listId,
        username: tab.lazyLoader?.username,
      }));
  }
  return FALLBACK_PERSONAL_TABS[service].map(item => ({
    id: item.id,
    name: item.name,
  }));
}

export function personalTabDraft(
  service: ExternalListService,
  tab: AddCatalogPersonalRow,
): FeedCatalogDraft {
  const prefix = feedServiceLabel(service);
  const name = tab.name.startsWith('My ') ? tab.name : `${prefix} · ${tab.name}`;
  if (service === 'trakt') {
    return {
      name,
      service,
      source: {
        kind: 'trakt-personal',
        tabId: tab.id,
        ...(tab.listId ? {listId: tab.listId} : {}),
        ...(tab.username ? {username: tab.username} : {}),
      },
    };
  }
  if (service === 'anilist') {
    return {
      name,
      service,
      source: {kind: 'anilist-personal', tabId: tab.id},
    };
  }
  return {
    name,
    service,
    source: {kind: 'mal-personal', tabId: tab.id},
  };
}
