import {combinedAnime, trackingChoices, type TrackerChoice} from '../../lib/tracking/combined';
import {trackers} from '../../lib/tracking/registry';
import {matchKey, savedMatch, write} from '../../lib/tracking/storage';
import type {Content} from '../../lib/tracking/types';
import type {ExternalListItem} from '../../lib/library/externalListTypes';
import {externalContent} from '../../lib/library/externalContent';

export {TrackingDialog} from '../tracking/TrackingDialog';
export type ExternalTracking = {content: Content; choice: TrackerChoice};

export const canTrack = () => trackers.some(tracker => tracker.account());

// Tracking without a source: key it to the list entry and save the entry's
// own IDs as matches, so the dialog opens straight onto the right title.
export function trackingFor(item: ExternalListItem): ExternalTracking | undefined {
  const connected = trackers.filter(tracker => tracker.account());
  if (!connected.length) return;
  const {mappedMatches, ...content} = externalContent(item);
  for (const tracker of connected) {
    const match = mappedMatches?.[tracker.id];
    if (match && !savedMatch(tracker, content)) write(matchKey(tracker, content), match);
  }
  const own = connected.find(tracker => tracker.id === item.service) ??
    connected.find(tracker => mappedMatches?.[tracker.id]) ?? connected[0];
  const choices = trackingChoices(connected);
  const choice = own.animeList && choices.includes(combinedAnime) ? combinedAnime : own;
  return {content, choice};
}
