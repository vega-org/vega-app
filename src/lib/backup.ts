import * as DocumentPicker from 'expo-document-picker';
import {NativeModules, Platform} from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {mainStorage} from './storage/StorageService';
import {SettingsKeys, settingsStorage} from './storage/SettingsStorage';
import {ProvidersKeys} from './storage/ProvidersStorage';
import {
  ExtensionKeys,
  type ProviderExtension,
  type ProviderModule,
  type ProviderSource,
} from './storage/extensionStorage';
import useContentStore from './zustand/contentStore';
import useThemeStore from './zustand/themeStore';
import {
  normalizeHiddenNavigationTabs,
  normalizeNavigationTabOrder,
} from './navigation/navigationTabs';
import {createLibraryBackup, restoreLibraryBackup, validateLibraryBackup, type LibraryBackup} from './libraryBackup';
import {
  createFollowedShowsBackup,
  restoreFollowedShowsBackup,
  validateFollowedShowsBackup,
  type FollowedShowsBackup,
} from './followedShowsBackup';
import {
  createFeedBackup,
  restoreFeedBackup,
  validateFeedBackup,
  type FeedBackup,
} from './feed/feedBackup';
import {latestHistoryTitles} from './player/historyTitles';
import useContinueWatchingStore, {type ContinueWatchingItem} from './zustand/continueWatchingStore';
import {watchProgressStorage, type WatchProgress} from './storage/WatchProgressStorage';

// Bump only when older apps would misread the file. New optional sections
// (history, progress, followedShows) keep version 2 so older apps still import the rest.
export const BACKUP_VERSION = 2;

export type BackupSelection = {
  settings: boolean;
  library: boolean;
  providers: boolean;
  history: boolean;
  progress: boolean;
  followedShows: boolean;
  feed: boolean;
};
const ALL_SECTIONS: BackupSelection = {
  settings: true,
  library: true,
  providers: true,
  history: true,
  progress: true,
  followedShows: true,
  feed: true,
};

type SettingType = 'bool' | 'string' | 'number' | 'array';
export type BackupRestoreMode = 'replace' | 'merge';

const THEME_ACCENT_KEYS = new Set<string>([
  SettingsKeys.PRIMARY_COLOR,
  SettingsKeys.IS_CUSTOM_THEME,
  SettingsKeys.ACCENT_SOURCE,
  SettingsKeys.CUSTOM_COLOR,
]);

// Download location and launcher icon are left out because they point to
// device state (a folder permission and an activity alias) that a restore
// cannot bring back. Buffer sizes (forwardBufferMB, backBufferMB) are also
// left out because their safe limits depend on the device's physical RAM and heap.
const BACKUP_SETTINGS: Record<string, SettingType> = {
  [SettingsKeys.PRIMARY_COLOR]: 'string',
  [SettingsKeys.IS_CUSTOM_THEME]: 'bool',
  [SettingsKeys.SHOW_TAB_BAR_LABELS]: 'bool',
  [SettingsKeys.GLASS_TAB_BAR]: 'bool',
  [SettingsKeys.HIDE_GLASS_TAB_BAR_IN_SUBPAGES]: 'bool',
  [SettingsKeys.HIDE_DOWNLOADS_TAB]: 'bool',
  [SettingsKeys.NAVIGATION_TAB_ORDER]: 'array',
  [SettingsKeys.HIDDEN_NAVIGATION_TABS]: 'array',
  [SettingsKeys.SHOW_CONTINUE_WATCHING]: 'bool',
  [SettingsKeys.HIDE_ADULT_PROVIDERS]: 'bool',
  [SettingsKeys.HIDE_ADULT_FROM_CONTINUE_WATCHING]: 'bool',
  [SettingsKeys.CUSTOM_COLOR]: 'string',
  [SettingsKeys.ACCENT_SOURCE]: 'string',
  [SettingsKeys.DYNAMIC_INFO_ACCENT]: 'bool',
  [SettingsKeys.HAPTIC_FEEDBACK]: 'bool',
  [SettingsKeys.NOTIFICATIONS_ENABLED]: 'bool',
  [SettingsKeys.AUTO_CHECK_UPDATE]: 'bool',
  [SettingsKeys.AUTO_DOWNLOAD]: 'bool',
  [SettingsKeys.OPEN_VIDEOS_FROM_OTHER_APPS]: 'bool',
  [SettingsKeys.SHOW_MEDIA_CONTROLS]: 'bool',
  [SettingsKeys.SHOW_HAMBURGER_MENU]: 'bool',
  [SettingsKeys.HIDE_SEEK_BUTTONS]: 'bool',
  [SettingsKeys.SHOW_PLAYER_EPISODE_SIDEBAR]: 'bool',
  [SettingsKeys.AUTO_PLAY_NEXT_EPISODE]: 'bool',
  [SettingsKeys.SHOW_SLEEP_TIMER]: 'bool',
  [SettingsKeys.AMBIENT_VIDEO]: 'bool',
  [SettingsKeys.AMBIENT_INTENSITY]: 'number',
  [SettingsKeys.AMBIENT_SPREAD]: 'number',
  [SettingsKeys.AMBIENT_RESPONSE]: 'number',
  [SettingsKeys.ENABLE_VOLUME_BOOST]: 'bool',
  [SettingsKeys.PLAYER_CONTROL_LAYOUT]: 'string',
  [SettingsKeys.SHOW_PLAYER_ROTATE]: 'bool',
  [SettingsKeys.PLAYER_AUTO_ROTATE]: 'bool',
  [SettingsKeys.PLAYER_MANUAL_ORIENTATION]: 'string',
  [SettingsKeys.PLAYER_CONTROL_STYLE]: 'string',
  [SettingsKeys.HIDDEN_PLAYER_CONTROLS]: 'array',
  [SettingsKeys.ENABLE_2X_GESTURE]: 'bool',
  [SettingsKeys.ENABLE_SWIPE_GESTURE]: 'bool',
  [SettingsKeys.SEEK_INTERVAL]: 'number',
  [SettingsKeys.PLAYBACK_SPEED]: 'number',
  [SettingsKeys.DEFAULT_RESIZE_MODE]: 'string',
  [SettingsKeys.TORRENT_ENABLED]: 'bool',
  [SettingsKeys.TORRENT_SEEDING_ENABLED]: 'bool',
  [SettingsKeys.TORRENT_FULL_DOWNLOAD]: 'bool',
  [SettingsKeys.ALWAYS_CAST_MODE]: 'bool',
  [SettingsKeys.ASK_LOCAL_FILE_FIRST]: 'bool',
  [SettingsKeys.EXCLUDED_QUALITIES]: 'array',
  [SettingsKeys.PROVIDER_ORDER]: 'array',
  [SettingsKeys.DOWNLOAD_CONCURRENCY]: 'number',
  [SettingsKeys.AUTO_DOWNLOAD_SERVER_FALLBACK]: 'bool',
  [SettingsKeys.DOWNLOAD_CONNECTIONS]: 'number',
  [SettingsKeys.PARALLEL_STREAMING]: 'bool',
  [SettingsKeys.SUBTITLE_FONT_SIZE]: 'number',
  [SettingsKeys.SUBTITLE_OPACITY]: 'string',
  [SettingsKeys.SUBTITLE_TEXT_OPACITY]: 'number',
  [SettingsKeys.SUBTITLE_BOTTOM_PADDING]: 'number',
  [SettingsKeys.SUBTITLE_TEXT_COLOR]: 'string',
  [SettingsKeys.SUBTITLE_FONT_FAMILY]: 'string',
  [SettingsKeys.SUBTITLE_EDGE_TYPE]: 'string',
  [SettingsKeys.SUBTITLE_EDGE_COLOR]: 'string',
  [SettingsKeys.SUBTITLE_OUTLINE_WIDTH]: 'number',
  [SettingsKeys.LIST_VIEW_TYPE]: 'string',
  [SettingsKeys.TELEMETRY_OPT_IN]: 'bool',
  [SettingsKeys.TMDB_API_KEY]: 'string',
  [SettingsKeys.TMDB_API_KEY_REVISION]: 'number',
  [SettingsKeys.DOH_ENABLED]: 'bool',
  [SettingsKeys.DOH_PROVIDER]: 'string',
  [SettingsKeys.DOH_CUSTOM_URL]: 'string',
  [SettingsKeys.WARP_ENABLED]: 'bool',
  [SettingsKeys.TORRENT_ROUTE_VIA_WARP]: 'bool',
  [SettingsKeys.TORRENT_WARP_KILL_SWITCH]: 'bool',
  [SettingsKeys.BYEDPI_ENABLED]: 'bool',
  [SettingsKeys.BYEDPI_CMD_ARGS]: 'string',
  [SettingsKeys.SKIP_IN_APP_WEBVIEW]: 'bool',
  [SettingsKeys.SYNC_ENABLED]: 'bool',
  // Saved by the Preferences screen without a SettingsKeys entry.
  disableDrawer: 'bool',
  showRecentlyWatched: 'bool',
  useExternalPlayer: 'bool',
  externalPlayerApp: 'string',
  alwaysExternalDownloader: 'bool',
  externalDownloaderApp: 'string',
};

export const BACKUP_SETTING_KEYS: readonly string[] = Object.keys(BACKUP_SETTINGS);

type SettingValue = boolean | string | number | string[];

export interface VegaBackup {
  durableLibrary?: import('./sync/v2/types').BackupRows;
  library?: LibraryBackup;
  app: 'vega';
  version: number;
  createdAt: string;
  settings?: Record<string, SettingValue>;
  providers?: {
    installed: ProviderExtension[];
    sources: ProviderSource[];
    modules: ProviderModule[];
    disabled?: string[];
    selected?: ProviderExtension;
  };
  history?: ContinueWatchingItem[];
  progress?: Record<string, WatchProgress>;
  followedShows?: FollowedShowsBackup;
  feed?: FeedBackup;
}

export const getBackupSectionLabels = (backup: VegaBackup): string[] =>
  [
    backup.settings !== undefined && 'settings',
    backup.library !== undefined && 'library',
    backup.providers !== undefined && 'providers',
    backup.history !== undefined && 'watch history',
    backup.progress !== undefined && 'watch progress',
    backup.followedShows !== undefined && 'followed shows',
    backup.feed !== undefined && 'feed',
  ].filter((label): label is string => Boolean(label));

const readSetting = (key: string, type: SettingType) => {
  switch (type) {
    case 'bool':
      return mainStorage.getBool(key);
    case 'string':
      return mainStorage.getString(key);
    case 'number':
      return mainStorage.getNumber(key);
    case 'array':
      return mainStorage.getArray<string>(key);
  }
};

const isValidSetting = (value: unknown, type: SettingType) => {
  switch (type) {
    case 'bool':
      return typeof value === 'boolean';
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'array':
      return isStringArray(value);
  }
};

const writeSetting = (key: string, type: SettingType, value: SettingValue) => {
  switch (type) {
    case 'bool':
      mainStorage.setBool(key, value as boolean);
      break;
    case 'string':
      mainStorage.setString(key, value as string);
      break;
    case 'number':
      mainStorage.setNumber(key, value as number);
      break;
    case 'array':
      mainStorage.setArray(key, value as string[]);
      break;
  }
};

const isProvider = (value: unknown): value is ProviderExtension => {
  const provider = value as ProviderExtension;
  return (
    typeof provider?.value === 'string' &&
    typeof provider.display_name === 'string' &&
    typeof provider.type === 'string' &&
    typeof provider.version === 'string' &&
    typeof provider.source?.author === 'string' &&
    typeof provider.source?.url === 'string'
  );
};

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(item => typeof item === 'string');

const isProviderModule = (value: unknown): value is ProviderModule =>
  typeof (value as ProviderModule)?.value === 'string' &&
  !!(value as ProviderModule).modules &&
  typeof (value as ProviderModule).modules === 'object';

const isProviderSource = (value: unknown): value is ProviderSource => {
  const source = value as ProviderSource;
  return (
    typeof source?.author === 'string' &&
    typeof source?.url === 'string' &&
    (source.name === undefined || typeof source.name === 'string') &&
    (source.selected === undefined || typeof source.selected === 'boolean')
  );
};

export const validateHistoryBackup = (value: unknown): void => {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw new Error('This backup contains an invalid watch history');
  }
  for (const item of value) {
    if (
      !item ||
      typeof item !== 'object' ||
      typeof (item as ContinueWatchingItem).id !== 'string' ||
      typeof (item as ContinueWatchingItem).title !== 'string' ||
      ((item as ContinueWatchingItem).episodeTitle !== undefined &&
        typeof (item as ContinueWatchingItem).episodeTitle !== 'string') ||
      ((item as ContinueWatchingItem).seasonTitle !== undefined &&
        typeof (item as ContinueWatchingItem).seasonTitle !== 'string') ||
      !(item as ContinueWatchingItem).episode ||
      typeof (item as ContinueWatchingItem).episode !== 'object' ||
      typeof (item as ContinueWatchingItem).episode.title !== 'string' ||
      typeof (item as ContinueWatchingItem).episode.link !== 'string' ||
      typeof (item as ContinueWatchingItem).type !== 'string' ||
      ((item as ContinueWatchingItem).poster !== undefined &&
        typeof (item as ContinueWatchingItem).poster !== 'string') ||
      ((item as ContinueWatchingItem).background !== undefined &&
        typeof (item as ContinueWatchingItem).background !== 'string') ||
      typeof (item as ContinueWatchingItem).providerValue !== 'string' ||
      typeof (item as ContinueWatchingItem).infoUrl !== 'string' ||
      typeof (item as ContinueWatchingItem).position !== 'number' ||
      !Number.isFinite((item as ContinueWatchingItem).position) ||
      typeof (item as ContinueWatchingItem).duration !== 'number' ||
      !Number.isFinite((item as ContinueWatchingItem).duration) ||
      typeof (item as ContinueWatchingItem).updatedAt !== 'number' ||
      !Number.isFinite((item as ContinueWatchingItem).updatedAt)
    ) {
      throw new Error('This backup contains an invalid watch history');
    }
  }
};

export const validateProgressBackup = (value: unknown): void => {
  if (value === undefined) return;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('This backup contains an invalid watch progress');
  }
  for (const [key, entry] of Object.entries(value)) {
    if (
      typeof key !== 'string' ||
      key.length === 0 ||
      !entry ||
      typeof entry !== 'object' ||
      Array.isArray(entry) ||
      typeof (entry as WatchProgress).position !== 'number' ||
      !Number.isFinite((entry as WatchProgress).position) ||
      typeof (entry as WatchProgress).duration !== 'number' ||
      !Number.isFinite((entry as WatchProgress).duration)
    ) {
      throw new Error('This backup contains an invalid watch progress');
    }
  }
};

export const restoreHistoryBackup = (history?: ContinueWatchingItem[]): void => {
  if (history === undefined) return;
  validateHistoryBackup(history);
  const localItems = useContinueWatchingStore.getState().items;
  const itemMap = new Map<string, ContinueWatchingItem>();
  for (const item of localItems) {
    itemMap.set(item.id, item);
  }
  for (const item of history) {
    const existing = itemMap.get(item.id);
    if (!existing || item.updatedAt > existing.updatedAt) {
      itemMap.set(item.id, item);
    }
  }
  // Continue watching keeps 30 titles; a restore must not exceed that.
  const merged = latestHistoryTitles([...itemMap.values()]);
  useContinueWatchingStore.setState({items: merged});
};

export const restoreProgressBackup = (progress?: Record<string, WatchProgress>): void => {
  if (progress === undefined) return;
  validateProgressBackup(progress);
  const updates: Record<string, WatchProgress> = {};
  for (const [key, imported] of Object.entries(progress)) {
    const local = watchProgressStorage.getProgress(key);
    // Imported progress overwrites only if the local key is missing OR the import is marked more watched (position/duration ratio higher).
    if (!local) {
      updates[key] = imported;
      continue;
    }
    const localRatio = local.duration > 0 ? local.position / local.duration : 0;
    const importRatio = imported.duration > 0 ? imported.position / imported.duration : 0;
    if (importRatio > localRatio) {
      updates[key] = imported;
    }
  }
  if (Object.keys(updates).length > 0) {
    watchProgressStorage.setAllProgress(updates);
  }
};

export function createBackup(): VegaBackup & {settings: Record<string, SettingValue>};
export function createBackup(selection: Partial<BackupSelection>): VegaBackup;
export function createBackup(selection: Partial<BackupSelection> = ALL_SECTIONS): VegaBackup {
  if (
    !selection.settings &&
    !selection.library &&
    !selection.providers &&
    !selection.history &&
    !selection.progress &&
    !selection.followedShows &&
    !selection.feed
  ) {
    throw new Error('Select at least one section to back up');
  }
  const settings: Record<string, SettingValue> = {};
  if (selection.settings) for (const [key, type] of Object.entries(BACKUP_SETTINGS)) {
    // Only saved values are included so defaults stay defaults after restore.
    if (!mainStorage.hasKey(key)) {
      continue;
    }
    const value = readSetting(key, type);
    if (value !== undefined) {
      settings[key] = value;
    }
  }

  const selected = selection.providers ? useContentStore.getState().provider : undefined;

  return {
    ...(selection.library ? {library: createLibraryBackup()} : {}),
    app: 'vega',
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    ...(selection.settings ? {settings} : {}),
    ...(selection.providers ? {providers: {
      installed:
        mainStorage.getArray<ProviderExtension>(
          ExtensionKeys.INSTALLED_PROVIDERS,
        ) || [],
      sources:
        mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
        [],
      modules:
        mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
        [],
      disabled: mainStorage.getArray<string>(ProvidersKeys.DISABLED_PROVIDERS),
      selected: selected?.value ? selected : undefined,
    }} : {}),
    ...(selection.history ? {history: useContinueWatchingStore.getState().items} : {}),
    ...(selection.progress ? {progress: watchProgressStorage.getAllProgress()} : {}),
    ...(selection.followedShows ? {followedShows: createFollowedShowsBackup()} : {}),
    ...(selection.feed ? {feed: createFeedBackup()} : {}),
  };
}

export const parseBackup = (text: string): VegaBackup => {
  let data: VegaBackup;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('This file is not a Vega backup');
  }
  if (data?.app !== 'vega' || typeof data.version !== 'number') {
    throw new Error('This file is not a Vega backup');
  }
  if (data.version > BACKUP_VERSION) {
    throw new Error('This backup was made by a newer version of Vega');
  }
  const {settings, providers, library, history, progress, followedShows, feed} = data;
  const settingsValid = settings !== undefined && settings !== null &&
    typeof settings === 'object' && !Array.isArray(settings);
  const providersValid = providers !== undefined && providers !== null &&
    typeof providers === 'object' && !Array.isArray(providers) &&
    Array.isArray(providers.installed) && Array.isArray(providers.sources) &&
    Array.isArray(providers.modules);
  if ((settings !== undefined && !settingsValid) ||
    (providers !== undefined && !providersValid) ||
    (data.version < 2 && (!settingsValid || !providersValid)) ||
    (settings === undefined && providers === undefined && library === undefined && history === undefined && progress === undefined && followedShows === undefined && feed === undefined)) {
    throw new Error('This backup file is incomplete');
  }
  if (data.durableLibrary !== undefined) {
    const tables = backupTables(data);
    const rows = data.durableLibrary;
    if (!tables.length || !rows || typeof rows !== 'object' ||
        Object.keys(rows).length !== tables.length ||
        tables.some(table => !Array.isArray(rows[table]))) {
      throw new Error('Invalid durable library backup');
    }
  }
  validateLibraryBackup(data.library);
  validateHistoryBackup(data.history);
  validateProgressBackup(data.progress);
  validateFollowedShowsBackup(data.followedShows);
  validateFeedBackup(data.feed);
  return data;
};

const syncThemeStoreFromStorage = (): void => {
  // The theme store keeps its own persisted copy, so update it too. Do this
  // before selecting the provider so it cannot overwrite it (see #526).
  useThemeStore.setState({
    primary: settingsStorage.getPrimaryColor(),
    isCustom: settingsStorage.isCustomTheme(),
    source: settingsStorage.getAccentSource(),
  });
};

const restoreSettingsSection = (
  settings: Record<string, SettingValue> | undefined,
  mode: BackupRestoreMode,
): void => {
  if (settings === undefined) return;
  if (mode !== 'merge') {
    for (const [key, type] of Object.entries(BACKUP_SETTINGS)) {
      const value = settings[key];
      if (!isValidSetting(value, type)) {
        continue;
      }
      if (key === SettingsKeys.NAVIGATION_TAB_ORDER) {
        writeSetting(key, type, normalizeNavigationTabOrder(value as string[]));
      } else if (key === SettingsKeys.HIDDEN_NAVIGATION_TABS) {
        const normalizedHidden = normalizeHiddenNavigationTabs(value as string[]);
        writeSetting(key, type, normalizedHidden);
        mainStorage.setBool(
          SettingsKeys.HIDE_DOWNLOADS_TAB,
          normalizedHidden.includes('DownloadsStack'),
        );
      } else if (key === SettingsKeys.HIDE_DOWNLOADS_TAB) {
        writeSetting(key, type, value);
        if (!isValidSetting(settings[SettingsKeys.HIDDEN_NAVIGATION_TABS], 'array')) {
          mainStorage.setArray(
            SettingsKeys.HIDDEN_NAVIGATION_TABS,
            value ? ['DownloadsStack'] : [],
          );
        }
      } else {
        writeSetting(key, type, value);
      }
    }
    syncThemeStoreFromStorage();
    const {default: navigationPreferencesStore} =
      require('./zustand/navigationPreferencesStore') as typeof import('./zustand/navigationPreferencesStore');
    navigationPreferencesStore?.getState?.()?.syncFromStorage?.();
    return;
  }

  const localHasThemeAccent = Array.from(THEME_ACCENT_KEYS).some(key =>
    mainStorage.hasKey(key),
  );
  let wroteThemeAccent = false;

  for (const [key, type] of Object.entries(BACKUP_SETTINGS)) {
    const value = settings[key];
    if (!isValidSetting(value, type)) {
      continue;
    }
    if (key === SettingsKeys.PROVIDER_ORDER) {
      if (mainStorage.hasKey(key)) {
        const localOrder = mainStorage.getArray<string>(key) || [];
        const seen = new Set(localOrder);
        const unseen = (value as string[]).filter(item => !seen.has(item));
        if (unseen.length > 0) {
          writeSetting(key, type, [...localOrder, ...unseen]);
        }
      } else {
        writeSetting(key, type, value);
      }
      continue;
    }
    if (THEME_ACCENT_KEYS.has(key)) {
      if (!localHasThemeAccent) {
        writeSetting(key, type, value);
        wroteThemeAccent = true;
      }
      continue;
    }
    if (!mainStorage.hasKey(key)) {
      if (key === SettingsKeys.NAVIGATION_TAB_ORDER) {
        writeSetting(key, type, normalizeNavigationTabOrder(value as string[]));
      } else if (key === SettingsKeys.HIDDEN_NAVIGATION_TABS) {
        const normalizedHidden = normalizeHiddenNavigationTabs(value as string[]);
        writeSetting(key, type, normalizedHidden);
        mainStorage.setBool(
          SettingsKeys.HIDE_DOWNLOADS_TAB,
          normalizedHidden.includes('DownloadsStack'),
        );
      } else if (key === SettingsKeys.HIDE_DOWNLOADS_TAB) {
        writeSetting(key, type, value);
        if (
          !mainStorage.hasKey(SettingsKeys.HIDDEN_NAVIGATION_TABS) &&
          !isValidSetting(settings[SettingsKeys.HIDDEN_NAVIGATION_TABS], 'array')
        ) {
          mainStorage.setArray(
            SettingsKeys.HIDDEN_NAVIGATION_TABS,
            value ? ['DownloadsStack'] : [],
          );
        }
      } else {
        writeSetting(key, type, value);
      }
    }
  }

  if (wroteThemeAccent) {
    syncThemeStoreFromStorage();
  }
  const {default: navigationPreferencesStore} =
    require('./zustand/navigationPreferencesStore') as typeof import('./zustand/navigationPreferencesStore');
  navigationPreferencesStore?.getState?.()?.syncFromStorage?.();
};

const restoreProvidersSection = (
  providers: VegaBackup['providers'],
  mode: BackupRestoreMode,
): void => {
  if (!providers) return;
  const {installed, sources, modules, disabled, selected} = providers;

  if (mode !== 'merge') {
    if (Array.isArray(installed)) {
      const validProviders = installed.filter(isProvider);
      mainStorage.setArray(ExtensionKeys.INSTALLED_PROVIDERS, validProviders);
      useContentStore.getState().setInstalledProviders(validProviders);
    }
    if (Array.isArray(sources)) {
      mainStorage.setArray(
        ExtensionKeys.PROVIDER_SOURCES,
        sources.filter(isProviderSource),
      );
    }
    if (Array.isArray(modules)) {
      mainStorage.setArray(
        ExtensionKeys.PROVIDER_MODULES,
        modules.filter(isProviderModule),
      );
    }
    if (isStringArray(disabled)) {
      mainStorage.setArray(ProvidersKeys.DISABLED_PROVIDERS, disabled);
    }
    if (isProvider(selected)) {
      useContentStore.getState().setProvider(selected);
    }
    return;
  }

  // Capture locally installed providers before merging so imported entries in
  // `disabled` never disable a provider that was already active here.
  const localInstalled =
    mainStorage.getArray<ProviderExtension>(ExtensionKeys.INSTALLED_PROVIDERS) ||
    [];
  const localInstalledValues = new Set(localInstalled.map(p => p.value));

  if (Array.isArray(installed)) {
    const mergedInstalled = [...localInstalled];
    const seenProviders = new Set(
      localInstalled.map(p => `${p.value}::${p.source?.author || ''}`),
    );
    for (const provider of installed) {
      if (!isProvider(provider)) continue;
      const key = `${provider.value}::${provider.source?.author || ''}`;
      if (!seenProviders.has(key)) {
        seenProviders.add(key);
        mergedInstalled.push(provider);
      }
    }
    mainStorage.setArray(ExtensionKeys.INSTALLED_PROVIDERS, mergedInstalled);
    useContentStore.getState().setInstalledProviders(mergedInstalled);
  }

  if (Array.isArray(sources)) {
    const localSources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    const mergedSources = localSources.map(source => ({...source}));
    const seenAuthors = new Set(localSources.map(source => source.author));
    let hasDefault = localSources.some(source => source.isDefault);
    const localUsesSelected = localSources.some(
      source => typeof source.selected === 'boolean',
    );
    for (const source of sources) {
      if (!isProviderSource(source) || seenAuthors.has(source.author)) {
        continue;
      }
      seenAuthors.add(source.author);
      const importedSource: ProviderSource = {...source};
      if (hasDefault) {
        importedSource.isDefault = false;
      } else if (importedSource.isDefault) {
        hasDefault = true;
      }
      if (localUsesSelected && typeof importedSource.selected !== 'boolean') {
        importedSource.selected = true;
      }
      mergedSources.push(importedSource);
    }
    if (mergedSources.length > 0 && !mergedSources.some(s => s.isDefault)) {
      mergedSources[0] = {...mergedSources[0], isDefault: true};
    }
    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, mergedSources);
  }

  if (Array.isArray(modules)) {
    const localModules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];
    const mergedModules = [...localModules];
    const seenModules = new Set(
      localModules.map(mod => `${mod.value}::${mod.sourceAuthor || ''}`),
    );
    for (const mod of modules) {
      if (!isProviderModule(mod)) continue;
      const key = `${mod.value}::${mod.sourceAuthor || ''}`;
      if (!seenModules.has(key)) {
        seenModules.add(key);
        mergedModules.push(mod);
      }
    }
    mainStorage.setArray(ExtensionKeys.PROVIDER_MODULES, mergedModules);
  }

  if (isStringArray(disabled)) {
    const localDisabled =
      mainStorage.getArray<string>(ProvidersKeys.DISABLED_PROVIDERS) || [];
    const seenDisabled = new Set(localDisabled);
    const mergedDisabled = [...localDisabled];
    for (const value of disabled) {
      if (!seenDisabled.has(value) && !localInstalledValues.has(value)) {
        seenDisabled.add(value);
        mergedDisabled.push(value);
      }
    }
    mainStorage.setArray(ProvidersKeys.DISABLED_PROVIDERS, mergedDisabled);
  }

  if (isProvider(selected) && !useContentStore.getState().provider?.value) {
    useContentStore.getState().setProvider(selected);
  }
};

export const restoreBackup = (
  backup: VegaBackup,
  options?: {mode?: BackupRestoreMode},
): void => {
  const mode: BackupRestoreMode = options?.mode ?? 'replace';
  validateLibraryBackup(backup.library);
  validateHistoryBackup(backup.history);
  validateProgressBackup(backup.progress);
  validateFollowedShowsBackup(backup.followedShows);
  validateFeedBackup(backup.feed);
  restoreLibraryBackup(backup.library, {mode});
  restoreHistoryBackup(backup.history);
  restoreProgressBackup(backup.progress);
  restoreFollowedShowsBackup(backup.followedShows, {mode});
  restoreFeedBackup(backup.feed, {mode});
  restoreSettingsSection(backup.settings, mode);
  restoreProvidersSection(backup.providers, mode);
};

const getBackupFileName = () =>
  `vega-backup-${new Date().toISOString().slice(0, 10)}`;

/**
 * Saves a single backup document without requesting access to its whole folder.
 * Returns false when the user cancels the picker.
 */
export function backupTables(backup: VegaBackup): string[] {
  return [
    ...(backup.library !== undefined ? ['watchlist', 'collections', 'memberships'] : []),
    ...(backup.history !== undefined ? ['history'] : []),
    ...(backup.progress !== undefined ? ['progress'] : []),
    ...(backup.feed !== undefined ? ['feed_catalogs', 'feed_settings'] : []),
    ...(backup.providers !== undefined ? ['provider_states'] : []),
    ...(backup.library !== undefined && backup.history !== undefined && backup.progress !== undefined
      ? ['titles', 'title_aliases', 'episodes', 'assets', 'deletions', 'clear_markers']
      : []),
  ];
}

export function resolveBackupReplaceTables(backup: VegaBackup): string[] {
  const candidates = backupTables(backup);
  if (!backup.durableLibrary) return candidates;
  return candidates.filter(table =>
    Object.prototype.hasOwnProperty.call(backup.durableLibrary, table) &&
    Array.isArray(backup.durableLibrary![table]),
  );
}

async function createPortableBackup(selection: Partial<BackupSelection>): Promise<VegaBackup> {
  const backup = createBackup(selection);
  const tables = backupTables(backup);
  if (tables.length) {
    const {exportSyncV2Backup} = await import('./sync/syncService');
    backup.durableLibrary = await exportSyncV2Backup(tables);
  }
  return backup;
}

export const exportBackup = async (selection: Partial<BackupSelection> = ALL_SECTIONS): Promise<boolean> => {
  const contents = JSON.stringify(await createPortableBackup(selection), null, 2);
  if (Platform.OS === 'ios') {
    const {iosFiles} = require('../platform/iosFiles') as typeof import('../platform/iosFiles');
    return iosFiles().exportText(`${getBackupFileName()}.json`, contents);
  }
  if (Platform.OS === 'android') {
    if (!NativeModules.BackupExport?.save) {
      throw new Error('Please update the app to use the backup save dialog.');
    }
    return NativeModules.BackupExport.save(
      `${getBackupFileName()}.json`,
      contents,
    );
  }
  const permission =
    await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!permission.granted) {
    return false;
  }
  const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
    permission.directoryUri,
    getBackupFileName(),
    'application/json',
  );
  await FileSystem.StorageAccessFramework.writeAsStringAsync(
    fileUri,
    contents,
  );
  return true;
};

/**
 * Asks for a backup file and reads it.
 * Returns undefined when the user cancels the file picker.
 */
export const pickBackup = async (): Promise<VegaBackup | undefined> => {
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'application/octet-stream', 'text/plain'],
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled || !result.assets?.[0]) {
    return undefined;
  }
  const text = await FileSystem.readAsStringAsync(result.assets[0].uri);
  return parseBackup(text);
};
