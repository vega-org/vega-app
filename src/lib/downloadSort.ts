import {MMKV} from './Mmkv';
import type {DownloadItem} from './zustand/downloadsStore';

export const DOWNLOAD_SORT_KEY = 'current-downloads-sort-order';

export type DownloadSortOrder =
  | 'date-desc'
  | 'date-asc'
  | 'progress-desc'
  | 'progress-asc'
  | 'size-desc'
  | 'size-asc'
  | 'name-asc'
  | 'name-desc'
  | 'speed-desc'
  | 'speed-asc';

export interface DownloadSortOption {
  value: DownloadSortOrder;
  label: string;
  description: string;
}

export const DOWNLOAD_SORT_OPTIONS: readonly DownloadSortOption[] = [
  {value: 'date-desc', label: 'Newest first', description: 'Recently added downloads at top'},
  {value: 'date-asc', label: 'Oldest first', description: 'Oldest downloads at top'},
  {value: 'progress-desc', label: 'Progress: High → Low', description: 'Most complete downloads first'},
  {value: 'progress-asc', label: 'Progress: Low → High', description: 'Least complete downloads first'},
  {value: 'size-desc', label: 'Size: Large → Small', description: 'Largest downloads first'},
  {value: 'size-asc', label: 'Size: Small → Large', description: 'Smallest downloads first'},
  {value: 'name-asc', label: 'Name: A → Z', description: 'Alphabetical by title'},
  {value: 'name-desc', label: 'Name: Z → A', description: 'Reverse alphabetical by title'},
  {value: 'speed-desc', label: 'Speed: Fast → Slow', description: 'Fastest downloads first'},
  {value: 'speed-asc', label: 'Speed: Slow → Fast', description: 'Slowest downloads first'},
] as const;

const VALID_SORT_VALUES = new Set<string>(
  DOWNLOAD_SORT_OPTIONS.map(option => option.value),
);

export const isDownloadSortOrder = (value: unknown): value is DownloadSortOrder =>
  typeof value === 'string' && VALID_SORT_VALUES.has(value);

export const getSavedDownloadSort = (): DownloadSortOrder => {
  try {
    const saved = MMKV.getString(DOWNLOAD_SORT_KEY);
    return isDownloadSortOrder(saved) ? saved : 'date-desc';
  } catch {
    return 'date-desc';
  }
};

export const saveDownloadSort = (value: DownloadSortOrder): void => {
  try {
    MMKV.setString(DOWNLOAD_SORT_KEY, value);
  } catch {
    // Ignore storage errors
  }
};

const getProgress = (item: DownloadItem): number =>
  item.totalBytes > 0 ? item.downloadedBytes / item.totalBytes : 0;

export const sortDownloads = (
  items: DownloadItem[],
  sortBy: DownloadSortOrder,
): DownloadItem[] => {
  const sorted = [...items];
  switch (sortBy) {
    case 'date-asc':
      return sorted.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    case 'date-desc':
      return sorted.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    case 'progress-asc':
      return sorted.sort((a, b) => getProgress(a) - getProgress(b));
    case 'progress-desc':
      return sorted.sort((a, b) => getProgress(b) - getProgress(a));
    case 'size-asc':
      return sorted.sort((a, b) => (a.totalBytes || 0) - (b.totalBytes || 0));
    case 'size-desc':
      return sorted.sort((a, b) => (b.totalBytes || 0) - (a.totalBytes || 0));
    case 'name-asc':
      return sorted.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    case 'name-desc':
      return sorted.sort((a, b) => (b.title || '').localeCompare(a.title || ''));
    case 'speed-asc':
      return sorted.sort((a, b) => (a.speed || 0) - (b.speed || 0));
    case 'speed-desc':
      return sorted.sort((a, b) => (b.speed || 0) - (a.speed || 0));
    default:
      return sorted;
  }
};
