import type {FeedItem} from './feedTypes';
import type {ExternalListItem} from '../library/externalListTypes';

export type Release = Extract<FeedItem, {kind: 'external'}> & {
  airingAt?: number;
  season?: number;
  episode?: number;
  lastEpisode?: number;
  popularity?: number;
  popularitySource?: ExternalListItem['service'];
};

export type ReleaseSort = 'recommended' | 'time' | 'popular' | 'title';

export function sortCalendarReleases(entries: Release[], sort: ReleaseSort): Release[] {
  if (sort === 'time') {
    return [...entries].sort((a, b) => {
      if (!a.airingAt) return b.airingAt ? 1 : 0;
      if (!b.airingAt) return -1;
      return a.airingAt - b.airingAt;
    });
  }
  if (sort === 'title') {
    return [...entries].sort((a, b) => a.item.title.localeCompare(b.item.title));
  }
  if (sort === 'popular') {
    // The metadata services use different scales. Compare ranks by service.
    const groups = new Map<string, {key: string; score: number}[]>();
    for (const entry of entries) {
      if (typeof entry.popularity !== 'number' || !Number.isFinite(entry.popularity)) continue;
      const service = entry.popularitySource ?? entry.item.service;
      const group = groups.get(service) ?? [];
      group.push({key: entry.key, score: entry.popularity});
      groups.set(service, group);
    }
    const ranks = new Map<string, number>();
    for (const group of groups.values()) {
      group.sort((a, b) => b.score - a.score);
      group.forEach((entry, index) => ranks.set(entry.key, index));
    }
    return [...entries].sort((a, b) =>
      (ranks.get(a.key) ?? entries.length) - (ranks.get(b.key) ?? entries.length),
    );
  }
  return entries;
}

export function localDay(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(value => String(value).padStart(2, '0'))
    .join('-');
}

export function offsetDay(date: Date, days: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

export function shiftMonth(date: Date, months: number) {
  const last = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);
  last.setDate(Math.min(date.getDate(), last.getDate()));
  return last;
}

export function calendarDays(date: Date, expanded: boolean) {
  const first = expanded
    ? new Date(date.getFullYear(), date.getMonth(), 1)
    : date;
  const before = (first.getDay() + 6) % 7;
  const length = expanded
    ? Math.ceil(
        (before +
          new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()) /
          7,
      ) * 7
    : 7;
  return Array.from({length}, (_, index) => offsetDay(first, index - before));
}

export function countdown(time: number, now: number) {
  const minutes = Math.ceil((time - now) / 60000);
  if (minutes <= 0) return 'Aired';
  if (minutes < 60) return `In ${minutes}m`;
  if (minutes < 1440) return `In ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `In ${Math.floor(minutes / 1440)}d ${Math.floor(minutes / 60) % 24}h`;
}

export function titleKey(title: string) {
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s*\(\d{4}\)\s*$/, '')
    .replace(/[\s:.,!?'"’‘–—_()-]+/g, '');
}

export type FollowIdentity = {
  title: string;
  altTitle?: string;
  year?: number;
  imdbId?: string;
  tmdbId?: number;
  anilistId?: number;
  malId?: number;
};

export function matchesFollow(item: ExternalListItem, show: FollowIdentity) {
  if (item.kind !== 'series') return false;
  if (show.imdbId && item.imdbId) return show.imdbId === item.imdbId;
  if (show.tmdbId && item.tmdbId) return show.tmdbId === item.tmdbId;
  if (show.anilistId && item.service === 'anilist') {
    return String(show.anilistId) === item.remoteId;
  }
  if (show.malId && item.malId) return show.malId === item.malId;
  if (show.year && item.year && show.year !== item.year) return false;
  const names = [titleKey(show.title), titleKey(show.altTitle ?? '')];
  return [item.title, item.altTitle].some(title => {
    const key = titleKey(title ?? '');
    return key && names.includes(key);
  });
}

export function streamingOnDay(schedule: Release[], day: string) {
  const result: Release[] = [];
  const sorted = schedule
    .filter(
      entry => entry.airingAt && localDay(new Date(entry.airingAt)) === day,
    )
    .sort(
      (a, b) =>
        (b.popularity ?? 0) - (a.popularity ?? 0) ||
        a.item.title.localeCompare(b.item.title) ||
        (a.airingAt ?? 0) - (b.airingAt ?? 0) ||
        (a.episode ?? 0) - (b.episode ?? 0),
    );
  for (const entry of sorted) {
    const last = result[result.length - 1];
    if (last?.key === entry.key) continue;
    const previousNumber = last?.lastEpisode ?? last?.episode;
    if (
      last?.item.key === entry.item.key &&
      last.season === entry.season &&
      last.airingAt === entry.airingAt &&
      previousNumber != null &&
      entry.episode === previousNumber + 1
    ) {
      last.lastEpisode = entry.episode;
    } else {
      result.push({...entry});
    }
  }
  return result;
}

export function releaseSubtitle(entry: Release) {
  if (!entry.airingAt)
    return entry.item.kind === 'movie' ? 'Movie release' : 'TV · Airing';
  const time = new Date(entry.airingAt).toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  if (entry.item.service === 'anilist')
    return `Anime · Ep ${entry.episode} · ${time}`;
  const number =
    entry.episode == null
      ? 'Special'
      : `S${entry.season}E${entry.episode}${entry.lastEpisode ? '–' + entry.lastEpisode : ''}`;
  return `TV · ${number} · ${time}`;
}

function followKeys(show: FollowIdentity) {
  const keys = [titleKey(show.title)];
  if (show.altTitle) keys.push(titleKey(show.altTitle));
  if (show.imdbId) keys.push('imdb:' + show.imdbId);
  if (show.tmdbId) keys.push('tmdb:' + show.tmdbId);
  if (show.anilistId) keys.push('anilist:' + show.anilistId);
  if (show.malId) keys.push('mal:' + show.malId);
  return keys;
}

// Narrow the candidates first. matchesFollow still decides ID priority and year conflicts.
function indexFollows(following: FollowIdentity[]) {
  const index = new Map<string, FollowIdentity[]>();
  for (const show of following) {
    for (const key of followKeys(show)) {
      if (!key) continue;
      const group = index.get(key);
      if (group) group.push(show);
      else index.set(key, [show]);
    }
  }
  return (item: ExternalListItem) => {
    if (!index.size || item.kind !== 'series') return false;
    const keys = followKeys(item);
    if (item.service === 'anilist') keys.push('anilist:' + item.remoteId);
    return keys.some(key => index.get(key)?.some(show => matchesFollow(item, show)));
  };
}

// Present followed releases first, then alternate scheduled premieres and catalog picks.
export function calendarReleases(
  timed: Release[],
  listings: Release[],
  following: FollowIdentity[],
  followingOnly: boolean,
) {
  const covered = new Set<string>();
  const catalogTV = new Map<string, Release[]>();
  for (const entry of listings) {
    if (entry.item.service !== 'tmdb' || entry.item.kind !== 'series') continue;
    const title = titleKey(entry.item.title);
    const group = catalogTV.get(title) ?? [];
    group.push(entry);
    catalogTV.set(title, group);
  }
  const episodes = timed.map(entry => {
    const candidates = catalogTV.get(titleKey(entry.item.title));
    const series = candidates?.find(other =>
      matchesFollow(other.item, entry.item),
    );
    if (!series) return entry;
    covered.add(series.key);
    return {
      ...entry,
      popularity: series.popularity ?? entry.popularity,
      popularitySource: series.popularity == null ? entry.item.service : undefined,
      item: {
        ...series.item,
        imdbId: entry.item.imdbId,
        poster: series.item.poster ?? entry.item.poster,
      },
    };
  });
  const remaining = listings.filter(entry => !covered.has(entry.key));
  const followed: Release[] = [];
  const isFollowed = indexFollows(following);
  const other: Release[] = [];
  const seen = new Set<string>();
  for (
    let index = 0;
    index < Math.max(episodes.length, remaining.length);
    index++
  ) {
    for (const entry of [episodes[index], remaining[index]]) {
      if (!entry || seen.has(entry.key)) continue;
      seen.add(entry.key);
      if (isFollowed(entry.item))
        followed.push(entry);
      else if (!followingOnly) other.push(entry);
    }
  }
  return followed.concat(other);
}
