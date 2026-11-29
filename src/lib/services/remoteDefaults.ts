import {mainStorage, registerStorageClearHook} from '../storage/StorageService';
import {
  type DefaultOverride,
  REMOTE_DEFAULTS_VALUES_KEY,
  loadDefaultOverridesFromJson,
  parseRemoteDefaults,
  setDefaultOverrides,
} from '../storage/defaultOverrides';

export {parseRemoteDefaults};

const CONFIG_URL =
  'https://cdn.jsdelivr.net/gh/vega-org/vega-app@main/remote-defaults.json';
const MAX_CONFIG_SIZE = 32_768;
const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const VALUES_KEY = REMOTE_DEFAULTS_VALUES_KEY;
const FETCHED_AT_KEY = 'remoteDefaults:fetchedAt';

let inFlightRefresh: Promise<string[]> | null = null;

export function shouldRefreshRemoteDefaults(now = Date.now()): boolean {
  const fetchedAt = mainStorage.getNumber(FETCHED_AT_KEY);
  if (
    typeof fetchedAt !== 'number' ||
    !Number.isFinite(fetchedAt) ||
    fetchedAt <= 0
  ) {
    return true;
  }
  return now < fetchedAt || now - fetchedAt >= REFRESH_INTERVAL_MS;
}

export function loadCachedRemoteDefaults(): string[] {
  try {
    return loadDefaultOverridesFromJson(mainStorage.getString(VALUES_KEY));
  } catch {
    return setDefaultOverrides({});
  }
}

async function fetchAndApplyRemoteDefaults(
  signal?: AbortSignal,
): Promise<string[]> {
  if (signal?.aborted) {
    return [];
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(abort, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(CONFIG_URL, {signal: controller.signal});
    if (!response.ok) {
      return [];
    }
    const body = await response.text();
    if (controller.signal.aborted || body.length > MAX_CONFIG_SIZE) {
      return [];
    }
    const values: Record<string, DefaultOverride> | undefined =
      parseRemoteDefaults(JSON.parse(body));
    if (!values || controller.signal.aborted) {
      return [];
    }
    mainStorage.setString(VALUES_KEY, JSON.stringify(values));
    mainStorage.setNumber(FETCHED_AT_KEY, Date.now());
    return setDefaultOverrides(values);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

export function refreshRemoteDefaults(
  signal?: AbortSignal,
): Promise<string[]> {
  if (signal?.aborted) {
    return Promise.resolve([]);
  }
  if (inFlightRefresh) {
    return inFlightRefresh;
  }
  if (!shouldRefreshRemoteDefaults()) {
    return Promise.resolve([]);
  }
  const task = fetchAndApplyRemoteDefaults(signal).finally(() => {
    inFlightRefresh = null;
  });
  inFlightRefresh = task;
  return task;
}

// Apply cached remote defaults on module load so mock-based tests and late-bound readers stay synced.
loadCachedRemoteDefaults();

// Clearing app storage drops the cached config, so drop the in-memory defaults with it.
registerStorageClearHook(() => setDefaultOverrides({}));
