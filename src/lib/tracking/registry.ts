import {aniList, myAnimeList} from './anime';
import {refreshMappings} from './mappings';
import {drain} from './queue';
import {trakt} from './trakt';
import type {Content, Tracker} from './types';
import {visibleFor} from './storage';
import {showService} from './listVisibility';
import {isAdultProvider} from '../providers/adultProvider';

export const trackers: readonly Tracker[] = [trakt, myAnimeList, aniList];

export function libraryDestinations(content?: Content) {
  if (!content || isAdultProvider(content.provider)) return [];
  return trackers.filter(service => {
    const account = service.account();
    return service.addToList && account && showService(service, account) && visibleFor(service, content);
  });
}

export function retryTracking() {
  refreshMappings().catch(() => {});
  for (const tracker of trackers) {
    if (tracker.account()) drain(tracker).catch(() => {});
  }
}
