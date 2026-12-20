import {aniList, myAnimeList} from './anime';
import {read, write} from './storage';
import type {ListStatus, Target, Tracker} from './types';

export const animeServices = [myAnimeList, aniList] as const;

function accounts() {
  const names = animeServices.map(service => service.account());
  return names.every(Boolean) ? JSON.stringify(names) : undefined;
}

export function combinedSetting() {
  const current = accounts();
  return current ? read<string>('combine-anime') === current : undefined;
}

export function setCombined(enabled: boolean) {
  write('combine-anime', enabled ? accounts() : undefined);
}

// Used only for navigation. Matching, playback and storage use the real accounts.
export const combinedAnime = {
  id: 'combined-anime', shortName: undefined, name: 'MAL & AniList', account: accounts,
};
export type TrackerChoice = Tracker | typeof combinedAnime;

export function trackingChoices(services: readonly Tracker[]): TrackerChoice[] {
  if (!combinedSetting() || !animeServices.some(service => services.includes(service))) {
    return [...services];
  }
  return [...services.filter(service => !animeServices.includes(service)), combinedAnime];
}

// Connected trackers only; when none are connected, all of them so one can be set up.
export function connectedOrAll(services: readonly Tracker[]): readonly Tracker[] {
  const connected = services.filter(service => service.account());
  return connected.length ? connected : services;
}

export type PairAction =
  | {kind: 'rate'; score?: number}
  | {kind: 'status'; status: ListStatus}
  | {kind: 'progress'; watched: boolean; episode?: number}
  | {kind: 'delete'};

export async function updatePair(targets: Target[], action: PairAction, indices = [0, 1]) {
  const results = await Promise.allSettled(indices.map(async index => {
    const service = animeServices[index];
    const target = targets[index];
    if (action.kind === 'rate') {
      const score = action.score && service.wholeRatings ? Math.round(action.score) : action.score;
      return service.rate(target, score);
    }
    if (action.kind === 'status') return service.setStatus!(target, action.status);
    if (action.kind === 'delete') return service.deleteHistory!(target);
    return service.setWatched({...target, episode: action.episode
      ? {season: 1, episode: action.episode} : undefined}, action.watched);
  }));
  return indices.filter((_, index) => results[index].status === 'rejected');
}
