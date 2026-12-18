import {parseEpisodeName} from '../localContent/model';
import type {EpisodeLink} from '../providers/types';
import type {Episode, Suggestion} from './types';

const valid = (value: unknown, minimum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;

export function suggestEpisode(item: EpisodeLink, group = ''): Suggestion {
  const season = valid(item.seasonNumber, 0) ? item.seasonNumber : undefined;
  const episode = valid(item.episodeNumber, 1) ? item.episodeNumber : undefined;
  if (season !== undefined && episode !== undefined) {
    return {season, episode, automatic: true};
  }
  const title = item.title.trim();
  const parsed = parseEpisodeName(title, group);
  const seasonMatch = title.match(/\bseason[ ._-]*(\d{1,3})\b/i) ||
    group.match(/^\s*(\d{1,3})\s*$/);
  const explicit = title.match(/(?:^|[^a-z0-9])(?:episode|ep|e)[ ._#-]*(\d{1,4})(?!\d)/i);
  const hasEpisodePattern = Boolean(explicit) ||
    /(?:^|[^a-z0-9])(?:s\d{1,3}[ ._-]*e\d{1,4}|\d{1,3}x\d{1,4})(?!\d)/i.test(title);
  const bare = title.match(/^(\d{1,4})(?:$|[ .:_-])/);
  const number = parsed.episode ?? Number(explicit?.[1] ?? bare?.[1]);
  const fractional =
    /(?:^|[^a-z0-9])(?:s\d{1,3}[ ._-]*e|episode[ ._#-]*|ep[ ._#-]*|e[ ._#-]*)\d{1,4}\.\d{1,2}(?!\d)/i.test(title) ||
    /^\s*\d{1,4}\.\d{1,2}(?:$|\s|[.:_-])/.test(title);
  const multiEpisode =
    /(?:^|[^a-z0-9])s\d{1,3}[ ._-]*e\d{1,4}[ ._-]*(?:[-&+][ ._-]*)?e\d{1,4}(?!\d)/i.test(title) ||
    /(?:^|[^a-z0-9])(?:episode|ep|e)[ ._#-]*\d{1,4}(?:\s*(?:[-&+]|to)\s*(?:episode|ep|e)[ ._#-]*\d{1,4}|\s*(?:[&+]|to)\s*\d{1,4}|-\d{1,4}|\s+-\s+\d{1,4}\s*$)(?!\d)/i.test(title) ||
    /^\s*\d{1,4}(?:[-&+]\d{1,4}|\s*[-&+]\s*\d{1,4}\s*$|\s*[&+]\s*\d{1,4}(?:$|\s|[.:_-]))/.test(title);
  const bareAmbiguous =
    !hasEpisodePattern &&
    valid(number, 1) &&
    ((number >= 1900 && number <= 2100) || /^(480|720|1080|2160)\b/.test(title));
  const ambiguous = fractional || multiEpisode || bareAmbiguous;
  return {
    automatic: false,
    season: season ?? parsed.season ?? (seasonMatch ? Number(seasonMatch[1]) : undefined),
    episode: episode ?? (!ambiguous && valid(number, 1) ? number : undefined),
  };
}

export function completeEpisode(value: Partial<Episode>): Episode | undefined {
  if (valid(value.season, 0) && valid(value.episode, 1)) {
    return {season: value.season, episode: value.episode};
  }
}
