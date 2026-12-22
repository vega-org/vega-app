export interface SyncCredentialStore {
  getPairKey(deviceId: string): Promise<string | null>;
  setPairKey(deviceId: string, pairKeyHex: string): Promise<void>;
  deletePairKey(deviceId: string): Promise<void>;
  getTlsPin?(deviceId: string): Promise<string | null>;
  setTlsPin?(deviceId: string, certSha256Hex: string): Promise<void>;
  deleteTlsPin?(deviceId: string): Promise<void>;
  clearAll(): Promise<void>;
}

const INSTANCE_ID = 'vega-sync-credentials';
const DEVICE_LIST_KEY = '__devices__';

function pairKeySlot(deviceId: string): string {
  return `pair:${deviceId}`;
}

function tlsPinSlot(deviceId: string): string {
  return `tls:${deviceId}`;
}

export function createMemoryCredentialStore(): SyncCredentialStore {
  const map = new Map<string, string>();
  return {
    async getPairKey(deviceId) {
      return map.get(pairKeySlot(deviceId)) ?? null;
    },
    async setPairKey(deviceId, pairKeyHex) {
      map.set(pairKeySlot(deviceId), pairKeyHex.toLowerCase());
    },
    async deletePairKey(deviceId) {
      map.delete(pairKeySlot(deviceId));
    },
    async getTlsPin(deviceId) {
      return map.get(tlsPinSlot(deviceId)) ?? null;
    },
    async setTlsPin(deviceId, certSha256Hex) {
      const normalized = certSha256Hex.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(normalized)) {
        throw new Error('Invalid TLS certificate pin format');
      }
      map.set(tlsPinSlot(deviceId), normalized);
    },
    async deleteTlsPin(deviceId) {
      map.delete(tlsPinSlot(deviceId));
    },
    async clearAll() {
      map.clear();
    },
  };
}

let cachedMobileStorage:
  | {
      getString(key: string): string | null | undefined;
      setString(key: string, value: string): unknown;
      removeItem(key: string): unknown;
      clearStore?(): unknown;
    }
  | undefined;

function getEncryptedStorage() {
  if (!cachedMobileStorage) {
    // Lazy require avoids loading native MMKV in pure Node/Jest unit tests.
    const {MMKVLoader} = require('react-native-mmkv-storage') as {
      MMKVLoader: new () => {
        withInstanceID(id: string): {
          withEncryption(): {
            initialize(): NonNullable<typeof cachedMobileStorage>;
          };
        };
      };
    };
    cachedMobileStorage = new MMKVLoader()
      .withInstanceID(INSTANCE_ID)
      .withEncryption()
      .initialize();
  }
  return cachedMobileStorage;
}

function readDeviceIds(storage: NonNullable<typeof cachedMobileStorage>): string[] {
  const raw = storage.getString(DEVICE_LIST_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function createMobileCredentialStore(): SyncCredentialStore {
  return {
    async getPairKey(deviceId) {
      const value = getEncryptedStorage().getString(pairKeySlot(deviceId));
      return value ? value.trim().toLowerCase() : null;
    },
    async setPairKey(deviceId, pairKeyHex) {
      const normalized = pairKeyHex.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(normalized)) {
        throw new Error('Invalid pairing key hex format');
      }
      const storage = getEncryptedStorage();
      storage.setString(pairKeySlot(deviceId), normalized);
      const ids = readDeviceIds(storage);
      if (!ids.includes(deviceId)) {
        ids.push(deviceId);
        storage.setString(DEVICE_LIST_KEY, JSON.stringify(ids));
      }
    },
    async deletePairKey(deviceId) {
      const storage = getEncryptedStorage();
      storage.removeItem(pairKeySlot(deviceId));
      const ids = readDeviceIds(storage).filter(id => id !== deviceId);
      storage.setString(DEVICE_LIST_KEY, JSON.stringify(ids));
    },
    async getTlsPin(deviceId) {
      const value = getEncryptedStorage().getString(tlsPinSlot(deviceId));
      return value ? value.trim().toLowerCase() : null;
    },
    async setTlsPin(deviceId, certSha256Hex) {
      const normalized = certSha256Hex.trim().toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(normalized)) {
        throw new Error('Invalid TLS certificate pin format');
      }
      const storage = getEncryptedStorage();
      storage.setString(tlsPinSlot(deviceId), normalized);
      const ids = readDeviceIds(storage);
      if (!ids.includes(deviceId)) {
        ids.push(deviceId);
        storage.setString(DEVICE_LIST_KEY, JSON.stringify(ids));
      }
    },
    async deleteTlsPin(deviceId) {
      const storage = getEncryptedStorage();
      storage.removeItem(tlsPinSlot(deviceId));
    },
    async clearAll() {
      const storage = getEncryptedStorage();
      const ids = readDeviceIds(storage);
      for (const id of ids) {
        storage.removeItem(pairKeySlot(id));
        storage.removeItem(tlsPinSlot(id));
      }
      storage.removeItem(DEVICE_LIST_KEY);
      if (typeof storage.clearStore === 'function') {
        storage.clearStore();
      }
    },
  };
}
