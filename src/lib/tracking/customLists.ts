import {queryOptions, skipToken, type QueryClient} from '@tanstack/react-query';
import {cacheStorage} from '../storage/StorageService';
import type {ListChange, OnlineList, Tracker} from './types';

const STALE_TIME = 5 * 60 * 1000;

export function customListsQuery(tracker: Tracker, account: string | undefined) {
  const queryKey = ['custom-lists', tracker.id, account] as const;
  const cacheKey = JSON.stringify(queryKey);
  const fetchLists = tracker.customLists?.bind(tracker);
  const cached = account && fetchLists
    ? cacheStorage.getObject<{lists: OnlineList[]; updatedAt: number}>(cacheKey)
    : undefined;

  return queryOptions({
    queryKey,
    queryFn: account && fetchLists ? async ({signal}) => {
      if (tracker.account() !== account) throw new Error('The connected account changed.');
      const lists = await fetchLists();
      if (tracker.account() !== account) throw new Error('The connected account changed.');
      if (!signal.aborted) cacheStorage.setObject(cacheKey, {lists, updatedAt: Date.now()});
      return lists;
    } : skipToken,
    initialData: cached?.lists,
    initialDataUpdatedAt: cached?.updatedAt,
    staleTime: STALE_TIME,
    retry: false,
  });
}

export function preloadCustomLists(client: QueryClient, trackers: readonly Tracker[]) {
  for (const tracker of trackers) {
    const account = tracker.customLists && tracker.account();
    if (account) void client.prefetchQuery(customListsQuery(tracker, account));
  }
}

export async function updateCachedLists(client: QueryClient, tracker: Tracker, account: string,
  action: ListChange, result?: OnlineList) {
  const {queryKey} = customListsQuery(tracker, account);
  await client.cancelQueries({queryKey});
  if (tracker.account() !== account) return;
  const current = client.getQueryData(queryKey) ?? [];
  const lists = action.kind === 'delete'
    ? current.filter(list => list.id !== action.list.id)
    : current.map(list => result && list.id === result.id ? result : list);
  if (result && !lists.some(list => list.id === result.id)) lists.push(result);
  client.setQueryData(queryKey, lists);
  cacheStorage.setObject(JSON.stringify(queryKey), {lists, updatedAt: Date.now()});
  void client.invalidateQueries({queryKey, refetchType: 'all'});
  const source = 'connected:' + tracker.id;
  void client.invalidateQueries({queryKey: ['external-list', source, account]});
  void client.invalidateQueries({queryKey: ['external-list-tab', source]});
  void client.invalidateQueries({queryKey: ['feed-catalog', 'personal']});
}
