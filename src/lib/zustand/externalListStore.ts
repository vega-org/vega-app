import {create} from 'zustand';
import useWatchListStore from './watchListStore';
import {
  mainStorage,
  registerStorageClearHook,
} from '../storage/StorageService';
import {trackers} from '../tracking/registry';
import {matchKey, savedMatch, write} from '../tracking/storage';
import type {Content, Match} from '../tracking/types';
import {
  importedTargetKey,
  type ExternalItemAttachment,
  type ExternalListRouteContext,
  type ImportedListConfig,
  type LibrarySourceSelection,
} from '../library/externalListTypes';

const ACTIVE_SOURCE_KEY = 'library-active-source';
const IMPORTED_LISTS_KEY = 'library-imported-lists';
const EXTERNAL_ATTACHMENTS_KEY = 'library-external-attachments';
const DEFAULT_SOURCE: LibrarySourceSelection = {type: 'local'};

function readActiveSource(): LibrarySourceSelection {
  const saved = mainStorage?.getObject?.<LibrarySourceSelection>(ACTIVE_SOURCE_KEY);
  if (!saved || typeof saved !== 'object') return DEFAULT_SOURCE;
  if (
    saved.type === 'connected' &&
    (saved.service === 'trakt' || saved.service === 'myanimelist' || saved.service === 'anilist')
  ) {
    return saved;
  }
  if (saved.type === 'imported' && typeof saved.id === 'string' && saved.id) {
    return saved;
  }
  return DEFAULT_SOURCE;
}

function readImportedLists(): ImportedListConfig[] {
  const list = mainStorage?.getArray?.<ImportedListConfig>(IMPORTED_LISTS_KEY);
  return Array.isArray(list) ? list.filter(item => Boolean(item?.id && item?.name && item?.target)) : [];
}

function readAttachments(): Record<string, ExternalItemAttachment> {
  const saved = mainStorage?.getObject?.<Record<string, ExternalItemAttachment>>(EXTERNAL_ATTACHMENTS_KEY);
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
}

function createImportedListId(): string {
  return `imp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

interface ExternalListStore {
  activeSource: LibrarySourceSelection;
  importedLists: ImportedListConfig[];
  attachments: Record<string, ExternalItemAttachment>;
  setActiveSource: (source: LibrarySourceSelection) => void;
  addImportedList: (draft: Omit<ImportedListConfig, 'id' | 'createdAt'>, syncedId?: string) => ImportedListConfig;
  removeImportedList: (id: string) => void;
  attachItem: (
    itemKey: string,
    attachment: Omit<ExternalItemAttachment, 'attachedAt'>,
    aliasKeys?: readonly string[],
  ) => void;
  detachItem: (itemKey: string, aliasKeys?: readonly string[]) => void;
  reloadFromStorage: () => void;
}

const useExternalListStore = create<ExternalListStore>()((set, get) => ({
  activeSource: readActiveSource(),
  importedLists: readImportedLists(),
  attachments: readAttachments(),

  setActiveSource: source => {
    mainStorage?.setObject?.(ACTIVE_SOURCE_KEY, source);
    set({activeSource: source});
  },

  addImportedList: (draft, syncedId) => {
    const targetKey = importedTargetKey(draft.service, draft.target);
    const current = get().importedLists;
    const existing = current.find(
      item => syncedId ? item.id === syncedId : importedTargetKey(item.service, item.target) === targetKey,
    );
    if (existing) {
      const updated: ImportedListConfig = {
        ...existing,
        service: draft.service,
        name: draft.name,
        subtitle: draft.subtitle,
        target: draft.target,
      };
      const next = current.map(item => (item.id === existing.id ? updated : item));
      mainStorage?.setArray?.(IMPORTED_LISTS_KEY, next);
      set({importedLists: next});
      return updated;
    }

    const created: ImportedListConfig = {
      ...draft,
      id: syncedId ?? createImportedListId(),
      createdAt: Date.now(),
    };
    const next = [...current, created];
    mainStorage?.setArray?.(IMPORTED_LISTS_KEY, next);
    set({importedLists: next});
    return created;
  },

  removeImportedList: id => {
    const next = get().importedLists.filter(item => item.id !== id);
    mainStorage?.setArray?.(IMPORTED_LISTS_KEY, next);
    const active = get().activeSource;
    if (active.type === 'imported' && active.id === id) {
      mainStorage?.setObject?.(ACTIVE_SOURCE_KEY, DEFAULT_SOURCE);
      set({importedLists: next, activeSource: DEFAULT_SOURCE});
    } else {
      set({importedLists: next});
    }
  },

  attachItem: (itemKey, attachment, aliasKeys = []) => {
    const record: ExternalItemAttachment = {
      ...attachment,
      attachedAt: Date.now(),
    };
    const next = {...get().attachments};
    const keys = new Set([itemKey, ...aliasKeys]);
    for (const key of keys) {
      if (key) next[key] = record;
    }
    mainStorage?.setObject?.(EXTERNAL_ATTACHMENTS_KEY, next);
    set({attachments: next});
    useWatchListStore.getState().linkSavedTitles(keys, record);
  },

  detachItem: (itemKey, aliasKeys = []) => {
    const current = get().attachments;
    const keys = new Set([itemKey, ...aliasKeys]);
    let changed = false;
    const next = {...current};
    for (const key of keys) {
      if (key && next[key]) {
        delete next[key];
        changed = true;
      }
    }
    if (!changed) return;
    mainStorage?.setObject?.(EXTERNAL_ATTACHMENTS_KEY, next);
    set({attachments: next});
  },

  reloadFromStorage: () => {
    set({
      activeSource: readActiveSource(),
      importedLists: readImportedLists(),
      attachments: readAttachments(),
    });
  },
}));

registerStorageClearHook?.(() => {
  useExternalListStore.getState().reloadFromStorage();
});

/**
 * Store the external DB entry ID as the manual match for the linked Vega item
 * when that tracker is signed in and has no saved match yet.
 */
export function linkExternalItemToTracker(
  item: ExternalListRouteContext,
  attachment: {provider: string; link: string},
): void {
  if (item.service === 'tmdb') return;
  const tracker = trackers.find(t => t.id === item.service);
  if (!tracker?.account()) return;

  const content: Content = {
    provider: attachment.provider,
    link: attachment.link,
    title: item.title,
    kind: item.kind,
    isAnime: item.service !== 'trakt' ? true : undefined,
    imdbId: item.imdbId,
    tmdbId: item.tmdbId,
  };
  if (savedMatch(tracker, content)) return;

  const match: Match = {
    kind: item.kind,
    id: item.remoteId,
    title: item.title,
    year: item.year,
    poster: item.poster,
    status: item.status,
    rating: item.rating,
    url: item.url,
  };
  write(matchKey(tracker, content), match);
}

export default useExternalListStore;
