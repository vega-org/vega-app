import type {ExternalListRouteContext} from './lib/library/externalListTypes';
import {getPlayerOrientation} from './lib/player/playerOrientation';
import type {SettingsSearchParams} from './components/ui/SettingsSearchTarget';
import {
  navigationWorkListeners,
  beginUIInteraction,
  endUIInteraction,
  flushInteractionCommits,
  scheduleWhenIdle,
  scheduleWhenIdleWithDeadline,
} from './lib/performance/idleWork';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import './global.css';
import Home from './screens/home/Home';
import {getInitialVideoIntent, subscribeVideoIntent, setVideoIntentsEnabled, supportsVideoIntents, videoIntentPlayerParams, type VideoIntentPayload} from './lib/services/videoIntent';
import {isTV} from './lib/tv';
import {TVFocusGuide} from './components/tv/TVFocusGuide';
import {
  NavigationContainer,
  type NavigatorScreenParams,
  createNavigationContainerRef,
} from '@react-navigation/native';
import {BlurTargetView} from 'expo-blur';
import {
  createBottomTabNavigator,
  type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import {createNativeStackNavigator} from '@react-navigation/native-stack';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import 'react-native-reanimated';
import {GestureHandlerRootView} from 'react-native-gesture-handler';
// import DisableProviders from './screens/settings/DisableProviders';
import About, {checkForUpdate, startMandatoryGithubUpdate} from './screens/settings/About';
import {hideBootSplash, SPLASH_FALLBACK_HIDE_MS} from './lib/utils/bootSplash';
import {SystemBars} from 'react-native-edge-to-edge';
import {StatusBar} from 'expo-status-bar';
import {enableFreeze, enableScreens} from 'react-native-screens';
import {Toast} from './platform/feedback';
import {combinedSetting} from './lib/tracking/combined';
import {onWatchedUpdateFailure} from './lib/tracking/queue';
import {retryTracking, trackers} from './lib/tracking/registry';
import {preloadCustomLists} from './lib/tracking/customLists';
import {M3ThemeProvider, useM3Colors, useM3HostTheme} from './theme/M3ThemeProvider';
import {AppState, Linking, LogBox, Platform, useWindowDimensions, View} from 'react-native';
import {vegaCastService} from './lib/remote/vegaCastService';
import {EpisodeLink, Stream} from './lib/providers/types';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  getAppConfigVersion,
  getEmbeddedAppExtra,
  getStartupNoticeBuild,
  isPlayStoreBuild,
} from './lib/appBuildConfig';
import {settingsStorage, migrateWatchProgressFromCacheStorage} from './lib/storage';
import {SettingsKeys} from './lib/storage/settingsKeys';
import {syncParallelStreaming} from './lib/parallelStreaming';
import {clearDiscordPresence, setExploringPresence} from './lib/discord/discordPresence';
import {updateProvidersService} from './lib/services/UpdateProviders';
import {checkStartupNotice} from './lib/services/startupNotice';
import {checkAndEnforceMandatoryUpdate} from './lib/services/mandatoryUpdate';
import {
  refreshRemoteDefaults,
  shouldRefreshRemoteDefaults,
} from './lib/services/remoteDefaults';
import {
  checkFollowedShowsIfDue,
  syncEpisodeCheckSchedule,
} from './lib/services/episodeCheckService';
import {
  cancelPendingMigrationRetry,
  cancelScheduledMigrationSnapshotSync,
  checkLegacyPackageMigration,
  scheduleMigrationSnapshotSync,
  syncMigrationSnapshot,
} from './lib/packageMigration';
import {QueryClientProvider} from '@tanstack/react-query';
import {queryClient} from './lib/client';
import GlobalErrorBoundary from './components/GlobalErrorBoundary';
import notifee, {EventType} from '@notifee/react-native';
import notificationService from './lib/services/Notification';
import WafWebViewDialog from './components/WafWebViewDialog';
import VerificationConsentDialog from './components/VerificationConsentDialog';
import TorrentConsentDialog from './components/TorrentConsentDialog';
import {torrentManager} from './lib/torrentManager';
import ProviderSandboxHost from './components/ProviderSandboxHost';
import {syncDohSettings} from './lib/services/dohService';
import {subscribeNetworkBlockHints} from './lib/services/networkBlockHint';
import {syncWarpSettings} from './lib/services/warpService';
import {syncByeDpiSettings} from './lib/services/byeDpiService';
import {checkForOtaUpdate} from './lib/services/otaUpdateService';
import {
  getInitialSourceIntent,
  setPendingSourceToken,
  subscribeSourceIntent,
  type SourceIntentPayload,
} from './lib/services/sourceIntent';
import {
  reconcileCompletedDownloadOutputs,
  reconcileDownloadState,
} from './lib/downloadReconciliation';
import useDownloadsStore from './lib/zustand/downloadsStore';
import useNavigationPreferencesStore from './lib/zustand/navigationPreferencesStore';
import useThemeStore from './lib/zustand/themeStore';
import {syncTabVisibility, useTabVisibilityStore} from './lib/zustand/tabVisibilityStore';
import {
  getVisibleNavigationTabs,
  isNavigationTabHidden,
  type NavigationTabId,
} from './lib/navigation/navigationTabs';
import {
  initializeSyncService,
  isLegacySharedFolderActive,
  publishSyncManifest,
  syncFromSharedFolder,
} from './lib/sync/syncService';
import StreamingTabBar from './components/navigation/StreamingTabBar';
import {
  createTabBarOverlayStore,
  TabBarOverlayOutlet,
  TabBarOverlayPublisher,
} from './components/navigation/TabBarOverlayHost';
import {
  FloatingTabBarInsetContext,
  getGlassTabBarClearance,
  isTabRouteOnSubpage,
} from './components/navigation/FloatingTabBarInsetContext';
import AppDialogHost from './components/AppDialogHost';
import TitlePreviewHost from './components/TitlePreviewHost';
import {RemoteVolumeToast} from './components/remote-player/RemoteVolumeToast';
import useTitlePreviewStore from './lib/zustand/titlePreviewStore';
import {
  getAnalytics,
  getCrashlytics,
  isFirebaseNativeReady,
} from './lib/utils/firebaseSafe';

enableScreens(true);
// Freezing blurred React trees races with rapid iOS tab switching and can leave
// nested stacks (such as Settings) blank until re-navigated.
enableFreeze(Platform.OS !== 'ios');

const NAVIGATION_PREF_KEYS = new Set<string>([
  SettingsKeys.GLASS_TAB_BAR,
  SettingsKeys.HIDE_GLASS_TAB_BAR_IN_SUBPAGES,
  SettingsKeys.SHOW_TAB_BAR_LABELS,
  SettingsKeys.HIDE_DOWNLOADS_TAB,
  SettingsKeys.NAVIGATION_TAB_ORDER,
  SettingsKeys.HIDDEN_NAVIGATION_TABS,
  SettingsKeys.SHOW_CONTINUE_WATCHING,
  SettingsKeys.SHOW_HERO_LIBRARY_BUTTON,
  SettingsKeys.HIDE_ADULT_PROVIDERS,
  SettingsKeys.HIDE_ADULT_FROM_CONTINUE_WATCHING,
  SettingsKeys.HOLD_PREVIEW_ENABLED,
  SettingsKeys.HOLD_PREVIEW_ONLY_WHILE_HOLDING,
  SettingsKeys.SHOW_HAMBURGER_MENU,
  'disableDrawer',
]);

const THEME_PREF_KEYS = new Set<string>([
  SettingsKeys.PRIMARY_COLOR,
  SettingsKeys.IS_CUSTOM_THEME,
  SettingsKeys.ACCENT_SOURCE,
  SettingsKeys.THEME_MODE,
  SettingsKeys.THEME_BACKGROUND,
  SettingsKeys.AMBIENT_FLUID_MODE,
  SettingsKeys.AMBIENT_FLUID_INFO_ONLY,
]);

const applyRemoteDefaultChanges = (changedKeys: string[]) => {
  if (changedKeys.length === 0) {
    return;
  }
  const changed = new Set(changedKeys);
  if (changedKeys.some(key => NAVIGATION_PREF_KEYS.has(key))) {
    useNavigationPreferencesStore.getState().syncFromStorage();
  }
  if (changedKeys.some(key => THEME_PREF_KEYS.has(key))) {
    useThemeStore.setState({
      primary: settingsStorage.getPrimaryColor(),
      isCustom: settingsStorage.isCustomTheme(),
      source: settingsStorage.getAccentSource(),
      mode: settingsStorage.getThemeMode(),
      backgroundStyle: settingsStorage.getBackgroundStyle(),
      ambientFluidMode: settingsStorage.getAmbientFluidMode(),
    });
  }
  if (
    changed.has(SettingsKeys.DOH_ENABLED) ||
    changed.has(SettingsKeys.DOH_PROVIDER)
  ) {
    syncDohSettings().catch(e =>
      console.warn('[DoH] Failed to sync settings:', e),
    );
  }
  if (changed.has(SettingsKeys.WARP_ENABLED)) {
    syncWarpSettings().catch(e =>
      console.warn('[WARP] Failed to sync settings:', e),
    );
  }
  if (changed.has(SettingsKeys.BYEDPI_ENABLED)) {
    syncByeDpiSettings().catch(e =>
      console.warn('[ByeDPI] Failed to sync settings:', e),
    );
  }
  if (changed.has(SettingsKeys.PARALLEL_STREAMING)) {
    syncParallelStreaming();
  }
  if (
    changed.has(SettingsKeys.OPEN_VIDEOS_FROM_OTHER_APPS) &&
    supportsVideoIntents
  ) {
    setVideoIntentsEnabled(settingsStorage.isOpenVideosFromOtherAppsEnabled())
      .catch(error =>
        console.warn('Failed to update video Open with support:', error),
      );
  }
};

export type HomeStackParamList = {
  Home: undefined;
  Info: {
    link: string;
    provider?: string;
    poster?: string;
    refreshToken?: number;
    externalItem?: ExternalListRouteContext;
  };
  ScrollList: {
    filters?: import('./lib/feed/feedTypes').FeedCatalogFilters;
    filter: string;
    title?: string;
    providerValue?: string;
    isSearch: boolean;
  };
  Webview: {link: string};
};

export type RootStackParamList = {
  TabStack:
    | {
        screen?: keyof TabStackParamList;
        params?: {
          screen?: string;
          // Nested screen params, or a leaf screen's own params.
          params?: Record<string, unknown>;
          initial?: boolean;
        };
      }
    | undefined;
  Player: {
    linkIndex: number;
    episodeList: EpisodeLink[];
    isAnime?: boolean;
    imdbId?: string;
    tmdbId?: number | string;
    directUrl?: string;
    localContent?: boolean;
    externalVideo?: {mimeType: string};
    type: string;
    primaryTitle?: string;
    secondaryTitle?: string;
    poster: {
      logo?: string;
      poster?: string;
      background?: string;
      metaPoster?: string;
    };
    file?: string;
    providerValue?: string;
    infoUrl?: string;
    alwaysCast?: boolean;
    // Plays first, before online servers load (an unfinished download).
    initialStream?: Stream;
  };
};

export type SearchStackParamList = {
  Search: undefined;
  ScrollList: {
    filters?: import('./lib/feed/feedTypes').FeedCatalogFilters;
    filter: string;
    title?: string;
    providerValue?: string;
    isSearch: boolean;
  };
  Info: {link: string; provider?: string; poster?: string; refreshToken?: number};
  SearchResults: {filter: string; availableProviders?: string[]};
};

export type WatchListStackParamList = {
  LocalContent: {
    editId?: string;
    collectionId?: string;
    attachExternalItem?: ExternalListRouteContext;
  } | undefined;
  WatchList: undefined;
  Info: {
    link: string;
    provider?: string;
    poster?: string;
    refreshToken?: number;
    externalItem?: ExternalListRouteContext;
  };
};

export type SettingsStackParamList = {
  Settings: undefined;
  Appearance: SettingsSearchParams;
  DisableProviders: undefined;
  About: SettingsSearchParams;
  Preferences: SettingsSearchParams;
  PlayerSettings: SettingsSearchParams;
  PlayerControlSettings: undefined;
  SubTitlesPreferences: SettingsSearchParams;
  Extensions: {addSource?: string; requestId?: number} | undefined;
  HomeStack: NavigatorScreenParams<HomeStackParamList> | undefined;
  FeedStack: NavigatorScreenParams<FeedStackParamList> | undefined;
  SearchStack: NavigatorScreenParams<SearchStackParamList> | undefined;
  WatchListStack: NavigatorScreenParams<WatchListStackParamList> | undefined;
  DownloadsStack: undefined;
  DataManagement: SettingsSearchParams;
  VegaSync: SettingsSearchParams;
  FollowedShows: SettingsSearchParams;
  DiscordPresence: SettingsSearchParams;
  Info: {link: string; provider?: string; poster?: string; refreshToken?: number};
};

export type DownloadsStackParamList = {
  Downloads: undefined;
  DownloadedDetails: {groupId: string; localTitleId?: never} | {localTitleId: string; groupId?: never};
  Info: {link: string; provider?: string; poster?: string; refreshToken?: number};
};

export type FeedStackParamList = {
  Feed: undefined;
  FeedCatalog: {catalogId: string};
  LocalContent: {
    editId?: string;
    collectionId?: string;
    attachExternalItem?: ExternalListRouteContext;
  } | undefined;
  Info: {
    link: string;
    provider?: string;
    poster?: string;
    refreshToken?: number;
    externalItem?: ExternalListRouteContext;
  };
};

export type TabStackParamList = {
  HomeStack: undefined;
  FeedStack: NavigatorScreenParams<FeedStackParamList> | undefined;
  SearchStack: undefined;
  WatchListStack: undefined;
  DownloadsStack: undefined;
  SettingsStack: undefined;
};
const Tab = createBottomTabNavigator<TabStackParamList>();
// Navigators and their screen components live at module scope. Created inside
// App, every App render made new component types and remounted all tabs.
const HomeStack = createNativeStackNavigator<HomeStackParamList>();
const FeedStack = createNativeStackNavigator<FeedStackParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();
const SearchStack = createNativeStackNavigator<SearchStackParamList>();
const WatchListStack = createNativeStackNavigator<WatchListStackParamList>();
const DownloadsStack = createNativeStackNavigator<DownloadsStackParamList>();
const SettingsStack = createNativeStackNavigator<SettingsStackParamList>();
export const navigationRef = createNavigationContainerRef<RootStackParamList>();
let pendingVideo: VideoIntentPayload | undefined;
const openVideoIntent = (payload: VideoIntentPayload): void => {
  if (!settingsStorage.isOpenVideosFromOtherAppsEnabled()) return;
  if (!navigationRef.isReady()) {
    pendingVideo = payload;
    return;
  }
  pendingVideo = undefined;
  // Replace an already-open player so its episode and stream state is reset.
  navigationRef.dispatch({
    type: navigationRef.getCurrentRoute()?.name === 'Player' ? 'REPLACE' : 'PUSH',
    payload: {name: 'Player', params: videoIntentPlayerParams(payload)},
  });
};
let pendingDownloadsNavigation = false;
let pendingInfoNavigation:
  | {link: string; provider?: string; poster?: string; refreshToken?: number}
  | undefined;
let pendingAddSource: SourceIntentPayload | undefined;

LogBox.ignoreLogs([
  'You have passed a style to FlashList',
  'new NativeEventEmitter()',
  'Failed to fetch manifest',
]);

export const openDownloadsScreen = (): void => {
  if (!navigationRef.isReady()) {
    pendingDownloadsNavigation = true;
    return;
  }
  pendingDownloadsNavigation = false;
  if (
    isNavigationTabHidden(
      'DownloadsStack',
      settingsStorage.getHiddenNavigationTabs(),
    )
  ) {
    navigationRef.navigate('TabStack', {
      screen: 'SettingsStack',
      params: {screen: 'DownloadsStack', initial: false},
    });
    return;
  }
  navigationRef.navigate('TabStack', {screen: 'DownloadsStack'});
};

export const openInfoScreen = (params: {
  link: string;
  provider?: string;
  poster?: string;
  refreshToken?: number;
}): void => {
  if (!navigationRef.isReady()) {
    pendingInfoNavigation = params;
    return;
  }
  pendingInfoNavigation = undefined;
  if (
    isNavigationTabHidden('HomeStack', settingsStorage.getHiddenNavigationTabs())
  ) {
    navigationRef.navigate('TabStack', {
      screen: 'SettingsStack',
      params: {
        screen: 'Info',
        params,
        initial: false,
      },
    });
    return;
  }
  navigationRef.navigate('TabStack', {
    screen: 'HomeStack',
    params: {
      screen: 'Info',
      params,
    },
  });
};

// Opens Extensions with the add source dialog prefilled. The user still
// confirms there, so another app or web page cannot add a source silently.
const openAddSourceScreen = (payload: SourceIntentPayload): void => {
  if (!navigationRef.isReady()) {
    pendingAddSource = payload;
    return;
  }
  pendingAddSource = undefined;
  const requestId = Date.now();
  setPendingSourceToken(requestId, payload.token);
  navigationRef.navigate('TabStack', {
    screen: 'SettingsStack',
    params: {
      screen: 'Extensions',
      params: {addSource: payload.url, requestId},
      initial: false,
    },
  });
};

const stackScreenOptions = {
  headerShown: false,
  animation: 'ios_from_right',
  animationDuration: 200,
  freezeOnBlur: Platform.OS !== 'ios',
} as const;

// Keep the top edge clear at y=0 so SoftTopBlur only appears when scrolling up.
const menuStackScreenOptions = Platform.OS === 'ios' && !isTV
  ? {...stackScreenOptions, scrollEdgeEffects: {top: 'hidden' as const}}
  : stackScreenOptions;

const rootStackScreenOptions = {
  ...stackScreenOptions,
  contentStyle: {backgroundColor: 'transparent'},
} as const;

const NAVIGATION_FONTS = {
  regular: {
    fontFamily: 'Inter_400Regular',
    fontWeight: '400' as const,
  },
  medium: {
    fontFamily: 'Inter_500Medium',
    fontWeight: '500' as const,
  },
  bold: {
    fontFamily: 'Inter_700Bold',
    fontWeight: '700' as const,
  },
  heavy: {
    fontFamily: 'Inter_800ExtraBold',
    fontWeight: '800' as const,
  },
};

const playerScreenOptions = ({route}: {route: {params?: object}}) => {
  const isRemotePortrait =
    !isTV &&
    (Boolean((route.params as any)?.alwaysCast) ||
      settingsStorage.isAlwaysCastMode());
  const autoRotate = !isTV && settingsStorage.isPlayerAutoRotateEnabled();
  return {
    // Keep a horizontal seek near the iPhone's leading edge inside the player.
    ...(Platform.OS === 'ios' && !isRemotePortrait ? {gestureEnabled: false} : {}),
    orientation: getPlayerOrientation({
      isTV,
      remote: isRemotePortrait,
      autoRotate,
      manual: autoRotate ? null : settingsStorage.getPlayerManualOrientation(),
    }),
    statusBarHidden: isTV || !isRemotePortrait,
    navigationBarHidden: isTV || !isRemotePortrait,
    autoHideHomeIndicator: isTV || !isRemotePortrait,
  };
};

const logScreenView = async () => {
  try {
    const route = navigationRef.getCurrentRoute();
    if (route?.name) {
      const analytics = getAnalytics();
      analytics &&
        (await analytics().logScreenView({
          screen_name: route.name,
          screen_class: 'Navigation',
        }));
    }
  } catch {}
};

type TabIconProps = {focused: boolean; color: string; size: number};
type TabIconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

const makeTabIcon =
  (focusedName: TabIconName, unfocusedName: TabIconName) =>
  ({focused, color, size}: TabIconProps) => (
    <MaterialCommunityIcons
      name={focused ? focusedName : unfocusedName}
      color={color}
      size={size}
    />
  );

const homeTabOptions = {
  title: 'Home',
  tabBarIcon: makeTabIcon('home-variant', 'home-variant-outline'),
};
const feedTabOptions = {
  title: 'Feed',
  tabBarIcon: makeTabIcon('compass', 'compass-outline'),
};
const searchTabOptions = {
  title: 'Search',
  tabBarIcon: makeTabIcon('magnify', 'magnify'),
};
const watchListTabOptions = {
  title: 'Library',
  tabBarIcon: makeTabIcon('bookmark', 'bookmark-outline'),
};
const downloadsTabOptions = {
  title: 'Downloads',
  tabBarIcon: makeTabIcon('download', 'download-outline'),
};
const settingsTabOptions = {
  title: 'Settings',
  tabBarIcon: makeTabIcon('cog', 'cog-outline'),
};

function TabScreenInsetProvider({
  children,
  route,
  navigation,
  floatingTabBarInset,
  hideGlassTabBarInSubpages,
}: {
  children: React.ReactNode;
  route: TabScreenLayoutProps['route'];
  navigation: TabScreenLayoutProps['navigation'];
  floatingTabBarInset: number;
  hideGlassTabBarInSubpages: boolean;
}) {
  const onSubpage = useTabVisibilityStore(state => state.subpages[route.key]);
  const routeWithState = navigation
    .getState()
    ?.routes.find(item => item.key === route.key);
  const hiddenOnSubpage =
    hideGlassTabBarInSubpages &&
    (onSubpage ?? isTabRouteOnSubpage(routeWithState ?? route));
  const tabInset = hiddenOnSubpage ? 0 : floatingTabBarInset;

  return (
    <FloatingTabBarInsetContext.Provider value={tabInset}>
      {isTV ? (
        <TVFocusGuide
          trapFocusUp={true}
          trapFocusDown={true}
          trapFocusRight={true}
          style={{flex: 1}}>
          {children}
        </TVFocusGuide>
      ) : (
        children
      )}
    </FloatingTabBarInsetContext.Provider>
  );
}

// Let React Navigation evaluate each screen on first use. Keep Home and
// the startup update checks eager, including their module initialization.
const getFeed = (): typeof import('./screens/feed/Feed').default =>
  require('./screens/feed/Feed').default;
const getFeedCatalog = (): typeof import('./screens/feed/FeedCatalog').default =>
  require('./screens/feed/FeedCatalog').default;
const getInfo = (): typeof import('./screens/home/Info').default =>
  require('./screens/home/Info').default;
const getPlayer = (): typeof import('./screens/home/Player').default =>
  require('./screens/home/Player').default;
const getSettings = (): typeof import('./screens/settings/Settings').default =>
  require('./screens/settings/Settings').default;
const getLibrary = (): typeof import('./screens/Library').default =>
  require('./screens/Library').default;
const getLocalContent = (): typeof import('./screens/LocalContent').default =>
  require('./screens/LocalContent').default;
const getSearch = (): typeof import('./screens/Search').default =>
  require('./screens/Search').default;
const getScrollList = (): typeof import('./screens/ScrollList').default =>
  require('./screens/ScrollList').default;
const getWebView = (): typeof import('./screens/WebView').default =>
  require('./screens/WebView').default;
const getSearchResults = (): typeof import('./screens/SearchResults').default =>
  require('./screens/SearchResults').default;
const getPreferences = (): typeof import('./screens/settings/Preference').default =>
  require('./screens/settings/Preference').default;
const getPlayerSettings = (): typeof import('./screens/settings/PlayerSettings').default =>
  require('./screens/settings/PlayerSettings').default;
const getPlayerControlSettings = (): typeof import('./screens/settings/PlayerControlSettings').default =>
  require('./screens/settings/PlayerControlSettings').default;
const getAppearance = (): typeof import('./screens/settings/Appearance').default =>
  require('./screens/settings/Appearance').default;
const getDataManagement = (): typeof import('./screens/settings/DataManagement').default =>
  require('./screens/settings/DataManagement').default;
const getVegaSync = (): typeof import('./screens/settings/VegaSyncSettings').default =>
  require('./screens/settings/VegaSyncSettings').default;
const getFollowedShows = (): typeof import('./screens/settings/FollowedShows').default =>
  require('./screens/settings/FollowedShows').default;
const getDiscordPresence = (): typeof import('./screens/settings/DiscordPresence').default =>
  require('./screens/settings/DiscordPresence').default;
const getDownloads = (): typeof import('./screens/downloads/Downloads').default =>
  require('./screens/downloads/Downloads').default;
const getDownloadedDetails = (): typeof import('./screens/downloads/DownloadedDetails').default =>
  require('./screens/downloads/DownloadedDetails').default;
const getSubtitlePreference = (): typeof import('./screens/settings/SubtitleSettings').default =>
  require('./screens/settings/SubtitleSettings').default;
const getExtensions = (): typeof import('./screens/settings/Extensions').default =>
  require('./screens/settings/Extensions').default;

function HomeStackScreen() {
  return (
    <HomeStack.Navigator
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <HomeStack.Screen name="Home" component={Home} />
      <HomeStack.Screen name="Info" getComponent={getInfo} />
      <HomeStack.Screen name="ScrollList" getComponent={getScrollList} />
      <HomeStack.Screen name="Webview" getComponent={getWebView} />
    </HomeStack.Navigator>
  );
}

function FeedStackScreen() {
  return (
    <FeedStack.Navigator
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <FeedStack.Screen name="Feed" getComponent={getFeed} />
      <FeedStack.Screen name="FeedCatalog" getComponent={getFeedCatalog} />
      <FeedStack.Screen name="LocalContent" getComponent={getLocalContent} />
      <FeedStack.Screen name="Info" getComponent={getInfo} />
    </FeedStack.Navigator>
  );
}

function SearchStackScreen() {
  return (
    <SearchStack.Navigator
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <SearchStack.Screen name="Search" getComponent={getSearch} />
      <SearchStack.Screen name="ScrollList" getComponent={getScrollList} />
      <SearchStack.Screen name="Info" getComponent={getInfo} />
      <SearchStack.Screen name="SearchResults" getComponent={getSearchResults} />
      <HomeStack.Screen name="Webview" getComponent={getWebView} />
    </SearchStack.Navigator>
  );
}

function WatchListStackScreen() {
  return (
    <WatchListStack.Navigator
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <WatchListStack.Screen name="WatchList" getComponent={getLibrary} />
      <WatchListStack.Screen name="LocalContent" getComponent={getLocalContent} />
      <WatchListStack.Screen name="Info" getComponent={getInfo} />
    </WatchListStack.Navigator>
  );
}

function DownloadsStackScreen() {
  return (
    <DownloadsStack.Navigator
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <DownloadsStack.Screen name="Downloads" getComponent={getDownloads} />
      <DownloadsStack.Screen
        name="DownloadedDetails"
        getComponent={getDownloadedDetails}
      />
      <DownloadsStack.Screen name="Info" getComponent={getInfo} />
    </DownloadsStack.Navigator>
  );
}

function SettingsStackScreen() {
  const insets = useSafeAreaInsets();
  const subpageOptions = useMemo(
    () =>
      Platform.OS === 'ios' || isTV
        ? undefined
        : {contentStyle: {flex: 1, paddingTop: insets.top}},
    [insets.top],
  );

  return (
    <SettingsStack.Navigator
      initialRouteName="Settings"
      screenListeners={navigationWorkListeners}
      screenOptions={menuStackScreenOptions}>
      <SettingsStack.Screen name="Settings" getComponent={getSettings} />
      <SettingsStack.Screen
        name="Appearance"
        getComponent={getAppearance}
        options={subpageOptions}
      />
      {/* <SettingsStack.Screen
        name="DisableProviders"
        component={DisableProviders}
      /> */}
      <SettingsStack.Screen
        name="About"
        component={About}
        options={subpageOptions}
      />
      <SettingsStack.Screen name="PlayerSettings" getComponent={getPlayerSettings} options={subpageOptions} />
      <SettingsStack.Screen name="PlayerControlSettings" getComponent={getPlayerControlSettings} options={subpageOptions} />
      <SettingsStack.Screen name="DataManagement" getComponent={getDataManagement} options={subpageOptions} />
      <SettingsStack.Screen name="VegaSync" getComponent={getVegaSync} options={subpageOptions} />
      <SettingsStack.Screen
        name="FollowedShows"
        getComponent={getFollowedShows}
        options={subpageOptions}
      />
      <SettingsStack.Screen
        name="DiscordPresence"
        getComponent={getDiscordPresence}
        options={subpageOptions}
      />
      <SettingsStack.Screen
        name="Info"
        getComponent={getInfo}
        options={Platform.OS === 'ios' ? undefined : subpageOptions}
      />
      <SettingsStack.Screen
        name="Preferences"
        getComponent={getPreferences}
        options={subpageOptions}
      />
      <SettingsStack.Screen
        name="Extensions"
        getComponent={getExtensions}
        options={subpageOptions}
      />
      <SettingsStack.Screen
        name="HomeStack"
        component={HomeStackScreen}
      />
      <SettingsStack.Screen
        name="FeedStack"
        component={FeedStackScreen}
      />
      <SettingsStack.Screen
        name="SearchStack"
        component={SearchStackScreen}
      />
      <SettingsStack.Screen
        name="WatchListStack"
        component={WatchListStackScreen}
      />
      <SettingsStack.Screen
        name="DownloadsStack"
        component={DownloadsStackScreen}
      />
      <SettingsStack.Screen
        name="SubTitlesPreferences"
        getComponent={getSubtitlePreference}
        options={subpageOptions}
      />
    </SettingsStack.Navigator>
  );
}

type TabScreenLayoutProps = Parameters<
  NonNullable<React.ComponentProps<typeof Tab.Navigator>['screenLayout']>
>[0];

const TAB_SCREEN_COMPONENTS: Record<
  NavigationTabId,
  React.ComponentType<any>
> = {
  HomeStack: HomeStackScreen,
  FeedStack: FeedStackScreen,
  SearchStack: SearchStackScreen,
  WatchListStack: WatchListStackScreen,
  DownloadsStack: DownloadsStackScreen,
  SettingsStack: SettingsStackScreen,
};

const TAB_SCREEN_OPTIONS: Record<NavigationTabId, object> = {
  HomeStack: homeTabOptions,
  FeedStack: feedTabOptions,
  SearchStack: searchTabOptions,
  WatchListStack: watchListTabOptions,
  DownloadsStack: downloadsTabOptions,
  SettingsStack: settingsTabOptions,
};

function TabStack() {
  // Native tab retention can leave inactive Screen roots above Home on Android.
  // On iOS, detaching or fading tabs during fast tab switches can blank nested stacks.
  const insets = useSafeAreaInsets();
  const {width: windowWidth, height: windowHeight} = useWindowDimensions();
  const isLargeScreen = isTV || Math.min(windowWidth, windowHeight) >= 600;
  const navigationTabOrder = useNavigationPreferencesStore(
    state => state.navigationTabOrder,
  );
  const hiddenNavigationTabs = useNavigationPreferencesStore(
    state => state.hiddenNavigationTabs,
  );
  const visibleTabs = useMemo(
    () => getVisibleNavigationTabs(navigationTabOrder, hiddenNavigationTabs),
    [navigationTabOrder, hiddenNavigationTabs],
  );
  const glassTabBar = useNavigationPreferencesStore(state => state.glassTabBar);
  const hideGlassTabBarInSubpages = useNavigationPreferencesStore(
    state => state.hideGlassTabBarInSubpages,
  );
  const showTabBarLabels = useNavigationPreferencesStore(
    state => state.showTabBarLabels,
  );
  const floatingTabBarInset =
    !isLargeScreen && glassTabBar
      ? getGlassTabBarClearance(insets.bottom, showTabBarLabels)
      : 0;
  const screenOptions = useMemo(
    () => ({
      animation: isTV ? ('fade' as const) : ('none' as const),
      popToTopOnBlur: isTV ? true : false,
      tabBarPosition: isLargeScreen ? ('left' as const) : ('bottom' as const),
      headerShown: false,
      freezeOnBlur: Platform.OS !== 'ios',
      tabBarHideOnKeyboard: true,
    }),
    [isLargeScreen],
  );
  const useAndroidBlurTarget = Platform.OS === 'android' && !isTV;
  const useGlassOverlay = !isLargeScreen && glassTabBar;
  const blurTargetRef = React.useRef<View>(null);
  const [blurTarget, setBlurTarget] = useState<View | undefined>(undefined);
  const [overlayStore] = useState(createTabBarOverlayStore);

  useEffect(() => {
    if (useAndroidBlurTarget && blurTargetRef.current) {
      setBlurTarget(blurTargetRef.current);
    }
  }, [useAndroidBlurTarget]);

  const renderScreenLayout = useCallback(
    ({children, route, navigation}: TabScreenLayoutProps) => (
      <TabScreenInsetProvider
        route={route}
        navigation={navigation}
        floatingTabBarInset={floatingTabBarInset}
        hideGlassTabBarInSubpages={hideGlassTabBarInSubpages}>
        {children}
      </TabScreenInsetProvider>
    ),
    [floatingTabBarInset, hideGlassTabBarInSubpages],
  );

  const renderTabBar = useCallback(
    (props: BottomTabBarProps) =>
      useAndroidBlurTarget && useGlassOverlay ? (
        <TabBarOverlayPublisher store={overlayStore} tabBarProps={props} />
      ) : (
        <StreamingTabBar {...props} />
      ),
    [overlayStore, useAndroidBlurTarget, useGlassOverlay],
  );

  const tabs = (
    <Tab.Navigator
      screenListeners={navigationWorkListeners}
      detachInactiveScreens={Platform.OS === 'android'}
      screenLayout={renderScreenLayout}
      tabBar={renderTabBar}
      screenOptions={screenOptions}>
      {visibleTabs.map(tabId => (
        <Tab.Screen
          key={tabId}
          name={tabId}
          component={TAB_SCREEN_COMPONENTS[tabId]}
          options={TAB_SCREEN_OPTIONS[tabId]}
        />
      ))}
    </Tab.Navigator>
  );

  if (!useAndroidBlurTarget) {
    return tabs;
  }

  return (
    <View style={{flex: 1}}>
      <BlurTargetView ref={blurTargetRef} style={{flex: 1}}>
        {tabs}
      </BlurTargetView>
      {useGlassOverlay ? (
        <TabBarOverlayOutlet store={overlayStore} blurTarget={blurTarget} />
      ) : null}
    </View>
  );
}

function ThemedAppShell({
  onReady,
  onStateChange,
}: {
  onReady: () => void;
  onStateChange: () => void;
}) {
  const colors = useM3Colors();
  const hostTheme = useM3HostTheme();
  const isDark = hostTheme.colorScheme === 'dark';

  const navigationTheme = useMemo(
    () => ({
      fonts: NAVIGATION_FONTS,
      dark: isDark,
      colors: {
        background: 'transparent',
        card: colors.background,
        primary: colors.primary,
        text: colors.onBackground,
        border: colors.outlineVariant,
        notification: colors.primary,
      },
    }),
    [colors.background, colors.onBackground, colors.outlineVariant, colors.primary, isDark],
  );

  return (
    <>
      <SystemBars style={isDark ? 'light' : 'dark'} />
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <AppDialogHost />
      <GlobalErrorBoundary>
        <QueryClientProvider client={queryClient}>
          <GestureHandlerRootView
            style={{flex: 1, backgroundColor: colors.background}}>
            <NavigationContainer
              ref={navigationRef}
              onReady={onReady}
              onStateChange={onStateChange}
              theme={navigationTheme}>
              <Stack.Navigator
                screenListeners={navigationWorkListeners}
                screenOptions={rootStackScreenOptions}>
                <Stack.Screen name="TabStack" component={TabStack} />
                <Stack.Screen
                  name="Player"
                  getComponent={getPlayer}
                  options={playerScreenOptions}
                />
              </Stack.Navigator>
            </NavigationContainer>
            {/* Global WAF / captcha solving dialog, triggered by providers via
              providerContext.openWebView */}
            <VerificationConsentDialog />
            <TorrentConsentDialog />
            <WafWebViewDialog />
            <RemoteVolumeToast />
            <TitlePreviewHost />
            {/* Isolated realm that runs untrusted provider code. Must stay
              mounted for the app lifetime: every provider call is dispatched
              into it. */}
            <ProviderSandboxHost />
          </GestureHandlerRootView>
        </QueryClientProvider>
      </GlobalErrorBoundary>
    </>
  );
}

const App = () => {
  useEffect(()=>{
    void Linking.getInitialURL().then(url=>{if(url)vegaCastService.handleInvitation(url);});
    const subscription=Linking.addEventListener('url',event=>{vegaCastService.handleInvitation(event.url);});
    return()=>subscription.remove();
  },[]);
  const [hasFirebase] = useState(
    () =>
      Boolean(getEmbeddedAppExtra().hasFirebase) &&
      isFirebaseNativeReady(),
  );

  useEffect(() => {
    syncParallelStreaming();
  }, []);

  // Safety fallback to ensure splash is hidden
  useEffect(() => {
    const timer = setTimeout(() => {
      hideBootSplash({fade: true}).catch(() => {});
    }, SPLASH_FALLBACK_HIDE_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    migrateWatchProgressFromCacheStorage().catch(error =>
      console.warn('Watch progress migration failed:', error),
    );
  }, []);

  // Reconcile downloads once the store hydrates, then start shared folder sync.
  useEffect(() => {
    let reconciled = false;
    const reconcile = () => {
      if (reconciled) {
        return;
      }
      reconciled = true;
      reconcileDownloadState()
        .then(() => initializeSyncService())
        .then(() => {
          if (AppState.currentState === 'active') {
            return import('./lib/sync/v2/lifecycleRuntime')
              .then(m => m.getMobileSyncLifecycleController().onForeground());
          }
          return undefined;
        })
        .catch(error => console.error('Download startup failed:', error));
    };

    if (useDownloadsStore.persist.hasHydrated()) {
      reconcile();
      return;
    }
    return useDownloadsStore.persist.onFinishHydration(reconcile);
  }, []);

  // One AppState listener and one timer. They were registered twice, so every
  // foreground, background and 30 s tick ran the sync twice.
  useEffect(() => {
    preloadCustomLists(queryClient, trackers);
    if (AppState.currentState === 'active') {
      retryTracking();
      void setExploringPresence();
    }
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        preloadCustomLists(queryClient, trackers);
        retryTracking();
        void setExploringPresence();
        endUIInteraction('app-background');
        cancelScheduledMigrationSnapshotSync();
        reconcileCompletedDownloadOutputs().catch(error =>
          console.warn('Download foreground reconciliation failed:', error),
        );
        if (settingsStorage.isSyncEnabled() && isLegacySharedFolderActive()) {
          syncFromSharedFolder().catch(error =>
            console.warn('[VegaSync] Foreground sync failed:', error),
          );
        }
        void import('./lib/sync/v2/lifecycleRuntime')
          .then(m => m.getMobileSyncLifecycleController().onForeground())
          .catch(error => console.warn('[VegaSyncV2] Foreground sync failed:', error));
      } else {
        void clearDiscordPresence();
        beginUIInteraction('app-background');
        flushInteractionCommits();
        if (settingsStorage.isSyncEnabled() && isLegacySharedFolderActive()) {
          publishSyncManifest().catch(error =>
            console.warn('[VegaSync] Background publish failed:', error),
          );
        }
        void import('./lib/sync/v2/lifecycleRuntime')
          .then(m => m.getMobileSyncLifecycleController().onBackground())
          .catch(error => console.warn('[VegaSyncV2] Background transition failed:', error));
        scheduleMigrationSnapshotSync(300);
      }
    });
    const interval = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      if (isLegacySharedFolderActive()) {
        if (settingsStorage.isSyncEnabled()) {
          scheduleWhenIdle(() => syncFromSharedFolder());
        }
      } else {
        scheduleWhenIdle(() => {
          void import('./lib/sync/v2/lifecycleRuntime')
            .then(m => m.getMobileSyncLifecycleController().onForeground())
            .catch(() => undefined);
        });
      }
    }, 30000);
    return () => {
      subscription.remove();
      clearInterval(interval);
      cancelScheduledMigrationSnapshotSync();
      void clearDiscordPresence();
    };
  }, []);

  useEffect(() => {
    const optIn = settingsStorage.isTelemetryOptIn();
    if (hasFirebase) {
      try {
        const crashlytics = getCrashlytics();
        crashlytics && crashlytics().setCrashlyticsCollectionEnabled(optIn);
      } catch {}
      try {
        const analytics = getAnalytics();
        analytics && analytics().setAnalyticsCollectionEnabled(optIn);
      } catch {}
      try {
        const analytics = getAnalytics();
        analytics &&
          analytics().setConsent({
            analytics_storage: optIn,
            ad_storage: optIn,
            ad_user_data: optIn,
            ad_personalization: optIn,
          });
      } catch {}

      // Mark app open
      try {
        const analytics = getAnalytics();
        analytics && analytics().logAppOpen();
      } catch {}
      // Example user property: theme
      try {
        const analytics = getAnalytics();
        analytics &&
          analytics().setUserProperty('theme_preference', 'fixed-neutral');
      } catch {}

      // Initial Crashlytics log
      try {
        const crashlytics = getCrashlytics();
        crashlytics && crashlytics().log('App mounted');
      } catch {}
    }

    const unsubscribe = notifee.onForegroundEvent(({type, detail}) => {
      notificationService.actionHandler({type, detail});
    });
    notifee
      .getInitialNotification()
      .then(initialNotification => {
        if (!initialNotification) {
          return;
        }
        const pressActionId = initialNotification.pressAction?.id;
        return notificationService.actionHandler({
          type:
            pressActionId && pressActionId !== 'default'
              ? EventType.ACTION_PRESS
              : EventType.PRESS,
          detail: initialNotification,
        });
      })
      .catch(error =>
        console.warn('Failed to handle initial notification:', error),
      );
    return () => {
      unsubscribe();
    };
  }, [hasFirebase]);

  // Initialize update service
  useEffect(() => {
    // Start automatic update checking at app startup
    updateProvidersService.startAutomaticUpdateCheck();
    syncEpisodeCheckSchedule().catch(() => {});
    const cancelIdleCheck = scheduleWhenIdle(() => {
      checkFollowedShowsIfDue().catch(() => {});
    }, 1500);
    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active') {
        checkFollowedShowsIfDue().catch(() => {});
      }
    });

    // Cleanup on unmount
    return () => {
      cancelIdleCheck();
      appStateSub.remove();
      updateProvidersService.stopAutomaticUpdateCheck();
    };
  }, []);

  // Initialize DNS over HTTPS, Cloudflare WARP & ByeDPI
  useEffect(() => {
    syncDohSettings().catch(e =>
      console.warn('[DoH] Failed to sync settings:', e),
    );
    syncWarpSettings().catch(e =>
      console.warn('[WARP] Failed to sync settings:', e),
    );
    torrentManager.syncConfig().catch(e =>
      console.warn('[Torrent] Failed to sync settings:', e),
    );
    syncByeDpiSettings().catch(e =>
      console.warn('[ByeDPI] Failed to sync settings:', e),
    );
    return subscribeNetworkBlockHints();
  }, []);

  useEffect(() => {
    let cancelled = false;
    let cancelIdle: (() => void) | undefined;
    const controller = new AbortController();
    const isPlayStore = isPlayStoreBuild();
    const runOtaCheck = () => {
      if (cancelled || !settingsStorage.isOtaUpdatesEnabled()) return;
      cancelIdle = scheduleWhenIdle(() => {
        if (!cancelled) {
          void checkForOtaUpdate({manual: false});
        }
      }, 1500);
    };

    void checkAndEnforceMandatoryUpdate({
      signal: controller.signal,
      onStartGithubUpdate: startMandatoryGithubUpdate,
    })
      .then(mandatoryActive => {
        if (cancelled || mandatoryActive) {
          return;
        }
        if (
          Platform.OS === 'android' &&
          !isPlayStore &&
          settingsStorage.isAutoCheckUpdateEnabled()
        ) {
          void checkForUpdate(() => {}, settingsStorage.isAutoDownloadEnabled(), false).then(
            apkUpdateShown => {
              if (!apkUpdateShown) {
                runOtaCheck();
              }
            },
          );
        } else {
          runOtaCheck();
        }
      })
      .catch(() => {
        if (!cancelled) {
          runOtaCheck();
        }
      });

    const appStateSub = AppState.addEventListener('change', state => {
      if (state === 'active' && !cancelled) {
        void checkAndEnforceMandatoryUpdate({
          resumeOnly: true,
          onStartGithubUpdate: startMandatoryGithubUpdate,
        });
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
      cancelIdle?.();
      appStateSub.remove();
    };
  }, []);

  useEffect(() => {
    const applyChanges = (changed: string[]) => {
      if (changed.length > 0) {
        applyRemoteDefaultChanges(changed);
      }
    };
    const cancelIdle = scheduleWhenIdle(
      signal => refreshRemoteDefaults(signal).then(applyChanges),
      1200,
    );
    const foregroundController = new AbortController();
    const appStateSub = AppState.addEventListener('change', state => {
      if (
        state === 'active' &&
        !foregroundController.signal.aborted &&
        shouldRefreshRemoteDefaults()
      ) {
        refreshRemoteDefaults(foregroundController.signal)
          .then(applyChanges)
          .catch(() => {});
      }
    });
    return () => {
      cancelIdle();
      foregroundController.abort();
      appStateSub.remove();
    };
  }, []);

  useEffect(() => {
    const version = getAppConfigVersion();
    if (!version) return;
    const build = getStartupNoticeBuild();
    return scheduleWhenIdle(signal => checkStartupNotice(version, build, signal), 1800);
  }, []);

  useEffect(() => {
    const cancelScheduled = scheduleWhenIdleWithDeadline(
      signal => {
        if (signal.aborted) return;
        syncMigrationSnapshot().catch(error =>
          console.warn('[Migration] Startup snapshot sync failed:', error),
        );
        checkLegacyPackageMigration().catch(error =>
          console.warn('[Migration] Legacy migration check failed:', error),
        );
      },
      2200,
      3000,
    );
    return () => {
      cancelScheduled();
      cancelPendingMigrationRetry();
    };
  }, []);

  useEffect(() => onWatchedUpdateFailure((tracker, willRetry) => {
    if (!tracker.animeList || !combinedSetting()) return;
    const name = tracker.shortName ?? tracker.name;
    Toast.show(willRetry ? name + ' update queued for retry.' : name + ' update failed. Check the matched entry.', Toast.LONG);
  }), []);
  useEffect(() => subscribeSourceIntent(openAddSourceScreen), []);
  useEffect(() => subscribeVideoIntent(openVideoIntent), []);
  useEffect(() => {
    if (supportsVideoIntents)
      setVideoIntentsEnabled(settingsStorage.isOpenVideosFromOtherAppsEnabled())
        .catch(error => console.warn('Failed to update video Open with support:', error));
  }, []);

  const handleNavigationReady = useCallback(async () => {
    syncTabVisibility(navigationRef.getRootState());
    if (pendingDownloadsNavigation) {
      openDownloadsScreen();
    }
    if (pendingInfoNavigation) {
      openInfoScreen(pendingInfoNavigation);
    }
    // Hide bootsplash
    await hideBootSplash({fade: true});
    if (AppState.currentState === 'active') {
      retryTracking();
      void setExploringPresence();
    }
    const initialSource = pendingAddSource ?? (await getInitialSourceIntent());
    if (initialSource) {
      openAddSourceScreen(initialSource);
    }
    try {
      const initialVideo = pendingVideo ?? (await getInitialVideoIntent());
      if (initialVideo) openVideoIntent(initialVideo);
    } catch (error) {
      console.warn('Failed to open incoming video:', error);
    }
    // Track initial screen
    if (hasFirebase) {
      await logScreenView();
    }
  }, [hasFirebase]);

  const handleNavigationStateChange = useCallback(async () => {
    syncTabVisibility(navigationRef.getRootState());
    useTitlePreviewStore.getState().dismissPreview();
    if (hasFirebase) {
      await logScreenView();
    }
  }, [hasFirebase]);

  return (
    <SafeAreaProvider>
      <M3ThemeProvider>
        <ThemedAppShell
          onReady={handleNavigationReady}
          onStateChange={handleNavigationStateChange}
        />
      </M3ThemeProvider>
    </SafeAreaProvider>
  );
};

export default function VegaApp() {
  return (
    <GlobalErrorBoundary startup>
      <App />
    </GlobalErrorBoundary>
  );
}
