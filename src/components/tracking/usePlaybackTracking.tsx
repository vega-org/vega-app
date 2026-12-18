import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {type NavigationAction, useNavigation, usePreventRemove} from '@react-navigation/native';
import type {RootStackParamList} from '../../App';
import type {EpisodeLink} from '../../lib/providers/types';
import {createPlayback} from '../../lib/tracking/playback';
import {trackers} from '../../lib/tracking/registry';
import type {Tracker} from '../../lib/tracking/types';
import {TrackingDialog} from './TrackingDialog';

export function usePlaybackTracking(params: RootStackParamList['Player'], item: EpisodeLink,
  disabled: boolean, pausePlayer: () => void) {
  const navigation = useNavigation();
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
    }, {
      id: itemId,
      link: itemLink,
      sourceLink: itemSourceLink,
      title: itemTitle,
      seasonNumber: itemSeason,
      episodeNumber: itemEpisode,
    }, params.secondaryTitle);
  }, [disabled, itemId, itemLink, itemSourceLink, itemTitle, itemSeason, itemEpisode,
    params.infoUrl, params.primaryTitle, params.providerValue, params.type, params.isAnime, params.imdbId, params.tmdbId, params.secondaryTitle]);
  const [preventRemove, setPreventRemove] = useState(false);
  const [pendingNavAction, setPendingNavAction] = useState<NavigationAction | null>(null);
  const [waiting, setWaiting] = useState<Tracker[]>([]);
  const continuation = useRef<(() => void) | undefined>(undefined);
  const pause = useRef(pausePlayer);
  pause.current = pausePlayer;
  useEffect(() => {
    setPreventRemove(false);
    setPendingNavAction(null);
    return () => { session?.finish(); };
  }, [session]);
  const leave = useCallback((proceed: () => void) => {
    if (continuation.current) return;
    setPreventRemove(false);
    const prompts = session?.finish() ?? [];
    if (!prompts.length) return proceed();
    continuation.current = proceed;
    pause.current();
    setWaiting(prompts);
  }, [session]);
  usePreventRemove(preventRemove, ({data}) => leave(() => setPendingNavAction(data.action)));
  useEffect(() => {
    if (preventRemove || !pendingNavAction) return;
    const action = pendingNavAction;
    setPendingNavAction(null);
    navigation.dispatch(action);
  }, [preventRemove, pendingNavAction, navigation]);
  const progress = useCallback((position: number, duration: number) => {
    session?.progress(position, duration);
    setPreventRemove(Boolean(session?.needsConfirmation()));
  }, [session]);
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
  const dialog = session && waiting.length ?
    <TrackingDialog key={waiting[0].id} tracker={waiting[0]} content={session.content}
      confirmation={session.suggestion} onClose={close}/> : null;
  return {session, progress, leave, dialog};
}
