import {mainStorage} from './storage/StorageService';
import {
  DEFAULT_COLLECTION_ID,
  WatchListKeys,
  watchListStorage,
  type LibraryCollection,
  type WatchListItem,
} from './storage/WatchListStorage';
import useWatchListStore from './zustand/watchListStore';

export type LibraryRestoreMode = 'replace' | 'merge';

export interface LibraryBackup {
  items: WatchListItem[];
  collections: LibraryCollection[];
}

export const createLibraryBackup = (): LibraryBackup => ({
  items: watchListStorage.getWatchList(),
  collections: watchListStorage.getCollections(),
});

export const validateLibraryBackup = (value: unknown): void => {
  if (value === undefined) return;
  const library = value as LibraryBackup;
  const strings = (input: unknown) => Array.isArray(input) && input.every(id => typeof id === 'string');
  const timestamp = (input: unknown) => typeof input === 'number' && Number.isFinite(input);
  if (!library || !Array.isArray(library.items) || !Array.isArray(library.collections) ||
    !library.items.every(item => item && typeof item.title === 'string' && typeof item.link === 'string' &&
      typeof item.provider === 'string' && typeof item.poster === 'string' &&
      (item.collections === undefined || strings(item.collections)) &&
      (item.updatedAt === undefined || timestamp(item.updatedAt))) ||
    !library.collections.every(collection => collection && typeof collection.id === 'string' &&
      typeof collection.name === 'string' && typeof collection.icon === 'string' &&
      (collection.color === undefined || typeof collection.color === 'string') &&
      timestamp(collection.createdAt) && timestamp(collection.updatedAt))) {
    throw new Error('This backup contains an invalid library');
  }
};

const mergeLibraryBackup = (library: LibraryBackup): void => {
  const localRawCollections = (
    mainStorage.getArray<LibraryCollection>(WatchListKeys.COLLECTIONS) || []
  ).filter(collection => Boolean(collection?.id && collection.name));
  const localDefaultAdded = mainStorage.getBool(
    WatchListKeys.DEFAULT_COLLECTION_ADDED,
    false,
  );

  let mergedCollections: LibraryCollection[];
  if (localRawCollections.length === 0 && !localDefaultAdded) {
    mergedCollections = [...library.collections].sort(
      (a, b) => a.createdAt - b.createdAt,
    );
  } else {
    const collectionMap = new Map<string, LibraryCollection>();
    for (const existing of localRawCollections) {
      collectionMap.set(existing.id, existing);
    }
    for (const imported of library.collections) {
      const existing = collectionMap.get(imported.id);
      if (
        !existing ||
        (existing.id === DEFAULT_COLLECTION_ID &&
          existing.updatedAt === 0 &&
          imported.updatedAt > 0)
      ) {
        collectionMap.set(imported.id, imported);
      }
    }
    mergedCollections = Array.from(collectionMap.values()).sort(
      (a, b) => a.createdAt - b.createdAt,
    );
  }

  const mergedCollectionIds = new Set(
    mergedCollections.map(collection => collection.id),
  );
  const itemMap = new Map<string, WatchListItem>();
  for (const existing of watchListStorage.getWatchList()) {
    itemMap.set(existing.link, existing);
  }
  for (const imported of library.items) {
    const existing = itemMap.get(imported.link);
    if (!existing) {
      itemMap.set(imported.link, imported);
      continue;
    }
    const existingCols = (existing.collections || []).filter(id =>
      mergedCollectionIds.has(id),
    );
    const importedCols = (imported.collections || []).filter(id =>
      mergedCollectionIds.has(id),
    );
    if (importedCols.length > 0) {
      itemMap.set(existing.link, {
        ...existing,
        collections: [...new Set([...existingCols, ...importedCols])],
      });
    }
  }
  const mergedItems = Array.from(itemMap.values());

  mainStorage.setArray(WatchListKeys.WATCH_LIST, mergedItems);
  mainStorage.setArray(WatchListKeys.COLLECTIONS, mergedCollections);
  mainStorage.setBool(WatchListKeys.DEFAULT_COLLECTION_ADDED, true);
  useWatchListStore.setState({
    watchList: mergedItems,
    collections: mergedCollections,
  });
};

export const restoreLibraryBackup = (
  library?: LibraryBackup,
  options?: {mode?: LibraryRestoreMode},
): void => {
  if (library === undefined) return;
  validateLibraryBackup(library);
  if (options?.mode === 'merge') {
    mergeLibraryBackup(library);
    return;
  }
  mainStorage.setArray(WatchListKeys.WATCH_LIST, library.items);
  mainStorage.setArray(WatchListKeys.COLLECTIONS, library.collections);
  // Preserve an intentionally deleted default category, including an empty library.
  mainStorage.setBool(WatchListKeys.DEFAULT_COLLECTION_ADDED, true);
  useWatchListStore.setState({watchList: library.items, collections: library.collections});
};
