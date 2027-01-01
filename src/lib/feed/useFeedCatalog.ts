import {isProviderCacheDisabled, useProviderCacheDisabled, cacheScope, transientOptions} from '../providers/cachePolicy';
import {useEffect, useMemo, useState} from 'react';
import {useInfiniteQuery, useQuery, useQueryClient} from '@tanstack/react-query';
import {localLibraryItem} from '../localContent/library';
import {getItemCollectionIds} from '../storage/WatchListStorage';
import {subscribeTrackingStorage} from '../tracking/storage';
import useLocalContentStore from '../zustand/localContentStore';
import useWatchListStore from '../zustand/watchListStore';
import {readFeedCache, writeFeedCache} from './feedCache';
import {
  fetchFeedCatalogPage,
  getFeedCatalogAccountScope,
} from './feedCatalogApi';
import {
  feedCatalogFingerprint,
  isPersonalFeedCatalog,
  libraryFeedItem,
  type FeedCatalog,
  type FeedItem,
} from './feedTypes';

const STALE_TIME_MS = 5 * 60 * 1000;

export function feedCatalogQueryKey(
  catalog: FeedCatalog,
  accountScope: string,
  mode: 'preview' | 'infinite',
) {
  const fingerprint = feedCatalogFingerprint(catalog);
  const noCache = catalog.source.kind === 'provider-catalog' && isProviderCacheDisabled(catalog.source.providerValue);
  if (isPersonalFeedCatalog(catalog)) {
    return ['feed-catalog', 'personal', mode, catalog.service, accountScope, catalog.id, fingerprint, ...cacheScope(noCache)] as const;
  }
  return ['feed-catalog', 'public', mode, catalog.service, catalog.id, fingerprint, ...cacheScope(noCache)] as const;
}

export function useFeedPersonalTrackingSync(): number {
  const queryClient = useQueryClient();
  const [trackingRev, setTrackingRev] = useState(0);

  useEffect(
    () =>
      subscribeTrackingStorage(() => {
        setTrackingRev(rev => rev + 1);
        queryClient.invalidateQueries({queryKey: ['feed-catalog', 'personal']}).catch(() => {});
      }),
    [queryClient],
  );

  return trackingRev;
}

function useLocalLibraryFeedItems(
  collectionId: string | undefined,
): FeedItem[] {
  const watchList = useWatchListStore(state => state.watchList);
  const collections = useWatchListStore(state => state.collections);
  const localTitles = useLocalContentStore(state => state.titles);

  return useMemo(() => {
    if (!collectionId) return [];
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
  }, [collectionId, watchList, collections, localTitles]);
}

export function useFeedCatalogPreview(
  catalog: FeedCatalog,
  enabled: boolean,
  trackingRev = 0,
) {
  const localCollectionId =
    catalog.source.kind === 'library-local'
      ? catalog.source.collectionId
      : undefined;
  const isLocal = Boolean(localCollectionId);
  const localItems = useLocalLibraryFeedItems(localCollectionId);
  const noCache = useProviderCacheDisabled(catalog?.source.kind === 'provider-catalog' ? catalog.source.providerValue : undefined);

  const accountScope = useMemo(
    () => (trackingRev >= 0 ? getFeedCatalogAccountScope(catalog) : 'public'),
    [catalog, trackingRev],
  );

  const cached = useMemo(
    () => (isLocal ? undefined : readFeedCache(catalog, accountScope)),
    [isLocal, catalog, accountScope, noCache],
  );

  const queryKey = useMemo(
    () => feedCatalogQueryKey(catalog, accountScope, 'preview'),
    [catalog, accountScope, noCache],
  );

  const query = useQuery({
    queryKey,
    queryFn: async ({signal}) => {
      const result = await fetchFeedCatalogPage(catalog, 1, signal);
      writeFeedCache(catalog, accountScope, result);
      return {
        updatedAt: Date.now(),
        items: result.items,
        hasNextPage: result.hasNextPage,
      };
    },
    enabled: enabled && !isLocal,
    initialData: cached,
    initialDataUpdatedAt: cached?.updatedAt,
    staleTime: STALE_TIME_MS,
    ...(noCache && transientOptions),
    retry: false,
  });

  if (isLocal) {
    return {
      items: localItems,
      isLoading: false,
      isFetching: false,
      error: null as Error | null,
      hasCachedData: localItems.length > 0,
      refetch: async () => {},
    };
  }

  const items = query.data?.items ?? cached?.items ?? [];
  return {
    items,
    isLoading: !items.length && (query.isLoading || query.isFetching),
    isFetching: query.isFetching,
    error: (query.error as Error | null) ?? null,
    hasCachedData: items.length > 0,
    refetch: async () => {
      await query.refetch();
    },
  };
}

export function useFeedCatalogInfinite(catalog: FeedCatalog | undefined, trackingRev = 0) {
  const localCollectionId =
    catalog?.source.kind === 'library-local'
      ? catalog.source.collectionId
      : undefined;
  const isLocal = Boolean(localCollectionId);
  const localItems = useLocalLibraryFeedItems(localCollectionId);
  const noCache = useProviderCacheDisabled(catalog?.source.kind === 'provider-catalog' ? catalog.source.providerValue : undefined);

  const accountScope = useMemo(
    () =>
      trackingRev >= 0 && catalog ? getFeedCatalogAccountScope(catalog) : 'public',
    [catalog, trackingRev],
  );

  const cached = useMemo(
    () => (catalog && !isLocal ? readFeedCache(catalog, accountScope) : undefined),
    [catalog, isLocal, accountScope, noCache],
  );

  const queryKey = useMemo(
    () =>
      catalog
        ? feedCatalogQueryKey(catalog, accountScope, 'infinite')
        : (['feed-catalog', 'none'] as const),
    [catalog, accountScope, noCache],
  );

  const infinite = useInfiniteQuery({
    queryKey,
    initialPageParam: 1,
    queryFn: async ({pageParam, signal}) => {
      if (!catalog) return {items: [], page: 1, hasNextPage: false};
      const result = await fetchFeedCatalogPage(catalog, pageParam, signal);
      if (pageParam === 1) {
        writeFeedCache(catalog, accountScope, result);
      }
      return result;
    },
    getNextPageParam: (lastPage, allPages) => {
      if (!lastPage.hasNextPage || lastPage.items.length === 0) {
        return undefined;
      }
      if (catalog?.source.kind === 'provider-catalog' && allPages.length > 1) {
        const seen = new Set<string>();
        for (let i = 0; i < allPages.length - 1; i += 1) {
          for (const item of allPages[i].items) {
            seen.add(item.key);
          }
        }
        const hasNewItem = lastPage.items.some(item => !seen.has(item.key));
        if (!hasNewItem) {
          return undefined;
        }
      }
      return lastPage.nextPage ?? lastPage.page + 1;
    },
    enabled: Boolean(catalog) && !isLocal,
    initialData: cached
      ? {
          pages: [
            {
              items: cached.items,
              page: 1,
              hasNextPage: cached.hasNextPage,
              nextPage: cached.nextPage,
            },
          ],
          pageParams: [1],
        }
      : undefined,
    initialDataUpdatedAt: cached?.updatedAt,
    staleTime: STALE_TIME_MS,
    ...(noCache && transientOptions),
    retry: false,
  });

  const remoteItems = useMemo(() => {
    if (!infinite.data?.pages) return [];
    const seen = new Set<string>();
    const combined: FeedItem[] = [];
    for (const page of infinite.data.pages) {
      for (const item of page.items) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          combined.push(item);
        }
      }
    }
    return combined;
  }, [infinite.data]);

  if (isLocal) {
    return {
      items: localItems,
      isLoading: false,
      isRefetching: false,
      isFetchingNextPage: false,
      hasNextPage: false,
      error: null as Error | null,
      fetchNextPage: async () => {},
      refetch: async () => {},
    };
  }

  return {
    items: remoteItems,
    isLoading: remoteItems.length === 0 && (infinite.isLoading || infinite.isFetching),
    isRefetching: infinite.isRefetching && !infinite.isFetchingNextPage,
    isFetchingNextPage: infinite.isFetchingNextPage,
    hasNextPage: Boolean(infinite.hasNextPage),
    error: (infinite.error as Error | null) ?? null,
    fetchNextPage: async () => {
      if (infinite.hasNextPage && !infinite.isFetchingNextPage) {
        await infinite.fetchNextPage();
      }
    },
    refetch: async () => {
      await infinite.refetch();
    },
  };
}
