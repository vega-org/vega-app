import {
  externalItemKey,
  type ExternalListData,
  type ExternalListItem,
} from '../library/externalListTypes';
import {
  getCurrentAnimeSeason,
  getNextAnimeSeason,
  defaultAniListSort,
} from './feedFilterOptions';
import type {
  AniListPresetKind,
  FeedCatalogFilters,
  FeedCatalogPage,
} from './feedTypes';

interface Media {
  id: number;
  idMal?: number;
  type?: string;
  isAdult?: boolean;
  status?: string;
  format?: string;
  episodes?: number;
  seasonYear?: number;
  averageScore?: number;
  popularity?: number;
  title?: {english?: string; romaji?: string};
  coverImage?: {large?: string; medium?: string};
  relations?: {edges?: Array<{relationType: string; node?: Media}>};
}

const fields = `id idMal type isAdult status format episodes seasonYear averageScore
  title{english romaji} coverImage{large medium}`;

async function queryMedia(
  query: string,
  variables: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const response = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({query, variables}),
    signal,
  });
  if (!response.ok)
    throw new Error(`AniList request failed (${response.status}).`);
  const json = (await response.json()) as {
    data?: {
      Page?: {
        media?: Media[];
        airingSchedules?: Array<{airingAt: number; episode: number; media?: Media}>;
        pageInfo?: {hasNextPage?: boolean};
      };
    };
    errors?: Array<{message: string}>;
  };
  if (json.errors?.length) throw new Error(json.errors[0].message);
  return json.data?.Page;
}

function feedItems(media: Media[]): FeedCatalogPage['items'] {
  const seen = new Set<number>();
  return media.flatMap(entry => {
    if (!entry?.id || entry.isAdult || seen.has(entry.id)) return [];
    seen.add(entry.id);
    const kind = entry.format === 'MOVIE' ? 'movie' : 'series';
    const remoteId = String(entry.id);
    const title = entry.title?.english || entry.title?.romaji || 'Untitled';
    const item: ExternalListItem = {
      key: externalItemKey('anilist', kind, remoteId),
      service: 'anilist',
      remoteId,
      malId: entry.idMal || undefined,
      kind,
      title,
      altTitle: entry.title?.romaji !== title ? entry.title?.romaji : undefined,
      poster: entry.coverImage?.large || entry.coverImage?.medium,
      year: entry.seasonYear,
      rating: entry.averageScore ? entry.averageScore / 10 : undefined,
      totalEpisodes: entry.episodes || undefined,
      url: `https://anilist.co/anime/${remoteId}`,
    };
    return [{kind: 'external' as const, key: item.key, item}];
  });
}

export async function fetchAniListPresetPage(
  preset: AniListPresetKind,
  filters: FeedCatalogFilters | undefined,
  page: number,
  signal?: AbortSignal,
): Promise<FeedCatalogPage> {
  const sequels =
    preset === 'seasonal_sequels' || preset === 'upcoming_sequels';
  const variables: Record<string, unknown> = {
    perPage: sequels ? 30 : 20,
    sort: [filters?.sortBy || defaultAniListSort(preset)],
    genre: filters?.genre,
    seasonYear: filters?.year,
  };
  if (preset === 'seasonal' || preset === 'seasonal_sequels') {
    const current = getCurrentAnimeSeason();
    variables.season = filters?.season || current.season;
    variables.seasonYear =
      filters?.seasonYear || filters?.year || current.seasonYear;
  }
  if (preset === 'next_season') Object.assign(variables, getNextAnimeSeason());
  if (preset === 'upcoming' || preset === 'upcoming_sequels')
    variables.status = 'NOT_YET_RELEASED';
  if (preset === 'airing') variables.status = 'RELEASING';
  if (preset === 'finished') variables.status = 'FINISHED';
  if (preset === 'movies') variables.formats = ['MOVIE'];
  if (preset === 'tv') variables.formats = ['TV', 'TV_SHORT'];

  const query = `query($page:Int,$perPage:Int,$sort:[MediaSort],$genre:String,$season:MediaSeason,$seasonYear:Int,$status:MediaStatus,$formats:[MediaFormat]){
    Page(page:$page,perPage:$perPage){
      pageInfo{hasNextPage}
      media(type:ANIME,isAdult:false,sort:$sort,genre:$genre,season:$season,seasonYear:$seasonYear,status:$status,format_in:$formats){
        ${fields}
        ${sequels ? 'relations{edges{relationType(version:2) node{type}}}' : ''}
      }
    }
  }`;
  // AniList exposes relations on results, not as a search argument. An empty
  // filtered page must not hide later matches or reset the next page cursor.
  for (let cursor = page; ; cursor++) {
    const data = await queryMedia(query, {...variables, page: cursor}, signal);
    const media = data?.media ?? [];
    const matches = sequels
      ? media.filter(
          entry =>
            entry.status !== 'CANCELLED' &&
            entry.relations?.edges?.some(
              edge =>
                edge.relationType === 'PREQUEL' && edge.node?.type === 'ANIME',
            ),
        )
      : media;
    const hasNextPage = !!data?.pageInfo?.hasNextPage && media.length > 0;
    if (matches.length || !hasNextPage) {
      return {
        page,
        items: feedItems(matches),
        hasNextPage,
        nextPage: cursor + 1,
      };
    }
  }
}

const sequelQuery = `query($ids:[Int]){
  Page(page:1,perPage:50){
    media(type:ANIME,isAdult:false,id_in:$ids){
      id relations{edges{relationType(version:2) node{${fields}}}}
    }
  }
}`;

export async function fetchMySequelsPage(
  list: ExternalListData,
  page: number,
  signal?: AbortSignal,
): Promise<FeedCatalogPage> {
  // Entries can appear in multiple custom lists. Use the actual watch status.
  const entries = new Map(
    list.tabs.flatMap(tab =>
      (tab.items ?? []).map(item => [Number(item.remoteId), item] as const),
    ),
  );
  const parents = [...entries.values()]
    .filter(item =>
      ['Watching', 'Completed', 'Rewatching'].includes(item.status ?? ''),
    )
    .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    .map(item => Number(item.remoteId));
  const batch = 30;
  for (let cursor = page; ; cursor++) {
    const ids = parents.slice((cursor - 1) * batch, cursor * batch);
    if (!ids.length) return {page, items: [], hasNextPage: false};
    const data = await queryMedia(sequelQuery, {ids}, signal);
    const byId = new Map(data?.media?.map(entry => [entry.id, entry]));
    const sequels = ids.flatMap(id =>
      (byId.get(id)?.relations?.edges ?? []).flatMap(edge => {
        const node = edge.node;
        if (
          edge.relationType !== 'SEQUEL' ||
          node?.type !== 'ANIME' ||
          node.isAdult !== false ||
          node.status === 'CANCELLED'
        )
          return [];
        const tracked = entries.get(node.id);
        return !tracked || tracked.status === 'Plan to watch' ? [node] : [];
      }),
    );
    const items = feedItems(sequels);
    const hasNextPage = cursor * batch < parents.length;
    if (items.length || !hasNextPage)
      return {items, page, hasNextPage, nextPage: cursor + 1};
  }
}

export async function fetchAnimeReleases(
  start: number,
  end: number,
  page: number,
  signal?: AbortSignal,
) {
  const data = await queryMedia(
    `query ($start:Int!, $end:Int!, $page:Int!) {
      Page(page:$page, perPage:50) {
        pageInfo { hasNextPage }
        airingSchedules(airingAt_greater:$start, airingAt_lesser:$end, sort:TIME) {
          airingAt episode media { ${fields} popularity }
        }
      }
    }`,
    {start: start / 1000 - 1, end: end / 1000, page},
    signal,
  );
  const items = (data?.airingSchedules ?? []).flatMap(slot => {
    if (!slot.media) return [];
    const entry = feedItems([slot.media])[0];
    if (entry?.kind !== 'external') return [];
    return [
      {
        ...entry,
        key: `${entry.key}:${slot.episode}:${slot.airingAt}`,
        airingAt: slot.airingAt * 1000,
        episode: slot.episode,
        popularity: slot.media.popularity,
      },
    ];
  });
  return {items, hasNextPage: Boolean(data?.pageInfo?.hasNextPage)};
}
