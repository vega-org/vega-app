import type {Content} from '../tracking/types';
import type {ExternalListItem} from './externalListTypes';

export function externalContent(item: ExternalListItem): Content {
  const ids = {
    trakt: item.service === 'trakt' ? item.remoteId : undefined,
    anilist: item.service === 'anilist' ? item.remoteId : item.anilistId?.toString(),
    myanimelist: item.service === 'myanimelist' ? item.remoteId : item.malId?.toString(),
  };
  return {
    link: 'external:' + item.key,
    provider: 'external',
    title: item.title,
    kind: item.kind,
    isAnime: !!(ids.anilist || ids.myanimelist) || undefined,
    imdbId: item.imdbId,
    tmdbId: item.tmdbId,
    poster: item.poster,
    background: item.background,
    mappedMatches: Object.fromEntries(Object.entries(ids).flatMap(([service, id]) =>
      id ? [[service, {id, title: item.title, year: item.year, poster: item.poster}]] : [],
    )),
  };
}
