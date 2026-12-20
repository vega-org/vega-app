import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {type NavigationAction, useNavigation, usePreventRemove} from '@react-navigation/native';
import {useQueryClient} from '@tanstack/react-query';
import type {RootStackParamList} from '../../App';
import type {EpisodeLink} from '../../lib/providers/types';
import {animeServices, combinedSetting, trackingChoices, type TrackerChoice} from '../../lib/tracking/combined';
import {createPlayback} from '../../lib/tracking/playback';
import {cachedRatingDecision, prefetchRating} from '../../lib/tracking/ratingPrefetch';
import {trackers} from '../../lib/tracking/registry';
import type {Tracker} from '../../lib/tracking/types';
import {TrackingDialog} from './TrackingDialog';

type WaitingPrompt = {choice: TrackerChoice; mode: 'confirm' | 'rate'};
type Session = NonNullable<ReturnType<typeof createPlayback>>;
type Client = ReturnType<typeof useQueryClient>;

function groupChoices(prompts: readonly Tracker[]): TrackerChoice[] {
  return animeServices.every(service => prompts.includes(service)) ? trackingChoices(prompts) : [...prompts];
}

// Drops rating prompts that prefetched data already rules out (not the last
// episode, or already rated), so leaving the player doesn't flash a dialog.
function pendingRatings(session: Session | undefined, client: Client): Tracker[] {
  const prompts = session?.ratingTrackers?.() ?? [];
  if (!session || !prompts.length) return prompts;
  const kind = session.content.kind;
  const decisions = new Map(session.ratingCandidates().map(candidate =>
    [candidate.tracker, cachedRatingDecision(client, kind, candidate)]));
  const skip = (tracker: Tracker) => decisions.get(tracker) === 'skip';
  const paired = combinedSetting() && animeServices.every(service => prompts.includes(service));
  return prompts.filter(tracker => paired && animeServices.includes(tracker)
    ? !animeServices.every(skip) : !skip(tracker));
}

export function usePlaybackTracking(params: RootStackParamList['Player'], item: EpisodeLink,
  disabled: boolean, pausePlayer: () => void) {
  const navigation = useNavigation();
  const client = useQueryClient();
  const itemId = item?.id;
  const itemLink = item?.link;
  const itemSourceLink = item?.sourceLink;
  const itemTitle = item?.title;
  const itemSeason = item?.seasonNumber;
  const itemEpisode = item?.episodeNumber;
  const session = useMemo(() => {
    if (disabled || !params.infoUrl || itemLink == null || itemTitle == null || !params.primaryTitle) return;
    return createPlayback(trackers, {
      link: params.infoUrl, provider: params.providerValue ?? '',
      title: params.primaryTitle, kind: params.type === 'movie' ? 'movie' : 'series',
      isAnime: params.isAnime, imdbId: params.imdbId, tmdbId: params.tmdbId,
      poster: params.poster?.poster || params.poster?.metaPoster,
      background: params.poster?.background,
    }, {
      id: itemId,
      link: itemLink,
      sourceLink: itemSourceLink,
      title: itemTitle,
      seasonNumber: itemSeason,
      episodeNumber: itemEpisode,
    }, params.secondaryTitle);
  }, [disabled, itemId, itemLink, itemSourceLink, itemTitle, itemSeason, itemEpisode,
    params.infoUrl, params.primaryTitle, params.providerValue, params.type, params.isAnime,
    params.imdbId, params.tmdbId, params.secondaryTitle,
    params.poster?.poster, params.poster?.metaPoster, params.poster?.background]);
  const [preventRemove, setPreventRemove] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<NavigationAction | null>(null);
  const [waiting, setWaiting] = useState<WaitingPrompt[]>([]);
  const continuation = useRef<(() => void) | undefined>(undefined);
  const pause = useRef(pausePlayer);
  pause.current = pausePlayer;
  const prefetched = useRef(new Set<string>());
  useEffect(() => {
    setPreventRemove(false);
    setPendingNavAction(null);
    prefetched.current = new Set();
    return () => { session?.finish(); };
  }, [session]);
  const prefetch = useCallback(() => {
    if (!session) return;
    for (const candidate of session.ratingCandidates()) {
      const key = candidate.tracker.id + ':' + candidate.match.id;
      if (prefetched.current.has(key)) continue;
      prefetched.current.add(key);
      prefetchRating(client, session.promptFor(candidate.tracker.id).content, candidate).catch(() => {});
    }
  }, [session, client]);
  const leave = useCallback((proceed: () => void) => {
    if (continuation.current) return;
    setPreventRemove(false);
    const confirmPrompts = session?.finish() ?? [];
    const ratePrompts = pendingRatings(session, client);
    if (!confirmPrompts.length && !ratePrompts.length) return proceed();
    continuation.current = proceed;
    pause.current();
    setWaiting([
      ...groupChoices(confirmPrompts).map(choice => ({choice, mode: 'confirm' as const})),
      ...groupChoices(ratePrompts).map(choice => ({choice, mode: 'rate' as const})),
    ]);
  }, [session, client]);
  usePreventRemove(preventRemove, ({data}) => leave(() => setPendingNavAction(data.action)));
  useEffect(() => {
    if (preventRemove || !pendingNavAction) return;
    const action = pendingNavAction;
    setPendingNavAction(null);
    navigation.dispatch(action);
  }, [preventRemove, pendingNavAction, navigation]);
  const progress = useCallback((position: number, duration: number) => {
    session?.progress(position, duration);
    prefetch();
    setPreventRemove(Boolean(session?.needsConfirmation() ||
      (session?.needsRatingPrompt?.() && pendingRatings(session, client).length)));
  }, [session, client, prefetch]);
  const close = () => {
    if (waiting.length > 1) {
      setWaiting(waiting.slice(1));
      return;
    }
    const proceed = continuation.current;
    continuation.current = undefined;
    setWaiting([]);
    proceed?.();
  };
  const current = waiting[0];
  const prompt = session && current ? session.promptFor(current.choice.id) : undefined;
  const dialog = prompt && current ?
    <TrackingDialog key={current.choice.id + ':' + current.mode} tracker={current.choice} content={prompt.content}
      confirmation={current.mode === 'confirm' ? prompt.suggestion : undefined}
      ratingOnly={current.mode === 'rate' ? prompt.suggestion : undefined}
      onClose={close}/> : null;
  return {session, progress, leave, dialog};
}
