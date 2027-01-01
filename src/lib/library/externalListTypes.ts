export type ExternalListService = 'trakt' | 'myanimelist' | 'anilist';
export type ExternalItemSource = ExternalListService | 'tmdb' | 'tvmaze' | 'provider';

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
  anilistId?: number;
  malId?: number;
  background?: string;
  logo?: string;
  description?: string;
  genres?: string[];
  providerValue?: string;
  catalogProviderValue?: string;
  providerName?: string;
  directProvider?: boolean;
  providerLink?: string;
  providerItemId?: string;
  updatedAt?: number;
}

export type ExternalListLazyLoader = {
  kind: 'trakt-my-list' | 'trakt-user-list' | 'trakt-public-list';
  username?: string;
  listId: string;
  authenticated?: boolean;
};

export type ExternalListPrivacy = 'private' | 'friends' | 'link' | 'public';

export interface ExternalListTab {
  id: string;
  name: string;
  icon?: string;
  count?: number;
  items?: ExternalListItem[];
  lazyLoader?: ExternalListLazyLoader;
  shareUrl?: string;
  privacy?: ExternalListPrivacy;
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
  imported?: ExternalListRouteContext;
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
  background?: string;
  logo?: string;
  description?: string;
  genres?: string[];
  year?: number;
  rating?: number;
  status?: string;
  progress?: number;
  totalEpisodes?: number;
  url?: string;
  imdbId?: string;
  tmdbId?: number;
  anilistId?: number;
  malId?: number;
  providerName?: string;
}

export function externalServiceLabel(service: ExternalItemSource): string {
  switch (service) {
    case 'tmdb':
      return 'TMDB';
    case 'tvmaze':
      return 'TVmaze';
    case 'trakt':
      return 'Trakt';
    case 'myanimelist':
      return 'MyAnimeList';
    case 'anilist':
      return 'AniList';
    case 'provider':
      return 'Catalog';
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

export function importedForProvider(
  attachments: Record<string, ExternalItemAttachment>,
  provider: string,
  link: string,
): ExternalListRouteContext | undefined {
  if (provider === 'local') return;
  const matches = Object.entries(attachments).filter(([, record]) =>
    record?.provider === provider && record.link === link);
  return resolveProviderImport(matches);
}

// Build once when resolving a whole library of followed shows.
export function indexProviderImports(
  attachments: Record<string, ExternalItemAttachment>,
) {
  const groups = new Map<string, [string, ExternalItemAttachment][]>();
  const keyFor = (provider: string, link: string) => JSON.stringify([provider, link]);
  for (const pair of Object.entries(attachments)) {
    const record = pair[1];
    if (!record || record.provider === 'local') continue;
    const key = keyFor(record.provider, record.link);
    const group = groups.get(key);
    if (group) group.push(pair);
    else groups.set(key, [pair]);
  }
  return (provider: string, link: string) =>
    resolveProviderImport(groups.get(keyFor(provider, link)) ?? []);
}

// Older attachments only stored the IDs in their canonical alias keys.
function resolveProviderImport(
  matches: [string, ExternalItemAttachment][],
): ExternalListRouteContext | undefined {
  if (!matches.length) return;
  const latest = matches.reduce((a, b) => a[1].attachedAt >= b[1].attachedAt ? a : b)[1];
  if (latest.imported) return latest.imported;
  const keys = matches.filter(([, value]) => value.attachedAt === latest.attachedAt)
    .map(([key]) => key);
  const key = keys.find(value => /^(trakt|anilist|myanimelist):(series|movie):(tt)?\d+$/.test(value))
    ?? keys.find(value => /^tmdb:(series|movie):\d+$/.test(value));
  if (!key) return;
  const [service, kind, remoteId] = key.split(':');
  const id = (db: string) => keys.find(value => value.startsWith(db + ':' + kind + ':'))?.split(':')[2];
  return {
    key, service: service as ExternalItemSource, kind: kind as 'movie' | 'series',
    remoteId, title: latest.title, poster: latest.poster,
    tmdbId: Number(id('tmdb')) || undefined, imdbId: id('imdb'),
  };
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
    background: item.background,
    logo: item.logo,
    description: item.description,
    genres: item.genres,
    year: item.year,
    rating: item.rating,
    status: item.status,
    progress: item.progress,
    totalEpisodes: item.totalEpisodes,
    url: item.url,
    imdbId: item.imdbId,
    tmdbId: item.tmdbId,
    anilistId: item.anilistId,
    malId: item.malId,
    providerName: item.providerName,
  };
}
