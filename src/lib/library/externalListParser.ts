import type {ExternalListService, ImportedListTarget} from './externalListTypes';

export interface ParsedExternalListInput {
  service: ExternalListService;
  target: ImportedListTarget;
  defaultName: string;
  subtitle: string;
}

const KNOWN_HOSTS: Record<string, ExternalListService> = {
  'trakt.tv': 'trakt',
  'app.trakt.tv': 'trakt',
  'myanimelist.net': 'myanimelist',
  'anilist.co': 'anilist',
};

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, '');
}

function looksLikeUrl(input: string): boolean {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input)) return true;
  if (input.includes('/')) return true;
  if (/^www\./i.test(input)) return true;
  return /^(?:trakt\.tv|app\.trakt\.tv|myanimelist\.net|anilist\.co)(?:[/?#]|$)/i.test(input);
}

function parseUrlInput(input: string): URL {
  const withScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input)
    ? input
    : 'https://' + input;
  return new URL(withScheme);
}

function formatSlugTitle(slug: string): string {
  const cleaned = safeDecode(slug).replace(/[-_]+/g, ' ').trim();
  if (!cleaned) return 'Trakt List';
  return cleaned.replace(/\b\w/g, ch => ch.toUpperCase());
}

/** Detect which supported external list service a pasted URL belongs to. */
export function detectServiceFromInput(raw: string): ExternalListService | undefined {
  const trimmed = raw.trim();
  if (!trimmed || !looksLikeUrl(trimmed)) return undefined;
  try {
    const parsed = parseUrlInput(trimmed);
    return KNOWN_HOSTS[normalizeHost(parsed.hostname)];
  } catch {
    return undefined;
  }
}

/** Parse a Trakt, MyAnimeList, or AniList profile/list URL or username into a target. */
export function parseExternalListInput(
  service: ExternalListService,
  raw: string,
): ParsedExternalListInput {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Enter a profile URL, list URL, or username.');
  }

  if (looksLikeUrl(trimmed)) {
    let parsed: URL;
    try {
      parsed = parseUrlInput(trimmed);
    } catch {
      throw new Error('Enter a valid Trakt, MyAnimeList, or AniList URL.');
    }
    const detected = KNOWN_HOSTS[normalizeHost(parsed.hostname)];
    if (!detected) {
      throw new Error('Unsupported URL. Use a Trakt, MyAnimeList, or AniList link.');
    }

    const segments = parsed.pathname.split('/').filter(Boolean);

    if (detected === 'trakt') {
      if (segments[0] === 'users' && segments[1] && segments[2] === 'lists' && segments[3]) {
        const username = safeDecode(segments[1]);
        const listSlug = safeDecode(segments[3]);
        return {
          service: 'trakt',
          target: {type: 'trakt-user-list', username, listSlug},
          defaultName: formatSlugTitle(listSlug),
          subtitle: `Trakt · @${username}`,
        };
      }
      if (segments[0] === 'lists' && segments[1]) {
        const listId = safeDecode(segments[1]);
        return {
          service: 'trakt',
          target: {type: 'trakt-list-id', listId},
          defaultName: `Trakt List #${listId}`,
          subtitle: 'Trakt list',
        };
      }
      if (
        segments[0] === 'users' &&
        segments[1] &&
        (segments.length === 2 || segments[2] === 'watchlist' || segments[2] === 'lists')
      ) {
        const username = safeDecode(segments[1]);
        return {
          service: 'trakt',
          target: {type: 'trakt-user', username},
          defaultName: `${username} (Trakt)`,
          subtitle: `Trakt · @${username}`,
        };
      }
      throw new Error('Use a Trakt user, watchlist, or list URL.');
    }

    if (detected === 'myanimelist') {
      if (segments[0] === 'mangalist') {
        throw new Error('Manga lists are not supported. Use a MyAnimeList anime list or profile URL.');
      }
      if ((segments[0] === 'animelist' || segments[0] === 'profile') && segments[1]) {
        const username = safeDecode(segments[1]);
        return {
          service: 'myanimelist',
          target: {type: 'mal-user', username},
          defaultName: `${username} (MAL)`,
          subtitle: `MyAnimeList · @${username}`,
        };
      }
      throw new Error('Use a MyAnimeList profile or animelist URL.');
    }

    if (segments[0] === 'user' && segments[1]) {
      if (segments[2] === 'mangalist') {
        throw new Error('Manga lists are not supported. Use an AniList anime list or user URL.');
      }
      const username = safeDecode(segments[1]);
      if (segments[2] === 'animelist' && segments[3]) {
        const listFilter = safeDecode(segments[3]);
        return {
          service: 'anilist',
          target: {type: 'anilist-user', username, listFilter},
          defaultName: `${username} · ${listFilter}`,
          subtitle: `AniList · @${username}`,
        };
      }
      if (segments.length === 2 || segments[2] === 'animelist') {
        return {
          service: 'anilist',
          target: {type: 'anilist-user', username},
          defaultName: `${username} (AniList)`,
          subtitle: `AniList · @${username}`,
        };
      }
    }
    throw new Error('Use an AniList user or animelist URL.');
  }

  const username = trimmed.replace(/^@+/, '');
  if (service === 'trakt') {
    if (!/^[a-zA-Z0-9._-]{1,64}$/.test(username)) {
      throw new Error('Enter a valid Trakt username or list URL.');
    }
    return {
      service: 'trakt',
      target: {type: 'trakt-user', username},
      defaultName: `${username} (Trakt)`,
      subtitle: `Trakt · @${username}`,
    };
  }

  if (!/^[a-zA-Z0-9_-]{2,32}$/.test(username)) {
    throw new Error(
      `Enter a valid ${service === 'anilist' ? 'AniList' : 'MyAnimeList'} username or list URL.`,
    );
  }
  if (service === 'myanimelist') {
    return {
      service: 'myanimelist',
      target: {type: 'mal-user', username},
      defaultName: `${username} (MAL)`,
      subtitle: `MyAnimeList · @${username}`,
    };
  }
  return {
    service: 'anilist',
    target: {type: 'anilist-user', username},
    defaultName: `${username} (AniList)`,
    subtitle: `AniList · @${username}`,
  };
}
