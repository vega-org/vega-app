import {isWatched} from '../player/upNext';
import type {EpisodeLink} from '../providers/types';
import {completeEpisode, suggestEpisode} from './episode';
import {submit} from './queue';
import {visibleFor, automaticEnabled, confirmGuesses, resolveMatch, savedMatch, titleEnabled} from './storage';
import type {Content, Match, PlaybackUpdate, Tracker} from './types';

type LookupState = 'idle' | 'matched' | 'not_found' | 'failed';
type ServiceState = {
  tracker: Tracker;
  account: string | undefined;
  match: Match | undefined;
  lookupState: LookupState;
  watchedSubmitted: boolean;
  confirm: boolean;
};

export function createPlayback(trackers: readonly Tracker[], content: Content, item: EpisodeLink, group?: string) {
  const suggestion = content.kind === 'movie' ? {automatic: true} : suggestEpisode(item, group);
  const episode = completeEpisode(suggestion);
  const services: ServiceState[] = trackers.filter(tracker =>
    visibleFor(tracker, content) && automaticEnabled(tracker) && titleEnabled(tracker, content) &&
    (suggestion.automatic || confirmGuesses(tracker) || !!episode),
  ).map(tracker => {
    const match = savedMatch(tracker, content);
    return {
      tracker,
      confirm: (!suggestion.automatic && confirmGuesses(tracker)) ||
        (!!tracker.cumulative && !!episode && episode.season !== 1),
      account: tracker.account(),
      match,
      lookupState: match ? 'matched' : 'idle',
      watchedSubmitted: false,
    };
  });
  let percent = 0;
  let completed = false;
  let playing = false;
  let started = false;
  let ended = false;

  function report(action: PlaybackUpdate['action']) {
    for (const service of services) {
      const {tracker, account, match, lookupState} = service;
      if (tracker.account() !== account) continue;
      // A saved list entry can start watching without accepting a guessed episode.
      if (tracker.animeList && action !== 'watched') {
        if (action === 'start' && !started && match && (suggestion.season ?? 1) === 1) {
          submit(tracker, {
            content, match, action, percent, at: new Date().toISOString(),
            episode: suggestion.automatic ? episode : undefined,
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
            episode,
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

  function needsConfirmation() {
    return !ended && services.some(shouldPrompt);
  }

  return {
    content, suggestion,
    needsConfirmation,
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
