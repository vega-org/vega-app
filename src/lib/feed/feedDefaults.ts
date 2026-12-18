import type {FeedCatalog} from './feedTypes';

export const DEFAULT_FEED_CATALOG_IDS = [
  'default-tmdb-trending-week',
  'default-tmdb-popular-movies',
  'default-tmdb-popular-tv',
  'default-tmdb-upcoming-movies',
  'default-tmdb-top-movies',
  'default-tmdb-top-tv',
] as const;

export function createDefaultFeedCatalogs(now = Date.now()): FeedCatalog[] {
  return [
    {
      id: 'default-tmdb-trending-week',
      name: 'Trending This Week',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'trending'},
      filters: {contentType: 'all', timePeriod: 'week'},
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'default-tmdb-popular-movies',
      name: 'Popular Movies',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'popular'},
      filters: {contentType: 'movie'},
      createdAt: now + 1,
      updatedAt: now + 1,
    },
    {
      id: 'default-tmdb-popular-tv',
      name: 'Popular TV Shows',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'popular'},
      filters: {contentType: 'series'},
      createdAt: now + 2,
      updatedAt: now + 2,
    },
    {
      id: 'default-tmdb-upcoming-movies',
      name: 'Upcoming Movies',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'upcoming'},
      filters: {contentType: 'movie'},
      createdAt: now + 3,
      updatedAt: now + 3,
    },
    {
      id: 'default-tmdb-top-movies',
      name: 'Top Rated Movies',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'top_rated'},
      filters: {contentType: 'movie'},
      createdAt: now + 4,
      updatedAt: now + 4,
    },
    {
      id: 'default-tmdb-top-tv',
      name: 'Top Rated TV Shows',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'top_rated'},
      filters: {contentType: 'series'},
      createdAt: now + 5,
      updatedAt: now + 5,
    },
  ];
}
