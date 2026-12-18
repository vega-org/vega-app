import {cacheStorage} from '../storage/StorageService';
import {
  feedCatalogFingerprint,
  type FeedCatalog,
  type FeedCatalogPage,
  type FeedItem,
} from './feedTypes';

const CACHE_KEY_PREFIX = 'feed-cache:v1:';
const MAX_CACHED_ITEMS = 30;

export interface CachedFeedSnapshot {
  updatedAt: number;
  items: FeedItem[];
  hasNextPage: boolean;
}

export function buildFeedCacheKey(
  catalog: FeedCatalog,
  accountScope: string,
): string {
  return `${CACHE_KEY_PREFIX}${catalog.id}:${accountScope}:${feedCatalogFingerprint(catalog)}`;
}

export function readFeedCache(
  catalog: FeedCatalog,
  accountScope: string,
): CachedFeedSnapshot | undefined {
  const key = buildFeedCacheKey(catalog, accountScope);
  const saved = cacheStorage?.getObject?.<CachedFeedSnapshot>(key);
  if (
    !saved ||
    typeof saved !== 'object' ||
    !Array.isArray(saved.items) ||
    typeof saved.updatedAt !== 'number'
  ) {
    return undefined;
  }
  return saved;
}

export function writeFeedCache(
  catalog: FeedCatalog,
  accountScope: string,
  page: FeedCatalogPage,
): void {
  if (page.page !== 1) return;
  const key = buildFeedCacheKey(catalog, accountScope);
  const snapshot: CachedFeedSnapshot = {
    updatedAt: Date.now(),
    items: page.items.slice(0, MAX_CACHED_ITEMS),
    hasNextPage: page.hasNextPage,
  };
  cacheStorage?.setObject?.(key, snapshot);
}
