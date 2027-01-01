import {cacheStorage} from '../storage/StorageService';
import {isProviderCacheDisabled} from '../providers/cachePolicy';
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
  nextPage?: number;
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
  if (catalog.source.kind === 'provider-catalog' && isProviderCacheDisabled(catalog.source.providerValue)) return;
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
  if (catalog.source.kind === 'provider-catalog' && isProviderCacheDisabled(catalog.source.providerValue)) return;
  const key = buildFeedCacheKey(catalog, accountScope);
  const snapshot: CachedFeedSnapshot = {
    updatedAt: Date.now(),
    // A single parent batch can return more than one follow-up per anime.
    items: catalog.source.kind === 'anilist-sequels'
      ? page.items
      : page.items.slice(0, MAX_CACHED_ITEMS),
    hasNextPage: page.hasNextPage,
    nextPage: page.nextPage,
  };
  cacheStorage?.setObject?.(key, snapshot);
}
