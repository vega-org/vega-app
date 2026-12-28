import {create} from 'zustand';
import {mainStorage, registerStorageClearHook} from '../storage/StorageService';
import {createDefaultFeedCatalogs, DEFAULT_FEED_CATALOG_IDS} from '../feed/feedDefaults';
import {
  DEFAULT_FEED_SETTINGS,
  FEED_CATALOGS_KEY,
  FEED_DEFAULTS_SEEDED_KEY,
  FEED_SETTINGS_KEY,
  normalizeFeedFilters,
  type FeedCatalog,
  type FeedCatalogDraft,
  type FeedDisplaySettings,
} from '../feed/feedTypes';

export {FEED_CATALOGS_KEY, FEED_DEFAULTS_SEEDED_KEY, FEED_SETTINGS_KEY};

const DEFAULT_ID_SET = new Set<string>(DEFAULT_FEED_CATALOG_IDS);

function isValidFeedCatalog(value: unknown): value is FeedCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const catalog = value as Partial<FeedCatalog>;
  return (
    typeof catalog.id === 'string' &&
    catalog.id.length > 0 &&
    typeof catalog.name === 'string' &&
    catalog.name.trim().length > 0 &&
    typeof catalog.service === 'string' &&
    Boolean(catalog.source && typeof catalog.source === 'object' && typeof catalog.source.kind === 'string')
  );
}

function readInitialSettings(): FeedDisplaySettings {
  const stored = mainStorage?.getObject?.<Partial<FeedDisplaySettings>>(FEED_SETTINGS_KEY);
  return {
    showHero: stored?.showHero === true,
    showSearch: stored?.showSearch === true,
  };
}

function readInitialState(): {
  catalogs: FeedCatalog[];
  defaultsSeeded: boolean;
  settings: FeedDisplaySettings;
} {
  const seeded = mainStorage?.getBool?.(FEED_DEFAULTS_SEEDED_KEY, false) === true;
  const stored = mainStorage?.getArray?.<FeedCatalog>(FEED_CATALOGS_KEY);
  const settings = readInitialSettings();

  if (Array.isArray(stored)) {
    const valid = stored.filter(isValidFeedCatalog);
    if (!seeded) {
      mainStorage?.setBool?.(FEED_DEFAULTS_SEEDED_KEY, true);
    }
    return {catalogs: valid, defaultsSeeded: true, settings};
  }

  if (!seeded) {
    const defaults = createDefaultFeedCatalogs();
    mainStorage?.setArray?.(FEED_CATALOGS_KEY, defaults);
    mainStorage?.setBool?.(FEED_DEFAULTS_SEEDED_KEY, true);
    return {catalogs: defaults, defaultsSeeded: true, settings};
  }

  return {catalogs: [], defaultsSeeded: true, settings};
}

function persistSettings(settings: FeedDisplaySettings): void {
  mainStorage?.setObject?.(FEED_SETTINGS_KEY, settings);
}

function persistCatalogs(catalogs: FeedCatalog[]): void {
  mainStorage?.setArray?.(FEED_CATALOGS_KEY, catalogs);
  mainStorage?.setBool?.(FEED_DEFAULTS_SEEDED_KEY, true);
}

function createCatalogId(prefix = 'cat'): string {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function copyName(name: string, existingNames: Set<string>): string {
  const base = `${name.trim()} Copy`;
  if (!existingNames.has(base.toLowerCase())) return base;
  let index = 2;
  while (existingNames.has(`${base} ${index}`.toLowerCase())) {
    index += 1;
  }
  return `${base} ${index}`;
}

export interface FeedStore {
  catalogs: FeedCatalog[];
  defaultsSeeded: boolean;
  showHero: boolean;
  showSearch: boolean;
  setShowHero: (value: boolean) => void;
  setShowSearch: (value: boolean) => void;
  addCatalog: (draft: FeedCatalogDraft) => FeedCatalog;
  updateCatalog: (
    id: string,
    patch: Partial<Pick<FeedCatalog, 'name' | 'source' | 'filters' | 'hidden'>>,
  ) => void;
  renameCatalog: (id: string, name: string) => void;
  duplicateCatalog: (id: string) => FeedCatalog | undefined;
  toggleCatalogHidden: (id: string) => void;
  removeCatalog: (id: string) => void;
  reorderCatalogs: (orderedIds: string[]) => void;
  moveCatalog: (fromIndex: number, toIndex: number) => void;
  restoreDefaults: () => void;
  reloadFromStorage: () => void;
}

const initialState = readInitialState();

const useFeedStore = create<FeedStore>()((set, get) => ({
  catalogs: initialState.catalogs,
  defaultsSeeded: initialState.defaultsSeeded,
  showHero: initialState.settings.showHero,
  showSearch: initialState.settings.showSearch,

  setShowHero: value => {
    const next: FeedDisplaySettings = {
      showHero: Boolean(value),
      showSearch: get().showSearch,
    };
    persistSettings(next);
    set(next);
  },

  setShowSearch: value => {
    const next: FeedDisplaySettings = {
      showHero: get().showHero,
      showSearch: Boolean(value),
    };
    persistSettings(next);
    set(next);
  },

  addCatalog: draft => {
    const {catalogs} = get();
    const isContinueWatching = draft.source.kind === 'library-continue-watching';
    if (isContinueWatching) {
      const existing = catalogs.find(item => item.source.kind === 'library-continue-watching');
      if (existing) return existing;
    }
    const now = Date.now();
    const created: FeedCatalog = {
      ...draft,
      id: isContinueWatching ? 'library-continue-watching' : createCatalogId(draft.service),
      name: draft.name.trim(),
      filters: normalizeFeedFilters(draft.filters),
      createdAt: now,
      updatedAt: now,
    };
    const next = [...catalogs, created];
    persistCatalogs(next);
    set({catalogs: next, defaultsSeeded: true});
    return created;
  },

  updateCatalog: (id, patch) => {
    const now = Date.now();
    const next = get().catalogs.map(catalog => {
      if (catalog.id !== id) return catalog;
      const nextName =
        patch.name !== undefined && patch.name.trim() ? patch.name.trim() : catalog.name;
      const nextFilters =
        'filters' in patch ? normalizeFeedFilters(patch.filters) : catalog.filters;
      return {
        ...catalog,
        name: nextName,
        source: patch.source ?? catalog.source,
        filters: nextFilters,
        hidden: patch.hidden ?? catalog.hidden,
        updatedAt: now,
      };
    });
    persistCatalogs(next);
    set({catalogs: next});
  },

  renameCatalog: (id, name) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    get().updateCatalog(id, {name: trimmed});
  },

  duplicateCatalog: id => {
    const source = get().catalogs.find(item => item.id === id);
    if (!source || source.source.kind === 'library-continue-watching') return undefined;
    const names = new Set(get().catalogs.map(item => item.name.toLowerCase()));
    const now = Date.now();
    const clone: FeedCatalog = {
      ...source,
      id: createCatalogId(source.service),
      name: copyName(source.name, names),
      filters: source.filters ? {...source.filters} : undefined,
      hidden: false,
      createdAt: now,
      updatedAt: now,
    };
    const index = get().catalogs.findIndex(item => item.id === id);
    const next = [...get().catalogs];
    next.splice(index + 1, 0, clone);
    persistCatalogs(next);
    set({catalogs: next});
    return clone;
  },

  toggleCatalogHidden: id => {
    const next = get().catalogs.map(item =>
      item.id === id ? {...item, hidden: !item.hidden, updatedAt: Date.now()} : item,
    );
    persistCatalogs(next);
    set({catalogs: next});
  },

  removeCatalog: id => {
    const next = get().catalogs.filter(item => item.id !== id);
    persistCatalogs(next);
    set({catalogs: next});
  },

  reorderCatalogs: orderedIds => {
    const byId = new Map(get().catalogs.map(item => [item.id, item]));
    const reordered: FeedCatalog[] = [];
    for (const id of orderedIds) {
      const found = byId.get(id);
      if (found) {
        reordered.push(found);
        byId.delete(id);
      }
    }
    for (const leftover of byId.values()) {
      reordered.push(leftover);
    }
    persistCatalogs(reordered);
    set({catalogs: reordered});
  },

  moveCatalog: (fromIndex, toIndex) => {
    const current = get().catalogs;
    if (
      fromIndex < 0 ||
      fromIndex >= current.length ||
      toIndex < 0 ||
      toIndex >= current.length ||
      fromIndex === toIndex
    ) {
      return;
    }
    const next = [...current];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved);
    persistCatalogs(next);
    set({catalogs: next});
  },

  restoreDefaults: () => {
    const defaults = createDefaultFeedCatalogs();
    const existing = get().catalogs;
    const byId = new Map(existing.map(item => [item.id, item]));
    const missingDefaults = defaults.filter(item => !byId.has(item.id));
    const updatedExisting = existing.map(item =>
      DEFAULT_ID_SET.has(item.id) && item.hidden
        ? {...item, hidden: false, updatedAt: Date.now()}
        : item,
    );
    const next = [...missingDefaults, ...updatedExisting];
    persistCatalogs(next);
    set({catalogs: next, defaultsSeeded: true});
  },

  reloadFromStorage: () => {
    const next = readInitialState();
    set({
      catalogs: next.catalogs,
      defaultsSeeded: next.defaultsSeeded,
      showHero: next.settings.showHero,
      showSearch: next.settings.showSearch,
    });
  },
}));

export {DEFAULT_FEED_SETTINGS};

registerStorageClearHook?.(() => {
  useFeedStore.getState().reloadFromStorage();
});

export default useFeedStore;
