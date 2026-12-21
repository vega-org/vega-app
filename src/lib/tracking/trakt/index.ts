import {account, api, connect, credentials, disconnect, TraktError} from './auth';
import {read, write} from '../storage';
import type {Content, Match, Target, Tracker} from '../types';

export {TraktError};

type Media = {
  ids: {trakt: number; slug?: string; imdb?: string; tmdb?: number};
  title: string;
  year?: number;
  overview?: string;
  rating?: number;
  status?: string;
  genres?: string[];
  images?: {poster?: string[]};
};
type Result = {movie?: Media; show?: Media};
type Season = {number: number; episodes: {number: number; completed: boolean}[]};
type ShowProgress = {
  aired: number;
  seasons: Season[];
  next_episode?: {season: number; number: number};
};
type SyncResult = {not_found?: Record<string, unknown[]>};
type PersonalList = {name: string; ids: {trakt: number}};

const segment = (kind: Content['kind']) => kind === 'movie' ? 'movies' : 'shows';

function webUrl(kind: Content['kind'], id: string | number, slug?: string) {
  return slug
    ? 'https://trakt.tv/' + segment(kind) + '/' + slug
    : 'https://trakt.tv/search/trakt/' + id + '?id_type=' + (kind === 'movie' ? 'movie' : 'show');
}

function matches(results: Result[], kind: Content['kind']): Match[] {
  return results.flatMap(result => {
    const media = kind === 'movie' ? result.movie : result.show;
    if (!media?.ids.trakt) return [];
    const {title, year, overview, genres, status, rating, images} = media;
    const poster = images?.poster?.[0];
    const resolvedPoster = poster
      ? 'https://' + poster.replace(/^https?:\/\//, '')
      : media.ids.imdb && /^tt\d+$/.test(media.ids.imdb)
        ? 'https://images.metahub.space/poster/small/' + media.ids.imdb + '/img'
        : undefined;
    return [{
      id: String(media.ids.trakt), title, year, overview, genres, status, rating,
      poster: resolvedPoster,
      url: webUrl(kind, media.ids.trakt, media.ids.slug),
    }];
  });
}

const lookup: Tracker['lookup'] = async content => {
  const ids: [string, string][] = [];
  const imdbId = content.imdbId?.trim();
  const tmdbId = content.tmdbId != null ? String(content.tmdbId).trim() : '';
  if (imdbId && /^tt\d+$/.test(imdbId)) ids.push(['imdb', imdbId]);
  if (tmdbId && /^[1-9]\d*$/.test(tmdbId)) ids.push(['tmdb', tmdbId]);
  for (const [source, id] of ids) {
    const type = content.kind === 'movie' ? 'movie' : 'show';
    const results = await api<Result[]>('search/' + source + '/' + id + '?type=' + type + '&extended=full,images');
    const found = matches(results, content.kind);
    if (found.length === 1) return found[0];
  }
};

function path(target: Target) {
  const base = segment(target.kind) + '/' + target.id;
  const episode = target.episode;
  return episode ? base + '/seasons/' + episode.season + '/episodes/' + episode.episode : base;
}

const showProgress = (id: string) =>
  api<ShowProgress>('shows/' + id + '/progress/watched?specials=true&count_specials=true');

const progress: Tracker['progress'] = async target => {
  if (target.kind === 'movie') {
    const history = await api<unknown[]>('users/me/history/movies/' + target.id + '?limit=1');
    return {watched: [], movieWatched: history.length > 0};
  }
  const {seasons, aired, next_episode} = await showProgress(target.id);
  const watched = seasons.flatMap(season => season.episodes
    .filter(item => item.completed)
    .map(item => ({season: season.number, episode: item.number})));
  return {
    watched, total: aired,
    available: seasons.flatMap(s => s.episodes.map(e => ({season: s.number, episode: e.number}))),
    next: next_episode && {season: next_episode.season, episode: next_episode.number},
  };
};

async function identifiers(target: Target) {
  if (target.episode) {
    if (target.episodeId) return {type: 'episode' as const, ids: {trakt: Number(target.episodeId)}};
    const media = await api<Media>(path(target));
    return {type: 'episode' as const, ids: {trakt: media.ids.trakt}};
  }
  const type = target.kind === 'movie' ? 'movie' as const : 'show' as const;
  return {type, ids: {trakt: Number(target.id)}};
}

function checkSyncResult(result: SyncResult) {
  if (Object.values(result.not_found ?? {}).some(items => items.length)) {
    throw new Error('Trakt could not match this title or episode.');
  }
}

async function sync(endpoint: string, payload: object) {
  checkSyncResult(await api<SyncResult>('sync/' + endpoint, payload));
}

const setWatched: Tracker['setWatched'] = async (target, watched, batch, at) => {
  const ids = {trakt: Number(target.id)};
  const timestamp = watched ? {watched_at: at ?? new Date().toISOString()} : {};
  const endpoint = watched ? 'history' : 'history/remove';
  if (target.kind === 'movie') {
    return sync(endpoint, {movies: [{ids, ...timestamp}]});
  }
  const selected = target.episode;
  if (!selected) throw new Error('Choose an episode.');
  const episodes = batch ?? [selected];
  const bySeason = new Map<number, {number: number}[]>();
  for (const episode of episodes) {
    const group = bySeason.get(episode.season) ?? [];
    group.push({number: episode.episode, ...timestamp});
    bySeason.set(episode.season, group);
  }
  const seasons = Array.from(bySeason, ([number, items]) => ({number, episodes: items}));
  return sync(endpoint, {shows: [{ids, seasons}]});
};

// Trakt stores whole numbers. Keep a half-star only while its rounded value
// agrees with this account's current rating on Trakt.
function ratingKey(type: string, id: number) {
  return JSON.stringify(['trakt:half-rating', account(), type, id]);
}

export const trakt: Tracker = {
  id: 'trakt',
  name: 'Trakt',
  notice: 'Vega uses Trakt but is not endorsed or certified by Trakt.',
  credentials, account, connect, disconnect, lookup, progress, setWatched,
  async customLists() {
    const lists = await api<PersonalList[]>('users/me/lists');
    return lists.map(list => ({id: String(list.ids.trakt), name: list.name}));
  },
  async changeList(change) {
    const path = change.kind === 'create' ? 'users/me/lists'
      : 'users/me/lists/' + encodeURIComponent(change.list.id);
    if (change.kind === 'delete') {
      await api(path, undefined, 'DELETE');
      return;
    }
    const list = change.kind === 'create'
      ? await api<PersonalList>(path, {name: change.name, privacy: 'private'})
      : await api<PersonalList>(path, {name: change.name}, 'PUT');
    return {id: String(list.ids.trakt), name: list.name};
  },
  async addToList(target, listId) {
    const payload = {[segment(target.kind)]: [{ids: {trakt: Number(target.id)}}]};
    if (listId !== undefined) {
      const result = await api<SyncResult & {existing?: Record<string, number>}>(
        'users/me/lists/' + encodeURIComponent(listId) + '/items', payload);
      checkSyncResult(result);
      if (result.existing?.[segment(target.kind)]) return 'existing';
    } else {
      await sync('watchlist', payload);
    }
    return 'saved';
  },
  async search(query, kind, page) {
    const type = kind === 'movie' ? 'movie' : 'show';
    const results = await api<Result[]>('search/' + type + '?extended=full,images&limit=10&page=' +
      page + '&query=' + encodeURIComponent(query));
    return matches(results, kind);
  },
  async resolveUrl(target) {
    const media = await api<Media>(segment(target.kind) + '/' + target.id);
    return webUrl(target.kind, target.id, media.ids.slug);
  },
  async episodes(id) {
    const seasons = await api<{number: number; episodes: {number: number; title?: string; ids?: {trakt?: number}}[]}[]>(
      'shows/' + id + '/seasons?extended=episodes',
    );
    return seasons.flatMap(season => (season.episodes ?? []).map(item => ({
      season: season.number, episode: item.number,
      title: item.title || 'Episode ' + item.number,
      id: item.ids?.trakt ? String(item.ids.trakt) : undefined,
    })));
  },
  async deleteHistory(target) {
    await sync('history/remove', {[segment(target.kind)]: [{ids: {trakt: Number(target.id)}}]});
  },
  async episodeTitle(target) {
    return (await api<Media>(path(target))).title;
  },
  async ratings(target) {
    const {type, ids} = await identifiers(target);
    const key = ratingKey(type, ids.trakt);
    const [stats, mine] = await Promise.all([
      api<{rating: number}>(path(target) + '/ratings'),
      api<({rating: number} & Partial<Record<typeof type, Media>>)[]>('sync/ratings/' + type + 's'),
    ]);
    const remote = mine.find(entry => entry[type]?.ids.trakt === ids.trakt)?.rating;
    const local = read<number>(key);
    const matchesRemote = local !== undefined && Math.round(local) === remote;
    if (local !== undefined && !matchesRemote) write(key, undefined);
    return {community: stats.rating, personal: matchesRemote ? local : remote};
  },
  async rate(target, rating) {
    const {type, ids} = await identifiers(target);
    const key = ratingKey(type, ids.trakt);
    const rounded = rating === undefined ? undefined : Math.round(rating);
    await sync(rating ? 'ratings' : 'ratings/remove', {[type + 's']: [{ids, rating: rounded}]});
    if (rating !== rounded || read(key) !== undefined) {
      write(key, rating !== rounded ? rating : undefined);
    }
  },
  async scrobble(target, event, percent) {
    const {type, ids} = await identifiers(target);
    const clamped = Math.max(0, Math.min(100, Math.round(percent * 100) / 100));
    await api('scrobble/' + event, {[type]: {ids}, progress: clamped});
  },
};
