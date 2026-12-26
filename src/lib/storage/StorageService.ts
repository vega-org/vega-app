import {MMKVLoader} from 'react-native-mmkv-storage';
import {accountBackendEnabled} from '../account/config';
import type {StateStorage} from 'zustand/middleware';
import {
  REMOTE_DEFAULTS_VALUES_KEY,
  getDefaultOverride,
  loadDefaultOverridesFromJson,
  setDefaultOverrides,
} from './defaultOverrides';

/**
 * Interface for the StorageService class
 */
export interface IStorageService {
  getRevision?(key: string): number;
  getString(key: string): string | undefined;
  setString(key: string, value: string): void;
  getBool(key: string, defaultValue?: boolean): boolean;
  setBool(key: string, value: boolean): void;
  getNumber(key: string): number | undefined;
  setNumber(key: string, value: number): void;
  getObject<T>(key: string): T | undefined;
  setObject<T>(key: string, value: T): void;
  getArray<T>(key: string): T[] | undefined;
  setArray<T>(key: string, value: T[]): void;
  delete(key: string): void;
  contains(key: string): boolean;
  hasKey(key: string): boolean;
  clearAll(): void;
  getKeys(): Promise<string[]>;
}

/**
 * Base storage service that wraps MMKV operations
 */
export class StorageService implements IStorageService {
  // Define storage variable with proper typing
  private storage;
  private readonly useDefaultOverrides: boolean;
  private revision = 0;
  private clearedAt = 0;
  private readonly keyRevisions = new Map<string, number>();

  protected storageKey(key: string): string {
    return key;
  }

  getRevision(key: string): number {
    key = this.storageKey(key);
    return this.keyRevisions.get(key) ?? this.clearedAt;
  }

  private didWrite(key: string): void {
    this.keyRevisions.set(key, ++this.revision);
  }

  constructor(instanceId?: string, options?: {defaultOverrides?: boolean}) {
    this.useDefaultOverrides = options?.defaultOverrides === true;
    const loader = new MMKVLoader();
    this.storage = instanceId
      ? loader.withInstanceID(instanceId).initialize()
      : loader.initialize();
    if (this.useDefaultOverrides) {
      const cachedDefaults = this.storage.getString(REMOTE_DEFAULTS_VALUES_KEY);
      if (cachedDefaults != null) {
        loadDefaultOverridesFromJson(cachedDefaults);
      }
    }
  }

  // String operations
  getString(key: string): string | undefined {
    key = this.storageKey(key);
    const value = this.storage.getString(key);
    if (value != null) {
      return value;
    }
    if (this.useDefaultOverrides) {
      const override = getDefaultOverride(key);
      if (typeof override === 'string') {
        return override;
      }
    }
    return undefined;
  }

  setString(key: string, value: string): void {
    key = this.storageKey(key);
    this.storage.setString(key, value);
    this.didWrite(key);
  }

  // Boolean operations
  getBool(key: string, defaultValue?: boolean): boolean {
    key = this.storageKey(key);
    const value = this.storage.getBool(key);
    if (value != null) {
      return value;
    }
    if (this.useDefaultOverrides) {
      const override = getDefaultOverride(key);
      if (typeof override === 'boolean') {
        return override;
      }
    }
    return defaultValue || false;
  }

  setBool(key: string, value: boolean): void {
    key = this.storageKey(key);
    this.storage.setBool(key, value);
    this.didWrite(key);
  }

  // Number operations
  getNumber(key: string): number | undefined {
    key = this.storageKey(key);
    // Use getInt or getFloat equivalent methods which exist in MMKV
    const value = this.storage.getInt(key);
    if (value != null) {
      return value;
    }
    if (this.useDefaultOverrides) {
      const override = getDefaultOverride(key);
      if (typeof override === 'number') {
        return override;
      }
    }
    return undefined;
  }

  setNumber(key: string, value: number): void {
    key = this.storageKey(key);
    // Use setInt for number values
    this.storage.setInt(key, value);
    this.didWrite(key);
  }

  // Object operations
  getObject<T>(key: string): T | undefined {
    key = this.storageKey(key);
    const json = this.storage.getString(key);
    if (!json) {
      return undefined;
    }
    try {
      return JSON.parse(json) as T;
    } catch (e) {
      console.error(`Failed to parse stored object for key ${key}:`, e);
      return undefined;
    }
  }

  setObject<T>(key: string, value: T): void {
    this.setString(key, JSON.stringify(value));
  }

  // Array operations
  getArray<T>(key: string): T[] | undefined {
    return this.getObject<T[]>(key);
  }

  setArray<T>(key: string, value: T[]): void {
    this.setObject(key, value);
  }

  // Delete operations
  delete(key: string): void {
    key = this.storageKey(key);
    this.storage.removeItem(key);
    this.didWrite(key);
  }

  // Check if key exists
  contains(key: string): boolean {
    key = this.storageKey(key);
    // Check if key exists by attempting to get the value
    return (
      this.storage.getString(key) !== undefined ||
      this.storage.getBool(key) !== undefined ||
      this.storage.getInt(key) !== undefined
    );
  }

  // Check if a key was saved, whatever its type
  hasKey(key: string): boolean {
    key = this.storageKey(key);
    return this.storage.indexer.hasKey(key);
  }

  // Clear all storage
  clearAll(): void {
    this.storage.clearStore();
    this.keyRevisions.clear();
    this.clearedAt = ++this.revision;
    if (this.useDefaultOverrides) {
      setDefaultOverrides({});
    }
  }

  // Get all keys
  async getKeys(): Promise<string[]> {
    if (this.storage?.indexer?.getKeys) {
      try {
        const keys = await this.storage.indexer.getKeys();
        return Array.isArray(keys) ? keys : [];
      } catch {
        return [];
      }
    }
    return [];
  }
}

// Create and export default instances
// Only user collections and their sync bookkeeping change namespace.
// Guest data keeps its original keys. Extensions stay on the device.
const profileKeys = new Set([
  'watchlist', 'library-collections', 'library-default-collection-added',
  'library-active-source', 'library-imported-lists', 'library-external-attachments',
  'continue-watching-storage', 'followed-shows', 'followed-shows-auto-download',
  'followed-shows-last-checked-at', 'followed-shows-last-background-check-at',
  'feed-catalogs-v1', 'feed-defaults-seeded-v1', 'feed-settings-v1',
  // Downloads, device identity and download deletions belong to the shared folder.
  'vega-sync-history', 'vega-sync-progress-cleared-at', 'syncEnabled',
]);

const activeProfileKey = 'vega-active-data-profile';
class MainStorage extends StorageService {
  // Keep the saved account selection untouched for a later account-enabled build.
  profile = accountBackendEnabled ? super.getString(activeProfileKey) || 'guest' : 'guest';

  protected storageKey(key: string): string {
    return this.profile && this.profile !== 'guest' && profileKeys.has(key)
      ? 'vega-data:' + this.profile + ':' + key
      : key;
  }

  clearAll(): void {
    this.profile = 'guest';
    super.clearAll();
  }
}

const profileStorage = new MainStorage(undefined, {defaultOverrides: true});
export const mainStorage: IStorageService = profileStorage;
export const getDataProfile = () => profileStorage.profile;
export function selectDataProfile(scope: string): void {
  profileStorage.profile = scope;
  mainStorage.setString(activeProfileKey, scope);
}

// Guest snapshots are read synchronously without changing the persisted profile.
export function readGuestData<T>(read: () => T): T {
  const previous = profileStorage.profile;
  profileStorage.profile = 'guest';
  try {
    return read();
  } finally {
    profileStorage.profile = previous;
  }
}
export const cacheStorage: IStorageService = new StorageService('cache');
export const providerKvStorage: IStorageService = new StorageService(
  'provider_kv',
);
// Cookies saved by providers, one jar per source author.
export const providerCookieStorage: IStorageService = new StorageService(
  'provider_cookies',
);

const storageClearHooks: Array<() => void> = [];
export const registerStorageClearHook = (hook: () => void): void => {
  storageClearHooks.push(hook);
};

export const clearAllMMKVStorage = (): void => {
  cacheStorage.clearAll();
  mainStorage.clearAll();
  providerKvStorage.clearAll();
  providerCookieStorage.clearAll();
  storageClearHooks.forEach(hook => {
    try {
      hook();
    } catch (e) {
      console.error("Error running storage clear hook:", e);
    }
  });
};

export const createZustandStorage = (
  storage: IStorageService = mainStorage,
): StateStorage => ({
  getItem: name => storage.getString(name) ?? null,
  setItem: (name, value) => storage.setString(name, value),
  removeItem: name => storage.delete(name),
});
