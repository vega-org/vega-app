import {isWatched} from '../player/upNext';
import type {EpisodeLink} from '../providers/types';
import {animeServices, combinedSetting} from './combined';
import {completeEpisode, suggestEpisode} from './episode';
import {belongsToShow, mappedAnime, mappedEpisodes, mappedMatch} from './mappings';
import {submit} from './queue';
import {alwaysConfirm, visibleFor, automaticEnabled, confirmGuesses, resolveMatch, savedMatch, titleEnabled} from './storage';
import type {Content, Episode, Match, PlaybackUpdate, Tracker} from './types';

type LookupState = 'idle' | 'matched' | 'not_found' | 'failed';
type ServiceState = {
  tracker: Tracker;
  account: string | undefined;
  match: Match | undefined;
  lookupState: LookupState;
  episode?: Episode;
  mapped: boolean;
  watchedSubmitted: boolean;
  confirm: boolean;
};

export function createPlayback(trackers: readonly Tracker[], content: Content, item: EpisodeLink, group?: string) {
  const suggestion = content.kind === 'movie' ? {automatic: true} : suggestEpisode(item, group);
  const episode = completeEpisode(suggestion);
  const anime = mappedAnime(content);
  const metadata = anime ? {...content, isAnime: true} : content;
  const mappings = anime ? mappedEpisodes(content, episode) : undefined;
  const mappedMatches: Record<string, Match | undefined> = {};
  const reviewContent = {...content, mappedMatches, mappingScope: episode
    ? [episode.season, mappings?.anilist?.id, mappings?.myanimelist?.id].join(':') : 'movie'};
  const services: ServiceState[] = trackers.filter(tracker =>
    visibleFor(tracker, metadata) && automaticEnabled(tracker) && titleEnabled(tracker, content) &&
    (suggestion.automatic || confirmGuesses(tracker) || !!episode),
  ).map(tracker => {
    const proposed = tracker.animeList ? mappings?.[tracker.id] : undefined;
    const original = savedMatch(tracker, content);
    // A manually chosen unrelated entry must never be silently replaced.
    const conflict = proposed && original && proposed.id !== original.id &&
      !belongsToShow(content, tracker.id, original.id);
    const mapped = conflict ? undefined : proposed;
    const override = tracker.animeList && mappings ? savedMatch(tracker, reviewContent) : undefined;
    const match = override || (mapped && mapped.id !== original?.id ? mappedMatch(content, mapped) : original);
    if (tracker.animeList) mappedMatches[tracker.id] = match;
    return {
      tracker,
      episode: mapped && episode ? {season: 1, episode: mapped.episode} : episode,
      mapped: !!mapped,
      confirm: alwaysConfirm(tracker) || (!suggestion.automatic && confirmGuesses(tracker)) ||
        (mapped ? mapped.review || episode?.season === 0 : !!tracker.cumulative &&
          (!!mappings || (!!episode && episode.season !== 1))),
      account: tracker.account(),
      match,
      lookupState: match ? 'matched' : 'idle',
      watchedSubmitted: false,
    };
  });
  const pair = services.filter(service => animeServices.includes(service.tracker));
  // Lists can split the same season at different episodes. Trust each offset
  // only for the entry it was mapped to and a provider-supplied episode.
  const differentEpisodes = pair.length === 2 && pair[0].episode?.episode !== pair[1].episode?.episode;
  const reviewPair = pair.length === 2 && combinedSetting() && pair.some(service =>
    service.confirm || !service.match || (differentEpisodes &&
      (!suggestion.automatic || service.match.id !== mappings?.[service.tracker.id]?.id)));
  if (reviewPair) {
    for (const service of pair) service.confirm = true;
  }
  let percent = 0;
  let completed = false;
  let playing = false;
  let started = false;
  let ended = false;

  function report(action: PlaybackUpdate['action']) {
    for (const service of services) {
      const {tracker, account, match, lookupState, episode: reported} = service;
      if (tracker.account() !== account) continue;
      // A saved list entry can start watching without accepting a guessed episode.
      if (tracker.animeList && action !== 'watched') {
        if (reviewPair && pair.includes(service)) continue;
        if (action === 'start' && !started && match && (!mappings || (service.mapped && !service.confirm)) && (service.mapped || (suggestion.season ?? 1) === 1)) {
          submit(tracker, {
            content, match, action, percent, at: new Date().toISOString(),
            episode: suggestion.automatic ? reported : undefined,
          });
        }
        continue;
      }
      if (service.confirm || (!suggestion.automatic && action !== 'watched')) continue;
      if (action === 'watched') {
        if (service.watchedSubmitted) continue;
        if (match || lookupState === 'failed') {
          service.watchedSubmitted = true;
          submit(tracker, {
            content,
            episode: reported,
            match,
            action: 'watched',
            percent,
            at: new Date().toISOString(),
          });
        }
        continue;
      }
      if (!match || !tracker.scrobble) continue;
      submit(tracker, {content, episode, match, action, percent, at: new Date().toISOString()});
    }
  }

  function resolve() {
    const hasId = Boolean(content.imdbId?.trim() || (content.tmdbId != null && String(content.tmdbId).trim()));
    if (!hasId) return;
    for (const service of services) {
      if (service.confirm || service.match || service.lookupState !== 'idle') continue;
      const {tracker, account} = service;
      resolveMatch(tracker, content).then((match: Match | undefined) => {
        if (ended || tracker.account() !== account) return;
        if (!match) {
          service.lookupState = 'not_found';
          return;
        }
        service.match = match;
        service.lookupState = 'matched';
        if (completed) {
          if (!service.watchedSubmitted) {
            service.watchedSubmitted = true;
            submit(tracker, {content, episode, match, action: 'watched', percent, at: new Date().toISOString()});
          }
          return;
        }
        if (!suggestion.automatic) return;
        const action = playing ? 'start' : 'pause';
        if (tracker.scrobble) {
          submit(tracker, {content, episode, match, action, percent, at: new Date().toISOString()});
        }
      }).catch(() => {
        if (ended) return;
        service.lookupState = 'failed';
        if (completed && !service.watchedSubmitted && tracker.account() === account) {
          service.watchedSubmitted = true;
          submit(tracker, {content, episode, action: 'watched', percent, at: new Date().toISOString()});
        }
      });
    }
  }

  function pause() {
    if (!playing || ended || completed) return;
    playing = false;
    report('pause');
  }

  function shouldPrompt({tracker, account, match, lookupState, confirm}: ServiceState) {
    return completed && tracker.account() === account &&
      (confirm || (!match && lookupState !== 'failed'));
  }

  function shouldRate(service: ServiceState) {
    return completed &&
      service.tracker.account() === service.account &&
      typeof service.tracker.rate === 'function' &&
      Boolean(service.match) &&
      (content.kind === 'movie' || Boolean(service.episode)) &&
      !shouldPrompt(service);
  }

  function needsConfirmation() {
    return !ended && services.some(shouldPrompt);
  }

  return {
    content, suggestion,
    promptFor(id: string) {
      if (!mappings || id === 'trakt') return {content, suggestion};
      if (id === 'combined-anime' && differentEpisodes) {
        return {content: reviewContent, suggestion: {...suggestion, episode: undefined}};
      }
      const service = services.find(entry => entry.tracker.id === id ||
        (id === 'combined-anime' && entry.tracker.animeList));
      return {content: reviewContent, suggestion: service?.mapped && service.episode
        ? {...suggestion, ...service.episode} : suggestion};
    },
    needsConfirmation,
    needsRatingPrompt() {
      return !ended && services.some(shouldRate);
    },
    ratingTrackers() {
      return services.filter(shouldRate).map(service => service.tracker);
    },
    /** Matched services that could ask for a rating once this play completes. */
    ratingCandidates() {
      return services.filter(service =>
        service.tracker.account() === service.account &&
        typeof service.tracker.rate === 'function' &&
        (content.kind === 'movie' || Boolean(service.episode)) &&
        Boolean(service.match),
      ).map(({tracker, match, episode: current}) => ({tracker, match: match!, episode: current}));
    },
    progress(position: number, duration: number) {
      if (!services.length || completed || ended || !Number.isFinite(position) ||
        !Number.isFinite(duration) || duration <= 0 || position <= 0) return;
      percent = Math.min(100, position / duration * 100);
      completed = isWatched(position, duration);
      if (completed) report('watched');
      else if (!started) report('start');
      // After the first tick only pause() and resume() change this. The player
      // keeps reporting the position after a pause, and treating that as playing
      // made the next resume() skip its start scrobble.
      if (!started) {
        playing = true;
        resolve();
      }
      started = true;
      return completed;
    },
    pause,
    resume() {
      if (started && !ended && !playing && !completed) {
        playing = true;
        report('start');
      }
    },
    finish() {
      if (ended) return [];
      pause();
      ended = true;
      return services.filter(shouldPrompt).map(service => service.tracker);
    },
  };
}
