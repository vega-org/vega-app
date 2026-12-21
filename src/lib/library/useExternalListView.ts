import {useCallback, useEffect, useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {mainStorage} from '../storage/StorageService';
import {trackers} from '../tracking/registry';
import {subscribeTrackingStorage} from '../tracking/storage';
import useExternalListStore from '../zustand/externalListStore';
import {
  fetchConnectedList,
  fetchImportedList,
  fetchLazyExternalTab,
} from './externalListApi';
import {
  librarySourceKey,
  type ExternalListItem,
  type LibrarySourceSelection,
} from './externalListTypes';
import {matchesLibraryQuery, splitLibrarySearchQuery} from './search';

export type ExternalLibrarySort = 'recent' | 'title-asc' | 'title-desc' | 'rating-desc';

const TAB_STORAGE_PREFIX = 'library-external-tab:';

const titleCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

function readSavedTab(sourceKey: string): string | undefined {
  return mainStorage.getString(`${TAB_STORAGE_PREFIX}${sourceKey}`) || undefined;
}

export function useExternalListView({
  activeSource,
  searchQuery,
  sort,
}: {
  activeSource: LibrarySourceSelection;
  searchQuery: string;
  sort: ExternalLibrarySort;
}) {
  const importedLists = useExternalListStore(state => state.importedLists);
  const [trackingRev, setTrackingRev] = useState(0);

  useEffect(
    () => subscribeTrackingStorage(() => setTrackingRev(value => value + 1)),
    [],
  );

  const sourceKey = librarySourceKey(activeSource);
  const isExternal = activeSource.type !== 'local';

  const connectedAccount = useMemo(() => {
    if (trackingRev < 0 || activeSource.type !== 'connected') return undefined;
    return trackers.find(t => t.id === activeSource.service)?.account();
  }, [activeSource, trackingRev]);

  const importedConfig = useMemo(() => {
    if (activeSource.type !== 'imported') return undefined;
    return importedLists.find(item => item.id === activeSource.id);
  }, [activeSource, importedLists]);

  const queryEnabled =
    isExternal &&
    (activeSource.type === 'connected'
      ? Boolean(connectedAccount)
      : Boolean(importedConfig));

  const queryKey = useMemo(
    () =>
      activeSource.type === 'connected'
        ? (['external-list', sourceKey, connectedAccount ?? ''] as const)
        : (['external-list', sourceKey] as const),
    [activeSource.type, sourceKey, connectedAccount],
  );

  const listQuery = useQuery({
    queryKey,
    queryFn: () => {
      if (activeSource.type === 'connected') {
        return fetchConnectedList(activeSource.service);
      }
      if (!importedConfig) {
        throw new Error('Imported list not found.');
      }
      return fetchImportedList(importedConfig);
    },
    enabled: queryEnabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const [savedTabState, setSavedTabState] = useState<{sourceKey: string; tabId?: string}>(() => ({
    sourceKey,
    tabId: readSavedTab(sourceKey),
  }));

  useEffect(() => {
    setSavedTabState({
      sourceKey,
      tabId: readSavedTab(sourceKey),
    });
  }, [sourceKey]);

  const selectTab = useCallback(
    (tabId: string) => {
      mainStorage.setString(`${TAB_STORAGE_PREFIX}${sourceKey}`, tabId);
      setSavedTabState({sourceKey, tabId});
    },
    [sourceKey],
  );

  const tabs = listQuery.data?.tabs ?? [];
  const requestedTabId =
    savedTabState.sourceKey === sourceKey ? savedTabState.tabId : undefined;
  const activeTab = useMemo(() => {
    if (tabs.length === 0) return undefined;
    return (
      tabs.find(tab => tab.id === requestedTabId) ??
      tabs.find(tab => tab.id === listQuery.data?.defaultTabId) ??
      tabs[0]
    );
  }, [tabs, requestedTabId, listQuery.data?.defaultTabId]);

  const needsLazyLoad = Boolean(activeTab?.lazyLoader && activeTab.items === undefined);
  const lazyTabQuery = useQuery({
    queryKey: ['external-list-tab', sourceKey, activeTab?.id ?? '', connectedAccount],
    queryFn: () => fetchLazyExternalTab(activeTab!.lazyLoader!),
    enabled: queryEnabled && needsLazyLoad,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  const rawItems = useMemo<ExternalListItem[]>(() => {
    if (activeTab?.items) return activeTab.items;
    if (needsLazyLoad && lazyTabQuery.data) return lazyTabQuery.data;
    return [];
  }, [activeTab, needsLazyLoad, lazyTabQuery.data]);

  const searchTokens = useMemo(
    () => splitLibrarySearchQuery(searchQuery),
    [searchQuery],
  );

  const visibleItems = useMemo(() => {
    const matched =
      searchTokens.length > 0
        ? rawItems.filter(
            item =>
              matchesLibraryQuery(item.title, searchTokens) ||
              (Boolean(item.altTitle) && matchesLibraryQuery(item.altTitle!, searchTokens)),
          )
        : rawItems;

    if (sort === 'recent') return matched;
    if (sort === 'rating-desc') {
      return [...matched].sort((a, b) => {
        const diff = (b.userScore ?? b.rating ?? -1) - (a.userScore ?? a.rating ?? -1);
        return diff !== 0 ? diff : titleCollator.compare(a.title, b.title);
      });
    }
    const direction = sort === 'title-asc' ? 1 : -1;
    return [...matched].sort(
      (a, b) => direction * titleCollator.compare(a.title, b.title),
    );
  }, [rawItems, searchTokens, sort]);

  const refresh = useCallback(async () => {
    await listQuery.refetch();
    if (needsLazyLoad) {
      await lazyTabQuery.refetch();
    }
  }, [listQuery, needsLazyLoad, lazyTabQuery]);

  return {
    connectedAccount,
    tabs,
    activeTab,
    selectTab,
    visibleItems,
    isLoading: listQuery.isLoading || (needsLazyLoad && lazyTabQuery.isLoading),
    isRefreshing:
      listQuery.isRefetching || (needsLazyLoad && lazyTabQuery.isRefetching),
    error:
      (listQuery.error as Error | null) ||
      (needsLazyLoad ? (lazyTabQuery.error as Error | null) : null),
    refresh,
    searchTokens,
  };
}
