import {createVegaEpisodeId, resolveOrCreateTitle} from '../account/mediaRegistry';
import usePersonalTrackingStore from '../account/personalTrackingStore';
import {EpisodeLink} from '../providers/types';
import {shouldExcludeAdultHistory} from '../providers/adultProvider';
import {watchProgressStorage} from '../storage';
import {setSyncedEpisodeProgress} from '../sync/syncService';
import useContinueWatchingStore from '../zustand/continueWatchingStore';

type SyncDetails = Omit<
  Parameters<typeof setSyncedEpisodeProgress>[0],
  'episode' | 'position' | 'duration'
>;

interface EpisodeOrderKey {
  season?: number;
  episode: number;
  explicit: boolean;
}

const MULTI_EPISODE_PATTERN =
  /(?:e|episode\s*|ep\s*)\d+\s*(?:[-–,&/]|\band\b)\s*(?:e|episode\s*|ep\s*)?\d+/i;
const FRACTIONAL_EPISODE_PATTERN =
  /(?:e|episode\s*|ep\s*|^\s*)\d+\.\d{1,2}(?!\d)(?:\D|$)/i;
const EXPLICIT_SEASON_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])s(\d{1,3})[ ._-]*e(\d{1,4})(?!\d)/i;
const CROSS_SEASON_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(\d{1,3})x(\d{1,4})(?!\d)/i;
const TITLE_SEASON_PATTERN =
  /(?:^|[^a-z0-9])(?:season[ ._-]*|s)(\d{1,3})(?!\d)/i;
const FOLDER_SEASON_PATTERN =
  /(?:^|[/ ._-])(?:season[ ._-]*|s)(\d{1,3})(?!\d)/i;
const EXPLICIT_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(?:episode|ep|e)[ .:_#-]*(\d{1,4})(?!\d)/i;
const PART_EPISODE_PATTERN =
  /(?:^|[^a-z0-9])(?:part|pt)[ .:_#-]*(\d{1,4})(?!\d)/i;
const PUNCTUATED_LEADING_NUMBER_PATTERN =
  /^\s*(\d{1,4})(?:\s*$|\s*[.:_-](?!\d))/;
const SPACE_LEADING_NUMBER_PATTERN = /^\s*(\d{1,4})\s+\S/;

function parseEpisodeOrderKey(
  title?: string,
  seasonTitle = '',
): EpisodeOrderKey | undefined {
  if (!title?.trim()) {
    return undefined;
  }
  if (
    MULTI_EPISODE_PATTERN.test(title) ||
    FRACTIONAL_EPISODE_PATTERN.test(title)
  ) {
    return undefined;
  }

  const seasonEpisodeMatch =
    title.match(EXPLICIT_SEASON_EPISODE_PATTERN) ||
    title.match(CROSS_SEASON_EPISODE_PATTERN);
  if (seasonEpisodeMatch) {
    const season = Number(seasonEpisodeMatch[1]);
    const episode = Number(seasonEpisodeMatch[2]);
    if (Number.isInteger(episode) && episode >= 0) {
      return {season, episode, explicit: true};
    }
  }

  const seasonMatch =
    title.match(TITLE_SEASON_PATTERN) ||
    seasonTitle.match(FOLDER_SEASON_PATTERN);
  const season = seasonMatch ? Number(seasonMatch[1]) : undefined;

  const explicitEpisodeMatch =
    title.match(EXPLICIT_EPISODE_PATTERN) || title.match(PART_EPISODE_PATTERN);
  if (explicitEpisodeMatch) {
    const episode = Number(explicitEpisodeMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return {season, episode, explicit: true};
    }
  }

  const punctuatedMatch = title.match(PUNCTUATED_LEADING_NUMBER_PATTERN);
  if (punctuatedMatch) {
    const episode = Number(punctuatedMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return {season, episode, explicit: true};
    }
  }

  const spaceMatch = title.match(SPACE_LEADING_NUMBER_PATTERN);
  if (spaceMatch) {
    const episode = Number(spaceMatch[1]);
    if (Number.isInteger(episode) && episode >= 0) {
      return {season, episode, explicit: false};
    }
  }

  return undefined;
}

function compareEpisodeOrderKeys(
  a: EpisodeOrderKey,
  b: EpisodeOrderKey,
): number {
  if (a.season !== undefined && b.season !== undefined && a.season !== b.season) {
    return a.season - b.season;
  }
  return a.episode - b.episode;
}

/**
 * Returns true when numbered titles in [episodes] run from higher to lower,
 * as on providers that list newest episodes first.
 */
export function isDescendingEpisodeOrder<T extends {title?: string}>(
  episodes: readonly T[],
  seasonTitle = '',
): boolean {
  if (episodes.length < 2) {
    return false;
  }

  const allKeys: EpisodeOrderKey[] = [];
  const explicitKeys: EpisodeOrderKey[] = [];
  for (const episode of episodes) {
    const key = parseEpisodeOrderKey(episode.title, seasonTitle);
    if (!key) {
      continue;
    }
    allKeys.push(key);
    if (key.explicit) {
      explicitKeys.push(key);
    }
  }

  let keys: EpisodeOrderKey[];
  if (explicitKeys.length >= 2 && explicitKeys.length * 2 >= episodes.length) {
    keys = explicitKeys;
  } else if (
    allKeys.length === episodes.length &&
    allKeys.length >= 2 &&
    (allKeys.length > 2 ||
      compareEpisodeOrderKeys(allKeys[0], allKeys[1]) === 1)
  ) {
    keys = allKeys;
  } else {
    return false;
  }

  let descending = 0;
  let ascending = 0;
  for (let i = 1; i < keys.length; i++) {
    const diff = compareEpisodeOrderKeys(keys[i - 1], keys[i]);
    if (diff > 0) {
      descending++;
    } else if (diff < 0) {
      ascending++;
    }
  }

  return descending > 0 && descending >= ascending * 2;
}

/**
 * Returns [episodes] in chronological (earliest-first) order without mutating
 * the input array. Returns the same reference when already ascending or when
 * episode numbers are absent or ambiguous.
 */
export function toChronologicalEpisodes<T extends {title?: string}>(
  episodes: T[],
  seasonTitle = '',
): T[] {
  return isDescendingEpisodeOrder(episodes, seasonTitle)
    ? [...episodes].reverse()
    : episodes;
}

/**
 * Episodes from the start of [episodes] up to and including the one with
 * [link]. [episodes] must be in episode order, not the order the list is
 * sorted in. Returns an empty array when [link] is not in the list.
 */
export function episodesUpTo<T extends {link: string}>(
  episodes: T[],
  link: string,
): T[] {
  const index = episodes.findIndex(episode => episode.link === link);
  return index === -1 ? [] : episodes.slice(0, index + 1);
}

/**
 * Marks every episode as watched or unwatched. Progress is written for each
 * episode, but only [syncEpisode] (the last episode by default) goes to sync
 * history. Sync history keeps 50 items, so one entry per episode would push
 * other titles out of it. Also updates Continue Watching for the title.
 */
export function markEpisodesWatched<T extends EpisodeLink>(
  episodes: T[],
  watched: boolean,
  options: {
    sync: SyncDetails;
    syncEpisode?: T;
    seasonEpisodes?: EpisodeLink[];
  },
): void {
  if (
    episodes.length === 0 ||
    shouldExcludeAdultHistory(options.sync.provider) ||
    usePersonalTrackingStore.getState().incognitoMode
  ) {
    return;
  }
  const position = watched ? 1 : 0;
  episodes.forEach(episode =>
    watchProgressStorage.setProgress(episode.link, position, 1, options.sync.provider),
  );
  setSyncedEpisodeProgress({
    ...options.sync,
    episode: options.syncEpisode || episodes[episodes.length - 1],
    position,
    duration: 1,
  });
  useContinueWatchingStore.getState?.()?.markEpisodesWatched?.({
    id: options.sync.infoUrl,
    title: options.sync.title,
    poster: options.sync.poster,
    background: options.sync.background,
    providerValue: options.sync.provider,
    infoUrl: options.sync.infoUrl,
    type: options.sync.type,
    seasonTitle: options.sync.seasonTitle,
    seasonEpisodes: options.seasonEpisodes || episodes,
    markedEpisodes: episodes,
    watched,
    readProgress: link => watchProgressStorage.getProgress?.(link, options.sync.provider),
  });
  const title = resolveOrCreateTitle({
    providerValue: options.sync.provider,
    link: options.sync.infoUrl,
    kind: options.sync.type === 'series' ? 'series' : 'movie',
    title: options.sync.title,
    poster: options.sync.poster,
  });
  const now = Date.now();
  const action: 'watched' | 'unwatched' = watched ? 'watched' : 'unwatched';
  const personal = usePersonalTrackingStore.getState();
  episodes.forEach((episode, idx) => {
    const epId =
      options.sync.type === 'series'
        ? createVegaEpisodeId(title.id, undefined, undefined, episode.id || episode.title)
        : null;
    personal.recordMark({
      id: `mk_${now.toString(36)}_${idx}_${epId || title.id}`,
      titleId: title.id,
      episodeId: epId,
      atMs: now,
      action,
    });
  });
}
