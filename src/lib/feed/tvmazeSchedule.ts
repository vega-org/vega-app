import {externalItemKey} from '../library/externalListTypes';
import type {Release} from './releaseCalendar';

type ScheduledEpisode = {
  id: number;
  season: number;
  number: number | null;
  airstamp: string;
  _embedded?: {
    show?: {
      id: number;
      name: string;
      url: string;
      weight?: number;
      premiered?: string;
      image?: {medium?: string};
      externals?: {imdb?: string};
    };
  };
};

// The web schedule includes streaming premieres that precede linear TV broadcasts.
export async function fetchStreamingReleases(
  day: string,
  signal?: AbortSignal,
) {
  const response = await fetch(
    `https://api.tvmaze.com/schedule/web?date=${day}`,
    {signal},
  );
  if (!response.ok)
    throw new Error(`TVmaze request failed (${response.status}).`);
  const episodes: ScheduledEpisode[] = await response.json();
  const releases: Release[] = [];
  for (const slot of episodes) {
    const show = slot._embedded?.show;
    const airingAt = Date.parse(slot.airstamp);
    if (!show?.id || !show.name || !Number.isFinite(airingAt)) continue;
    const remoteId = String(show.id);
    const key = externalItemKey('tvmaze', 'series', remoteId);
    releases.push({
      kind: 'external',
      key: `${key}:${slot.id}`,
      item: {
        key,
        service: 'tvmaze',
        remoteId,
        kind: 'series',
        title: show.name,
        year: Number(show.premiered?.slice(0, 4)) || undefined,
        imdbId: show.externals?.imdb || undefined,
        poster: show.image?.medium,
        url: show.url,
      },
      airingAt,
      season: slot.season,
      episode: slot.number ?? undefined,
      popularity: show.weight,
    });
  }
  return releases;
}
