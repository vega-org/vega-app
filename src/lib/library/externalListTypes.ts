export type ExternalListService = 'trakt' | 'myanimelist' | 'anilist';
export type ExternalItemSource = ExternalListService | 'tmdb';

export interface ExternalListItem {
  key: string;
  service: ExternalItemSource;
  remoteId: string;
  kind: 'movie' | 'series';
  title: string;
  altTitle?: string;
  poster?: string;
  year?: number;
  rating?: number;
  userScore?: number;
  status?: string;
  progress?: number;
  totalEpisodes?: number;
  url?: string;
  imdbId?: string;
  tmdbId?: number;
  updatedAt?: number;
}

export type ExternalListLazyLoader = {
  kind: 'trakt-my-list' | 'trakt-user-list' | 'trakt-public-list';
  username?: string;
  listId: string;
  authenticated?: boolean;
};

export interface ExternalListTab {
  id: string;
  name: string;
  icon?: string;
  count?: number;
  items?: ExternalListItem[];
  lazyLoader?: ExternalListLazyLoader;
}

export interface ExternalListData {
  tabs: ExternalListTab[];
  defaultTabId: string;
}

export type ImportedListTarget =
  | {type: 'anilist-user'; username: string; listFilter?: string}
  | {type: 'mal-user'; username: string}
  | {type: 'trakt-user'; username: string}
  | {type: 'trakt-user-list'; username: string; listSlug: string}
  | {type: 'trakt-list-id'; listId: string};

export interface ImportedListConfig {
  id: string;
  service: ExternalListService;
  name: string;
  subtitle?: string;
  target: ImportedListTarget;
  createdAt: number;
}

export type LibrarySourceSelection =
  | {type: 'local'}
  | {type: 'connected'; service: ExternalListService}
  | {type: 'imported'; id: string};

export interface ExternalItemAttachment {
  provider: string;
  link: string;
  title: string;
  poster?: string;
  attachedAt: number;
}

export interface ExternalListRouteContext {
  key: string;
  service: ExternalItemSource;
  remoteId: string;
  kind: 'movie' | 'series';
  title: string;
  altTitle?: string;
  poster?: string;
  year?: number;
  rating?: number;
  status?: string;
  progress?: number;
  totalEpisodes?: number;
  url?: string;
  imdbId?: string;
  tmdbId?: number;
}

export function externalServiceLabel(service: ExternalItemSource): string {
  switch (service) {
    case 'tmdb':
      return 'TMDB';
    case 'trakt':
      return 'Trakt';
    case 'myanimelist':
      return 'MyAnimeList';
    case 'anilist':
      return 'AniList';
  }
}

export function externalItemKey(
  service: ExternalItemSource,
  kind: 'movie' | 'series',
  remoteId: string,
): string {
  return `${service}:${kind}:${remoteId}`;
}

export function canonicalAttachmentKeys(
  item: Pick<
    ExternalListRouteContext,
    'key' | 'service' | 'kind' | 'remoteId' | 'tmdbId' | 'imdbId'
  >,
): string[] {
  const keys = new Set<string>();
  if (item.key) keys.add(item.key);
  const tmdbId =
    typeof item.tmdbId === 'number' && Number.isFinite(item.tmdbId) && item.tmdbId > 0
      ? item.tmdbId
      : item.service === 'tmdb' && /^\d+$/.test(item.remoteId)
        ? Number(item.remoteId)
        : undefined;
  if (tmdbId) {
    keys.add(`tmdb:${item.kind}:${tmdbId}`);
  }
  const imdb = item.imdbId?.trim().toLowerCase();
  if (imdb) {
    keys.add(`imdb:${item.kind}:${imdb}`);
  }
  return Array.from(keys);
}

export function resolveExternalAttachment(
  attachments: Record<string, ExternalItemAttachment>,
  item: Pick<
    ExternalListRouteContext,
    'key' | 'service' | 'kind' | 'remoteId' | 'tmdbId' | 'imdbId'
  >,
): ExternalItemAttachment | undefined {
  for (const key of canonicalAttachmentKeys(item)) {
    if (attachments[key]) return attachments[key];
  }
  return undefined;
}

export function librarySourceKey(source: LibrarySourceSelection): string {
  if (source.type === 'local') return 'local';
  if (source.type === 'connected') return `connected:${source.service}`;
  return `imported:${source.id}`;
}

export function importedTargetKey(
  service: ExternalListService,
  target: ImportedListTarget,
): string {
  switch (target.type) {
    case 'anilist-user':
      return `${service}:anilist-user:${target.username.toLowerCase()}:${(target.listFilter || '').toLowerCase()}`;
    case 'mal-user':
      return `${service}:mal-user:${target.username.toLowerCase()}`;
    case 'trakt-user':
      return `${service}:trakt-user:${target.username.toLowerCase()}`;
    case 'trakt-user-list':
      return `${service}:trakt-user-list:${target.username.toLowerCase()}:${target.listSlug.toLowerCase()}`;
    case 'trakt-list-id':
      return `${service}:trakt-list-id:${target.listId.toLowerCase()}`;
  }
}

export function toExternalRouteContext(item: ExternalListItem): ExternalListRouteContext {
  return {
    key: item.key,
    service: item.service,
    remoteId: item.remoteId,
    kind: item.kind,
    title: item.title,
    altTitle: item.altTitle,
    poster: item.poster,
    year: item.year,
    rating: item.rating,
    status: item.status,
    progress: item.progress,
    totalEpisodes: item.totalEpisodes,
    url: item.url,
    imdbId: item.imdbId,
    tmdbId: item.tmdbId,
  };
}
