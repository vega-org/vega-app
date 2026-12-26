import {mainStorage, readGuestData, selectDataProfile} from '../storage/StorageService';
import {watchListStorage} from '../storage/WatchListStorage';
import {watchProgressStorage} from '../storage/WatchProgressStorage';
import {followedShowsStorage} from '../storage/FollowedShowsStorage';
import useWatchListStore from '../zustand/watchListStore';
import useContinueWatchingStore, {type ContinueWatchingItem} from '../zustand/continueWatchingStore';
import useExternalListStore from '../zustand/externalListStore';
import useFeedStore, {FEED_CATALOGS_KEY, FEED_SETTINGS_KEY} from '../zustand/feedStore';
import useFollowedShowsStore from '../zustand/followedShowsStore';
import {notifyFolderSyncRebase, runWithCloudSyncGuard} from './folderSyncBridge';
import {readGuestPersonalData} from './personalTrackingStore';
import type {FeedCatalog} from '../feed/feedTypes';
import type {ImportedListConfig} from '../library/externalListTypes';

function readContinueWatching() {
  const saved = mainStorage.getObject<{state?: {items?: ContinueWatchingItem[]}}>(
    'continue-watching-storage',
  );
  return Array.isArray(saved?.state?.items) ? saved.state.items : [];
}

function guestSnapshot() {
  return readGuestData(() => ({
    watchList: watchListStorage.getWatchList(),
    collections: watchListStorage.getCollections(),
    shows: followedShowsStorage.getFollowedShows(),
    items: readContinueWatching(),
    imports: mainStorage.getArray<ImportedListConfig>('library-imported-lists') ?? [],
    catalogs: mainStorage.getArray<FeedCatalog>(FEED_CATALOGS_KEY),
    display: mainStorage.getString(FEED_SETTINGS_KEY),
  }));
}

export function guestCounts() {
  const data = guestSnapshot();
  const personal = readGuestPersonalData();
  return {
    library: data.watchList.length + data.collections.length,
    progress: data.items.length,
    follows: data.shows.length,
    imports: data.imports.length,
    feed: data.catalogs?.length ?? 0,
    history: Object.keys(personal.viewings).length + Object.keys(personal.segments).length +
      Object.keys(personal.marks).length,
    status: Object.values(personal.statuses).filter(s => s.state !== null).length,
    ratings: Object.values(personal.ratings).filter(r => r.score !== null).length +
      Object.values(personal.reviews).filter(r => r.body !== null).length,
    lists: Object.keys(personal.customLists).length + Object.keys(personal.customListItems).length,
    notes: Object.keys(personal.notes).length,
  };
}

function merge<T>(current: T[], incoming: T[], key: (item: T) => string): T[] {
  const existing = new Set(current.map(key));
  return current.concat(incoming.filter(item => !existing.has(key(item))));
}

export function loadProfileData(scope: string, mergeGuest = false): void {
  runWithCloudSyncGuard(() => {
    selectDataProfile(scope);
    watchProgressStorage.switchProfile(scope);
    let items = readContinueWatching();
    if (mergeGuest && scope !== 'guest') {
      const guest = guestSnapshot();
      watchListStorage.saveWatchList(merge(watchListStorage.getWatchList(), guest.watchList, i => i.link));
      watchListStorage.saveCollections(merge(guest.collections, watchListStorage.getCollections(), c => c.id));
      followedShowsStorage.saveFollowedShows(merge(followedShowsStorage.getFollowedShows(), guest.shows, s => s.id));
      mainStorage.setArray('library-imported-lists', merge(
        mainStorage.getArray<ImportedListConfig>('library-imported-lists') ?? [], guest.imports, i => i.id,
      ));
      if (guest.catalogs) {
        const custom = (mainStorage.getArray<FeedCatalog>(FEED_CATALOGS_KEY) ?? []).filter(c => !c.id.startsWith('default-'));
        mainStorage.setArray(FEED_CATALOGS_KEY, merge(guest.catalogs, custom, c => c.id));
      }
      if (guest.display) mainStorage.setString(FEED_SETTINGS_KEY, guest.display);
      items = merge(items, guest.items, item => item.id)
        .sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30);
    }
    useWatchListStore.setState({
      watchList: watchListStorage.getWatchList(),
      collections: watchListStorage.getCollections(),
    });
    useContinueWatchingStore.setState({items});
    useExternalListStore.getState().reloadFromStorage();
    useFeedStore.getState().reloadFromStorage();
    useFollowedShowsStore.getState().reloadFromStorage();
    notifyFolderSyncRebase();
  });
}
