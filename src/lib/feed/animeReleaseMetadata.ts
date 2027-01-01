import {getAnimeClientId} from '../tracking/animeAuth';

export async function fetchAnimeReleaseMetadata(
  service: 'anilist' | 'myanimelist',
  id: number,
  signal?: AbortSignal,
): Promise<{description?: string; genres?: string[]} | null> {
  if (service === 'myanimelist') {
    const clientId = getAnimeClientId('myanimelist');
    if (clientId) {
      try {
        const response = await fetch(
          `https://api.myanimelist.net/v2/anime/${id}?fields=synopsis,genres`,
          {headers: {'X-MAL-CLIENT-ID': clientId}, signal},
        );
        if (response.ok) {
          const data = await response.json() as {
            id: number;
            synopsis?: string;
            genres?: {name: string}[];
          };
          if (data.id === id) {
            return {description: data.synopsis?.trim(), genres: data.genres?.map(genre => genre.name)};
          }
        }
      } catch (error) {
        if (signal?.aborted) throw error;
      }
    }
  }

  const idField = service === 'myanimelist' ? 'idMal' : 'id';
  const response = await fetch('https://graphql.anilist.co', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({
      query: `query ($id: Int!) { Media(${idField}: $id, type: ANIME) {
        id idMal description(asHtml: false) genres
      } }`,
      variables: {id},
    }),
    signal,
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`AniList metadata request failed (${response.status}).`);
  const data = await response.json() as {
    data?: {Media?: {id: number; idMal?: number; description?: string; genres?: string[]}};
  };
  const media = data.data?.Media;
  if (media?.[idField] !== id) return null;
  return {
    description: media.description?.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]*>/g, '').trim(),
    genres: media.genres,
  };
}
