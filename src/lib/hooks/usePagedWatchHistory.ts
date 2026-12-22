import {useCallback, useEffect, useRef, useState} from 'react';
import useContinueWatchingStore from '../zustand/continueWatchingStore';
import {
  getMobileSyncRepository,
  mobileHistoryEntryKey,
  type HistoryCursor,
  type HistoryRecord,
  type SyncLibraryRepository,
} from '../sync/v2';

export interface UsePagedWatchHistoryOptions {
  pageSize?: number;
  enabled?: boolean;
  repo?: SyncLibraryRepository | null;
}

export function usePagedWatchHistory(options?: UsePagedWatchHistoryOptions) {
  const pageSize = options?.pageSize ?? 50;
  const enabled = options?.enabled ?? true;
  const repo = options?.repo ?? getMobileSyncRepository();

  const [items, setItems] = useState<HistoryRecord[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef<HistoryCursor | undefined>(undefined);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    cursorRef.current = undefined;
    try {
      const [page, counts] = await Promise.all([
        repo.readHistoryPage({limit: pageSize, includeHidden: true}),
        repo.getLibraryCounts(),
      ]);
      setItems(page.items);
      setHasMore(page.hasMore);
      setTotalCount(Math.max(0, counts.historyTotal - counts.historyProgressOnly));
      const last = page.items[page.items.length - 1];
      cursorRef.current = last
        ? {lastPlayedMs: last.lastPlayedMs, entryKey: last.entryKey}
        : undefined;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load watch history');
    } finally {
      setIsLoading(false);
    }
  }, [pageSize, repo]);

  const loadMore = useCallback(async () => {
    if (isLoading || isLoadingMore || !hasMore || !cursorRef.current) return;
    setIsLoadingMore(true);
    setError(null);
    try {
      const page = await repo.readHistoryPage({
        after: cursorRef.current,
        limit: pageSize,
        includeHidden: true,
      });
      setItems(prev => [...prev, ...page.items]);
      setHasMore(page.hasMore);
      const last = page.items[page.items.length - 1];
      if (last) {
        cursorRef.current = {lastPlayedMs: last.lastPlayedMs, entryKey: last.entryKey};
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load more history');
    } finally {
      setIsLoadingMore(false);
    }
  }, [hasMore, isLoading, isLoadingMore, pageSize, repo]);

  const removeEntry = useCallback(
    async (entry: HistoryRecord) => {
      await repo.deleteHistory(entry.entryKey);
      const cw = useContinueWatchingStore.getState();
      const match = cw.items.find(item => mobileHistoryEntryKey(item) === entry.entryKey);
      if (match) {
        cw.removeItem(match.id);
      }
      setItems(prev => prev.filter(item => item.entryKey !== entry.entryKey));
      setTotalCount(prev => Math.max(0, prev - 1));
    },
    [repo],
  );

  useEffect(() => {
    if (enabled) {
      void refresh();
    }
  }, [enabled, refresh]);

  return {
    items,
    totalCount,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
    refresh,
    removeEntry,
  };
}
