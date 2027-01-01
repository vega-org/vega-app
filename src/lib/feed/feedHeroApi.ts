import {isProviderCacheDisabled, useProviderCacheDisabled, cacheScope, transientOptions} from '../providers/cachePolicy';
import {useCallback, useEffect, useMemo, useState} from 'react';
import {QueryClient, useQuery, useQueryClient} from '@tanstack/react-query';
import {prefetchArtworkShape} from '../hooks/useHomePageData';
import {externalItemKey, type ExternalListItem} from '../library/externalListTypes';
import {scheduleWhenIdle} from '../performance/idleWork';
import {throwIfProviderAborted} from '../sandbox/abort';
import {cacheStorage} from '../storage';
import {providerManager} from '../services/ProviderManager';
import {mappedTmdbId} from '../tracking/mappings';
import {readFeedCache} from './feedCache';
import {getFeedCatalogAccountScope} from './feedCatalogApi';
import type {FeedCatalog} from './feedTypes';
import {fetchTmdbCatalogPage, getOptionalTmdbApiKey} from './tmdbCatalogApi';
import {feedCatalogQueryKey} from './useFeedCatalog';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w1280';
const TMDB_LOGO_BASE = 'https://image.tmdb.org/t/p/w500';
const TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w500';
const CINEMETA_BASE = 'https://v3-cinemeta.strem.io';

export const FEED_HERO_COUNT = 4;
const FEED_HERO_ROTATE_MS = 8000;
const FEED_HERO_PREFETCH_DELAY_MS = 1000;
const FEED_HERO_STALE_MS = 10 * 60 * 1000;

export interface FeedHeroMetadata {
  description?: string;
  year?: number;
  rating?: number;
  key: string;
  title: string;
  background?: string;
  poster?: string;
  logo?: string;
  genres: string[];
  imdbId?: string;
  tmdbId?: number;
}

interface TmdbImageAsset {
  file_path?: string;
  iso_639_1?: string | null;
}

interface TmdbDetailResponse {
  overview?: string;
  first_air_date?: string;
  release_date?: string;
  vote_average?: number;
  title?: string;
  name?: string;
  backdrop_path?: string | null;
  poster_path?: string | null;
  genres?: Array<{name?: string}>;
  external_ids?: {imdb_id?: string | null};
  images?: {
    backdrops?: TmdbImageAsset[];
    logos?: TmdbImageAsset[];
  };
}

interface TmdbSearchResponse {
  results?: Array<{id?: number}>;
}

interface CinemetaMetaResponse {
  meta?: {
    description?: string;
    year?: number;
    imdbRating?: string;
    id?: string;
    imdb_id?: string;
    name?: string;
    background?: string;
    poster?: string;
    logo?: string;
    genres?: string[];
    genre?: string[];
  };
}

interface CinemetaCatalogResponse {
  metas?: Array<{
    id?: string;
    imdb_id?: string;
    type?: string;
    name?: string;
    poster?: string;
    background?: string;
    releaseInfo?: string;
    genres?: string[];
  }>;
}

function skipHeroCache(item: ExternalListItem) {
  return isProviderCacheDisabled(item.providerValue) ||
    isProviderCacheDisabled(item.catalogProviderValue);
}

let heroSelectionKeys: string[] = [];

const shuffle = <T>(items: T[]): T[] => {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export function clearFeedHeroCache(): void {
  heroSelectionKeys = [];
}

export function pickFeedHeroItems(
  catalogs: readonly FeedCatalog[],
  queryClient: QueryClient,
): ExternalListItem[] {
  const pool = new Map<string, ExternalListItem>();

  for (const catalog of catalogs) {
    if (
      catalog.source.kind === 'provider-catalog' &&
      catalog.source.hero === false
    ) {
      continue;
    }
    const accountScope = getFeedCatalogAccountScope(catalog);
    const previewKey = feedCatalogQueryKey(catalog, accountScope, 'preview');
    const queryData = queryClient.getQueryData<{items?: Array<{kind: string; item?: ExternalListItem; heroItem?: ExternalListItem}>}>(
      previewKey,
    );
    const items = queryData?.items ?? readFeedCache(catalog, accountScope)?.items ?? [];
    for (const entry of items) {
      const item = entry.kind === 'external' ? entry.item : entry.kind === 'provider' ? entry.heroItem : undefined;
      if (item && !pool.has(item.key)) {
        pool.set(item.key, item);
      }
    }
  }

  if (pool.size === 0) return [];

  const candidates = Array.from(pool.values());
  if (candidates.some(skipHeroCache)) return candidates.slice(0, FEED_HERO_COUNT);

  const cached = heroSelectionKeys
    .map(key => pool.get(key))
    .filter((item): item is ExternalListItem => Boolean(item));
  if (cached.length > 0) {
    return cached;
  }

  const chosen = shuffle(Array.from(pool.values())).slice(0, FEED_HERO_COUNT);
  heroSelectionKeys = chosen.map(item => item.key);
  return chosen;
}

export async function fetchFeedHeroFallbackItems(
  signal?: AbortSignal,
): Promise<ExternalListItem[]> {
  if (getOptionalTmdbApiKey()) {
    try {
      const page = await fetchTmdbCatalogPage(
        {kind: 'tmdb-preset', preset: 'trending'},
        {contentType: 'all', timePeriod: 'week'},
        1,
      );
      const items = page.items
        .filter((entry): entry is Extract<typeof entry, {kind: 'external'}> => entry.kind === 'external')
        .map(entry => entry.item);
      if (items.length > 0) {
        return shuffle(items).slice(0, FEED_HERO_COUNT);
      }
    } catch {
      // Fall through to Cinemeta public catalog
    }
  }

  const response = await fetch(`${CINEMETA_BASE}/catalog/movie/top.json`, {signal});
  if (!response.ok) return [];
  const json = (await response.json()) as CinemetaCatalogResponse;
  const items: ExternalListItem[] = [];
  for (const raw of json.metas ?? []) {
    const imdbId = raw.imdb_id || (raw.id?.startsWith('tt') ? raw.id : undefined);
    const title = raw.name?.trim();
    if (!imdbId || !title) continue;
    items.push({
      key: externalItemKey('trakt', 'movie', imdbId),
      service: 'trakt',
      remoteId: imdbId,
      kind: 'movie',
      title,
      poster: raw.poster,
      imdbId,
    });
  }
  return shuffle(items).slice(0, FEED_HERO_COUNT);
}

function pickTmdbLogoUrl(logos?: TmdbImageAsset[]): string | undefined {
  if (!Array.isArray(logos) || logos.length === 0) return undefined;
  const usable = logos.filter(
    item => item.file_path && !item.file_path.toLowerCase().endsWith('.svg'),
  );
  const preferred =
    usable.find(item => item.iso_639_1 === 'en') ??
    usable.find(item => !item.iso_639_1) ??
    usable[0];
  return preferred?.file_path ? `${TMDB_LOGO_BASE}${preferred.file_path}` : undefined;
}

async function resolveTmdbId(
  item: ExternalListItem,
  apiKey: string,
  signal?: AbortSignal,
): Promise<number | undefined> {
  if (typeof item.tmdbId === 'number' && Number.isFinite(item.tmdbId)) {
    return item.tmdbId;
  }
  if (item.service === 'tmdb' && /^\d+$/.test(item.remoteId)) {
    return Number(item.remoteId);
  }
  if (item.service === 'myanimelist' || item.service === 'anilist') {
    const id = await mappedTmdbId(item.service, item.remoteId, item.kind).catch(() => undefined);
    if (id) return id;
  }
  if (item.anilistId) {
    const id = await mappedTmdbId('anilist', String(item.anilistId), item.kind).catch(() => undefined);
    if (id) return id;
  }
  if (item.malId) {
    const id = await mappedTmdbId('myanimelist', String(item.malId), item.kind).catch(() => undefined);
    if (id) return id;
  }
  if (item.imdbId && /^tt\d+$/.test(item.imdbId)) {
    const response = await fetch(`${TMDB_BASE}/find/${item.imdbId}?external_source=imdb_id&api_key=${encodeURIComponent(apiKey)}`, {signal});
    if (!response.ok) return;
    const result = await response.json();
    const matches = item.kind === 'series' ? result.tv_results : result.movie_results;
    return matches?.length === 1 ? matches[0].id : undefined;
  }
  const mediaType = item.kind === 'series' ? 'tv' : 'movie';
  const yearParam = item.year
    ? `&${mediaType === 'tv' ? 'first_air_date_year' : 'year'}=${item.year}`
    : '';
  const url = `${TMDB_BASE}/search/${mediaType}?query=${encodeURIComponent(item.title)}${yearParam}&include_adult=false&api_key=${encodeURIComponent(apiKey)}`;
  const response = await fetch(url, {signal});
  if (!response.ok) return undefined;
  const json = (await response.json()) as TmdbSearchResponse;
  return json.results?.[0]?.id;
}

async function fetchCinemetaMeta(
  kind: ExternalListItem['kind'],
  imdbId: string,
  signal?: AbortSignal,
): Promise<CinemetaMetaResponse['meta'] | undefined> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  const onAbort = () => controller.abort();
  signal?.addEventListener('abort', onAbort, {once: true});
  try {
    const type = kind === 'series' ? 'series' : 'movie';
    const response = await fetch(`${CINEMETA_BASE}/meta/${type}/${encodeURIComponent(imdbId)}.json`, {
      signal: controller.signal,
    });
    if (!response.ok) return undefined;
    const json = (await response.json()) as CinemetaMetaResponse;
    return json.meta;
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

const feedHeroStorageKey = (itemKey: string) => `feedHeroMeta:${itemKey}`;

export function readStoredFeedHeroMetadata(
  itemKey: string,
): FeedHeroMetadata | undefined {
  const cached = cacheStorage.getString(feedHeroStorageKey(itemKey));
  if (!cached) return undefined;
  try {
    return JSON.parse(cached) as FeedHeroMetadata;
  } catch {
    return undefined;
  }
}

export async function fetchFeedHeroMetadata(
  item: ExternalListItem,
  signal?: AbortSignal,
  preserveCached = false,
): Promise<FeedHeroMetadata> {
  const cached = preserveCached && !skipHeroCache(item) ? readStoredFeedHeroMetadata(item.key) : undefined;
  const fromProvider = Boolean(item.providerValue);
  let description = fromProvider ? item.description || undefined : undefined;
  let year = fromProvider ? item.year : undefined;
  let rating = fromProvider ? item.rating : undefined;
  let title = cached?.title || item.title;
  let background = fromProvider ? item.background || undefined : undefined;
  let poster = cached?.poster || item.poster;
  let logo = fromProvider ? item.logo || undefined : undefined;
  let genres: string[] = fromProvider && item.genres?.length ? [...item.genres] : [];
  let imdbId = item.imdbId;
  let tmdbId = item.tmdbId;
  let anilistId = item.anilistId;
  let malId = item.malId;

  // Priority 2: optional provider getDetails() when post did not include full metadata.
  if (item.providerValue && (!background || !logo || !description || genres.length === 0)) {
    try {
      const details = await providerManager.getDetails({
        id: item.providerItemId,
        link: item.providerLink,
        providerValue: item.providerValue,
        signal,
      });
      if (details) {
        description ||= details.description;
        year ||= details.year;
        rating ||= details.rating;
        title = details.title || title;
        background ||= details.background;
        poster ||= details.poster;
        logo ||= details.logo;
        if (genres.length === 0 && details.genres?.length) {
          genres = [...details.genres];
        }
        imdbId ||= details.ids?.imdb;
        tmdbId ||= details.ids?.tmdb;
        anilistId ||= details.ids?.anilist;
        malId ||= details.ids?.mal;
      }
    } catch {
      // Fall through to ID-based enrichment
    }
  }

  // Priority 3: automatic ID-based enrichment (TMDB / AniBridge / Cinemeta).
  const lookupItem: ExternalListItem = {
    ...item,
    imdbId,
    tmdbId,
    anilistId,
    malId,
  };
  const needsEnrichment =
    !background || !logo || !description || genres.length === 0;
  const apiKey = getOptionalTmdbApiKey();
  if (apiKey && needsEnrichment) {
    try {
      const resolvedTmdbId = await resolveTmdbId(lookupItem, apiKey, signal);
      if (resolvedTmdbId) {
        tmdbId = resolvedTmdbId;
        const mediaType = item.kind === 'series' ? 'tv' : 'movie';
        const url =
          `${TMDB_BASE}/${mediaType}/${resolvedTmdbId}` +
          `?append_to_response=images,external_ids&include_image_language=en,null&api_key=${encodeURIComponent(apiKey)}`;
        const response = await fetch(url, {signal});
        if (response.ok) {
          const details = (await response.json()) as TmdbDetailResponse;
          if (item.providerValue) {
            description ||= details.overview || undefined;
            year ||= Number((details.first_air_date || details.release_date)?.slice(0, 4)) || undefined;
            rating ||= details.vote_average || undefined;
            if (!poster && details.poster_path) {
              poster = `${TMDB_POSTER_BASE}${details.poster_path}`;
            }
          } else {
            description = details.overview || undefined;
            year = Number((details.first_air_date || details.release_date)?.slice(0, 4)) || undefined;
            rating = details.vote_average || undefined;
            title = details.title || details.name || title;
            if (details.poster_path) {
              poster = `${TMDB_POSTER_BASE}${details.poster_path}`;
            }
          }
          const backdropPath =
            details.backdrop_path || details.images?.backdrops?.[0]?.file_path;
          if (!background && backdropPath) {
            background = `${TMDB_BACKDROP_BASE}${backdropPath}`;
          }
          logo ||= pickTmdbLogoUrl(details.images?.logos);
          if (genres.length === 0) {
            const tmdbGenres = (details.genres ?? [])
              .map(g => g.name?.trim())
              .filter((name): name is string => Boolean(name));
            if (tmdbGenres.length > 0) {
              genres = tmdbGenres;
            }
          }
          if (!imdbId && details.external_ids?.imdb_id) {
            imdbId = details.external_ids.imdb_id;
          }
        }
      }
    } catch {
      // Keep fallback data if TMDB metadata lookup fails
    }
  }

  if (imdbId && (!background || !logo || genres.length === 0)) {
    const meta = await fetchCinemetaMeta(item.kind, imdbId, signal);
    if (meta) {
      description ||= meta.description;
      year ||= Number(meta.year) || undefined;
      rating ||= Number(meta.imdbRating) || undefined;
      if (!item.providerValue) {
        title = meta.name?.trim() || title;
      }
      background = background || meta.background;
      poster = poster || meta.poster;
      logo = logo || meta.logo;
      if (genres.length === 0) {
        genres = meta.genres?.length ? meta.genres : meta.genre ?? [];
      }
    }
  }

  throwIfProviderAborted(signal);
  const result: FeedHeroMetadata = {
    key: item.key,
    description: description || cached?.description,
    rating: rating || cached?.rating,
    year: year || cached?.year,
    title,
    background: background || cached?.background,
    poster,
    logo: logo || cached?.logo,
    genres: genres.length ? genres : cached?.genres ?? [],
    imdbId: imdbId || cached?.imdbId,
    tmdbId: tmdbId || cached?.tmdbId,
  };
  if (!skipHeroCache(item)) cacheStorage.setString(feedHeroStorageKey(item.key), JSON.stringify(result));
  return result;
}

const feedHeroMetaQueryKey = (itemKey: string) => ['feedHeroMetadata', itemKey] as const;

export function useFeedHeroMetadata(item: ExternalListItem | undefined) {
  const catalogOptOut = useProviderCacheDisabled(item?.catalogProviderValue);
  const noCache = useProviderCacheDisabled(item?.providerValue) || catalogOptOut;
  return useQuery({
    queryKey: [...feedHeroMetaQueryKey(item?.key || ''), ...cacheScope(noCache)],
    queryFn: ({signal}) => fetchFeedHeroMetadata(item!, signal),
    enabled: Boolean(item?.key),
    staleTime: FEED_HERO_STALE_MS,
    gcTime: 60 * 60 * 1000,
    retry: 1,
    ...(noCache && transientOptions),
    initialData: () => (!noCache && item?.key ? readStoredFeedHeroMetadata(item.key) : undefined),
    initialDataUpdatedAt: 0,
    refetchOnMount: true,
  });
}

async function prefetchFeedHeroMetadata(
  queryClient: QueryClient,
  item: ExternalListItem,
  signal?: AbortSignal,
): Promise<boolean> {
  if (skipHeroCache(item)) return true;
  const queryKey = feedHeroMetaQueryKey(item.key);
  if (signal?.aborted) return false;
  const onAbort = () => {
    const query = queryClient.getQueryCache().find({queryKey, exact: true});
    if (query?.getObserversCount() === 0) {
      queryClient.cancelQueries({queryKey, exact: true}).catch(() => {});
    }
  };
  signal?.addEventListener('abort', onAbort, {once: true});
  const stored = readStoredFeedHeroMetadata(item.key);
  if (stored !== undefined && queryClient.getQueryData(queryKey) === undefined) {
    queryClient.setQueryData(queryKey, stored, {updatedAt: 0});
  }
  try {
    await queryClient.fetchQuery({
      queryKey,
      queryFn: ({signal: querySignal}) => fetchFeedHeroMetadata(item, querySignal),
      staleTime: FEED_HERO_STALE_MS,
      retry: 1,
    });
    const data = queryClient.getQueryData<FeedHeroMetadata>(queryKey);
    prefetchArtworkShape(data?.background || data?.poster);
    return true;
  } catch {
    return queryClient.getQueryData(queryKey) !== undefined;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

export function useFeedHeroRotation(
  items: readonly ExternalListItem[],
  paused: boolean,
) {
  const queryClient = useQueryClient();
  const keysSignature = items.map(item => item.key).join('\n');
  const firstItem = items[0];
  const firstKey = firstItem?.key || '';
  const [index, setIndex] = useState(0);
  const [readyKeys, setReadyKeys] = useState<string[]>([]);

  const firstQuery = useFeedHeroMetadata(firstItem);
  const firstDone =
    Boolean(firstKey) &&
    !firstQuery.isFetching &&
    (firstQuery.data !== undefined || firstQuery.isError);

  useEffect(() => {
    setIndex(0);
    setReadyKeys(firstKey ? [firstKey] : []);
  }, [keysSignature, firstKey]);

  useEffect(() => {
    if (paused || !firstDone || items.length < 2) {
      return;
    }
    const cancelJobs = items.slice(1).map(item =>
      scheduleWhenIdle(async signal => {
        if (signal.aborted) return;
        const ready = await prefetchFeedHeroMetadata(queryClient, item, signal);
        if (!signal.aborted && ready) {
          setReadyKeys(current =>
            current.includes(item.key) ? current : [...current, item.key],
          );
        }
      }, FEED_HERO_PREFETCH_DELAY_MS),
    );
    return () => cancelJobs.forEach(cancel => cancel());
  }, [firstDone, keysSignature, items, queryClient, paused]);

  const step = useCallback(
    (direction: 1 | -1) => {
      if (items.length === 0) return;
      setIndex(current => {
        for (let offset = 1; offset <= items.length; offset++) {
          const next =
            (current + direction * offset + items.length * offset) % items.length;
          if (readyKeys.includes(items[next].key)) {
            return next;
          }
        }
        return current;
      });
    },
    [items, readyKeys],
  );

  useEffect(() => {
    if (paused || readyKeys.length < 2) {
      return;
    }
    const timer = setTimeout(() => step(1), FEED_HERO_ROTATE_MS);
    return () => clearTimeout(timer);
  }, [paused, readyKeys.length, step, index]);

  const activeIndex = index < items.length ? index : 0;
  return {
    item: items[activeIndex],
    activeIndex,
    readyKeys,
    step,
  };
}

export function useFeedHeroItems(
  enabled: boolean,
  visibleCatalogs: readonly FeedCatalog[],
  trackingRev: number,
  refreshCount: number,
) {
  const queryClient = useQueryClient();
  const [catalogTick, setCatalogTick] = useState(0);
  const [fallbackItems, setFallbackItems] = useState<ExternalListItem[]>([]);
  const [loadingFallback, setLoadingFallback] = useState(false);

  const hasExternalCatalog = useMemo(
    () =>
      visibleCatalogs.some(
        c =>
          (c.service !== 'library' && c.service !== 'provider') ||
          (c.source.kind === 'provider-catalog' &&
            (c.source.catalogOnly === true || c.source.hero === true)),
      ),
    [visibleCatalogs],
  );

  const pickedItems = useMemo(() => {
    if (!enabled) return [];
    const _rev = `${catalogTick}:${refreshCount}:${trackingRev}`;
    return _rev ? pickFeedHeroItems(visibleCatalogs, queryClient) : [];
  }, [enabled, visibleCatalogs, queryClient, trackingRev, catalogTick, refreshCount]);

  useEffect(() => {
    if (!enabled || pickedItems.length > 0) return;
    const unsubscribe = queryClient.getQueryCache().subscribe(event => {
      if (
        event?.type === 'updated' &&
        event.query?.queryKey?.[0] === 'feed-catalog'
      ) {
        setCatalogTick(t => t + 1);
      }
    });
    return unsubscribe;
  }, [enabled, pickedItems.length, queryClient]);

  useEffect(() => {
    if (!enabled || pickedItems.length > 0) {
      setLoadingFallback(false);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const delay = hasExternalCatalog ? 1500 : 0;
    const timer = setTimeout(() => {
      setLoadingFallback(true);
      fetchFeedHeroFallbackItems(controller.signal)
        .then(items => {
          if (!cancelled) {
            setFallbackItems(items);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) {
            setLoadingFallback(false);
          }
        });
    }, delay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [enabled, pickedItems.length, hasExternalCatalog, refreshCount]);

  return {
    items: pickedItems.length > 0 ? pickedItems : fallbackItems,
    loading: enabled && pickedItems.length === 0 && fallbackItems.length === 0 && loadingFallback,
  };
}
