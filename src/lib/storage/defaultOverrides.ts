import {SettingsKeys} from './settingsKeys';

export type DefaultOverride = boolean | number | string;

export const REMOTE_DEFAULTS_VALUES_KEY = 'remoteDefaults:values';

const MAX_STRING_LENGTH = 500;
const EXTRA_ALLOWED_SETTINGS = [
  'disableDrawer',
  'showRecentlyWatched',
  'useExternalPlayer',
  'alwaysExternalDownloader',
] as const;
const ALLOWED_KEYS = new Set<string>([
  ...Object.values(SettingsKeys),
  ...EXTRA_ALLOWED_SETTINGS,
]);
const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
// Never defaultable from the CDN: consent, command args, URLs, keys, device paths, user data, launcher aliases, array-serialized lists.
const BLOCKED_SETTINGS = new Set<string>([
  SettingsKeys.TELEMETRY_OPT_IN,
  SettingsKeys.VERIFICATION_WINDOWS,
  SettingsKeys.TORRENT_ENABLED,
  SettingsKeys.PLAY_STORE_P2P_ENABLED,
  SettingsKeys.TORRENT_SEEDING_ENABLED,
  SettingsKeys.TORRENT_ROUTE_VIA_WARP,
  SettingsKeys.TORRENT_WARP_KILL_SWITCH,
  SettingsKeys.BYEDPI_CMD_ARGS,
  SettingsKeys.DOH_CUSTOM_URL,
  SettingsKeys.TMDB_API_KEY,
  SettingsKeys.TMDB_API_KEY_REVISION,
  SettingsKeys.DOWNLOAD_LOCATION,
  SettingsKeys.SETTINGS_SEARCH_HISTORY,
  SettingsKeys.PROVIDER_ORDER,
  SettingsKeys.HIDDEN_PLAYER_CONTROLS,
  SettingsKeys.LAUNCHER_ICON,
  SettingsKeys.EXCLUDED_QUALITIES,
]);

let overrides: Record<string, DefaultOverride> = {};

const asObject = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function isValidOverride(value: unknown): value is DefaultOverride {
  if (typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (typeof value === 'string') {
    return value.length > 0 && value.length <= MAX_STRING_LENGTH;
  }
  return false;
}

export function parseRemoteDefaults(
  data: unknown,
): Record<string, DefaultOverride> | undefined {
  const root = asObject(data);
  const rawDefaults = asObject(root?.defaults);
  if (!rawDefaults) {
    return undefined;
  }
  const parsed: Record<string, DefaultOverride> = {};
  for (const [key, value] of Object.entries(rawDefaults)) {
    if (
      BLOCKED_KEYS.has(key) ||
      BLOCKED_SETTINGS.has(key) ||
      !ALLOWED_KEYS.has(key)
    ) {
      continue;
    }
    if (isValidOverride(value)) {
      parsed[key] = value;
    }
  }
  return parsed;
}

export function setDefaultOverrides(
  next: Record<string, DefaultOverride>,
): string[] {
  const nextCopy = {...next};
  const allKeys = new Set([...Object.keys(overrides), ...Object.keys(nextCopy)]);
  const changedKeys: string[] = [];
  for (const key of allKeys) {
    const prevValue = Object.prototype.hasOwnProperty.call(overrides, key)
      ? overrides[key]
      : undefined;
    const nextValue = Object.prototype.hasOwnProperty.call(nextCopy, key)
      ? nextCopy[key]
      : undefined;
    if (prevValue !== nextValue) {
      changedKeys.push(key);
    }
  }
  overrides = nextCopy;
  return changedKeys;
}

export function loadDefaultOverridesFromJson(
  raw: string | null | undefined,
): string[] {
  if (!raw) {
    return setDefaultOverrides({});
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    const values = parseRemoteDefaults({defaults: parsed});
    return setDefaultOverrides(values ?? {});
  } catch {
    return setDefaultOverrides({});
  }
}

export function getDefaultOverride(key: string): DefaultOverride | undefined {
  return Object.prototype.hasOwnProperty.call(overrides, key)
    ? overrides[key]
    : undefined;
}
