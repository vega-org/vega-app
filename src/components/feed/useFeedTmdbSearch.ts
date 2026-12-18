import {useEffect, useMemo, useState} from 'react';
import {useInfiniteQuery} from '@tanstack/react-query';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {searchTmdbTitles} from '../../lib/feed/tmdbCatalogApi';

export function useFeedTmdbSearch(enabled: boolean, rawQuery: string) {
  const trimmed = rawQuery.trim();
  const [debouncedQuery, setDebouncedQuery] = useState(trimmed);

  useEffect(() => {
    if (!enabled || !trimmed) {
      setDebouncedQuery('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
    }, 350);
    return () => clearTimeout(timer);
  }, [enabled, trimmed]);

  const query = useInfiniteQuery({
    queryKey: ['feed-tmdb-search', debouncedQuery],
    initialPageParam: 1,
    queryFn: ({pageParam, signal}) =>
      searchTmdbTitles(debouncedQuery, pageParam, signal),
    getNextPageParam: lastPage =>
      lastPage.hasNextPage && lastPage.items.length > 0
        ? lastPage.page + 1
        : undefined,
    enabled: enabled && debouncedQuery.length > 0,
    staleTime: 2 * 60 * 1000,
    retry: false,
  });

  const items = useMemo(() => {
    const seen = new Set<string>();
    const list: FeedItem[] = [];
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (!seen.has(item.key)) {
          seen.add(item.key);
          list.push(item);
        }
      }
    }
    return list;
  }, [query.data]);

  return {
    debouncedQuery,
    isDebouncing: Boolean(enabled && trimmed && trimmed !== debouncedQuery),
    items,
    isLoading:
      Boolean(enabled && trimmed) &&
      (trimmed !== debouncedQuery || (query.isLoading && items.length === 0)),
    isFetchingNextPage: query.isFetchingNextPage,
    hasNextPage: Boolean(query.hasNextPage),
    error: (query.error as Error | null) ?? null,
    fetchNextPage: query.fetchNextPage,
    refetch: query.refetch,
  };
}
