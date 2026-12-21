export type Content = {
  mappingScope?: string;
  mappedMatches?: Record<string, Match | undefined>;
  provider: string;
  link: string;
  title: string;
  kind: 'movie' | 'series';
  isAnime?: boolean;
  imdbId?: string;
  tmdbId?: number | string;
  poster?: string;
  background?: string;
};

export type Match = {
  malId?: string;
  kind?: Content['kind'];
  id: string;
  title: string;
  year?: number;
  poster?: string;
  overview?: string;
  status?: string;
  genres?: string[];
  rating?: number;
  url?: string;
};

export type Episode = {season: number; episode: number};
export type CatalogEpisode = Episode & {title: string; id?: string};
export type Suggestion = Partial<Episode> & {automatic: boolean};
export type ListStatus = 'Watching' | 'Completed' | 'On hold' | 'Dropped' | 'Plan to watch' | 'Rewatching';
export type Progress = {
  personal?: number;
  listStatus?: ListStatus;
  watched: Episode[];
  available?: Episode[];
  total?: number;
  movieWatched?: boolean;
  next?: Episode;
};

export type Target = {kind: Content['kind']; id: string; episode?: Episode; episodeId?: string;
  /** Cumulative lists: set progress to exactly this episode, even if lower. */
  exact?: boolean};
export type PlaybackUpdate = {
  content: Content;
  episode?: Episode;
  match?: Match;
  action: 'start' | 'pause' | 'watched';
  percent: number;
  at: string;
  // Set when the user confirmed this update in a dialog.
  confirmed?: boolean;
};

export type TrackerCredentials = {
  redirect?: string;
  requiresSecret?: boolean;
  configured(): boolean;
  hasCustom(): boolean;
  save(clientId: string, clientSecret?: string): void;
  clear(): void;
  helpUrl?: string;
};

export type OnlineList = {id: string; name: string};
export type ListChange =
  | {kind: 'create'; name: string}
  | {kind: 'rename'; list: OnlineList; name: string}
  | {kind: 'delete'; list: OnlineList};

export interface Tracker {
  animeList?: boolean;
  customLists?(): Promise<OnlineList[]>;
  changeList?(change: ListChange): Promise<OnlineList | undefined>;
  addToList?(target: Target, listId?: string): Promise<'saved' | 'existing'>;
  setStatus?(target: Target, status: ListStatus): Promise<void>;
  cumulative?: boolean;
  wholeRatings?: boolean;
  id: string;
  name: string;
  shortName?: string;
  notice?: string;
  credentials?: TrackerCredentials;
  account(): string | undefined;
  connect(showCode: (code: string, url: string) => void, signal: AbortSignal): Promise<void>;
  disconnect(): Promise<void>;
  lookup(content: Content): Promise<Match | undefined>;
  search(query: string, kind: Content['kind'], page: number): Promise<Match[]>;
  resolveUrl?(target: Target): Promise<string | undefined>;
  episodes?(id: string): Promise<CatalogEpisode[]>;
  deleteHistory?(target: Target): Promise<void>;
  progress(target: Target): Promise<Progress>;
  episodeTitle(target: Target): Promise<string>;
  ratings(target: Target): Promise<{community?: number; personal?: number}>;
  rate(target: Target, score?: number): Promise<void>;
  setWatched(target: Target, watched: boolean, batch?: Episode[], at?: string): Promise<void>;
  scrobble?(target: Target, event: 'start' | 'pause', percent: number): Promise<void>;
}
