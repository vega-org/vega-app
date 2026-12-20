import type {
  AniListPresetKind,
  FeedCatalogSource,
  FeedContentType,
  FeedSeason,
  FeedService,
  FeedTimePeriod,
  MalPresetKind,
  TmdbPresetKind,
  TraktPresetKind,
} from './feedTypes';

export interface FilterOption<T extends string = string> {
  value: T;
  label: string;
}

export interface SupportedCatalogFilters {
  contentType: boolean;
  allowedContentTypes?: readonly FeedContentType[];
  genre: boolean;
  year: boolean;
  language: boolean;
  sortBy: boolean;
  timePeriod: boolean;
  allowedTimePeriods?: readonly FeedTimePeriod[];
  season: boolean;
}

export const CONTENT_TYPE_OPTIONS: readonly FilterOption<FeedContentType>[] = [
  {value: 'all', label: 'All'},
  {value: 'movie', label: 'Movies'},
  {value: 'series', label: 'Series'},
];

export const SEASON_OPTIONS: readonly FilterOption<FeedSeason>[] = [
  {value: 'WINTER', label: 'Winter'},
  {value: 'SPRING', label: 'Spring'},
  {value: 'SUMMER', label: 'Summer'},
  {value: 'FALL', label: 'Fall'},
];

export const TIME_PERIOD_LABELS: Record<FeedTimePeriod, string> = {
  day: 'Daily',
  week: 'Weekly',
  month: 'Monthly',
  year: 'Yearly',
  all: 'All time',
};

export interface TmdbGenreDefinition {
  value: string;
  label: string;
  movieId?: number;
  tvId?: number;
}

export const TMDB_GENRES: readonly TmdbGenreDefinition[] = [
  {value: '28', label: 'Action', movieId: 28, tvId: 10759},
  {value: '12', label: 'Adventure', movieId: 12, tvId: 10759},
  {value: '16', label: 'Animation', movieId: 16, tvId: 16},
  {value: '35', label: 'Comedy', movieId: 35, tvId: 35},
  {value: '80', label: 'Crime', movieId: 80, tvId: 80},
  {value: '99', label: 'Documentary', movieId: 99, tvId: 99},
  {value: '18', label: 'Drama', movieId: 18, tvId: 18},
  {value: '10751', label: 'Family', movieId: 10751, tvId: 10751},
  {value: '14', label: 'Fantasy', movieId: 14, tvId: 10765},
  {value: '27', label: 'Horror', movieId: 27, tvId: 27},
  {value: '9648', label: 'Mystery', movieId: 9648, tvId: 9648},
  {value: '10749', label: 'Romance', movieId: 10749, tvId: 10749},
  {value: '878', label: 'Sci-Fi', movieId: 878, tvId: 10765},
  {value: '53', label: 'Thriller', movieId: 53, tvId: 53},
];

export function resolveTmdbGenreId(
  genre: string | undefined,
  mediaType: 'movie' | 'tv',
): number | undefined {
  if (!genre) return undefined;
  const normalized = genre.trim().toLowerCase();
  const matched = TMDB_GENRES.find(
    item =>
      item.value === normalized ||
      item.label.toLowerCase() === normalized ||
      String(item.movieId) === normalized ||
      String(item.tvId) === normalized,
  );
  if (matched) {
    return mediaType === 'movie' ? matched.movieId : matched.tvId;
  }
  const numeric = Number(normalized);
  return Number.isInteger(numeric) && numeric > 0 ? numeric : undefined;
}

export const TMDB_LANGUAGES: readonly FilterOption[] = [
  {value: 'en', label: 'English'},
  {value: 'ja', label: 'Japanese'},
  {value: 'ko', label: 'Korean'},
  {value: 'hi', label: 'Hindi'},
  {value: 'es', label: 'Spanish'},
  {value: 'fr', label: 'French'},
  {value: 'de', label: 'German'},
  {value: 'zh', label: 'Chinese'},
  {value: 'it', label: 'Italian'},
  {value: 'pt', label: 'Portuguese'},
  {value: 'ta', label: 'Tamil'},
  {value: 'te', label: 'Telugu'},
];

export const TMDB_SORT_OPTIONS: readonly FilterOption[] = [
  {value: 'popularity.desc', label: 'Most Popular'},
  {value: 'vote_average.desc', label: 'Top Rated'},
  {value: 'primary_release_date.desc', label: 'Newest'},
  {value: 'vote_count.desc', label: 'Most Voted'},
];

export const TRAKT_GENRES: readonly FilterOption[] = [
  {value: 'action', label: 'Action'},
  {value: 'adventure', label: 'Adventure'},
  {value: 'animation', label: 'Animation'},
  {value: 'anime', label: 'Anime'},
  {value: 'comedy', label: 'Comedy'},
  {value: 'crime', label: 'Crime'},
  {value: 'documentary', label: 'Documentary'},
  {value: 'drama', label: 'Drama'},
  {value: 'family', label: 'Family'},
  {value: 'fantasy', label: 'Fantasy'},
  {value: 'horror', label: 'Horror'},
  {value: 'mystery', label: 'Mystery'},
  {value: 'romance', label: 'Romance'},
  {value: 'science-fiction', label: 'Sci-Fi'},
  {value: 'thriller', label: 'Thriller'},
];

export const ANILIST_GENRES: readonly FilterOption[] = [
  {value: 'Action', label: 'Action'},
  {value: 'Adventure', label: 'Adventure'},
  {value: 'Comedy', label: 'Comedy'},
  {value: 'Drama', label: 'Drama'},
  {value: 'Fantasy', label: 'Fantasy'},
  {value: 'Horror', label: 'Horror'},
  {value: 'Mahou Shoujo', label: 'Mahou Shoujo'},
  {value: 'Mecha', label: 'Mecha'},
  {value: 'Music', label: 'Music'},
  {value: 'Mystery', label: 'Mystery'},
  {value: 'Psychological', label: 'Psychological'},
  {value: 'Romance', label: 'Romance'},
  {value: 'Sci-Fi', label: 'Sci-Fi'},
  {value: 'Slice of Life', label: 'Slice of Life'},
  {value: 'Sports', label: 'Sports'},
  {value: 'Supernatural', label: 'Supernatural'},
  {value: 'Thriller', label: 'Thriller'},
];

export const ANILIST_SORT_OPTIONS: readonly FilterOption[] = [
  {value: 'TRENDING_DESC', label: 'Trending'},
  {value: 'POPULARITY_DESC', label: 'Most Popular'},
  {value: 'SCORE_DESC', label: 'Top Rated'},
  {value: 'FAVOURITES_DESC', label: 'Most Favorited'},
  {value: 'START_DATE_DESC', label: 'Newest'},
];

export const TMDB_PRESET_CATALOGS: ReadonlyArray<{
  preset: TmdbPresetKind;
  name: string;
  description: string;
  defaultFilters?: Record<string, unknown>;
}> = [
  {
    preset: 'trending',
    name: 'Trending',
    description: 'Daily or weekly trending movies and shows',
    defaultFilters: {contentType: 'all', timePeriod: 'week'},
  },
  {
    preset: 'popular',
    name: 'Popular',
    description: 'Most popular releases right now',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'top_rated',
    name: 'Top Rated',
    description: 'Highest rated movies and series',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'upcoming',
    name: 'Upcoming',
    description: 'Upcoming movie releases',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'new_movies',
    name: 'New Movies',
    description: 'Movies released in the past 30 days',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'new_series',
    name: 'New TV Shows',
    description: 'Series that premiered in the past 30 days',
    defaultFilters: {contentType: 'series'},
  },
  {
    preset: 'upcoming_series',
    name: 'Upcoming TV Shows',
    description: 'Series premiering in the next 30 days',
    defaultFilters: {contentType: 'series'},
  },
  {
    preset: 'now_playing',
    name: 'Now Playing',
    description: 'Movies currently in theaters',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'airing_today',
    name: 'Airing Today',
    description: 'TV episodes airing today',
    defaultFilters: {contentType: 'series'},
  },
  {
    preset: 'on_the_air',
    name: 'On the Air',
    description: 'Currently airing TV shows',
    defaultFilters: {contentType: 'series'},
  },
  {
    preset: 'discover',
    name: 'Custom Discover',
    description: 'Filter by genre, year, language and sort order',
    defaultFilters: {contentType: 'movie', sortBy: 'popularity.desc'},
  },
];

export const TRAKT_PRESET_CATALOGS: ReadonlyArray<{
  preset: TraktPresetKind;
  name: string;
  description: string;
  defaultFilters?: Record<string, unknown>;
}> = [
  {
    preset: 'trending',
    name: 'Trending',
    description: 'What people are watching right now',
    defaultFilters: {contentType: 'all'},
  },
  {
    preset: 'popular',
    name: 'Popular',
    description: 'Most popular titles on Trakt',
    defaultFilters: {contentType: 'all'},
  },
  {
    preset: 'watched',
    name: 'Most Watched',
    description: 'Most watched by period',
    defaultFilters: {contentType: 'all', timePeriod: 'week'},
  },
  {
    preset: 'played',
    name: 'Most Played',
    description: 'Total plays, including rewatches',
    defaultFilters: {contentType: 'all', timePeriod: 'week'},
  },
  {
    preset: 'collected',
    name: 'Most Collected',
    description: 'Most added to Trakt collections',
    defaultFilters: {contentType: 'all', timePeriod: 'week'},
  },
  {
    preset: 'favorited',
    name: 'Most Favorited',
    description: 'Most added to favorites',
    defaultFilters: {contentType: 'all', timePeriod: 'week'},
  },
  {
    preset: 'boxoffice',
    name: 'Weekend Box Office',
    description: 'Top movies at the US box office',
    defaultFilters: {contentType: 'movie'},
  },
  {
    preset: 'anticipated',
    name: 'Most Anticipated',
    description: 'Most added to watchlists before release',
    defaultFilters: {contentType: 'all'},
  },
];

export const ANILIST_PRESET_CATALOGS: ReadonlyArray<{
  preset: AniListPresetKind;
  name: string;
  description: string;
  defaultFilters?: Record<string, unknown>;
}> = [
  {
    preset: 'trending',
    name: 'Trending Anime',
    description: 'Fastest rising anime on AniList',
    defaultFilters: {sortBy: 'TRENDING_DESC'},
  },
  {
    preset: 'popular',
    name: 'Popular Anime',
    description: 'All-time most popular anime',
    defaultFilters: {sortBy: 'POPULARITY_DESC'},
  },
  {
    preset: 'top_rated',
    name: 'Top Rated Anime',
    description: 'Highest scored anime on AniList',
    defaultFilters: {sortBy: 'SCORE_DESC'},
  },
  {
    preset: 'airing',
    name: 'Currently Airing',
    description: 'Anime releasing new episodes',
    defaultFilters: {sortBy: 'POPULARITY_DESC'},
  },
  {
    preset: 'seasonal_sequels',
    name: 'Seasonal Sequels',
    description: 'Returning anime and sequel films for a season',
    defaultFilters: {sortBy: 'POPULARITY_DESC'},
  },
  {
    preset: 'upcoming_sequels',
    name: 'Upcoming Sequels',
    description: 'Announced follow-ups that have yet to air',
    defaultFilters: {sortBy: 'POPULARITY_DESC'},
  },
  {
    preset: 'seasonal',
    name: "This Season's Anime",
    description: 'Filter by anime season and year',
  },
  {
    preset: 'next_season',
    name: "Next Season's Anime",
    description: 'Automatically follows the next anime season',
    defaultFilters: {sortBy: 'POPULARITY_DESC'},
  },
  {
    preset: 'upcoming',
    name: 'Upcoming Anime',
    description: 'Not yet aired anime ordered by popularity',
  },
  {
    preset: 'finished',
    name: 'Recently Finished',
    description: 'Completed anime by most recent end date',
  },
  {
    preset: 'favorites',
    name: 'Most Favorited',
    description: 'Anime with the most AniList favorites',
    defaultFilters: {sortBy: 'FAVOURITES_DESC'},
  },
  {
    preset: 'movies',
    name: 'Top Anime Movies',
    description: 'Highest rated anime films',
    defaultFilters: {sortBy: 'SCORE_DESC'},
  },
  {
    preset: 'tv',
    name: 'Top Anime Series',
    description: 'Highest rated TV anime and shorts',
    defaultFilters: {sortBy: 'SCORE_DESC'},
  },
  {
    preset: 'discover',
    name: 'Custom Discover',
    description: 'Filter by genre, year and sort order',
    defaultFilters: {sortBy: 'TRENDING_DESC'},
  },
];

export function defaultAniListSort(preset: AniListPresetKind): string {
  if (preset === 'finished') return 'END_DATE_DESC';
  if (preset === 'seasonal' || preset === 'upcoming') return 'POPULARITY_DESC';
  const sort = ANILIST_PRESET_CATALOGS.find(item => item.preset === preset)?.defaultFilters?.sortBy;
  return typeof sort === 'string' ? sort : 'TRENDING_DESC';
}

export const MAL_PRESET_CATALOGS: ReadonlyArray<{
  preset: MalPresetKind;
  name: string;
  description: string;
}> = [
  {preset: 'all', name: 'Top Anime', description: 'Top ranked anime on MyAnimeList'},
  {
    preset: 'bypopularity',
    name: 'Most Popular',
    description: 'Ranked by member count',
  },
  {
    preset: 'favorite',
    name: 'Most Favorited',
    description: 'Ranked by user favorites',
  },
  {preset: 'airing', name: 'Top Airing', description: 'Top currently airing anime'},
  {preset: 'upcoming', name: 'Top Upcoming', description: 'Most anticipated upcoming anime'},
  {preset: 'tv', name: 'Top TV Anime', description: 'Highest ranked TV series'},
  {preset: 'movie', name: 'Top Anime Movies', description: 'Highest ranked anime films'},
  {preset: 'ova', name: 'Top OVAs', description: 'Highest ranked original video animations'},
  {preset: 'special', name: 'Top Specials', description: 'Highest ranked anime specials'},
  {preset: 'next_season', name: "Next Season's Anime", description: 'Most popular anime next season'},
  {preset: 'seasonal', name: 'Seasonal Anime', description: 'Anime for a chosen season and year'},
];

export function getCurrentAnimeSeason(date = new Date()): {
  season: FeedSeason;
  seasonYear: number;
} {
  const month = date.getMonth() + 1;
  const seasonYear = date.getFullYear();
  if (month <= 3) return {season: 'WINTER', seasonYear};
  if (month <= 6) return {season: 'SPRING', seasonYear};
  if (month <= 9) return {season: 'SUMMER', seasonYear};
  return {season: 'FALL', seasonYear};
}

export function getNextAnimeSeason(date = new Date()) {
  return getCurrentAnimeSeason(new Date(date.getFullYear(), date.getMonth() + 3, 1));
}

export function isTraktPeriodChart(preset: TraktPresetKind): boolean {
  return ['watched', 'played', 'collected', 'favorited'].includes(preset);
}

export function getSupportedFiltersForSource(
  source: FeedCatalogSource,
): SupportedCatalogFilters {
  const empty: SupportedCatalogFilters = {
    contentType: false,
    genre: false,
    year: false,
    language: false,
    sortBy: false,
    timePeriod: false,
    season: false,
  };

  switch (source.kind) {
    case 'tmdb-preset': {
      if (source.preset === 'trending') {
        return {
          ...empty,
          contentType: true,
          allowedContentTypes: ['all', 'movie', 'series'],
          timePeriod: true,
          allowedTimePeriods: ['day', 'week'],
        };
      }
      if (['upcoming', 'now_playing', 'new_movies', 'new_series', 'upcoming_series'].includes(source.preset)) {
        return {
          ...empty,
          genre: true,
          language: true,
        };
      }
      if (source.preset === 'airing_today' || source.preset === 'on_the_air') {
        return {
          ...empty,
          genre: true,
          language: true,
        };
      }
      return {
        ...empty,
        contentType: true,
        allowedContentTypes: ['all', 'movie', 'series'],
        genre: true,
        year: true,
        language: true,
        sortBy: true,
      };
    }
    case 'trakt-preset':
      if (source.preset === 'boxoffice') return empty;
      return {
        ...empty,
        contentType: true,
        allowedContentTypes: ['all', 'movie', 'series'],
        genre: true,
        year: true,
        timePeriod: isTraktPeriodChart(source.preset),
        allowedTimePeriods:
          isTraktPeriodChart(source.preset) ? ['day', 'week', 'month', 'year', 'all'] : undefined,
      };
    case 'anilist-preset':
      return {
        ...empty,
        genre: true,
        year: !['seasonal', 'seasonal_sequels', 'next_season'].includes(source.preset),
        sortBy: !['upcoming', 'finished'].includes(source.preset),
        season: source.preset === 'seasonal' || source.preset === 'seasonal_sequels',
      };
    case 'mal-preset':
      return {
        ...empty,
        season: source.preset === 'seasonal',
      };
    case 'provider-catalog': {
      const cfg = source.filterConfig;
      if (!cfg) return empty;
      const allowedContentTypes: FeedContentType[] | undefined = Array.isArray(cfg.contentType)
        ? (cfg.contentType.includes('all') ? [...cfg.contentType] : ['all', ...cfg.contentType])
        : cfg.contentType
          ? ['all', 'movie', 'series']
          : undefined;
      return {
        contentType: Boolean(cfg.contentType),
        allowedContentTypes,
        genre: Boolean(cfg.genre?.length),
        year: Boolean(cfg.year),
        language: Boolean(cfg.language?.length),
        sortBy: Boolean(cfg.sortBy?.length),
        timePeriod: Boolean(cfg.timePeriod?.length),
        allowedTimePeriods: cfg.timePeriod?.length ? [...cfg.timePeriod] : undefined,
        season: Boolean(cfg.season),
      };
    }
    default:
      return empty;
  }
}

export function getGenreOptionsForService(
  service: FeedService,
  source?: FeedCatalogSource,
): readonly FilterOption[] {
  if (source?.kind === 'provider-catalog' && source.filterConfig?.genre?.length) {
    return source.filterConfig.genre;
  }
  if (service === 'tmdb') return TMDB_GENRES;
  if (service === 'trakt') return TRAKT_GENRES;
  if (service === 'anilist') return ANILIST_GENRES;
  return [];
}

export function getLanguageOptionsForSource(
  source?: FeedCatalogSource,
): readonly FilterOption[] {
  if (source?.kind === 'provider-catalog' && source.filterConfig?.language?.length) {
    return source.filterConfig.language;
  }
  return TMDB_LANGUAGES;
}

export function getSortOptionsForService(
  service: FeedService,
  source?: FeedCatalogSource,
): readonly FilterOption[] {
  if (source?.kind === 'provider-catalog' && source.filterConfig?.sortBy?.length) {
    return source.filterConfig.sortBy;
  }
  if (service === 'tmdb') return TMDB_SORT_OPTIONS;
  if (service === 'anilist') return ANILIST_SORT_OPTIONS;
  return [];
}
