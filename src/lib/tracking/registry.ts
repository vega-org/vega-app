import {aniList, myAnimeList} from './anime';
import {refreshMappings} from './mappings';
import {drain} from './queue';
import {trakt} from './trakt';
import type {Tracker} from './types';

export const trackers: readonly Tracker[] = [trakt, myAnimeList, aniList];

export function retryTracking() {
  refreshMappings().catch(() => {});
  for (const tracker of trackers) {
    if (tracker.account()) drain(tracker).catch(() => {});
  }
}
