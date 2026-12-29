import {queryClient} from '../client';
import {
  fetchConnectedList,
  fetchImportedList,
  fetchLazyExternalTab,
  mapTraktMediaItem,
  type TraktMediaRaw,
} from '../library/externalListApi';
import {
  externalItemKey,
  type ExternalListData,
  type ExternalListItem,
  type ExternalListTab,
} from '../library/externalListTypes';
import {localLibraryItem} from '../localContent/library';
import {getItemCollectionIds} from '../storage/WatchListStorage';
import {aniList, myAnimeList} from '../tracking/anime';
import {getAnimeClientId} from '../tracking/animeAuth';
import {trakt} from '../tracking/trakt';
import {publicApi as traktPublicApi} from '../tracking/trakt/auth';
import useExternalListStore from '../zustand/externalListStore';
import useLocalContentStore from '../zustand/localContentStore';
import useWatchListStore from '../zustand/watchListStore';
import {getCurrentAnimeSeason, getNextAnimeSeason, isTraktPeriodChart} from './feedFilterOptions';
import {fetchAniListPresetPage, fetchMySequelsPage} from './aniListCatalogApi';
import {
  FeedCatalog,
  MalPresetKind,
  TraktPresetKind,
  FeedCatalogFilters,
  FeedCatalogPage,
  libraryFeedItem,
  FeedItem,
} from './feedTypes';
import {fetchProviderCatalogPage} from './providerFeedApi';
import {fetchTmdbCatalogPage} from './tmdbCatalogApi';

const FEED_PAGE_SIZE = 20;

function toExternalFeedItems(items: ExternalListItem[]): FeedItem[] {
  return items.map(item => ({kind: 'external', key: item.key, item}));
}

function paginateItems<T>(
  items: readonly T[],
  page: number,
  pageSize = FEED_PAGE_SIZE,
): {slice: T[]; hasNextPage: boolean} {
  const start = (page - 1) * pageSize;
  return {
    slice: items.slice(start, start + pageSize),
    hasNextPage: start + pageSize < items.length,
  };
}

async function resolveTabFeedPage(
  data: ExternalListData,
  desiredTabId: string | undefined,
  page: number,
): Promise<FeedCatalogPage> {
  const tab: ExternalListTab | undefined =
    (desiredTabId ? data.tabs.find(t => t.id === desiredTabId) : undefined) ??
    data.tabs.find(t => t.id === data.defaultTabId) ??
    data.tabs[0];
  if (!tab) return {items: [], page, hasNextPage: false};
  const items = tab.items ?? (tab.lazyLoader ? await fetchLazyExternalTab(tab.lazyLoader) : []);
  const {slice, hasNextPage} = paginateItems(items, page);
  return {
    items: toExternalFeedItems(slice),
    page,
    hasNextPage,
  };
}

type TraktDiscoveryEntry = TraktMediaRaw & {
  movie?: TraktMediaRaw;
  show?: TraktMediaRaw;
};

async function fetchTraktPresetSide(
  media: 'movies' | 'shows',
  preset: TraktPresetKind,
  filters: FeedCatalogFilters | undefined,
  page: number,
  limit: number,
): Promise<ExternalListItem[]> {
  const periods = {day: 'daily', week: 'weekly', month: 'monthly', year: 'yearly', all: 'all'};
  const endpoint = isTraktPeriodChart(preset)
    ? `${media}/${preset}/${periods[filters?.timePeriod ?? 'week']}`
    : `${media}/${preset}`;
  const params: string[] = [
    'extended=full,images',
    `page=${page}`,
    `limit=${limit}`,
  ];
  if (filters?.genre) params.push(`genres=${encodeURIComponent(filters.genre)}`);
  if (filters?.year) params.push(`years=${filters.year}`);
  const rows = await traktPublicApi<TraktDiscoveryEntry[]>(
    `${endpoint}?${params.join('&')}`,
  );
  const kind: 'movie' | 'series' = media === 'movies' ? 'movie' : 'series';
  return rows
    .map(entry => {
      const target = media === 'movies' ? entry.movie ?? entry : entry.show ?? entry;
      if (!target?.ids?.trakt) return null;
      return mapTraktMediaItem(kind, target);
    })
    .filter((item): item is ExternalListItem => Boolean(item));
}

async function fetchTraktPresetPage(
  preset: TraktPresetKind,
  filters: FeedCatalogFilters | undefined,
  page: number,
): Promise<FeedCatalogPage> {
  if (preset === 'boxoffice') {
    const movies = await fetchTraktPresetSide('movies', preset, undefined, 1, FEED_PAGE_SIZE);
    return {items: toExternalFeedItems(movies), page, hasNextPage: false};
  }
  const contentType = filters?.contentType ?? 'all';
  if (contentType === 'movie' || contentType === 'series') {
    const media = contentType === 'movie' ? 'movies' : 'shows';
    const items = await fetchTraktPresetSide(
      media,
      preset,
      filters,
      page,
      FEED_PAGE_SIZE,
    );
    return {
      items: toExternalFeedItems(items),
      page,
      hasNextPage: items.length >= FEED_PAGE_SIZE,
    };
  }

  const half = FEED_PAGE_SIZE / 2;
  const [movies, shows] = await Promise.all([
    fetchTraktPresetSide('movies', preset, filters, page, half),
    fetchTraktPresetSide('shows', preset, filters, page, half),
  ]);
  const combined: ExternalListItem[] = [];
  const seen = new Set<string>();
  const max = Math.max(movies.length, shows.length);
  for (let i = 0; i < max; i += 1) {
    for (const candidate of [movies[i], shows[i]]) {
      if (candidate && !seen.has(candidate.key)) {
        seen.add(candidate.key);
        combined.push(candidate);
      }
    }
  }
  return {
    items: toExternalFeedItems(combined),
    page,
    hasNextPage: movies.length >= half || shows.length >= half,
  };
}

interface MalListResponseRaw {
  data?: Array<{
    node: {
      id: number;
      title: string;
      media_type?: string;
      start_date?: string;
      mean?: number;
      num_episodes?: number;
      main_picture?: {large?: string; medium?: string};
    };
  }>;
  paging?: {next?: string};
}

async function fetchMalPresetPage(
  preset: MalPresetKind,
  filters: FeedCatalogFilters | undefined,
  page: number,
): Promise<FeedCatalogPage> {
  const clientId = getAnimeClientId('myanimelist');
  if (!clientId) {
    throw new Error('Configure a MyAnimeList client ID in Social & Tracking first.');
  }
  const offset = (page - 1) * FEED_PAGE_SIZE;
  const fields = 'media_type,start_date,mean,num_episodes';
  let url: string;
  if (preset === 'seasonal' || preset === 'next_season') {
    const current = preset === 'next_season' ? getNextAnimeSeason() : getCurrentAnimeSeason();
    const season = (filters?.season || current.season).toLowerCase();
    const year = filters?.seasonYear || filters?.year || current.seasonYear;
    url = `https://api.myanimelist.net/v2/anime/season/${year}/${season}?sort=anime_num_list_users&limit=${FEED_PAGE_SIZE}&offset=${offset}&fields=${fields}`;
  } else {
    url = `https://api.myanimelist.net/v2/anime/ranking?ranking_type=${encodeURIComponent(preset)}&limit=${FEED_PAGE_SIZE}&offset=${offset}&fields=${fields}`;
  }
  const response = await fetch(url, {
    headers: {'X-MAL-CLIENT-ID': clientId},
  });
  if (!response.ok) {
    throw new Error(`MyAnimeList request failed (${response.status}).`);
  }
  const json = (await response.json()) as MalListResponseRaw;
  const items: ExternalListItem[] = (json.data ?? []).map(({node}) => {
    const kind: 'movie' | 'series' = node.media_type === 'movie' ? 'movie' : 'series';
    const remoteId = String(node.id);
    const parsedYear = Number(node.start_date?.slice(0, 4));
    return {
      key: externalItemKey('myanimelist', kind, remoteId),
      service: 'myanimelist',
      remoteId,
      kind,
      title: node.title,
      poster: node.main_picture?.large || node.main_picture?.medium,
      year: Number.isFinite(parsedYear) && parsedYear > 0 ? parsedYear : undefined,
      rating: typeof node.mean === 'number' ? Number(node.mean.toFixed(1)) : undefined,
      totalEpisodes: node.num_episodes || undefined,
      url: `https://myanimelist.net/anime/${remoteId}`,
    };
  });
  return {
    items: toExternalFeedItems(items),
    page,
    hasNextPage: Boolean(json.paging?.next),
  };
}

export function getLibraryLocalFeedItems(collectionId: string): FeedItem[] {
  const {watchList, collections} = useWatchListStore.getState();
  const localTitles = useLocalContentStore.getState().titles;
  const all = [
    ...watchList,
    ...localTitles.filter(title => title.inLibrary !== false).map(localLibraryItem),
  ];
  const existingIds = new Set(collections.map(c => c.id));
  const filtered =
    collectionId === '__all__'
      ? all
      : all.filter(item => getItemCollectionIds(item, existingIds).includes(collectionId));
  return [...filtered].reverse().map(libraryFeedItem);
}

export function getFeedCatalogAccountScope(catalog: FeedCatalog): string {
  switch (catalog.source.kind) {
    case 'trakt-personal':
      return `trakt:${trakt.account() || 'signed-out'}`;
    case 'anilist-sequels':
    case 'anilist-personal':
      return `anilist:${aniList.account() || 'signed-out'}`;
    case 'mal-personal':
      return `myanimelist:${myAnimeList.account() || 'signed-out'}`;
    default:
      return 'public';
  }
}

export async function fetchFeedCatalogPage(
  catalog: FeedCatalog,
  page: number,
  signal?: AbortSignal,
): Promise<FeedCatalogPage> {
  const {source, filters} = catalog;

  switch (source.kind) {
    case 'tmdb-preset':
    case 'tmdb-list':
      return fetchTmdbCatalogPage(source, filters, page);

    case 'trakt-preset':
      return fetchTraktPresetPage(source.preset, filters, page);

    case 'trakt-personal': {
      if (source.listId) {
        const items = await fetchLazyExternalTab({
          kind: source.tabId.startsWith('liked:') ? 'trakt-user-list' : 'trakt-my-list',
          username: source.username,
          listId: source.listId,
          authenticated: true,
        });
        const {slice, hasNextPage} = paginateItems(items, page);
        return {items: toExternalFeedItems(slice), page, hasNextPage};
      }
      const data = await fetchConnectedList('trakt');
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'trakt-public-list': {
      const data = await fetchImportedList({
        id: catalog.id,
        service: 'trakt',
        name: catalog.name,
        target: source.target,
        createdAt: catalog.createdAt,
      });
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'anilist-preset':
      return fetchAniListPresetPage(source.preset, filters, page, signal);

    case 'anilist-sequels': {
      // Keep the same parent order while paging. A refresh starts from a fresh list.
      const list = await queryClient.fetchQuery({
        queryKey: ['feed-catalog', 'personal', 'sequel-parents', getFeedCatalogAccountScope(catalog)],
        queryFn: () => fetchConnectedList('anilist'),
        staleTime: page === 1 ? 0 : Infinity,
        retry: false,
      });
      return fetchMySequelsPage(list, page, signal);
    }

    case 'anilist-personal': {
      const data = await fetchConnectedList('anilist');
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'anilist-public-list': {
      const data = await fetchImportedList({
        id: catalog.id,
        service: 'anilist',
        name: catalog.name,
        target: {
          type: 'anilist-user',
          username: source.username,
          listFilter: source.listFilter,
        },
        createdAt: catalog.createdAt,
      });
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'mal-preset':
      return fetchMalPresetPage(source.preset, filters, page);

    case 'mal-personal': {
      const data = await fetchConnectedList('myanimelist');
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'mal-public-list': {
      const data = await fetchImportedList({
        id: catalog.id,
        service: 'myanimelist',
        name: catalog.name,
        target: {type: 'mal-user', username: source.username},
        createdAt: catalog.createdAt,
      });
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'library-continue-watching':
      // The Feed renders this row directly from the live Continue Watching store.
      return {items: [], page: 1, hasNextPage: false};

    case 'library-local':
      return {
        items: getLibraryLocalFeedItems(source.collectionId),
        page: 1,
        hasNextPage: false,
      };

    case 'library-imported': {
      const config = useExternalListStore
        .getState()
        .importedLists.find(item => item.id === source.importedListId);
      if (!config) {
        throw new Error('This imported list was removed from Library.');
      }
      const data = await fetchImportedList(config);
      return resolveTabFeedPage(data, source.tabId, page);
    }

    case 'provider-catalog':
      return fetchProviderCatalogPage(source, page, signal, filters);
  }
}
