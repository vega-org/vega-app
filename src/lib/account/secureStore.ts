import {MMKVLoader} from 'react-native-mmkv-storage';
import type {SavedAccountSummary, StoredAccountSession} from './types';

interface SecureKeyValue {
  getString(key: string): string | null | undefined;
  setString(key: string, value: string): void;
  removeItem(key: string): void;
  clearStore(): void;
}

const ACTIVE_KEY = '__active_account_key__';
const SAVED_KEYS = '__saved_account_keys__';
const SESSION_PREFIX = 'session:';

let backingStore: SecureKeyValue | undefined;

function getStore(): SecureKeyValue {
  if (!backingStore) {
    backingStore = new MMKVLoader()
      .withInstanceID('vega-account-auth')
      .withEncryption()
      .initialize();
  }
  return backingStore;
}

export function setAccountAuthStoreForTests(store: SecureKeyValue | undefined): void {
  backingStore = store;
}

export function accountScopeKey(serverId: string, accountId: string): string {
  return `${encodeURIComponent(serverId)}::${encodeURIComponent(accountId)}`;
}

export function profileNamespaceKey(
  serverId: string,
  accountId: string,
  profileId: string,
): string {
  return `${encodeURIComponent(serverId)}::${encodeURIComponent(accountId)}::${encodeURIComponent(profileId)}`;
}

function readSavedKeys(store: SecureKeyValue): string[] {
  const raw = store.getString(SAVED_KEYS);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeSavedKeys(store: SecureKeyValue, keys: string[]): void {
  const unique = [...new Set(keys)];
  store.setString(SAVED_KEYS, JSON.stringify(unique));
}

export function saveAccountSession(session: StoredAccountSession): string {
  const store = getStore();
  const key = accountScopeKey(session.serverId, session.accountId);
  // A custom server may report the same IDs as another deployment. Keep
  // the binding even after sign-out so cached profile data cannot cross hosts.
  const originKey = 'server-url:' + key;
  const boundUrl = store.getString(originKey) || getAccountSession(key)?.serverUrl;
  if (boundUrl && boundUrl !== session.serverUrl) {
    throw new Error('This server and account ID are already used by another server URL.');
  }
  store.setString(originKey, session.serverUrl);
  store.setString(SESSION_PREFIX + key, JSON.stringify(session));
  const keys = readSavedKeys(store);
  if (!keys.includes(key)) {
    writeSavedKeys(store, [...keys, key]);
  }
  store.setString(ACTIVE_KEY, key);
  return key;
}

export function getAccountSession(scopeKey: string): StoredAccountSession | null {
  const store = getStore();
  const raw = store.getString(SESSION_PREFIX + scopeKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as StoredAccountSession;
    if (
      !parsed ||
      typeof parsed.accessToken !== 'string' ||
      typeof parsed.refreshToken !== 'string' ||
      typeof parsed.accountId !== 'string' ||
      typeof parsed.serverId !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function getActiveAccountKey(): string | null {
  const key = getStore().getString(ACTIVE_KEY);
  return key || null;
}

export function getActiveAccountSession(): StoredAccountSession | null {
  const key = getActiveAccountKey();
  return key ? getAccountSession(key) : null;
}

export function setActiveAccountKey(scopeKey: string | null): void {
  const store = getStore();
  if (!scopeKey) {
    store.removeItem(ACTIVE_KEY);
    return;
  }
  if (!getAccountSession(scopeKey)) {
    return;
  }
  store.setString(ACTIVE_KEY, scopeKey);
}

export function listSavedAccounts(): SavedAccountSummary[] {
  const store = getStore();
  const keys = readSavedKeys(store);
  const out: SavedAccountSummary[] = [];
  for (const key of keys) {
    const session = getAccountSession(key);
    if (!session) continue;
    out.push({
      scopeKey: key,
      serverUrl: session.serverUrl,
      serverId: session.serverId,
      accountId: session.accountId,
      username: session.username,
      primaryProfileId: session.primaryProfileId,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
    });
  }
  return out;
}

export function updateAccountTokens(
  scopeKey: string,
  tokens: {
    accessToken: string;
    accessTokenExpiresAtMs: number;
    refreshToken: string;
    refreshTokenExpiresAtMs: number;
  },
): StoredAccountSession | null {
  const existing = getAccountSession(scopeKey);
  if (!existing) return null;
  const updated: StoredAccountSession = {
    ...existing,
    ...tokens,
  };
  getStore().setString(SESSION_PREFIX + scopeKey, JSON.stringify(updated));
  return updated;
}

export function updateAccountSessionMeta(
  scopeKey: string,
  patch: Partial<Pick<StoredAccountSession, 'username' | 'deviceName' | 'primaryProfileId'>>,
): StoredAccountSession | null {
  const existing = getAccountSession(scopeKey);
  if (!existing) return null;
  const updated: StoredAccountSession = {
    ...existing,
    ...patch,
  };
  getStore().setString(SESSION_PREFIX + scopeKey, JSON.stringify(updated));
  return updated;
}

export function removeAccountSession(scopeKey: string): void {
  const store = getStore();
  store.removeItem(SESSION_PREFIX + scopeKey);
  const remaining = readSavedKeys(store).filter(k => k !== scopeKey);
  writeSavedKeys(store, remaining);
  if (store.getString(ACTIVE_KEY) === scopeKey) {
    if (remaining.length > 0) {
      store.setString(ACTIVE_KEY, remaining[0]);
    } else {
      store.removeItem(ACTIVE_KEY);
    }
  }
}

export function clearAccountAuthStorage(): void {
  getStore().clearStore();
}
