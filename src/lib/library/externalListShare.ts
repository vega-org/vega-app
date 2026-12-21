import {
  externalServiceLabel,
  type ExternalListPrivacy,
  type ExternalListTab,
  type ImportedListConfig,
  type LibrarySourceSelection,
} from './externalListTypes';

const ALL_TAB_ID = '__all__';

const MAL_STATUS_QUERY: Record<string, number> = {
  Watching: 1,
  Completed: 2,
  'On hold': 3,
  Dropped: 4,
  'Plan to watch': 6,
};

export interface ExternalListShareTarget {
  title: string;
  url: string;
  privacy?: ExternalListPrivacy;
}

export function buildAniListUrl(username: string, listName?: string): string {
  const base = `https://anilist.co/user/${encodeURIComponent(username)}/animelist`;
  if (!listName || listName === ALL_TAB_ID || listName === 'All') {
    return base;
  }
  return `${base}/${encodeURIComponent(listName)}`;
}

export function buildMalListUrl(username: string, tabId?: string): string {
  const base = `https://myanimelist.net/animelist/${encodeURIComponent(username)}`;
  const status = tabId ? MAL_STATUS_QUERY[tabId] : undefined;
  return status ? `${base}?status=${status}` : base;
}

export function buildTraktUserUrl(
  username: string,
  section: 'watchlist' | 'favorites' | 'history' = 'watchlist',
): string {
  return `https://trakt.tv/users/${encodeURIComponent(username)}/${section}`;
}

export function buildTraktListUrl(listId: string, username?: string): string {
  if (username) {
    return `https://trakt.tv/users/${encodeURIComponent(username)}/lists/${encodeURIComponent(listId)}`;
  }
  return `https://trakt.tv/lists/${encodeURIComponent(listId)}`;
}

function resolveConnectedShareUrl(
  service: Extract<LibrarySourceSelection, {type: 'connected'}>['service'],
  activeTab: ExternalListTab | undefined,
  connectedAccount: string | undefined,
): string | undefined {
  if (service === 'trakt') {
    const loader = activeTab?.lazyLoader;
    if (loader?.kind === 'trakt-my-list') {
      return connectedAccount ? buildTraktListUrl(loader.listId, connectedAccount) : undefined;
    }
    if (loader?.kind === 'trakt-user-list') {
      return buildTraktListUrl(loader.listId, loader.username);
    }
    if (loader?.kind === 'trakt-public-list') {
      return buildTraktListUrl(loader.listId);
    }
    if (!connectedAccount) return undefined;
    if (activeTab?.id === 'favorites') return buildTraktUserUrl(connectedAccount, 'favorites');
    if (activeTab?.id === 'watched') return buildTraktUserUrl(connectedAccount, 'history');
    return buildTraktUserUrl(connectedAccount, 'watchlist');
  }
  if (!connectedAccount) return undefined;
  if (service === 'anilist') {
    return buildAniListUrl(connectedAccount, activeTab?.id === ALL_TAB_ID ? undefined : activeTab?.name);
  }
  return buildMalListUrl(connectedAccount, activeTab?.id);
}

function resolveImportedShareUrl(
  importedConfig: ImportedListConfig | undefined,
  activeTab: ExternalListTab | undefined,
): string | undefined {
  if (!importedConfig) return undefined;
  const {target} = importedConfig;
  if (target.type === 'anilist-user') {
    return buildAniListUrl(
      target.username,
      target.listFilter || (activeTab?.id === ALL_TAB_ID ? undefined : activeTab?.name),
    );
  }
  if (target.type === 'mal-user') {
    return buildMalListUrl(target.username, activeTab?.id);
  }
  if (target.type === 'trakt-user') {
    if (activeTab?.lazyLoader?.kind === 'trakt-user-list') {
      return buildTraktListUrl(
        activeTab.lazyLoader.listId,
        activeTab.lazyLoader.username || target.username,
      );
    }
    return buildTraktUserUrl(target.username, 'watchlist');
  }
  if (target.type === 'trakt-user-list') {
    return buildTraktListUrl(target.listSlug, target.username);
  }
  return buildTraktListUrl(target.listId);
}

function resolveShareTitle(
  activeSource: Exclude<LibrarySourceSelection, {type: 'local'}>,
  activeTab: ExternalListTab | undefined,
  importedConfig: ImportedListConfig | undefined,
): string {
  const hasSpecificTab = Boolean(activeTab && activeTab.id !== ALL_TAB_ID && activeTab.name !== 'All');
  if (activeSource.type === 'connected') {
    const base = externalServiceLabel(activeSource.service);
    return hasSpecificTab ? `${base} · ${activeTab!.name}` : base;
  }
  const base = importedConfig?.name || externalServiceLabel(importedConfig?.service ?? 'trakt');
  const targetType = importedConfig?.target.type;
  if (targetType === 'trakt-user-list' || targetType === 'trakt-list-id') {
    return base;
  }
  if (hasSpecificTab && activeTab!.name !== base) {
    return `${base} · ${activeTab!.name}`;
  }
  return base;
}

export function resolveExternalListShareTarget({
  activeSource,
  activeTab,
  connectedAccount,
  importedConfig,
}: {
  activeSource: LibrarySourceSelection;
  activeTab?: ExternalListTab;
  connectedAccount?: string;
  importedConfig?: ImportedListConfig;
}): ExternalListShareTarget | undefined {
  if (activeSource.type === 'local') return undefined;

  const url =
    activeTab?.shareUrl ??
    (activeSource.type === 'connected'
      ? resolveConnectedShareUrl(activeSource.service, activeTab, connectedAccount)
      : resolveImportedShareUrl(importedConfig, activeTab));

  if (!url) return undefined;

  return {
    title: resolveShareTitle(activeSource, activeTab, importedConfig),
    url,
    privacy: activeTab?.privacy,
  };
}
