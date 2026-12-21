import {read} from './storage';
import type {Tracker} from './types';

export const onlineListsKey = 'library:online-lists';
export const serviceKey = (tracker: Tracker, account: string) =>
  JSON.stringify(['library:service', tracker.id, account]);
export const listKey = (tracker: Tracker, account: string, listId?: string) =>
  JSON.stringify(['library:list', tracker.id, account, listId ?? null]);

export const isShown = (key: string) => read<boolean>(key) !== false;
export const defaultListName = (tracker: Tracker) =>
  tracker.animeList ? 'Plan to watch' : 'Watchlist';

export function showService(tracker: Tracker, account: string) {
  return isShown(onlineListsKey) && isShown(serviceKey(tracker, account)) &&
    (!!tracker.customLists || isShown(listKey(tracker, account)));
}
