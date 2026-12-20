import type {QueryClient} from '@tanstack/react-query';
import {isLastEpisode} from './episode';
import {accountKey, matchKey} from './storage';
import type {CatalogEpisode, Content, Episode, Match, Progress, Target, Tracker} from './types';

export type RatingCandidate = {tracker: Tracker; match: Match; episode?: Episode};

// Shared with the tracking dialogs so their queries reuse what playback prefetched.
export const progressKey = (tracker: Tracker, title: Target) => ['tracking', accountKey(tracker), 'progress', title];
export const episodesKey = (tracker: Tracker, id: string) => ['tracking', accountKey(tracker), 'episodes', id];
export const ratingsKey = (tracker: Tracker, title: Target) => ['tracking', accountKey(tracker), 'ratings', title];
export const matchQueryKey = (tracker: Tracker, content: Content) =>
  ['tracking', accountKey(tracker), 'match', matchKey(tracker, content), content.imdbId, content.tmdbId];

const PROGRESS_STALE = 60 * 1000;
const CATALOG_STALE = 30 * 60 * 1000;
// Keep prefetched data until the player closes, even with no dialog observing it.
const KEEP = 30 * 60 * 1000;

const titleOf = (kind: Content['kind'], match: Match): Target => ({kind, id: match.id});
const needsCatalog = (kind: Content['kind'], tracker: Tracker) => kind !== 'movie' && !!tracker.episodes;

function lastFrom(kind: Content['kind'], {tracker, episode}: RatingCandidate,
  progress: Progress | undefined, catalog: CatalogEpisode[] | undefined) {
  if (kind === 'movie') return true;
  const current = episode && tracker.cumulative ? {...episode, season: 1} : episode;
  return isLastEpisode(current, progress, catalog?.length ? catalog : undefined, tracker.cumulative);
}

/** Loads what the end-of-playback rating prompt needs while the video plays. */
export async function prefetchRating(client: QueryClient, content: Content, candidate: RatingCandidate) {
  const {tracker, match} = candidate;
  const kind = content.kind;
  const title = titleOf(kind, match);
  // The dialog resolves its match first; reuse the one playback already has.
  const lookup = matchQueryKey(tracker, content);
  if (client.getQueryData(lookup) === undefined) client.setQueryData(lookup, match);
  const [progress, catalog] = await Promise.all([
    client.fetchQuery({
      queryKey: progressKey(tracker, title),
      queryFn: () => tracker.progress(title),
      staleTime: PROGRESS_STALE, gcTime: KEEP, retry: false,
    }),
    needsCatalog(kind, tracker) ? client.fetchQuery({
      queryKey: episodesKey(tracker, match.id),
      queryFn: () => tracker.episodes!(match.id),
      staleTime: CATALOG_STALE, gcTime: KEEP, retry: false,
    }) : undefined,
  ]);
  if (!lastFrom(kind, candidate, progress, catalog)) return;
  await client.fetchQuery({
    queryKey: ratingsKey(tracker, title),
    queryFn: () => tracker.ratings(title),
    staleTime: PROGRESS_STALE, gcTime: KEEP, retry: false,
  });
}

/**
 * Decides from cached data whether to show the rating prompt. Returns
 * 'unknown' when prefetching hasn't finished, so the dialog checks itself.
 */
export function cachedRatingDecision(client: QueryClient, kind: Content['kind'],
  candidate: RatingCandidate): 'show' | 'skip' | 'unknown' {
  const {tracker, match} = candidate;
  const title = titleOf(kind, match);
  let last = kind === 'movie';
  if (!last) {
    const progress = client.getQueryData<Progress>(progressKey(tracker, title));
    const catalog = needsCatalog(kind, tracker)
      ? client.getQueryData<CatalogEpisode[]>(episodesKey(tracker, match.id)) : undefined;
    if (!progress || (needsCatalog(kind, tracker) && !catalog)) return 'unknown';
    last = lastFrom(kind, candidate, progress, catalog);
    if (!last) return 'skip';
  }
  const ratings = client.getQueryData<{personal?: number}>(ratingsKey(tracker, title));
  if (!ratings) return 'unknown';
  return ratings.personal ? 'skip' : 'show';
}
