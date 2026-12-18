import type MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type React from 'react';

type TabIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export const DEFAULT_NAVIGATION_TAB_ORDER = [
  'HomeStack',
  'FeedStack',
  'SearchStack',
  'WatchListStack',
  'DownloadsStack',
  'SettingsStack',
] as const;

export type NavigationTabId = (typeof DEFAULT_NAVIGATION_TAB_ORDER)[number];
export type HideableNavigationTabId = Exclude<NavigationTabId, 'SettingsStack'>;

export interface NavigationTabMeta {
  label: string;
  icon: TabIconName;
  settingsDescription: string;
  canHide: boolean;
}

export const NAVIGATION_TAB_META: Record<NavigationTabId, NavigationTabMeta> = {
  HomeStack: {
    label: 'Home',
    icon: 'home-variant-outline',
    settingsDescription: 'Browse your providers and continue watching',
    canHide: true,
  },
  FeedStack: {
    label: 'Feed',
    icon: 'compass-outline',
    settingsDescription: 'Browse custom catalogs and discovery lists',
    canHide: true,
  },
  SearchStack: {
    label: 'Search',
    icon: 'magnify',
    settingsDescription: 'Search across installed providers',
    canHide: true,
  },
  WatchListStack: {
    label: 'Library',
    icon: 'bookmark-outline',
    settingsDescription: 'Saved titles, collections, and external lists',
    canHide: true,
  },
  DownloadsStack: {
    label: 'Downloads',
    icon: 'download-circle-outline',
    settingsDescription: 'Manage saved videos and active downloads',
    canHide: true,
  },
  SettingsStack: {
    label: 'Settings',
    icon: 'cog-outline',
    settingsDescription: 'App preferences and account controls',
    canHide: false,
  },
};

const VALID_TAB_IDS = new Set<string>(DEFAULT_NAVIGATION_TAB_ORDER);
const HIDEABLE_TAB_IDS = new Set<string>(
  DEFAULT_NAVIGATION_TAB_ORDER.filter(id => NAVIGATION_TAB_META[id].canHide),
);

export function isNavigationTabId(value: string): value is NavigationTabId {
  return VALID_TAB_IDS.has(value);
}

export function isHideableNavigationTabId(
  value: string,
): value is HideableNavigationTabId {
  return HIDEABLE_TAB_IDS.has(value);
}

export function normalizeNavigationTabOrder(
  order?: readonly string[],
): NavigationTabId[] {
  const result: NavigationTabId[] = [];
  const seen = new Set<NavigationTabId>();
  if (Array.isArray(order)) {
    for (const item of order) {
      if (typeof item === 'string' && isNavigationTabId(item) && !seen.has(item)) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  for (const fallback of DEFAULT_NAVIGATION_TAB_ORDER) {
    if (!seen.has(fallback)) {
      seen.add(fallback);
      result.push(fallback);
    }
  }
  return result;
}

export function normalizeHiddenNavigationTabs(
  hidden?: readonly string[],
): HideableNavigationTabId[] {
  const result: HideableNavigationTabId[] = [];
  const seen = new Set<HideableNavigationTabId>();
  if (Array.isArray(hidden)) {
    for (const item of hidden) {
      if (
        typeof item === 'string' &&
        isHideableNavigationTabId(item) &&
        !seen.has(item)
      ) {
        seen.add(item);
        result.push(item);
      }
    }
  }
  return result;
}

export function isNavigationTabHidden(
  tab: NavigationTabId,
  hidden: readonly HideableNavigationTabId[] = [],
): boolean {
  if (tab === 'SettingsStack') {
    return false;
  }
  return hidden.includes(tab);
}

export function getVisibleNavigationTabs(
  order: readonly NavigationTabId[],
  hidden: readonly HideableNavigationTabId[],
): NavigationTabId[] {
  const normalizedOrder = normalizeNavigationTabOrder(order);
  const normalizedHidden = normalizeHiddenNavigationTabs(hidden);
  return normalizedOrder.filter(
    tab => !isNavigationTabHidden(tab, normalizedHidden),
  );
}

export function getHiddenNavigationTabsInOrder(
  order: readonly NavigationTabId[],
  hidden: readonly HideableNavigationTabId[],
): HideableNavigationTabId[] {
  const normalizedOrder = normalizeNavigationTabOrder(order);
  const normalizedHidden = normalizeHiddenNavigationTabs(hidden);
  return normalizedOrder.filter((tab): tab is HideableNavigationTabId =>
    isNavigationTabHidden(tab, normalizedHidden),
  );
}

export function isDefaultNavigationTabsConfig(
  order: readonly NavigationTabId[],
  hidden: readonly HideableNavigationTabId[],
): boolean {
  if (normalizeHiddenNavigationTabs(hidden).length > 0) {
    return false;
  }
  const normalizedOrder = normalizeNavigationTabOrder(order);
  return normalizedOrder.every(
    (tab, index) => tab === DEFAULT_NAVIGATION_TAB_ORDER[index],
  );
}

export function formatNavigationTabsSummary(
  order: readonly NavigationTabId[],
  hidden: readonly HideableNavigationTabId[],
): string {
  const normalizedOrder = normalizeNavigationTabOrder(order);
  const hiddenOrdered = getHiddenNavigationTabsInOrder(normalizedOrder, hidden);
  if (hiddenOrdered.length > 0) {
    return (
      'Hidden: ' +
      hiddenOrdered.map(id => NAVIGATION_TAB_META[id].label).join(', ')
    );
  }
  if (!isDefaultNavigationTabsConfig(normalizedOrder, hiddenOrdered)) {
    return 'Custom order';
  }
  return 'Reorder or hide navigation tabs';
}

type NavigatorLike = {
  navigate?: (screen: string, params?: unknown) => void;
  getParent?: () => NavigatorLike | undefined;
  getState?: () => {type?: string; routeNames?: readonly string[]} | undefined;
};

function getNavigatorChain(navigation: NavigatorLike | undefined): NavigatorLike[] {
  const chain: NavigatorLike[] = [];
  const seen = new Set<NavigatorLike>();
  let current = navigation;
  for (let i = 0; i < 10 && current && !seen.has(current); i++) {
    seen.add(current);
    chain.push(current);
    current = current.getParent?.();
  }
  return chain;
}

export function navigateToSettingsScreen(
  navigation: NavigatorLike | undefined,
  screen: string,
  params?: Record<string, unknown>,
): void {
  if (!navigation) {
    return;
  }
  const chain = getNavigatorChain(navigation);
  const directTarget = chain.find(nav =>
    nav.getState?.()?.routeNames?.includes(screen),
  );
  if (directTarget?.navigate) {
    directTarget.navigate(screen, params);
    return;
  }

  const settingsHost = chain.find(nav =>
    nav.getState?.()?.routeNames?.includes('SettingsStack'),
  );
  if (settingsHost?.navigate) {
    settingsHost.navigate('SettingsStack', {
      screen,
      ...(params !== undefined ? {params} : {}),
      initial: false,
    });
    return;
  }

  const fallback = navigation.getParent?.() ?? navigation;
  fallback.navigate?.('SettingsStack', {
    screen,
    ...(params !== undefined ? {params} : {}),
    initial: false,
  });
}

export function navigateToTabDestination(
  navigation: NavigatorLike | undefined,
  tab: NavigationTabId,
  params?: Record<string, unknown>,
  hiddenTabs?: readonly HideableNavigationTabId[],
): void {
  if (!navigation) {
    return;
  }
  const chain = getNavigatorChain(navigation);
  const tabHost = chain.find(nav => {
    const state = nav.getState?.();
    return (
      state?.type === 'tab' ||
      Boolean(state?.routeNames?.includes('SettingsStack'))
    );
  });

  if (tab === 'SettingsStack') {
    if (tabHost?.navigate) {
      tabHost.navigate('SettingsStack', params);
      return;
    }
    const settingsStack = chain.find(nav =>
      nav.getState?.()?.routeNames?.includes('Settings'),
    );
    if (settingsStack?.navigate) {
      settingsStack.navigate('Settings');
      return;
    }
    const fallback = navigation.getParent?.() ?? navigation;
    fallback.navigate?.('SettingsStack', params);
    return;
  }

  if (tabHost) {
    const tabRoutes = tabHost.getState?.()?.routeNames;
    if (Array.isArray(tabRoutes) && tabRoutes.includes(tab)) {
      tabHost.navigate?.(tab, params);
      return;
    }
    const hostIndex = chain.indexOf(tabHost);
    const localStack = chain
      .slice(0, hostIndex)
      .find(nav => nav.getState?.()?.routeNames?.includes(tab));
    if (localStack?.navigate) {
      localStack.navigate(tab, params);
      return;
    }
    tabHost.navigate?.('SettingsStack', {
      screen: tab,
      ...(params !== undefined ? {params} : {}),
      initial: false,
    });
    return;
  }

  const fallback = navigation.getParent?.() ?? navigation;
  if (hiddenTabs && isNavigationTabHidden(tab, hiddenTabs)) {
    fallback.navigate?.('SettingsStack', {
      screen: tab,
      ...(params !== undefined ? {params} : {}),
      initial: false,
    });
    return;
  }
  fallback.navigate?.(tab, params);
}
