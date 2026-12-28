import {mainStorage} from '../storage/StorageService';

export const defaults = {
  dialogue: true,
  night: false,
  chapters: true,
  onlineChapters: false,
};
export type Option = keyof typeof defaults;
export function readValue<T>(key: string, fallback: T): T {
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
export function saveValue(key: string, value: unknown) {
  mainStorage.setString(key, JSON.stringify(value));
}
export function readOptions() {
  return {
    ...defaults,
    ...readValue<Partial<typeof defaults>>('player-options', {}),
  };
}
