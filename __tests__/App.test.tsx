import React from 'react';
import renderer, {act} from 'react-test-renderer';
import App from '../src/App';
import {accountSyncEngine} from '../src/lib/account/syncEngine';
import {updateProvidersService} from '../src/lib/services/UpdateProviders';
import {checkAndEnforceMandatoryUpdate} from '../src/lib/services/mandatoryUpdate';

// Exercise the actual root component and its effects without mounting native screens.
jest.mock('../src/screens/home/Home', () => 'Home');
jest.mock('../src/screens/feed/Feed', () => 'Feed');
jest.mock('../src/screens/feed/FeedCatalog', () => 'FeedCatalog');
jest.mock('../src/screens/home/Info', () => 'Info');
jest.mock('../src/screens/home/Player', () => 'Player');
jest.mock('../src/screens/settings/Settings', () => 'Settings');
jest.mock('../src/screens/Library', () => 'Library');
jest.mock('../src/screens/LocalContent', () => 'LocalContent');
jest.mock('../src/screens/Search', () => 'Search');
jest.mock('../src/screens/ScrollList', () => 'ScrollList');
jest.mock('../src/screens/WebView', () => 'WebView');
jest.mock('../src/screens/SearchResults', () => 'SearchResults');
jest.mock('../src/screens/settings/DisableProviders', () => 'DisableProviders');
jest.mock('../src/screens/settings/About', () => 'About');
jest.mock('../src/screens/settings/Preference', () => 'Preference');
jest.mock('../src/screens/settings/PlayerSettings', () => 'PlayerSettings');
jest.mock('../src/screens/settings/PlayerControlSettings', () => 'PlayerControlSettings');
jest.mock('../src/screens/settings/Appearance', () => 'Appearance');
jest.mock('../src/screens/settings/DataManagement', () => 'DataManagement');
jest.mock('../src/screens/settings/FollowedShows', () => 'FollowedShows');
jest.mock('../src/screens/settings/DiscordPresence', () => 'DiscordPresence');
jest.mock('../src/screens/downloads/Downloads', () => 'Downloads');
jest.mock('../src/screens/downloads/DownloadedDetails', () => 'DownloadedDetails');
jest.mock('../src/screens/settings/SubtitleSettings', () => 'SubtitleSettings');
jest.mock('../src/screens/settings/Extensions', () => 'Extensions');
jest.mock('../src/global.css', () => ({}));
jest.mock('react-native-screens', () => ({enableScreens: jest.fn(), enableFreeze: jest.fn()}));
jest.mock('@react-navigation/native', () => ({
  NavigationContainer: 'NavigationContainer',
  createNavigationContainerRef: () => ({current: null, isReady: () => false}),
}));
jest.mock('@react-navigation/native-stack', () => ({
  createNativeStackNavigator: () => ({Navigator: 'Stack', Screen: 'Screen'}),
}));
jest.mock('@react-navigation/bottom-tabs', () => ({createBottomTabNavigator: () => ({})}));
jest.mock('react-native-safe-area-context', () => ({SafeAreaProvider: 'SafeAreaProvider'}));
jest.mock('react-native-gesture-handler', () => ({GestureHandlerRootView: 'GestureRoot'}));
jest.mock('react-native-reanimated', () => ({}));
jest.mock('react-native-bootsplash', () => ({hide: jest.fn(async () => undefined)}));
jest.mock('react-native-edge-to-edge', () => ({SystemBars: 'SystemBars'}));
jest.mock('expo-status-bar', () => ({StatusBar: 'StatusBar'}));
jest.mock('expo-blur', () => ({BlurTargetView: 'BlurTarget'}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/theme/M3ThemeProvider', () => ({
  M3ThemeProvider: 'ThemeProvider',
  useM3Colors: () => ({background: '#000'}),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));
jest.mock('../src/components/GlobalErrorBoundary', () => 'Boundary');
jest.mock('../src/components/AppDialogHost', () => 'AppDialogHost');
jest.mock('../src/components/TitlePreviewHost', () => 'TitlePreviewHost');
jest.mock('../src/components/remote-player/RemoteVolumeToast', () => ({RemoteVolumeToast: 'Toast'}));
jest.mock('../src/components/WafWebViewDialog', () => 'WafWebViewDialog');
jest.mock('../src/components/VerificationConsentDialog', () => 'VerificationConsentDialog');
jest.mock('../src/components/TorrentConsentDialog', () => 'TorrentConsentDialog');
jest.mock('../src/components/ProviderSandboxHost', () => 'ProviderSandboxHost');
jest.mock('../src/components/navigation/StreamingTabBar', () => 'StreamingTabBar');
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/lib/zustand/navigationPreferencesStore', () => ({}));
jest.mock('../src/lib/zustand/themeStore', () => ({}));
jest.mock('../src/lib/zustand/titlePreviewStore', () => ({}));
jest.mock('../src/lib/zustand/downloadsStore', () => ({
  persist: {hasHydrated: () => false, onFinishHydration: jest.fn()},
}));
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {isTelemetryOptIn: () => false, isOtaUpdatesEnabled: () => false},
  migrateWatchProgressFromCacheStorage: async () => {},
}));
jest.mock('../src/lib/services/mandatoryUpdate', () => ({
  checkAndEnforceMandatoryUpdate: jest.fn(async () => false),
}));
jest.mock('../src/lib/services/UpdateProviders', () => ({
  updateProvidersService: {startAutomaticUpdateCheck: jest.fn(), stopAutomaticUpdateCheck: jest.fn()},
}));
jest.mock('../src/lib/services/episodeCheckService', () => ({syncEpisodeCheckSchedule: async () => {}}));
jest.mock('../src/lib/appBuildConfig', () => ({
  getAppConfigVersion: () => null, getEmbeddedAppExtra: () => ({}), isPlayStoreBuild: () => true,
}));
jest.mock('../src/lib/packageMigration', () => ({
  cancelPendingMigrationRetry: jest.fn(), cancelScheduledMigrationSnapshotSync: jest.fn(),
}));
jest.mock('../src/lib/parallelStreaming', () => ({syncParallelStreaming: jest.fn()}));
jest.mock('../src/lib/services/dohService', () => ({syncDohSettings: async () => {}}));
jest.mock('../src/lib/services/warpService', () => ({syncWarpSettings: async () => {}}));
jest.mock('../src/lib/services/byeDpiService', () => ({syncByeDpiSettings: async () => {}}));
jest.mock('../src/lib/services/networkBlockHint', () => ({subscribeNetworkBlockHints: jest.fn()}));
jest.mock('../src/lib/torrentManager', () => ({torrentManager: {syncConfig: async () => {}}}));
jest.mock('../src/lib/services/videoIntent', () => ({subscribeVideoIntent: jest.fn()}));
jest.mock('../src/lib/services/sourceIntent', () => ({subscribeSourceIntent: jest.fn()}));
jest.mock('../src/lib/services/Notification', () => ({}));
jest.mock('@notifee/react-native', () => ({
  onForegroundEvent: () => jest.fn(), getInitialNotification: async () => null,
}));
jest.mock('../src/lib/services/startupNotice', () => ({}));
jest.mock('../src/lib/services/remoteDefaults', () => ({}));
jest.mock('../src/lib/services/otaUpdateService', () => ({}));
jest.mock('../src/lib/remote/vegaCastService', () => ({}));
jest.mock('../src/lib/downloadReconciliation', () => ({}));
jest.mock('../src/lib/tracking/customLists', () => ({preloadCustomLists: jest.fn()}));
jest.mock('../src/lib/account/syncEngine', () => ({
  accountSyncEngine: {bootstrap: jest.fn(async () => {}), onAppForeground: jest.fn(), onAppBackground: jest.fn()},
}));
jest.mock('../src/lib/sync/syncService', () => ({}));

it('mounts the root routes, starts update checks and cleans up on unmount', async () => {
  jest.useFakeTimers();
  let tree!: renderer.ReactTestRenderer;
  try {
    await act(async () => {tree = renderer.create(<App />);});
    const routes = tree.root.findAllByType('Screen' as any);
    expect(routes.map(route => route.props.name)).toEqual(['TabStack', 'Player']);
    expect(accountSyncEngine.bootstrap).not.toHaveBeenCalled();
    expect(updateProvidersService.startAutomaticUpdateCheck).toHaveBeenCalledTimes(1);
    expect(checkAndEnforceMandatoryUpdate).toHaveBeenCalledTimes(1);
    const signal = jest.mocked(checkAndEnforceMandatoryUpdate).mock.calls[0][0]?.signal;
    expect(signal?.aborted).toBe(false);
    act(() => tree.unmount());
    expect(signal?.aborted).toBe(true);
    expect(updateProvidersService.stopAutomaticUpdateCheck).toHaveBeenCalledTimes(1);
  } finally {
    jest.useRealTimers();
  }
});
