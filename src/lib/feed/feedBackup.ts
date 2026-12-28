import {mainStorage} from '../storage/StorageService';
import {
  DEFAULT_FEED_SETTINGS,
  FEED_CATALOGS_KEY,
  FEED_DEFAULTS_SEEDED_KEY,
  FEED_SETTINGS_KEY,
  type FeedCatalog,
  type FeedDisplaySettings,
  type FeedService,
} from './feedTypes';

const reloadFeedStore = () => {
  const store = require('../zustand/feedStore') as typeof import('../zustand/feedStore');
  store.default.getState().reloadFromStorage();
};

export interface FeedBackup {
  catalogs: FeedCatalog[];
  defaultsSeeded?: boolean;
  settings?: FeedDisplaySettings;
}

const VALID_SERVICES = new Set<FeedService>([
  'tmdb',
  'trakt',
  'anilist',
  'myanimelist',
  'library',
  'provider',
]);

const VALID_SOURCE_KINDS = new Set<string>([
  'tmdb-preset',
  'tmdb-list',
  'trakt-preset',
  'trakt-personal',
  'trakt-public-list',
  'anilist-preset',
  'anilist-personal',
  'anilist-sequels',
  'anilist-public-list',
  'mal-preset',
  'mal-personal',
  'mal-public-list',
  'library-continue-watching',
  'library-local',
  'library-imported',
  'provider-catalog',
]);

const isFiniteNonNegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

function isValidProviderSource(source: FeedCatalog['source']): boolean {
  if (source.kind !== 'provider-catalog') return true;
  return (
    typeof source.providerValue === 'string' &&
    source.providerValue.length > 0 &&
    typeof source.providerName === 'string' &&
    source.providerName.length > 0 &&
    typeof source.filter === 'string' &&
    (source.categoryType === 'catalog' || source.categoryType === 'genre')
  );
}

function isValidFeedCatalog(value: unknown): value is FeedCatalog {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const catalog = value as FeedCatalog;
  return (
    typeof catalog.id === 'string' &&
    catalog.id.length > 0 &&
    typeof catalog.name === 'string' &&
    catalog.name.trim().length > 0 &&
    typeof catalog.service === 'string' &&
    VALID_SERVICES.has(catalog.service) &&
    Boolean(
      catalog.source &&
        typeof catalog.source === 'object' &&
        !Array.isArray(catalog.source) &&
        typeof catalog.source.kind === 'string' &&
        VALID_SOURCE_KINDS.has(catalog.source.kind) &&
        isValidProviderSource(catalog.source),
    ) &&
    isFiniteNonNegative(catalog.createdAt) &&
    isFiniteNonNegative(catalog.updatedAt) &&
    (catalog.hidden === undefined || typeof catalog.hidden === 'boolean') &&
    (catalog.filters === undefined ||
      (catalog.filters !== null &&
        typeof catalog.filters === 'object' &&
        !Array.isArray(catalog.filters)))
  );
}

export function createFeedBackup(): FeedBackup {
  const storedCatalogs = mainStorage.getArray<FeedCatalog>(FEED_CATALOGS_KEY);
  const catalogs = Array.isArray(storedCatalogs)
    ? storedCatalogs.filter(isValidFeedCatalog)
    : [];
  const seeded = mainStorage.hasKey(FEED_DEFAULTS_SEEDED_KEY)
    ? mainStorage.getBool(FEED_DEFAULTS_SEEDED_KEY, true)
    : false;
  const storedSettings = mainStorage.getObject<Partial<FeedDisplaySettings>>(FEED_SETTINGS_KEY);
  return {
    catalogs: catalogs.map(item => ({
      ...item,
      ...(item.filters ? {filters: {...item.filters}} : {}),
    })),
    defaultsSeeded: seeded,
    ...(storedSettings
      ? {
          settings: {
            showHero: storedSettings.showHero === true,
            showSearch: storedSettings.showSearch === true,
          },
        }
      : {}),
  };
}

export function validateFeedBackup(value: unknown): void {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('This backup contains invalid feed catalogs');
  }
  const backup = value as FeedBackup;
  if (
    !Array.isArray(backup.catalogs) ||
    !backup.catalogs.every(isValidFeedCatalog)
  ) {
    throw new Error('This backup contains invalid feed catalogs');
  }
  if (
    backup.defaultsSeeded !== undefined &&
    typeof backup.defaultsSeeded !== 'boolean'
  ) {
    throw new Error('This backup contains invalid feed catalogs');
  }
  if (backup.settings !== undefined) {
    if (
      !backup.settings ||
      typeof backup.settings !== 'object' ||
      Array.isArray(backup.settings) ||
      (backup.settings.showHero !== undefined &&
        typeof backup.settings.showHero !== 'boolean') ||
      (backup.settings.showSearch !== undefined &&
        typeof backup.settings.showSearch !== 'boolean')
    ) {
      throw new Error('This backup contains invalid feed catalogs');
    }
  }
}

export function restoreFeedBackup(
  backup?: FeedBackup,
  options?: {mode?: 'replace' | 'merge'},
): void {
  if (backup === undefined) return;
  validateFeedBackup(backup);

  const isMerge = options?.mode === 'merge';
  if (!isMerge) {
    mainStorage.setArray(
      FEED_CATALOGS_KEY,
      backup.catalogs.map(item => ({...item})),
    );
    mainStorage.setBool(FEED_DEFAULTS_SEEDED_KEY, backup.defaultsSeeded ?? true);
    if (backup.settings) {
      mainStorage.setObject(FEED_SETTINGS_KEY, {
        showHero: backup.settings.showHero === true,
        showSearch: backup.settings.showSearch === true,
      });
    } else {
      mainStorage.setObject(FEED_SETTINGS_KEY, {...DEFAULT_FEED_SETTINGS});
    }
    reloadFeedStore();
    return;
  }

  const stored = mainStorage.getArray<FeedCatalog>(FEED_CATALOGS_KEY);
  const localCatalogs = Array.isArray(stored) ? stored.filter(isValidFeedCatalog) : [];
  const existingIds = new Set(localCatalogs.map(item => item.id));
  const merged = [
    ...localCatalogs,
    ...backup.catalogs.filter(item => !existingIds.has(item.id)),
  ];
  mainStorage.setArray(FEED_CATALOGS_KEY, merged);
  mainStorage.setBool(FEED_DEFAULTS_SEEDED_KEY, true);
  if (backup.settings && !mainStorage.hasKey(FEED_SETTINGS_KEY)) {
    mainStorage.setObject(FEED_SETTINGS_KEY, {
      showHero: backup.settings.showHero === true,
      showSearch: backup.settings.showSearch === true,
    });
  }
  reloadFeedStore();
}
