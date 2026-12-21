import {aniList, getAnimeAccessToken, myAnimeList} from '../tracking/anime';
import {getAnimeClientId} from '../tracking/animeAuth';
import {trakt} from '../tracking/trakt';
import {api as traktApi, publicApi as traktPublicApi, TraktError} from '../tracking/trakt/auth';
import {parseExternalListInput} from './externalListParser';
import {
  buildAniListUrl,
  buildMalListUrl,
  buildTraktListUrl,
  buildTraktUserUrl,
} from './externalListShare';
import {
  externalItemKey,
  type ExternalListData,
  type ExternalListItem,
  type ExternalListLazyLoader,
  type ExternalListPrivacy,
  type ExternalListService,
  type ExternalListTab,
  type ImportedListConfig,
  type ImportedListTarget,
} from './externalListTypes';

const ALL_TAB_ID = '__all__';
const MAX_CHUNKS = 10;

const ANILIST_STATUS_LABELS: Record<string, string> = {
  CURRENT: 'Watching',
  COMPLETED: 'Completed',
  PAUSED: 'On hold',
  DROPPED: 'Dropped',
  PLANNING: 'Plan to watch',
  REPEATING: 'Rewatching',
};

const MAL_STATUS_ORDER = [
  'Watching',
  'Rewatching',
  'Plan to watch',
  'On hold',
  'Completed',
  'Dropped',
] as const;

const MAL_STATUS_LABELS: Record<string, string> = {
  watching: 'Watching',
  completed: 'Completed',
  on_hold: 'On hold',
  dropped: 'Dropped',
  plan_to_watch: 'Plan to watch',
};

const ANILIST_CANONICAL_ORDER = [
  'Watching',
  'Rewatching',
  'Planning',
  'Plan to watch',
  'Paused',
  'On hold',
  'Completed',
  'Dropped',
];

function iconForListName(name: string, status?: string): string {
  const key = (status || name).toLowerCase();
  if (key.includes('watch') || key === 'current') return 'tv';
  if (key.includes('repeat') || key.includes('rewatch')) return 'fire';
  if (key.includes('plan')) return 'clock';
  if (key.includes('pause') || key.includes('hold')) return 'hourglass';
  if (key.includes('complete')) return 'check';
  if (key.includes('drop')) return 'heartbreak';
  if (key.includes('fav')) return 'heart';
  return 'bookmark';
}

function deduplicateItems(items: ExternalListItem[]): ExternalListItem[] {
  const seen = new Set<string>();
  const result: ExternalListItem[] = [];
  for (const item of items) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    result.push(item);
  }
  return result;
}

type AniListEntryRaw = {
  progress?: number;
  score?: number;
  status?: string;
  updatedAt?: number;
  media?: {
    id: number;
    format?: string;
    episodes?: number;
    seasonYear?: number;
    averageScore?: number;
    title?: {english?: string; romaji?: string; userPreferred?: string};
    coverImage?: {large?: string};
  };
};

type AniListCollectionResponse = {
  data?: {
    User?: {
      name?: string;
      mediaListOptions?: {animeList?: {sectionOrder?: string[]}};
    };
    MediaListCollection?: {
      hasNextChunk?: boolean;
      lists?: Array<{
        name: string;
        status?: string;
        entries?: AniListEntryRaw[];
      }>;
    };
  };
  errors?: Array<{message?: string; status?: number}>;
};

const ANILIST_QUERY = `query($userName:String!,$chunk:Int!){
  User(name:$userName){
    name
    mediaListOptions{animeList{sectionOrder}}
  }
  MediaListCollection(userName:$userName,type:ANIME,chunk:$chunk,perChunk:500){
    hasNextChunk
    lists{
      name
      status
      entries{
        progress
        score(format:POINT_10_DECIMAL)
        status
        updatedAt
        media{
          id
          format
          episodes
          seasonYear
          averageScore
          title{english romaji userPreferred}
          coverImage{large}
        }
      }
    }
  }
}`;

function mapAniListEntry(entry: AniListEntryRaw): ExternalListItem | undefined {
  const media = entry.media;
  if (!media?.id) return undefined;
  const kind = media.format === 'MOVIE' ? 'movie' : 'series';
  const primaryTitle =
    media.title?.english || media.title?.romaji || media.title?.userPreferred || 'Untitled';
  const romaji = media.title?.romaji;
  const altTitle = romaji && romaji !== primaryTitle ? romaji : undefined;
  const remoteId = String(media.id);
  return {
    key: externalItemKey('anilist', kind, remoteId),
    service: 'anilist',
    remoteId,
    kind,
    title: primaryTitle,
    altTitle,
    poster: media.coverImage?.large,
    year: media.seasonYear,
    rating: media.averageScore ? media.averageScore / 10 : undefined,
    userScore: entry.score || undefined,
    status: entry.status ? ANILIST_STATUS_LABELS[entry.status] : undefined,
    progress: entry.progress || undefined,
    totalEpisodes: media.episodes || undefined,
    url: `https://anilist.co/anime/${remoteId}`,
    updatedAt: entry.updatedAt ? entry.updatedAt * 1000 : undefined,
  };
}

async function fetchAniListCollection(
  username: string,
  authenticated: boolean,
  listFilter?: string,
): Promise<ExternalListData> {
  const token = authenticated ? await getAnimeAccessToken('anilist') : undefined;
  const merged = new Map<string, {status?: string; items: ExternalListItem[]}>();
  const encounteredOrder: string[] = [];
  let sectionOrder: string[] = [];
  let resolvedUser = username;

  for (let chunk = 1; chunk <= MAX_CHUNKS; chunk++) {
    const response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? {Authorization: `Bearer ${token}`} : {}),
      },
      body: JSON.stringify({
        query: ANILIST_QUERY,
        variables: {userName: username, chunk},
      }),
    });
    const payload = (await response.json().catch(() => ({}))) as AniListCollectionResponse;
    if (!response.ok || payload.errors?.length) {
      const error = payload.errors?.[0];
      if (response.status === 401) {
        throw new Error('Please disconnect and reconnect your AniList account.');
      }
      if (response.status === 404 || error?.status === 404 || /not found/i.test(error?.message || '')) {
        throw new Error('AniList user not found.');
      }
      if (response.status === 403 || error?.status === 403 || /private/i.test(error?.message || '')) {
        throw new Error('This AniList list is private.');
      }
      throw new Error(error?.message || `AniList request failed (${response.status}).`);
    }

    if (chunk === 1) {
      resolvedUser = payload.data?.User?.name || username;
      sectionOrder = payload.data?.User?.mediaListOptions?.animeList?.sectionOrder ?? [];
    }

    const collection = payload.data?.MediaListCollection;
    for (const list of collection?.lists ?? []) {
      const items = (list.entries ?? []).flatMap(entry => {
        const mapped = mapAniListEntry(entry);
        return mapped ? [mapped] : [];
      });
      const existing = merged.get(list.name);
      if (existing) {
        existing.items.push(...items);
      } else {
        encounteredOrder.push(list.name);
        merged.set(list.name, {status: list.status, items});
      }
    }
    if (!collection?.hasNextChunk) break;
  }

  const orderedNames = [...encounteredOrder].sort((a, b) => {
    const orderA = sectionOrder.indexOf(a);
    const orderB = sectionOrder.indexOf(b);
    if (orderA !== -1 || orderB !== -1) {
      if (orderA === -1) return 1;
      if (orderB === -1) return -1;
      return orderA - orderB;
    }
    const canonA = ANILIST_CANONICAL_ORDER.indexOf(a);
    const canonB = ANILIST_CANONICAL_ORDER.indexOf(b);
    if (canonA !== -1 || canonB !== -1) {
      if (canonA === -1) return 1;
      if (canonB === -1) return -1;
      return canonA - canonB;
    }
    return encounteredOrder.indexOf(a) - encounteredOrder.indexOf(b);
  });

  const matchingNames = listFilter
    ? orderedNames.filter(name => name.toLowerCase() === listFilter.toLowerCase())
    : orderedNames;

  if (listFilter && matchingNames.length === 0) {
    throw new Error(`List "${listFilter}" was not found for @${resolvedUser}.`);
  }

  const listTabs: ExternalListTab[] = matchingNames.map(name => {
    const group = merged.get(name)!;
    const items = deduplicateItems(group.items);
    return {
      id: name,
      name,
      icon: iconForListName(name, group.status),
      count: items.length,
      items,
      shareUrl: buildAniListUrl(resolvedUser, name),
    };
  });

  if (listTabs.length === 0) {
    return {
      tabs: [{
        id: ALL_TAB_ID,
        name: 'All',
        icon: 'list',
        count: 0,
        items: [],
        shareUrl: buildAniListUrl(resolvedUser),
      }],
      defaultTabId: ALL_TAB_ID,
    };
  }

  if (listTabs.length === 1) {
    return {tabs: listTabs, defaultTabId: listTabs[0].id};
  }

  const allItems = deduplicateItems(listTabs.flatMap(tab => tab.items ?? []));
  return {
    tabs: [
      {
        id: ALL_TAB_ID,
        name: 'All',
        icon: 'list',
        count: allItems.length,
        items: allItems,
        shareUrl: buildAniListUrl(resolvedUser),
      },
      ...listTabs,
    ],
    defaultTabId: ALL_TAB_ID,
  };
}

type MalListEntryRaw = {
  node: {
    id: number;
    title: string;
    main_picture?: {large?: string; medium?: string};
    alternative_titles?: {en?: string};
    start_date?: string;
    mean?: number;
    num_episodes?: number;
    media_type?: string;
  };
  list_status?: {
    status?: string;
    score?: number;
    num_episodes_watched?: number;
    is_rewatching?: boolean;
    updated_at?: string;
  };
};

type MalListResponse = {
  data?: MalListEntryRaw[];
  paging?: {next?: string};
};

async function fetchMalAnimeList(
  usernameOrMe: string,
  authenticated: boolean,
): Promise<ExternalListData> {
  const headers: Record<string, string> = {};
  if (authenticated) {
    headers.Authorization = `Bearer ${await getAnimeAccessToken('myanimelist')}`;
  } else {
    const clientId = getAnimeClientId('myanimelist');
    if (!clientId) {
      throw new Error('MyAnimeList client ID is required to load public lists.');
    }
    headers['X-MAL-CLIENT-ID'] = clientId;
  }

  const userSegment = usernameOrMe === '@me' ? '@me' : encodeURIComponent(usernameOrMe);
  let nextUrl: string | undefined =
    `https://api.myanimelist.net/v2/users/${userSegment}/animelist?fields=list_status,media_type,start_date,mean,num_episodes,alternative_titles&limit=1000&sort=list_updated_at`;
  const entries: MalListEntryRaw[] = [];

  for (let page = 0; page < MAX_CHUNKS && nextUrl; page++) {
    const response = await fetch(nextUrl, {headers});
    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('Please disconnect and reconnect your MyAnimeList account.');
      }
      if (response.status === 403) {
        throw new Error('This MyAnimeList list is private.');
      }
      if (response.status === 404) {
        throw new Error('MyAnimeList user not found.');
      }
      throw new Error(`MyAnimeList request failed (${response.status}).`);
    }
    const pageData = (await response.json()) as MalListResponse;
    entries.push(...(pageData.data ?? []));
    const candidate = pageData.paging?.next;
    nextUrl = candidate && candidate.startsWith('https://api.myanimelist.net/') ? candidate : undefined;
  }

  const grouped = new Map<string, ExternalListItem[]>();
  const allItems: ExternalListItem[] = [];

  for (const raw of entries) {
    const node = raw.node;
    if (!node?.id) continue;
    const remoteId = String(node.id);
    const kind = node.media_type === 'movie' ? 'movie' : 'series';
    const statusLabel = raw.list_status?.is_rewatching
      ? 'Rewatching'
      : (raw.list_status?.status && MAL_STATUS_LABELS[raw.list_status.status]) || 'Plan to watch';
    const alt = node.alternative_titles?.en?.trim();
    const item: ExternalListItem = {
      key: externalItemKey('myanimelist', kind, remoteId),
      service: 'myanimelist',
      remoteId,
      kind,
      title: node.title,
      altTitle: alt && alt !== node.title ? alt : undefined,
      poster: node.main_picture?.large || node.main_picture?.medium,
      year: Number(node.start_date?.slice(0, 4)) || undefined,
      rating: node.mean,
      userScore: raw.list_status?.score || undefined,
      status: statusLabel,
      progress: raw.list_status?.num_episodes_watched || undefined,
      totalEpisodes: node.num_episodes || undefined,
      url: `https://myanimelist.net/anime/${remoteId}`,
      updatedAt: raw.list_status?.updated_at ? Date.parse(raw.list_status.updated_at) || undefined : undefined,
    };
    allItems.push(item);
    const bucket = grouped.get(statusLabel) ?? [];
    bucket.push(item);
    grouped.set(statusLabel, bucket);
  }

  const resolvedUser = usernameOrMe === '@me' ? myAnimeList.account() : usernameOrMe;
  const uniqueAll = deduplicateItems(allItems);
  const statusTabs: ExternalListTab[] = [];
  for (const status of MAL_STATUS_ORDER) {
    const items = grouped.get(status);
    if (!items?.length) continue;
    statusTabs.push({
      id: status,
      name: status,
      icon: iconForListName(status),
      count: items.length,
      items: deduplicateItems(items),
      shareUrl: resolvedUser ? buildMalListUrl(resolvedUser, status) : undefined,
    });
  }

  return {
    tabs: [
      {
        id: ALL_TAB_ID,
        name: 'All',
        icon: 'list',
        count: uniqueAll.length,
        items: uniqueAll,
        shareUrl: resolvedUser ? buildMalListUrl(resolvedUser) : undefined,
      },
      ...statusTabs,
    ],
    defaultTabId: ALL_TAB_ID,
  };
}

export type TraktMediaRaw = {
  ids: {trakt: number; slug?: string; imdb?: string; tmdb?: number};
  title: string;
  year?: number;
  rating?: number;
  status?: string;
  aired_episodes?: number;
  images?: {poster?: string[]};
};

type TraktEntryRaw = {
  type?: string;
  listed_at?: string;
  last_watched_at?: string;
  last_updated_at?: string;
  movie?: TraktMediaRaw;
  show?: TraktMediaRaw;
};

type TraktListSummary = {
  name: string;
  item_count?: number;
  privacy?: ExternalListPrivacy;
  ids: {trakt: number; slug?: string};
  user?: {username?: string; ids?: {slug?: string}};
};

type TraktLikedListRaw = {
  list?: TraktListSummary;
};

export function traktPoster(media: TraktMediaRaw): string | undefined {
  const poster = media.images?.poster?.[0];
  if (poster) return `https://${poster.replace(/^https?:\/\//, '')}`;
  if (media.ids.imdb && /^tt\d+$/.test(media.ids.imdb)) {
    return `https://images.metahub.space/poster/small/${media.ids.imdb}/img`;
  }
  return undefined;
}

export function traktWebUrl(kind: 'movie' | 'series', id: number, slug?: string): string {
  if (slug) return `https://trakt.tv/${kind === 'movie' ? 'movies' : 'shows'}/${slug}`;
  return `https://trakt.tv/search/trakt/${id}?id_type=${kind === 'movie' ? 'movie' : 'show'}`;
}

export function mapTraktMediaItem(
  kind: 'movie' | 'series',
  media: TraktMediaRaw,
  updatedAt?: number,
): ExternalListItem {
  const remoteId = String(media.ids.trakt);
  return {
    key: externalItemKey('trakt', kind, remoteId),
    service: 'trakt',
    remoteId,
    kind,
    title: media.title,
    poster: traktPoster(media),
    year: media.year,
    rating: media.rating,
    status: media.status,
    totalEpisodes: media.aired_episodes,
    url: traktWebUrl(kind, media.ids.trakt, media.ids.slug),
    imdbId: media.ids.imdb,
    tmdbId: media.ids.tmdb,
    updatedAt,
  };
}

function mapTraktEntries(entries: TraktEntryRaw[]): ExternalListItem[] {
  const seen = new Set<string>();
  const items: ExternalListItem[] = [];
  for (const entry of entries) {
    if (entry.type === 'person') continue;
    const isMovie = Boolean(entry.movie) && (!entry.show || entry.type === 'movie');
    const kind: 'movie' | 'series' = isMovie ? 'movie' : 'series';
    const media = isMovie ? entry.movie : entry.show;
    if (!media?.ids?.trakt) continue;
    const stamp = entry.listed_at || entry.last_watched_at || entry.last_updated_at;
    const mapped = mapTraktMediaItem(kind, media, stamp ? Date.parse(stamp) || undefined : undefined);
    if (seen.has(mapped.key)) continue;
    seen.add(mapped.key);
    items.push(mapped);
  }
  return items;
}

function mapTraktError(error: unknown, notFoundMessage: string, privateMessage: string): Error {
  if (error instanceof TraktError) {
    if (error.status === 404) return new Error(notFoundMessage);
    if (error.status === 403 || error.status === 401) return new Error(privateMessage);
  }
  return error instanceof Error ? error : new Error(String(error));
}

export function traktRemovalPath(tab: ExternalListTab): string | undefined {
  if (tab.id === 'watchlist' || tab.id === 'favorites') return 'sync/' + tab.id + '/remove';
  if (tab.lazyLoader?.kind === 'trakt-my-list' && tab.lazyLoader.listId) {
    return 'users/me/lists/' + encodeURIComponent(tab.lazyLoader.listId) + '/items/remove';
  }
}

export async function removeTraktItems(account: string, tab: ExternalListTab, items: ExternalListItem[]) {
  const path = traktRemovalPath(tab);
  if (!path || !account || trakt.account() !== account) {
    throw new Error('Reopen your Trakt list and try again.');
  }
  const movies: {ids: {trakt: number}}[] = [];
  const shows: typeof movies = [];
  for (const item of items) {
    const id = Number(item.remoteId);
    if (item.service !== 'trakt' || !Number.isSafeInteger(id) || id <= 0) {
      throw new Error('A selected title has no valid Trakt ID.');
    }
    const group = item.kind === 'movie' ? movies : shows;
    group.push({ids: {trakt: id}});
  }
  if (!items.length) return;
  const result = await traktApi<{deleted?: {movies?: number; shows?: number}}>(path, {movies, shows});
  if ((result.deleted?.movies ?? 0) !== movies.length || (result.deleted?.shows ?? 0) !== shows.length) {
    throw new Error('Trakt could not confirm every removal. Check the list before retrying.');
  }
}

function buildTraktCustomTab(
  prefix: string,
  list: TraktListSummary,
  loader: ExternalListLazyLoader,
  icon: string,
  shareUrl?: string,
): ExternalListTab {
  const id = list.ids.slug || String(list.ids.trakt);
  return {
    id: `${prefix}:${id}`,
    name: list.name,
    icon,
    count: list.item_count,
    lazyLoader: loader,
    shareUrl,
    privacy: list.privacy,
  };
}

async function fetchConnectedTraktLists(): Promise<ExternalListData> {
  const settled = await Promise.allSettled([
    traktApi<TraktEntryRaw[]>('users/me/watchlist?extended=full,images'),
    traktApi<TraktEntryRaw[]>('users/me/favorites?extended=full,images'),
    traktApi<TraktEntryRaw[]>('sync/watched/shows?extended=full,images'),
    traktApi<TraktEntryRaw[]>('sync/watched/movies?extended=full,images'),
    traktApi<TraktListSummary[]>('users/me/lists'),
    traktApi<TraktLikedListRaw[]>('users/likes/lists?limit=25'),
  ]);

  for (const result of settled) {
    if (result.status === 'rejected' && result.reason instanceof TraktError && result.reason.status === 401) {
      throw result.reason;
    }
  }
  if (settled.every(result => result.status === 'rejected')) {
    const first = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    throw first?.reason instanceof Error ? first.reason : new Error('Could not load Trakt lists.');
  }

  const valueOf = <T,>(index: number, fallback: T): T => {
    const item = settled[index];
    return item.status === 'fulfilled' ? (item.value as T) : fallback;
  };

  const watchlistItems = mapTraktEntries(valueOf(0, []));
  const favoritesItems = mapTraktEntries(valueOf(1, []));
  const watchedItems = mapTraktEntries([
    ...valueOf<TraktEntryRaw[]>(2, []),
    ...valueOf<TraktEntryRaw[]>(3, []),
  ]).sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  const personalLists = valueOf<TraktListSummary[]>(4, []);
  const likedLists = valueOf<TraktLikedListRaw[]>(5, []);
  const ownerSlug =
    personalLists.find(list => list?.user?.ids?.slug)?.user?.ids?.slug || trakt.account();

  const tabs: ExternalListTab[] = [
    {
      id: 'watchlist',
      name: 'Watchlist',
      icon: 'bookmark',
      count: watchlistItems.length,
      items: watchlistItems,
      shareUrl: ownerSlug ? buildTraktUserUrl(ownerSlug, 'watchlist') : undefined,
    },
  ];
  if (favoritesItems.length > 0) {
    tabs.push({
      id: 'favorites',
      name: 'Favorites',
      icon: 'heart',
      count: favoritesItems.length,
      items: favoritesItems,
      shareUrl: ownerSlug ? buildTraktUserUrl(ownerSlug, 'favorites') : undefined,
    });
  }
  if (watchedItems.length > 0) {
    tabs.push({
      id: 'watched',
      name: 'Watched',
      icon: 'check',
      count: watchedItems.length,
      items: watchedItems,
      shareUrl: ownerSlug ? buildTraktUserUrl(ownerSlug, 'history') : undefined,
    });
  }

  const seenTraktIds = new Set<number>();
  for (const list of personalLists) {
    if (!list?.ids?.trakt) continue;
    seenTraktIds.add(list.ids.trakt);
    const listId = list.ids.slug || String(list.ids.trakt);
    const owner = list.user?.ids?.slug || list.user?.username || ownerSlug;
    tabs.push(
      buildTraktCustomTab(
        'list',
        list,
        {kind: 'trakt-my-list', listId, authenticated: true},
        'list',
        buildTraktListUrl(listId, owner),
      ),
    );
  }

  for (const entry of likedLists) {
    const list = entry?.list;
    if (!list?.ids?.trakt || seenTraktIds.has(list.ids.trakt)) continue;
    seenTraktIds.add(list.ids.trakt);
    const owner = list.user?.ids?.slug || list.user?.username;
    const listId = owner ? list.ids.slug || String(list.ids.trakt) : String(list.ids.trakt);
    const loader: ExternalListLazyLoader = owner
      ? {kind: 'trakt-user-list', username: owner, listId, authenticated: true}
      : {kind: 'trakt-public-list', listId, authenticated: true};
    tabs.push(
      buildTraktCustomTab('liked', list, loader, 'thumbsup', buildTraktListUrl(listId, owner)),
    );
  }

  return {tabs, defaultTabId: 'watchlist'};
}

function buildTraktSingleListTabs(items: ExternalListItem[], shareUrl?: string): ExternalListData {
  const movies = items.filter(item => item.kind === 'movie');
  const shows = items.filter(item => item.kind === 'series');
  const tabs: ExternalListTab[] = [
    {id: ALL_TAB_ID, name: 'All', icon: 'list', count: items.length, items, shareUrl},
  ];
  if (movies.length > 0 && shows.length > 0) {
    tabs.push({id: 'movies', name: 'Movies', icon: 'film', count: movies.length, items: movies, shareUrl});
    tabs.push({id: 'shows', name: 'Shows', icon: 'tv', count: shows.length, items: shows, shareUrl});
  }
  return {tabs, defaultTabId: ALL_TAB_ID};
}

async function fetchImportedTraktTarget(
  target: Extract<ImportedListTarget, {type: 'trakt-user' | 'trakt-user-list' | 'trakt-list-id'}>,
): Promise<{data: ExternalListData; resolvedName?: string}> {
  if (target.type === 'trakt-user') {
    const user = encodeURIComponent(target.username);
    const [watchlistRes, listsRes] = await Promise.allSettled([
      traktPublicApi<TraktEntryRaw[]>(`users/${user}/watchlist?extended=full,images`),
      traktPublicApi<TraktListSummary[]>(`users/${user}/lists`),
    ]);
    if (watchlistRes.status === 'rejected' && listsRes.status === 'rejected') {
      throw mapTraktError(watchlistRes.reason, 'Trakt user not found.', 'This Trakt profile is private.');
    }
    const watchlistItems = watchlistRes.status === 'fulfilled' ? mapTraktEntries(watchlistRes.value) : [];
    const customLists = listsRes.status === 'fulfilled' ? listsRes.value : [];
    const tabs: ExternalListTab[] = [
      {
        id: 'watchlist',
        name: 'Watchlist',
        icon: 'bookmark',
        count: watchlistItems.length,
        items: watchlistItems,
        shareUrl: buildTraktUserUrl(target.username, 'watchlist'),
      },
      ...customLists
        .filter(list => Boolean(list?.ids?.trakt))
        .map(list => {
          const listId = list.ids.slug || String(list.ids.trakt);
          const owner = list.user?.ids?.slug || list.user?.username || target.username;
          return buildTraktCustomTab(
            'list',
            list,
            {
              kind: 'trakt-user-list',
              username: target.username,
              listId,
              authenticated: false,
            },
            'list',
            buildTraktListUrl(listId, owner),
          );
        }),
    ];
    return {data: {tabs, defaultTabId: 'watchlist'}};
  }

  const basePath =
    target.type === 'trakt-user-list'
      ? `users/${encodeURIComponent(target.username)}/lists/${encodeURIComponent(target.listSlug)}`
      : `lists/${encodeURIComponent(target.listId)}`;

  try {
    const [meta, itemsRaw] = await Promise.all([
      traktPublicApi<TraktListSummary>(basePath).catch(() => undefined),
      traktPublicApi<TraktEntryRaw[]>(`${basePath}/items?extended=full,images`),
    ]);
    const shareUrl =
      target.type === 'trakt-user-list'
        ? buildTraktListUrl(target.listSlug, target.username)
        : meta?.user?.ids?.slug && meta?.ids?.slug
          ? buildTraktListUrl(meta.ids.slug, meta.user.ids.slug)
          : buildTraktListUrl(target.listId);
    return {
      data: buildTraktSingleListTabs(mapTraktEntries(itemsRaw), shareUrl),
      resolvedName: meta?.name?.trim() || undefined,
    };
  } catch (error) {
    throw mapTraktError(error, 'Trakt list not found.', 'This Trakt list is private.');
  }
}

export async function fetchLazyExternalTab(
  loader: ExternalListLazyLoader,
): Promise<ExternalListItem[]> {
  const call = loader.authenticated ? traktApi : traktPublicApi;
  if (loader.kind === 'trakt-my-list') {
    const raw = await call<TraktEntryRaw[]>(`users/me/lists/${encodeURIComponent(loader.listId)}/items?extended=full,images`);
    return mapTraktEntries(raw);
  }
  if (loader.kind === 'trakt-user-list') {
    const raw = await call<TraktEntryRaw[]>(
      `users/${encodeURIComponent(loader.username || '')}/lists/${encodeURIComponent(loader.listId)}/items?extended=full,images`,
    );
    return mapTraktEntries(raw);
  }
  const raw = await call<TraktEntryRaw[]>(`lists/${encodeURIComponent(loader.listId)}/items?extended=full,images`);
  return mapTraktEntries(raw);
}

export async function fetchConnectedList(
  service: ExternalListService,
): Promise<ExternalListData> {
  if (service === 'trakt') {
    if (!trakt.account()) throw new Error('Connect Trakt in Social & Tracking first.');
    return fetchConnectedTraktLists();
  }
  if (service === 'myanimelist') {
    if (!myAnimeList.account()) throw new Error('Connect MyAnimeList in Social & Tracking first.');
    return fetchMalAnimeList('@me', true);
  }
  const username = aniList.account();
  if (!username) throw new Error('Connect AniList in Social & Tracking first.');
  return fetchAniListCollection(username, true);
}

async function fetchImportedTarget(
  target: ImportedListTarget,
): Promise<{data: ExternalListData; resolvedName?: string}> {
  if (target.type === 'anilist-user') {
    return {
      data: await fetchAniListCollection(target.username, false, target.listFilter),
    };
  }
  if (target.type === 'mal-user') {
    return {data: await fetchMalAnimeList(target.username, false)};
  }
  return fetchImportedTraktTarget(target);
}

export async function fetchImportedList(
  config: ImportedListConfig,
): Promise<ExternalListData> {
  const result = await fetchImportedTarget(config.target);
  return result.data;
}

export async function previewAndResolveImport(
  service: ExternalListService,
  rawInput: string,
  customName?: string,
): Promise<{
  configDraft: Omit<ImportedListConfig, 'id' | 'createdAt'>;
  initialData: ExternalListData;
}> {
  const parsed = parseExternalListInput(service, rawInput);
  const {data, resolvedName} = await fetchImportedTarget(parsed.target);
  const trimmedName = customName?.trim();
  return {
    configDraft: {
      service: parsed.service,
      name: trimmedName || resolvedName || parsed.defaultName,
      subtitle: parsed.subtitle,
      target: parsed.target,
    },
    initialData: data,
  };
}
