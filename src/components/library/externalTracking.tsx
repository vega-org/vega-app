import {combinedAnime, trackingChoices, type TrackerChoice} from '../../lib/tracking/combined';
import {trackers} from '../../lib/tracking/registry';
import {matchKey, savedMatch, write} from '../../lib/tracking/storage';
import type {Content} from '../../lib/tracking/types';
import type {ExternalListItem} from '../../lib/library/externalListTypes';

export {TrackingDialog} from '../tracking/TrackingDialog';
export type ExternalTracking = {content: Content; choice: TrackerChoice};

export const canTrack = () => trackers.some(tracker => tracker.account());

// Tracking without a source: key it to the list entry and save the entry's
// own IDs as matches, so the dialog opens straight onto the right title.
export function trackingFor(item: ExternalListItem): ExternalTracking | undefined {
  const connected = trackers.filter(tracker => tracker.account());
  if (!connected.length) return;
  const content: Content = {
    link: 'external:' + item.key, provider: 'external', title: item.title, kind: item.kind,
    isAnime: item.service === 'anilist' || item.service === 'myanimelist' || !!item.anilistId || !!item.malId || undefined,
    imdbId: item.imdbId, tmdbId: item.tmdbId, poster: item.poster, background: item.background,
  };
  const ids: Record<string, string | undefined> = {
    trakt: item.service === 'trakt' ? item.remoteId : undefined,
    anilist: item.service === 'anilist' ? item.remoteId : item.anilistId?.toString(),
    myanimelist: item.service === 'myanimelist' ? item.remoteId : item.malId?.toString(),
  };
  for (const tracker of connected) {
    const id = ids[tracker.id];
    if (id && !savedMatch(tracker, content)) write(matchKey(tracker, content), {id, title: item.title});
  }
  const own = connected.find(tracker => tracker.id === item.service) ??
    connected.find(tracker => ids[tracker.id]) ?? connected[0];
  const choices = trackingChoices(connected);
  const choice = own.animeList && choices.includes(combinedAnime) ? combinedAnime : own;
  return {content, choice};
}
