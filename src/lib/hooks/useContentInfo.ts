import {useEffect} from 'react';
import type {ExternalListRouteContext} from '../library/externalListTypes';
import type {Info} from '../providers/types';
import useMetadataOverrideStore, {metadataOverrideKey, applyMetadataOverride} from '../zustand/metadataOverrideStore';
import useLocalContentStore from '../zustand/localContentStore';
import {localContentId, localContentInfo} from '../localContent/library';
import {scanEpisodes} from '../localContent/model';
import {listLocalFolder} from '../localContent/files';
import {useQuery} from '@tanstack/react-query';
import {providerManager} from '../services/ProviderManager';
import {cacheStorage} from '../storage';
import {
  readCachedContentInfo,
  readCachedContentInfoUpdatedAt,
  writeCachedContentInfo,
} from '../contentCache';
import axios from 'axios';
import {shouldShowSynopsisSkeleton} from '../synopsisLoading';

const getEnhancedMetadataCacheKey = (imdbId: string, type: string) =>
  `enhancedMeta:${type}:${imdbId}`;

export const hasCachedContentInfo = (
  link: string,
  providerValue: string,
): boolean => Boolean(readCachedContentInfo(cacheStorage, link, providerValue));

const readCachedEnhancedMetadata = (cacheKey: string, imdbId: string) => {
  const cached =
    cacheStorage.getString(cacheKey) || cacheStorage.getString(imdbId);
  if (!cached) return undefined;
  try {
    return JSON.parse(cached);
  } catch {
    return undefined;
  }
};

// Hook for fetching content info/metadata
export const useContentInfo = (link: string, providerValue: string, enabled = true) => {
  const query = useQuery({
    queryKey: ['contentInfo', link, providerValue],
    queryFn: async ({signal}) => {
      console.log('Fetching content info for:', link);

      const data = await providerManager.getMetaData({
        link,
        provider: providerValue,
        signal,
      });
      if (!data || (!data?.title && !data?.synopsis && !data?.image && !data?.linkList?.length)) {
        throw new Error('Error: No data returned from provider');
      }

      writeCachedContentInfo(cacheStorage, link, providerValue, data);
      return data;
    },
    enabled: enabled && !!link && !!providerValue,
    staleTime: 5 * 60 * 1000,
    gcTime: 60 * 60 * 1000, // 1 hour
    retry: (count, error) => !error.message?.includes('WAF') && count < 1,
    initialData: () => {
      if (!enabled) return undefined;
      return readCachedContentInfo(cacheStorage, link, providerValue);
    },
    initialDataUpdatedAt: () => {
      if (!enabled) return undefined;
      return readCachedContentInfo(cacheStorage, link, providerValue)
        ? readCachedContentInfoUpdatedAt(cacheStorage, link, providerValue)
        : undefined;
    },
    refetchOnMount: true,
  });

  return query;
};

// Hook for fetching enhanced metadata from Stremio
export const useEnhancedMetadata = (
  imdbId: string,
  type: string,
  enabled = false,
) => {
  const cacheKey = getEnhancedMetadataCacheKey(imdbId, type);
  const query = useQuery({
    queryKey: ['enhancedMeta', imdbId, type],
    queryFn: async () => {
      console.log('Fetching enhanced metadata for:', imdbId);
      try {
        // Validate imdbId and type
        if (!imdbId || !type) {
          return null;
        }
        const response = await axios.get(
          `https://v3-cinemeta.strem.io/meta/${type}/${imdbId}.json`,
          {timeout: 10000},
        );
        return response.data?.meta ?? null;
      } catch (error) {
        console.log('Error fetching enhanced metadata:', error);
        return readCachedEnhancedMetadata(cacheKey, imdbId) ?? null;
      }
    },
    enabled: enabled && !!imdbId && !!type,
    staleTime: 60 * 60 * 1000,
    gcTime: 2 * 60 * 60 * 1000, // 2 hours
    retry: 1, // Don't retry too much for external API
    initialData: () => {
      if (!enabled) {
        return undefined;
      }
      return readCachedEnhancedMetadata(cacheKey, imdbId);
    },
    refetchOnMount: false,
  });

  useEffect(() => {
    if (query.data && imdbId) {
      cacheStorage.setString(cacheKey, JSON.stringify(query.data));
      cacheStorage.setString(imdbId, JSON.stringify(query.data));
    }
  }, [cacheKey, imdbId, query.data]);

  return query;
};

// Combined hook for both info and metadata
export const useContentDetails = (
  link: string, providerValue: string, imported?: ExternalListRouteContext,
) => {
  const localId = localContentId(link);
  const externalPreview = providerValue === 'external' && link.startsWith('external:');
  const localTitle = useLocalContentStore(state => state.titles.find(title => title.id === localId));
  // First, get the basic content info
  const {
    data: providerInfo,
    isLoading: infoLoading,
    isFetching: infoFetching,
    error: infoError,
    refetch: refetchInfo,
  } = useContentInfo(link, providerValue, !localId && !externalPreview);

  const manualMetadata = useMetadataOverrideStore(state =>
    externalPreview ? undefined : state.overrides[metadataOverrideKey(providerValue, link)],
  );
  const source = !localId && !manualMetadata ? imported : undefined;
  const candidate = source?.tmdbId || (source?.service === 'tmdb' ? Number(source.remoteId) : undefined);
  const tmdbId = candidate && Number.isSafeInteger(candidate) && candidate > 0 ? candidate : undefined;
  const sourceImdb = source?.imdbId?.trim().toLowerCase();
  const exactImdb = sourceImdb && /^tt\d+$/.test(sourceImdb) ? sourceImdb : undefined;
  // Never substitute a title search result for the user's selected entry.
  const lookup = source && (tmdbId || exactImdb)
    ? {...source, imdbId: exactImdb, tmdbId,
      key: ['import', source.kind, tmdbId || '', exactImdb || ''].join(':')}
    : undefined;
  const importedMeta = useQuery({
    queryKey: ['importMetadata', lookup?.key],
    enabled: !!lookup,
    queryFn: ({signal}) => {
      const api = require('../feed/feedHeroApi') as typeof import('../feed/feedHeroApi');
      return api.fetchFeedHeroMetadata(lookup!, signal, true);
    },
    initialData: () => {
      if (!lookup) return;
      const api = require('../feed/feedHeroApi') as typeof import('../feed/feedHeroApi');
      return api.readStoredFeedHeroMetadata(lookup.key);
    },
    initialDataUpdatedAt: 0,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const details = lookup ? importedMeta.data : undefined;
  const base: Info | undefined = externalPreview && source ? {
    title: source.title,
    type: source.kind,
    poster: source.poster,
    image: source.background || source.poster || '',
    logo: source.logo,
    synopsis: source.description || '',
    linkList: [],
  } : providerInfo ? applyMetadataOverride(providerInfo, manualMetadata) : undefined;
  const rating = Number(details?.rating || source?.rating);
  const conflictingIds = (tmdbId && base?.tmdbId && String(tmdbId) !== String(base.tmdbId)) ||
    (exactImdb && base?.imdbId && exactImdb !== base.imdbId);
  const info = base && source ? {
    ...base,
    title: details?.title || source.title || base.title,
    type: base.type || source.kind,
    isAnime: source.service === 'myanimelist' || source.service === 'anilist' || base.isAnime,
    imdbId: exactImdb || details?.imdbId || (conflictingIds ? undefined : base.imdbId),
    tmdbId: lookup?.tmdbId || details?.tmdbId || (conflictingIds ? undefined : base.tmdbId),
    poster: details?.poster || source.poster || base.poster,
    image: details?.background || base.image || source.poster || details?.poster || base.poster || '',
    logo: details?.logo || base.logo,
    synopsis: details?.description || base.synopsis,
    rating: Number.isFinite(rating) && rating > 0 ? rating.toFixed(1) : base.rating,
  } : base;
  const imdbId = info?.imdbId || '';
  const contentType = info?.type || '';
  const shouldPopulateMeta = !manualMetadata && info?.populateMeta === true;

  // Only enrich providers that explicitly opt in to Cinemeta metadata.
  const {
    data: enhancedMeta,
    isLoading: enhancedMetaLoading,
    isFetching: enhancedMetaFetching,
    refetch: refetchMeta,
  } = useEnhancedMetadata(imdbId, contentType, shouldPopulateMeta);
  const fallback = shouldPopulateMeta ? enhancedMeta : null;
  const meta = manualMetadata
    ? {...manualMetadata, name: manualMetadata.title, imdbRating: manualMetadata.rating}
    : source ? {
        ...fallback,
        name: info?.title, poster: info?.poster, background: details?.background || fallback?.background,
        logo: details?.logo || fallback?.logo || info?.logo,
        description: details?.description || fallback?.description || info?.synopsis,
        genres: details?.genres?.length ? details.genres : (externalPreview ? source.genres : undefined) || fallback?.genres,
        year: details?.year || source.year || fallback?.year, imdbRating: info?.rating || fallback?.imdbRating,
      } : fallback;
  const metaLoading = importedMeta.isLoading || (shouldPopulateMeta && enhancedMetaLoading);
  const metaFetching = importedMeta.isFetching || (shouldPopulateMeta && enhancedMetaFetching);

  if (localId) {
    return {
      info: localTitle ? localContentInfo(localTitle) : undefined,
      meta: localTitle?.metadata ? {...localTitle.metadata, name: localTitle.metadata.title,
        imdbRating: localTitle.metadata.rating} : null,
      localTitle,
      isLoading: false, isMetaLoading: false, isRefetching: false, isSynopsisLoading: false,
      error: localTitle ? null : new Error('This local title is no longer imported'),
      refetch: async () => {
        if (!localTitle) return;
        const episodes = await scanEpisodes(localTitle.folderUri, listLocalFolder, undefined, !localTitle.rootFilesOnly);
        // Keep edits made during the scan and never recreate a removed import.
        const latest = useLocalContentStore.getState().titles.find(title => title.id === localId);
        if (latest) useLocalContentStore.getState().saveTitles([{...latest, episodes}]);
      },
    };
  }
  return {
    localTitle: undefined,
    info,
    meta,
    isLoading: infoLoading,
    isMetaLoading: metaLoading,
    isRefetching: infoFetching || metaFetching,
    isSynopsisLoading: shouldShowSynopsisSkeleton({
      enhancedSynopsis: meta?.description,
      providerSynopsis: info?.synopsis,
      infoLoading,
      infoFetching,
      metaLoading,
      metaFetching,
    }),
    error: infoError,
    refetch: async () => {
      if (!externalPreview) await refetchInfo();
      if (lookup) await importedMeta.refetch();
      if (shouldPopulateMeta && imdbId && contentType) {
        await refetchMeta();
      }
    },
  };
};
