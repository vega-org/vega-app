import {getEmbeddedAppExtra} from '../appBuildConfig';
import {externalItemKey} from '../library/externalListTypes';
import {settingsStorage} from '../storage/SettingsStorage';
import {resolveTmdbGenreId} from './feedFilterOptions';
import type {
  FeedCatalogFilters,
  FeedCatalogPage,
  FeedCatalogSource,
  FeedItem,
} from './feedTypes';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';
const LIST_PAGE_SIZE = 20;

interface TmdbMediaRaw {
  id: number;
  media_type?: 'movie' | 'tv' | 'person';
  title?: string;
  name?: string;
  original_title?: string;
  original_name?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
  overview?: string;
  release_date?: string;
  first_air_date?: string;
  vote_average?: number;
  popularity?: number;
}

interface TmdbPagedResponse {
  page?: number;
  total_pages?: number;
  results?: TmdbMediaRaw[];
}

interface TmdbListResponse {
  id?: number | string;
  name?: string;
  page?: number;
  total_pages?: number;
  items?: TmdbMediaRaw[];
  results?: TmdbMediaRaw[];
}

export function getOptionalTmdbApiKey(): string {
  return (
    settingsStorage.getTmdbApiKey() ||
    String(getEmbeddedAppExtra().tmdbApiKey || '').trim()
  );
}

function requireTmdbKey(): string {
  const key = getOptionalTmdbApiKey();
  if (!key) {
    throw new Error('Add a TMDB API key in Settings → Preferences to load TMDB catalogs.');
  }
  return key;
}

async function fetchTmdbJson<T>(pathAndQuery: string, signal?: AbortSignal): Promise<T> {
  const apiKey = requireTmdbKey();
  const separator = pathAndQuery.includes('?') ? '&' : '?';
  const response = await fetch(
    `${TMDB_BASE}${pathAndQuery}${separator}api_key=${encodeURIComponent(apiKey)}`,
    signal ? {signal} : undefined,
  );
  if (!response.ok) {
    if (response.status === 401) {
      throw new Error('Invalid TMDB API key. Check Settings → Preferences.');
    }
    if (response.status === 404) {
      throw new Error('TMDB catalog or list not found.');
    }
    throw new Error(`TMDB request failed (${response.status}).`);
  }
  return response.json() as Promise<T>;
}

function mapTmdbItem(
  raw: TmdbMediaRaw,
  fallbackMediaType?: 'movie' | 'tv',
): FeedItem | null {
  if (!raw?.id || raw.media_type === 'person') return null;
  const mediaType: 'movie' | 'tv' =
    raw.media_type === 'tv' || raw.media_type === 'movie'
      ? raw.media_type
      : fallbackMediaType ?? (raw.first_air_date || raw.name ? 'tv' : 'movie');
  const title = raw.title || raw.name || raw.original_title || raw.original_name;
  if (!title) return null;
  const kind: 'movie' | 'series' = mediaType === 'tv' ? 'series' : 'movie';
  const remoteId = String(raw.id);
  const dateText = mediaType === 'tv' ? raw.first_air_date : raw.release_date;
  const parsedYear = Number(dateText?.slice(0, 4));
  const key = externalItemKey('tmdb', kind, remoteId);
  return {
    kind: 'external',
    key,
    item: {
      key,
      service: 'tmdb',
      remoteId,
      kind,
      title,
      poster: raw.poster_path ? `${TMDB_POSTER_BASE}${raw.poster_path}` : undefined,
      background: raw.backdrop_path ? `${TMDB_BACKDROP_BASE}${raw.backdrop_path}` : undefined,
      description: raw.overview || undefined,
      year: Number.isFinite(parsedYear) && parsedYear > 0 ? parsedYear : undefined,
      rating:
        typeof raw.vote_average === 'number' && raw.vote_average > 0
          ? Number(raw.vote_average.toFixed(1))
          : undefined,
      url: `https://www.themoviedb.org/${mediaType}/${remoteId}`,
      tmdbId: raw.id,
    },
  };
}

function buildDiscoverQuery(
  mediaType: 'movie' | 'tv',
  preset: string,
  filters: FeedCatalogFilters | undefined,
  page: number,
): string {
  const params: string[] = [`page=${page}`, 'include_adult=false'];
  const genreId = resolveTmdbGenreId(filters?.genre, mediaType);
  if (genreId) params.push(`with_genres=${genreId}`);
  if (filters?.year) {
    params.push(
      mediaType === 'tv'
        ? `first_air_date_year=${filters.year}`
        : `primary_release_year=${filters.year}`,
    );
  }
  if (filters?.language) {
    params.push(`with_original_language=${encodeURIComponent(filters.language)}`);
  }

  let sortBy = filters?.sortBy;
  if (sortBy === 'primary_release_date.desc' && mediaType === 'tv') {
    sortBy = 'first_air_date.desc';
  }
  if (!sortBy) {
    sortBy = preset === 'top_rated' ? 'vote_average.desc' : 'popularity.desc';
  }
  params.push(`sort_by=${encodeURIComponent(sortBy)}`);
  if (sortBy === 'vote_average.desc') {
    params.push('vote_count.gte=200');
  }

  const today = new Date().toISOString().slice(0, 10);
  if (['new_movies', 'new_series', 'upcoming_series'].includes(preset)) {
    const day = (offset: number) =>
      new Date(Date.parse(today) + offset * 86400000).toISOString().slice(0, 10);
    const field = mediaType === 'tv' ? 'first_air_date' : 'primary_release_date';
    const upcoming = preset === 'upcoming_series';
    params.push(`${field}.gte=${day(upcoming ? 1 : -29)}`, `${field}.lte=${day(upcoming ? 30 : 0)}`);
  } else if (preset === 'upcoming' && mediaType === 'movie') {
    params.push(`primary_release_date.gte=${today}`);
  } else if (preset === 'now_playing' && mediaType === 'movie') {
    params.push('with_release_type=2|3');
  } else if (preset === 'airing_today' && mediaType === 'tv') {
    params.push(`air_date.gte=${today}`, `air_date.lte=${today}`);
  } else if (preset === 'on_the_air' && mediaType === 'tv') {
    params.push(`air_date.gte=${today}`);
  }

  return `/discover/${mediaType}?${params.join('&')}`;
}

function hasExtraDiscoveryFilters(filters?: FeedCatalogFilters): boolean {
  return Boolean(filters?.genre || filters?.year || filters?.language || filters?.sortBy);
}

async function fetchSingleMediaPreset(
  mediaType: 'movie' | 'tv',
  preset: string,
  filters: FeedCatalogFilters | undefined,
  page: number,
): Promise<{items: FeedItem[]; hasNextPage: boolean}> {
  let path: string;
  if (['discover', 'new_movies', 'new_series', 'upcoming_series'].includes(preset) || hasExtraDiscoveryFilters(filters)) {
    path = buildDiscoverQuery(mediaType, preset, filters, page);
  } else if (preset === 'top_rated') {
    path = `/${mediaType}/top_rated?page=${page}`;
  } else if (preset === 'upcoming' && mediaType === 'movie') {
    path = `/movie/upcoming?page=${page}`;
  } else if (preset === 'now_playing' && mediaType === 'movie') {
    path = `/movie/now_playing?page=${page}`;
  } else if (preset === 'airing_today' && mediaType === 'tv') {
    path = `/tv/airing_today?page=${page}`;
  } else if (preset === 'on_the_air' && mediaType === 'tv') {
    path = `/tv/on_the_air?page=${page}`;
  } else {
    path = `/${mediaType}/popular?page=${page}`;
  }

  const json = await fetchTmdbJson<TmdbPagedResponse>(path);
  const items = (json.results ?? [])
    .map(raw => mapTmdbItem(raw, mediaType))
    .filter((item): item is FeedItem => Boolean(item));
  const totalPages = typeof json.total_pages === 'number' ? json.total_pages : 1;
  return {items, hasNextPage: page < totalPages};
}

function interleaveFeedItems(a: FeedItem[], b: FeedItem[]): FeedItem[] {
  const merged: FeedItem[] = [];
  const seen = new Set<string>();
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i += 1) {
    for (const candidate of [a[i], b[i]]) {
      if (candidate && !seen.has(candidate.key)) {
        seen.add(candidate.key);
        merged.push(candidate);
      }
    }
  }
  return merged;
}

export function parseTmdbListInput(rawInput: string): {
  listId: string;
  defaultName: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new Error('Enter a TMDB list URL or numeric list ID.');
  }
  const urlMatch = trimmed.match(/themoviedb\.org\/list\/(\d+)/i);
  if (urlMatch) {
    return {listId: urlMatch[1], defaultName: `TMDB List #${urlMatch[1]}`};
  }
  const idMatch = trimmed.match(/^(\d+)$/);
  if (idMatch) {
    return {listId: idMatch[1], defaultName: `TMDB List #${idMatch[1]}`};
  }
  throw new Error('Enter a TMDB list URL (themoviedb.org/list/...) or numeric list ID.');
}

async function fetchTmdbListPage(
  listId: string,
  page: number,
): Promise<FeedCatalogPage & {resolvedName?: string}> {
  const json = await fetchTmdbJson<TmdbListResponse>(
    `/list/${encodeURIComponent(listId)}?page=${page}`,
  );
  const rawList = Array.isArray(json.items) ? json.items : json.results ?? [];
  const mapped = rawList
    .map(raw => mapTmdbItem(raw))
    .filter((item): item is FeedItem => Boolean(item));

  if (typeof json.total_pages === 'number') {
    return {
      items: mapped,
      page,
      hasNextPage: page < json.total_pages,
      resolvedName: json.name?.trim() || undefined,
    };
  }

  const start = (page - 1) * LIST_PAGE_SIZE;
  const sliced = mapped.slice(start, start + LIST_PAGE_SIZE);
  return {
    items: sliced,
    page,
    hasNextPage: start + LIST_PAGE_SIZE < mapped.length,
    resolvedName: json.name?.trim() || undefined,
  };
}

export async function previewTmdbPublicList(
  rawInput: string,
): Promise<{listId: string; defaultName: string; resolvedName?: string}> {
  const parsed = parseTmdbListInput(rawInput);
  const result = await fetchTmdbListPage(parsed.listId, 1);
  return {
    listId: parsed.listId,
    defaultName: parsed.defaultName,
    resolvedName: result.resolvedName,
  };
}

export async function searchTmdbTitles(
  query: string,
  page = 1,
  signal?: AbortSignal,
): Promise<FeedCatalogPage> {
  const trimmed = query.trim();
  if (!trimmed) {
    return {items: [], page: 1, hasNextPage: false};
  }
  const json = await fetchTmdbJson<TmdbPagedResponse>(
    `/search/multi?query=${encodeURIComponent(trimmed)}&include_adult=false&page=${page}`,
    signal,
  );
  const items = (json.results ?? [])
    .map(raw => mapTmdbItem(raw))
    .filter((item): item is FeedItem => Boolean(item));
  const totalPages = typeof json.total_pages === 'number' ? json.total_pages : 1;
  return {
    items,
    page,
    hasNextPage: page < totalPages,
  };
}

export async function fetchTmdbCatalogPage(
  source: Extract<FeedCatalogSource, {kind: 'tmdb-preset' | 'tmdb-list'}>,
  filters: FeedCatalogFilters | undefined,
  page: number,
): Promise<FeedCatalogPage> {
  if (source.kind === 'tmdb-list') {
    const result = await fetchTmdbListPage(source.listId, page);
    return {items: result.items, page: result.page, hasNextPage: result.hasNextPage};
  }

  const preset = source.preset;
  const contentType = filters?.contentType ?? 'all';

  if (preset === 'trending') {
    const mediaSegment =
      contentType === 'movie' ? 'movie' : contentType === 'series' ? 'tv' : 'all';
    const timeWindow = filters?.timePeriod === 'day' ? 'day' : 'week';
    const json = await fetchTmdbJson<TmdbPagedResponse>(
      `/trending/${mediaSegment}/${timeWindow}?page=${page}`,
    );
    const items = (json.results ?? [])
      .map(raw =>
        mapTmdbItem(raw, mediaSegment === 'all' ? undefined : mediaSegment),
      )
      .filter((item): item is FeedItem => Boolean(item));
    const totalPages = typeof json.total_pages === 'number' ? json.total_pages : 1;
    return {items, page, hasNextPage: page < totalPages};
  }

  if (preset === 'upcoming' || preset === 'now_playing' || preset === 'new_movies') {
    const result = await fetchSingleMediaPreset('movie', preset, filters, page);
    return {items: result.items, page, hasNextPage: result.hasNextPage};
  }
  if (['airing_today', 'on_the_air', 'new_series', 'upcoming_series'].includes(preset)) {
    const result = await fetchSingleMediaPreset('tv', preset, filters, page);
    return {items: result.items, page, hasNextPage: result.hasNextPage};
  }

  if (contentType === 'movie' || contentType === 'series') {
    const result = await fetchSingleMediaPreset(
      contentType === 'series' ? 'tv' : 'movie',
      preset,
      filters,
      page,
    );
    return {items: result.items, page, hasNextPage: result.hasNextPage};
  }

  const [movies, tv] = await Promise.all([
    fetchSingleMediaPreset('movie', preset, filters, page),
    fetchSingleMediaPreset('tv', preset, filters, page),
  ]);
  return {
    items: interleaveFeedItems(movies.items, tv.items),
    page,
    hasNextPage: movies.hasNextPage || tv.hasNextPage,
  };
}

export async function fetchTmdbReleases(
  type: 'movie' | 'tv',
  day: string,
  page: number,
  signal?: AbortSignal,
) {
  const field = type === 'movie' ? 'primary_release_date' : 'air_date';
  const zone = encodeURIComponent(
    Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  );
  const data = await fetchTmdbJson<TmdbPagedResponse>(
    `/discover/${type}?${field}.gte=${day}&${field}.lte=${day}&include_adult=false&sort_by=popularity.desc&page=${page}` +
      (type === 'tv' ? `&timezone=${zone}` : ''),
    signal,
  );
  const items = (data.results ?? []).flatMap(raw => {
    const entry = mapTmdbItem(raw, type);
    return entry?.kind === 'external' ? [{...entry, popularity: raw.popularity}] : [];
  });
  return {items, hasNextPage: page < Math.min(data.total_pages ?? 1, 500)};
}
