import {MMKVLoader} from 'react-native-mmkv-storage';
import type {Content, Match, PlaybackUpdate, Tracker} from './types';

let storage: ReturnType<MMKVLoader['initialize']> | undefined;
const listeners = new Set<() => void>();

const database = () => {
  storage ??= new MMKVLoader().withInstanceID('tracking').withEncryption().initialize();
  return storage;
};

const notify = () => {
  for (const listener of listeners) {
    listener();
  }
};

export function subscribeTrackingStorage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function read<T>(key: string): T | undefined {
  const value = database().getString(key);
  if (!value) return;
  try {
    return JSON.parse(value);
  } catch {
    return;
  }
}

export function write(key: string, value: unknown) {
  if (value === undefined) database().removeItem(key);
  else database().setString(key, JSON.stringify(value));
  notify();
}

export function clearTrackingStorage() {
  database().clearStore?.();
  notify();
}

export function __resetTrackingStorageForTests() {
  storage = undefined;
  notify();
}

export const accountKey = (tracker: Tracker) =>
  JSON.stringify([tracker.id, tracker.account()]);

export function matchKey(tracker: Tracker, content: Content) {
  return JSON.stringify([accountKey(tracker), content.provider, content.link, content.kind, ...(content.mappingScope ? [content.mappingScope] : [])]);
}

export function savedMatch(tracker: Tracker, content: Content) {
  return read<Match>(matchKey(tracker, content)) ?? content.mappedMatches?.[tracker.id];
}

function lookupCacheKey(tracker: Tracker, content: Content): string | undefined {
  const imdbId = content.imdbId?.trim() || undefined;
  const tmdbId =
    content.tmdbId != null ? String(content.tmdbId).trim() || undefined : undefined;
  if (!imdbId && !tmdbId) return undefined;
  return JSON.stringify([tracker.id, content.kind, imdbId, tmdbId]);
}

export function hasTrackingMatch(tracker: Tracker, content: Content): boolean {
  if (savedMatch(tracker, content)) return true;
  const key = lookupCacheKey(tracker, content);
  return key ? Boolean(read<Match>(key)) : false;
}

export async function resolveMatch(tracker: Tracker, content: Content) {
  const manual = savedMatch(tracker, content);
  if (manual) return manual;
  const key = lookupCacheKey(tracker, content);
  if (key) {
    const cached = read<Match>(key);
    if (cached) return cached;
  }
  const result = await tracker.lookup(content);
  if (result && key) write(key, result);
  return result;
}

export const animeOnly = (tracker: Tracker) =>
  read<boolean>('anime-only:' + tracker.id) !== false;

export const visibleFor = (tracker: Tracker, content: Content) =>
  !tracker.animeList ||
  content.isAnime === true ||
  !animeOnly(tracker) ||
  read<boolean>('enabled:' + matchKey(tracker, content)) === true;

export function automaticEnabled(tracker: Tracker) {
  return !!tracker.account() && read<boolean>('auto:' + accountKey(tracker)) !== false;
}

export function requireOptIn(tracker: Tracker) {
  return read<boolean>('opt-in:' + accountKey(tracker)) !== false;
}

export function confirmGuesses(tracker: Tracker) {
  return read<boolean>('confirm:' + accountKey(tracker)) !== false;
}

// Off by default. Asks before every playback update, even exact ones.
export function alwaysConfirm(tracker: Tracker) {
  return read<boolean>('always-confirm:' + accountKey(tracker)) === true;
}

// Off by default. Only applies to per-episode trackers such as Trakt.
export function markEarlier(tracker: Tracker) {
  return read<boolean>('mark-earlier:' + accountKey(tracker)) === true;
}

// Off by default. One switch for every tracker.
export const autoUpdateToast = () => read<boolean>('auto-update-toast') === true;

export function titleEnabled(tracker: Tracker, content: Content) {
  return read<boolean>('enabled:' + matchKey(tracker, content)) ?? !requireOptIn(tracker);
}

export function setTitleEnabled(tracker: Tracker, content: Content, enabled: boolean) {
  write('enabled:' + matchKey(tracker, content), enabled);
}

// Match and opt-in keys include the account, so include signed-out accounts too.
export async function forgetLocalTracking(links: ReadonlySet<string>) {
  const db = database();
  const matches = new Set<string>();
  const keys = await db.indexer.getKeys();
  for (const key of keys) {
    if (key.startsWith('pending:')) {
      const updates = read<PlaybackUpdate[]>(key);
      if (!Array.isArray(updates)) continue;
      const kept = updates.filter(({content}) =>
        content.provider !== 'local' || !links.has(content.link));
      if (kept.length !== updates.length) write(key, kept);
      continue;
    }
    const match = key.replace(/^enabled:/, '');
    if (!match.startsWith('[')) continue;
    let parts: unknown;
    try {
      parts = JSON.parse(match);
    } catch {
      continue;
    }
    if (Array.isArray(parts) && parts[1] === 'local' && links.has(parts[2])) {
      matches.add(match);
      db.removeItem(key);
    }
  }
  if (matches.size) notify();
  return matches;
}
