import {mainStorage} from '../storage/StorageService';

export type Visit = {
  id?: string;
  title: string;
  episode?: string;
  poster?: string;
  provider: string;
  link: string;
  at: number;
  adult: boolean;
};

const HISTORY_ENABLED_KEY = 'watch-history-enabled';
const HISTORY_NSFW_ENABLED_KEY = 'watch-history-nsfw-enabled';
const WATCH_LOG_KEY = 'watch-log';

const NSFW_TEXT_PATTERN =
  /(?:^|[\s([{\-_/|.,:])(?:nsfw|hentai|18\+|xxx|porn|erotica|nc-17|jav)(?:$|[\s)\]}\-_/|.,:])/i;

function readValue<T>(key: string, fallback: T): T {
  try {
    const raw = mainStorage.getString(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(fallback) && !Array.isArray(parsed)) return fallback;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function saveValue(key: string, value: unknown): void {
  mainStorage.setString(key, JSON.stringify(value));
}

export function isWatchHistoryEnabled(): boolean {
  return readValue<boolean>(HISTORY_ENABLED_KEY, false) === true;
}

export function setWatchHistoryEnabled(enabled: boolean): void {
  saveValue(HISTORY_ENABLED_KEY, enabled);
}

export function isNsfwWatchHistoryEnabled(): boolean {
  return readValue<boolean>(HISTORY_NSFW_ENABLED_KEY, false) === true;
}

export function setNsfwWatchHistoryEnabled(enabled: boolean): void {
  saveValue(HISTORY_NSFW_ENABLED_KEY, enabled);
}

export function isNsfwTitleText(
  title?: string | null,
  episode?: string | null,
): boolean {
  return Boolean(
    (title && NSFW_TEXT_PATTERN.test(title)) ||
      (episode && NSFW_TEXT_PATTERN.test(episode)),
  );
}

export function visitKey(
  visit: Pick<Visit, 'id' | 'provider' | 'link' | 'title'>,
): string {
  if (visit.id) return visit.id;
  const target = visit.link?.trim() || visit.title.trim().toLowerCase();
  return `${visit.provider || 'local'}::${target}`;
}

export function getWatchHistory(): Visit[] {
  return readValue<Visit[]>(WATCH_LOG_KEY, []);
}

export function clearWatchHistory(): void {
  saveValue(WATCH_LOG_KEY, []);
}

export function removeWatchHistoryItems(keys: ReadonlySet<string>): Visit[] {
  const next = getWatchHistory().filter(entry => !keys.has(visitKey(entry)));
  saveValue(WATCH_LOG_KEY, next);
  return next;
}

export function recordVisit(visit: Visit): void {
  if (!isWatchHistoryEnabled()) return;
  const adult = visit.adult || isNsfwTitleText(visit.title, visit.episode);
  if (adult && !isNsfwWatchHistoryEnabled()) return;
  const key = visitKey(visit);
  const entry: Visit = {...visit, id: key, adult};
  const old = getWatchHistory();
  saveValue(
    WATCH_LOG_KEY,
    [entry, ...old.filter(v => visitKey(v) !== key)].slice(0, 500),
  );
}
