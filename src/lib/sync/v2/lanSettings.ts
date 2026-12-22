function getMainStorage() {
  // Lazy require keeps v2/index.ts free of eager native MMKV initialization in tests.
  const {mainStorage} = require('../../storage/StorageService') as {
    mainStorage: {
      getString(key: string): string | null | undefined;
      setString(key: string, value: string): unknown;
    };
  };
  return mainStorage;
}

export type SyncCategory = 'history' | 'watchlist' | 'assets' | 'feed' | 'providers';
export type LanSyncMode = 'off' | 'lan_only' | 'lan_and_internet';
export type RelayPolicy = 'off' | 'library_only';
export type CategoryNetworkPolicy = 'off' | 'wifi_only' | 'wifi_and_mobile';
export type TransferSelectionMode = 'off' | 'manual' | 'automatic';
export type TransferNetworkPolicy = 'wifi_only' | 'wifi_and_mobile';
export type AutoTransferDirection = 'to_phone' | 'to_desktop' | 'both';
export type AutoTransferScope = 'future_only' | 'all_existing' | 'selected_shows';

export interface InternetSyncSettings {
  signalingUrl: string;
  stunUrls: string[];
  relayPolicy: RelayPolicy;
  historyNetwork: CategoryNetworkPolicy;
  watchlistNetwork: CategoryNetworkPolicy;
  mobileDataBudgetMb: number | null;
}

export const DEFAULT_INTERNET_SYNC_SETTINGS: InternetSyncSettings = {
  signalingUrl: '',
  stunUrls: [],
  relayPolicy: 'library_only',
  historyNetwork: 'wifi_and_mobile',
  watchlistNetwork: 'wifi_and_mobile',
  mobileDataBudgetMb: null,
};

export interface FileTransferSettings {
  selectionMode: TransferSelectionMode;
  videoNetwork: TransferNetworkPolicy;
  subtitleNetwork: TransferNetworkPolicy;
  includeSubtitlesWithVideo: boolean;
  allowMeteredWifi: boolean;
  allowRoaming: boolean;
  minFreeSpaceMb: number;
  autoDirection: AutoTransferDirection;
  autoScope: AutoTransferScope;
  autoEnabledAtMs: number | null;
  autoSelectedShows: string[];
  requireChargingForAuto: boolean;
  pauseOnBatterySaver: boolean;
  maxStorageBudgetMb: number | null;
  backgroundSyncEnabled: boolean;
  backgroundIntervalMinutes: number;
}

export const DEFAULT_FILE_TRANSFER_SETTINGS: FileTransferSettings = {
  selectionMode: 'manual',
  videoNetwork: 'wifi_only',
  subtitleNetwork: 'wifi_only',
  includeSubtitlesWithVideo: true,
  allowMeteredWifi: false,
  allowRoaming: false,
  minFreeSpaceMb: 512,
  autoDirection: 'to_phone',
  autoScope: 'future_only',
  autoEnabledAtMs: null,
  autoSelectedShows: [],
  requireChargingForAuto: false,
  pauseOnBatterySaver: true,
  maxStorageBudgetMb: null,
  backgroundSyncEnabled: true,
  backgroundIntervalMinutes: 30,
};

export interface SyncCategoryMeta {
  id: SyncCategory;
  label: string;
  description: string;
  defaultEnabled: boolean;
}

export const SYNC_CATEGORY_META: readonly SyncCategoryMeta[] = [
  {
    id: 'history',
    label: 'Continue watching & history',
    description: 'Watched episodes, playback positions, and clear markers',
    defaultEnabled: true,
  },
  {
    id: 'watchlist',
    label: 'Library',
    description: 'Watchlist items, custom collections, and memberships',
    defaultEnabled: true,
  },
  {
    id: 'feed',
    label: 'Feed',
    description: 'Custom feed rows, order, visibility, hero, and search toggles',
    defaultEnabled: true,
  },
  {
    id: 'assets',
    label: 'Downloaded media & transfers',
    description: 'Sync download metadata and allow resumable encrypted LAN video/subtitle transfers',
    defaultEnabled: true,
  },
  {
    id: 'providers',
    label: 'Providers (opt-in)',
    description:
      'Share author, provider ID and installation status for reference only. Sync never adds sources or installs or removes providers.',
    defaultEnabled: false,
  },
];

export type SyncWriterMode = 'legacy_folder' | 'builtin_lan';

export interface LanSyncSettings {
  mode: LanSyncMode;
  syncWriterMode?: SyncWriterMode;
  categories: Record<SyncCategory, boolean>;
  endpointHints: Record<string, string[]>;
  fileTransfer?: FileTransferSettings;
  internet?: InternetSyncSettings;
}

const LAN_SETTINGS_KEY = 'vega-sync-v2-lan-settings';
const ENDPOINT_HINTS_KEY = 'vega-sync-v2-endpoint-hints';

export const DEFAULT_LAN_SYNC_SETTINGS: LanSyncSettings = {
  mode: 'off',
  syncWriterMode: 'legacy_folder',
  categories: {
    history: true,
    watchlist: true,
    assets: true,
    feed: true,
    providers: false,
  },
  endpointHints: {},
  fileTransfer: {...DEFAULT_FILE_TRANSFER_SETTINGS},
  internet: {...DEFAULT_INTERNET_SYNC_SETTINGS},
};

export function resolveInternetSyncSettings(
  settings?: Partial<InternetSyncSettings> | null,
): InternetSyncSettings {
  const normalizeNet = (v: unknown): CategoryNetworkPolicy =>
    v === 'off' || v === 'wifi_only' || v === 'wifi_and_mobile' ? v : 'wifi_and_mobile';
  const stunUrls = Array.isArray(settings?.stunUrls)
    ? settings.stunUrls
        .filter((u): u is string => typeof u === 'string')
        .map(u => u.trim())
        .filter(u => /^stuns?:/i.test(u))
    : [];
  const budget =
    typeof settings?.mobileDataBudgetMb === 'number' &&
    Number.isFinite(settings.mobileDataBudgetMb) &&
    settings.mobileDataBudgetMb > 0
      ? Math.trunc(settings.mobileDataBudgetMb)
      : null;
  return {
    signalingUrl: typeof settings?.signalingUrl === 'string' ? settings.signalingUrl.trim() : '',
    stunUrls,
    relayPolicy: settings?.relayPolicy === 'off' ? 'off' : 'library_only',
    historyNetwork: normalizeNet(settings?.historyNetwork),
    watchlistNetwork: normalizeNet(settings?.watchlistNetwork),
    mobileDataBudgetMb: budget,
  };
}

export function resolveFileTransferSettings(
  settings?: Partial<FileTransferSettings> | null,
): FileTransferSettings {
  const autoDirection: AutoTransferDirection =
    settings?.autoDirection === 'to_desktop' || settings?.autoDirection === 'both'
      ? settings.autoDirection
      : 'to_phone';
  const autoScope: AutoTransferScope =
    settings?.autoScope === 'all_existing' || settings?.autoScope === 'selected_shows'
      ? settings.autoScope
      : 'future_only';
  const autoEnabledAtMs =
    typeof settings?.autoEnabledAtMs === 'number' &&
    Number.isFinite(settings.autoEnabledAtMs) &&
    settings.autoEnabledAtMs >= 0
      ? Math.trunc(settings.autoEnabledAtMs)
      : null;
  const autoSelectedShows = Array.isArray(settings?.autoSelectedShows)
    ? settings.autoSelectedShows.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
    : [];
  const maxStorageBudgetMb =
    typeof settings?.maxStorageBudgetMb === 'number' &&
    Number.isFinite(settings.maxStorageBudgetMb) &&
    settings.maxStorageBudgetMb > 0
      ? Math.trunc(settings.maxStorageBudgetMb)
      : null;
  const rawInterval =
    typeof settings?.backgroundIntervalMinutes === 'number' &&
    Number.isFinite(settings.backgroundIntervalMinutes)
      ? Math.trunc(settings.backgroundIntervalMinutes)
      : 30;
  return {
    selectionMode:
      settings?.selectionMode === 'off' || settings?.selectionMode === 'automatic'
        ? settings.selectionMode
        : 'manual',
    videoNetwork: 'wifi_only',
    subtitleNetwork: 'wifi_only',
    includeSubtitlesWithVideo: settings?.includeSubtitlesWithVideo !== false,
    allowMeteredWifi: settings?.allowMeteredWifi === true,
    allowRoaming: settings?.allowRoaming === true,
    minFreeSpaceMb:
      typeof settings?.minFreeSpaceMb === 'number' &&
      Number.isFinite(settings.minFreeSpaceMb) &&
      settings.minFreeSpaceMb >= 0
        ? Math.trunc(settings.minFreeSpaceMb)
        : 512,
    autoDirection,
    autoScope,
    autoEnabledAtMs,
    autoSelectedShows,
    requireChargingForAuto: settings?.requireChargingForAuto === true,
    pauseOnBatterySaver: settings?.pauseOnBatterySaver !== false,
    maxStorageBudgetMb,
    backgroundSyncEnabled: settings?.backgroundSyncEnabled !== false,
    backgroundIntervalMinutes: Math.min(Math.max(rawInterval, 15), 720),
  };
}

function readDedicatedEndpointHints(): Record<string, string[]> {
  const storage = getMainStorage();
  const raw = storage.getString(ENDPOINT_HINTS_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string[]> = {};
    for (const [peerId, urls] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(urls)) {
        out[peerId] = urls.filter((u): u is string => typeof u === 'string');
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function readLanSyncSettings(): LanSyncSettings {
  const raw = getMainStorage().getString(LAN_SETTINGS_KEY);
  const dedicatedHints = readDedicatedEndpointHints();
  if (!raw) {
    return {
      mode: DEFAULT_LAN_SYNC_SETTINGS.mode,
      syncWriterMode: DEFAULT_LAN_SYNC_SETTINGS.syncWriterMode,
      categories: {...DEFAULT_LAN_SYNC_SETTINGS.categories},
      endpointHints: dedicatedHints,
      fileTransfer: {...DEFAULT_FILE_TRANSFER_SETTINGS},
      internet: {...DEFAULT_INTERNET_SYNC_SETTINGS},
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<LanSyncSettings>;
    let endpointHints = dedicatedHints;
    // One-time read fallback/migration from legacy shared blob.
    if (Object.keys(dedicatedHints).length === 0 && parsed.endpointHints && typeof parsed.endpointHints === 'object') {
      const migrated: Record<string, string[]> = {};
      for (const [peerId, urls] of Object.entries(parsed.endpointHints)) {
        if (Array.isArray(urls)) {
          migrated[peerId] = urls.filter((u): u is string => typeof u === 'string');
        }
      }
      if (Object.keys(migrated).length > 0) {
        getMainStorage().setString(ENDPOINT_HINTS_KEY, JSON.stringify(migrated));
        endpointHints = migrated;
      }
    }
    const mode: LanSyncMode =
      parsed.mode === 'lan_and_internet'
        ? 'lan_and_internet'
        : parsed.mode === 'lan_only'
          ? 'lan_only'
          : 'off';
    const syncWriterMode: SyncWriterMode =
      parsed.syncWriterMode === 'builtin_lan'
        ? 'builtin_lan'
        : parsed.syncWriterMode === 'legacy_folder'
          ? 'legacy_folder'
          : mode !== 'off'
            ? 'builtin_lan'
            : 'legacy_folder';
    return {
      mode,
      syncWriterMode,
      categories: {
        history: parsed.categories?.history !== false,
        watchlist: parsed.categories?.watchlist !== false,
        assets: parsed.categories?.assets !== false,
        feed: parsed.categories?.feed !== false,
        providers: parsed.categories?.providers === true,
      },
      endpointHints,
      fileTransfer: resolveFileTransferSettings(parsed.fileTransfer),
      internet: resolveInternetSyncSettings(parsed.internet),
    };
  } catch {
    return {
      mode: DEFAULT_LAN_SYNC_SETTINGS.mode,
      syncWriterMode: DEFAULT_LAN_SYNC_SETTINGS.syncWriterMode,
      categories: {...DEFAULT_LAN_SYNC_SETTINGS.categories},
      endpointHints: dedicatedHints,
      fileTransfer: {...DEFAULT_FILE_TRANSFER_SETTINGS},
      internet: {...DEFAULT_INTERNET_SYNC_SETTINGS},
    };
  }
}

export function writeLanSyncSettings(next: LanSyncSettings): void {
  // Never persist endpointHints inside the shared settings blob so settings writes cannot clobber endpoints.
  const withoutHints = {
    mode: next.mode,
    syncWriterMode: next.syncWriterMode ?? (next.mode !== 'off' ? 'builtin_lan' : 'legacy_folder'),
    categories: next.categories,
    fileTransfer: next.fileTransfer,
    internet: resolveInternetSyncSettings(next.internet),
  };
  getMainStorage().setString(LAN_SETTINGS_KEY, JSON.stringify(withoutHints));
}

export function updatePeerEndpointHints(peerDeviceId: string, endpoints: string[]): void {
  const hints = readDedicatedEndpointHints();
  hints[peerDeviceId] = endpoints;
  getMainStorage().setString(ENDPOINT_HINTS_KEY, JSON.stringify(hints));
}

export function clearPeerEndpointHints(peerDeviceId: string): void {
  const hints = readDedicatedEndpointHints();
  if (peerDeviceId in hints) {
    delete hints[peerDeviceId];
    getMainStorage().setString(ENDPOINT_HINTS_KEY, JSON.stringify(hints));
  }
}

export function clearAllPeerEndpointHints(): void {
  getMainStorage().setString(ENDPOINT_HINTS_KEY, '{}');
}

export function getEnabledCategories(settings: LanSyncSettings): SyncCategory[] {
  const out: SyncCategory[] = [];
  if (settings.categories.history) out.push('history');
  if (settings.categories.watchlist) out.push('watchlist');
  if (settings.categories.feed) out.push('feed');
  if (settings.categories.assets) out.push('assets');
  if (settings.categories.providers) out.push('providers');
  return out;
}
