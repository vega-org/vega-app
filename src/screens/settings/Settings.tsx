import {RoundAction, SettingsChoices, screenHeading} from '../../components/ui/Cinema';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import ScreenSafeArea from '../../components/ui/ScreenSafeArea';
import ProviderAdultBadge from '../../components/ProviderAdultBadge';
import {useBrowsingProvider, useVisibleInstalledProviders} from '../../lib/hooks/useVisibleProviders';
import {
  View,
  ScrollView,
  findNodeHandle,
  Keyboard,
  Platform,
  TextInput,
  BackHandler,
  TouchableOpacity,
} from 'react-native';

interface ProviderItemProps {
  item: ProviderExtension;
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
  colors: any;
  onSelect: (item: ProviderExtension) => void;
}

import useTVNavigationStore from '../../lib/zustand/tvNavigationStore';

function ProviderItemContent({
  item,
  isSelected,
  colors,
}: {
  item: ProviderExtension;
  isSelected: boolean;
  colors: any;
}) {
  return (
    <View className="flex-col items-center justify-center h-full p-3">
      <RenderProviderFlagIcon type={item.type} />
      {item.adult === true && (
        <View style={{position: 'absolute', left: 4, top: 6}}>
          <ProviderAdultBadge />
        </View>
      )}
      <AppText
        numberOfLines={1}
        role="labelMediumEmphasized"
        style={{
          color: isSelected ? colors.onSecondaryContainer : colors.onSurface,
          marginTop: 9,
          textAlign: 'center',
        }}>
        {item.display_name}
      </AppText>
      {isSelected && (
        <View style={{position: 'absolute', right: 8, top: 8}}>
          <MaterialIcons
            name="check-circle"
            size={18}
            color={colors.onSecondaryContainer}
          />
        </View>
      )}
    </View>
  );
}

const TVProviderItem = ({
  item,
  isSelected,
  isFirst,
  isLast,
  colors,
  onSelect,
}: ProviderItemProps) => {
  const itemRef = React.useRef<View>(null);
  const [handle, setHandle] = React.useState<number | null>(null);
  const screenFocused = useIsFocused();

  return (
    <View
      style={{
        height: 84,
        marginRight: 12,
        width: 132,
      }}>
      <TVFocusable
        ref={itemRef}
        onLayout={() => {
          if (itemRef.current) {
            const h = findNodeHandle(itemRef.current);
            setHandle(h);
            if (
              screenFocused &&
              isFirst &&
              h &&
              !useTVNavigationStore.getState().activeScreenFocusHandle
            ) {
              useTVNavigationStore.getState().setActiveScreenFocusHandle(h);
            }
          }
        }}
        onFocus={() => {
          if (itemRef.current) {
            const h = findNodeHandle(itemRef.current);
            if (screenFocused && h) {
              useTVNavigationStore.getState().setActiveScreenFocusHandle(h);
            }
          }
        }}
        hasTVPreferredFocus={isFirst}
        nextFocusRight={isLast ? handle : undefined}
        onPress={() => onSelect(item)}
        borderRadius={20}
        focusScale={1.08}
        style={{
          flex: 1,
          backgroundColor: isSelected ? colors.secondaryContainer : colors.surfaceContainerHigh,
          borderColor: isSelected ? colors.primary : colors.outlineVariant,
          borderRadius: 20,
          borderWidth: isSelected ? 2 : 1,
        }}>
        <ProviderItemContent
          item={item}
          isSelected={isSelected}
          colors={colors}
        />
      </TVFocusable>
    </View>
  );
};

const MobileProviderItem = ({
  item,
  isSelected,
  colors,
  onSelect,
}: ProviderItemProps) => (
  <TouchableOpacity
    activeOpacity={0.64}
    accessibilityRole="button"
    accessibilityState={{selected: isSelected}}
    onPress={() => onSelect(item)}
    style={{
      flexDirection: 'row', alignItems: 'center', gap: 7,
      paddingHorizontal: 16, height: 40, borderRadius: 20, marginRight: 6,
      backgroundColor: isSelected ? colors.onBackground : colors.surfaceContainerHigh,
    }}>
    <AppText numberOfLines={1} style={{
      fontSize: 15, fontWeight: '600',
      color: isSelected ? colors.background : colors.onBackground,
    }}>
      {item.display_name}
    </AppText>
    {item.adult === true && <ProviderAdultBadge />}
  </TouchableOpacity>
);

const ProviderItem = React.memo(isTV ? TVProviderItem : MobileProviderItem);
import React, {useCallback, useMemo} from 'react';
import {
  settingsStorage,
  ProviderExtension,
} from '../../lib/storage';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import useContentStore from '../../lib/zustand/contentStore';
import {
  NativeStackScreenProps,
  NativeStackNavigationProp,
} from '@react-navigation/native-stack';
import {SettingsStackParamList, TabStackParamList} from '../../App';
import {MaterialIcons} from '@expo/vector-icons';
import {
  useFocusEffect,
  useIsFocused,
  useNavigation,
} from '@react-navigation/native';
import RenderProviderFlagIcon from '../../components/RenderProviderFLagIcon';
import {
  getHiddenNavigationTabsInOrder,
  getVisibleNavigationTabs,
  isNavigationTabHidden,
  NAVIGATION_TAB_META,
} from '../../lib/navigation/navigationTabs';
import useNavigationPreferencesStore from '../../lib/zustand/navigationPreferencesStore';
import useFollowedShowsStore from '../../lib/zustand/followedShowsStore';
import {getEpisodeUpdateIntervalLabel} from '../../lib/storage/FollowedShowsStorage';
import GitHubStarButton from './components/GitHubStarButton';
import DnsPreference from './components/DnsPreference';
import {isDiscordPresenceSupported} from '../../lib/discord/discordPresence';
import Button from '../../components/ui/Button';
import SearchField, {type SearchFieldRef} from '../../components/ui/SearchField';
import SettingsRow from '../../components/ui/SettingsRow';
import SettingsSection from '../../components/ui/SettingsSection';
import {useSettingsTopBlur} from '../../components/ui/SettingsTopBlur';
import AppText from '../../components/ui/Text';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import {isTV} from '../../lib/tv';
import {scheduleDeferredRender} from '../../lib/performance/idleWork';
import {isPlayStoreBuild} from '../../lib/appBuildConfig';
import {searchSettings} from './settingsSearch';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';
type Props = NativeStackScreenProps<SettingsStackParamList, 'Settings'>;

const Settings = ({navigation}: Props) => {
  const [searchQuery, setSearchQuery] = React.useState('');
  const [searchFocused, setSearchFocused] = React.useState(false);
  const [networkReady, setNetworkReady] = React.useState(isTV);
  React.useEffect(() => {
    if (isTV) return;
    return scheduleDeferredRender(() => setNetworkReady(true));
  }, []);
  const followedShowsCount = useFollowedShowsStore(state => state.shows.length);
  const followedUpdateInterval = useFollowedShowsStore(
    state => state.updateInterval,
  );
  const followedShowsDescription =
    followedShowsCount > 0
      ? `${followedShowsCount} ${followedShowsCount === 1 ? 'show' : 'shows'} • ${getEpisodeUpdateIntervalLabel(followedUpdateInterval)}`
      : `Automatic updates: ${getEpisodeUpdateIntervalLabel(followedUpdateInterval)}`;
  const [searchHistory, setSearchHistory] = React.useState(
    () => settingsStorage.getSettingsSearchHistory(),
  );
  const searchFieldRef = React.useRef<SearchFieldRef>(null);
  const saveSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;

    const next = [
      query,
      ...searchHistory.filter(item => item.toLowerCase() !== query.toLowerCase()),
    ].slice(0, 10);
    settingsStorage.setSettingsSearchHistory(next);
    setSearchHistory(next);
  };
  const isIOS = Platform.OS === 'ios';
  const isPlayStore = isIOS || isPlayStoreBuild();
  const searching = searchQuery.trim().length > 0;
  const discordSupported = isDiscordPresenceSupported();
  const results = useMemo(
    () =>
      searching
        ? searchSettings(searchQuery, {isTV, isPlayStore, isIOS}).filter(
            entry => discordSupported || entry.route !== 'DiscordPresence' || !entry.androidOnly,
          )
        : [],
    [discordSupported, isIOS, isPlayStore, searchQuery, searching],
  );
  const providerManagerRowRef = React.useRef<View>(null);
  const tabNavigation =
    useNavigation<NativeStackNavigationProp<TabStackParamList>>();
  const colors = useM3Colors();
  const {top} = useSafeAreaInsets();
  const {onScroll: handleTopBlurScroll, blurElement} = useSettingsTopBlur();
  const floatingTabBarInset = useFloatingTabBarInset();
  const provider = useBrowsingProvider();
  const setProvider = useContentStore(state => state.setProvider);
  const installedProviders = useVisibleInstalledProviders();
  const navigationTabOrder = useNavigationPreferencesStore(
    state => state.navigationTabOrder,
  );
  const hiddenNavigationTabs = useNavigationPreferencesStore(
    state => state.hiddenNavigationTabs,
  );
  const hiddenTabs = useMemo(
    () =>
      getHiddenNavigationTabsInOrder(navigationTabOrder, hiddenNavigationTabs),
    [navigationTabOrder, hiddenNavigationTabs],
  );

  const handleProviderSelect = useCallback(
    (item: ProviderExtension) => {
      setProvider(item);
      // Add haptic feedback
      if (settingsStorage.isHapticFeedbackEnabled()) {
        ReactNativeHapticFeedback.trigger('virtualKey', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
      if (isNavigationTabHidden('HomeStack', hiddenNavigationTabs)) {
        navigation.navigate('HomeStack');
        return;
      }
      // Navigate to home screen
      tabNavigation.navigate('HomeStack');
    },
    [hiddenNavigationTabs, navigation, setProvider, tabNavigation],
  );

  useFocusEffect(
    useCallback(() => {
      const currentlyFocusedInput = () =>
        (TextInput as any).currentlyFocusedInput?.() ||
        (TextInput as any).State?.currentlyFocusedInput?.();

      const backAction = () => {
        const currentlyFocused = currentlyFocusedInput();
        if (currentlyFocused || Keyboard.isVisible()) {
          (currentlyFocused as any)?.blur?.();
          Keyboard.dismiss();
          if (!isTV) setSearchFocused(false);
          return true;
        }
        // Touch devices have no other way out of the search panel, and the tab
        // navigator would otherwise take the press.
        if (!isTV) {
          if (searchFocused) {
            setSearchFocused(false);
            return true;
          }
          if (searching) {
            setSearchQuery('');
            return true;
          }
          return false;
        }
        const fallbackTab = getVisibleNavigationTabs(
          navigationTabOrder,
          hiddenNavigationTabs,
        ).find(tab => tab !== 'SettingsStack');
        if (isTV) {
          if (!fallbackTab) return false;
          tabNavigation.navigate(fallbackTab);
          return true;
        }
        if (navigation.canGoBack()) {
          navigation.goBack();
          return true;
        }
        if (!fallbackTab) return false;
        tabNavigation.navigate(fallbackTab);
        return true;
      };
      const backHandler = BackHandler.addEventListener(
        'hardwareBackPress',
        backAction,
      );
      return () => {
        backHandler.remove();
        setSearchFocused(false);
      };
    }, [
      hiddenNavigationTabs,
      isTV,
      navigation,
      navigationTabOrder,
      searching,
      searchFocused,
      tabNavigation,
    ]),
  );

  const providersList = useMemo(
    () =>
      installedProviders.map((item, index) => (
        <ProviderItem
          key={item.value}
          item={item}
          isSelected={provider.value === item.value}
          isFirst={index === 0}
          isLast={index === installedProviders.length - 1}
          colors={colors}
          onSelect={handleProviderSelect}
        />
      )),
    [installedProviders, provider.value, colors, handleProviderSelect],
  );

  return (
    <ScreenSafeArea
      className="bg-m3-background"
      {...(Platform.OS === 'ios' && !isTV
        ? {edges: ['left', 'right'] as const}
        : {})}>
      <TVFocusGuide
        autoFocus={true}
        trapFocusUp={true}
        trapFocusRight={true}
        trapFocusDown={true}
        style={{flex: 1}}>
        <ScrollView
          focusable={false}
          accessible={false}
          className="h-full w-full"
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          bounces={true}
          overScrollMode="always"
          onScroll={handleTopBlurScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingTop: (isTV ? 15 : 0) + (Platform.OS === 'ios' && !isTV ? top : 0),
            paddingBottom: 36 + floatingTabBarInset,
            flexGrow: 1,
          }}>
          <View style={{padding: isTV ? 20 : 16}}>
            <AppText
              role="headlineLargeEmphasized"
              className="mb-6 text-m3-on-background"
              style={isTV ? undefined : [screenHeading, {paddingTop: 46}]}>
              Settings
            </AppText>

            {isTV ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  marginBottom: 20,
                }}>
                <View style={{flex: 1}}>
                  <SearchField
                    ref={searchFieldRef}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    onSubmit={saveSearch}
                    onFocusChange={focused => setSearchFocused(focused)}
                    placeholder="Search settings"
                    hasTVPreferredFocus={false}
                  />
                </View>
                {searchQuery.length > 0 && (
                  <TVFocusable
                    accessibilityLabel="Clear settings search"
                    accessibilityRole="button"
                    borderRadius={22}
                    onPress={() => {
                      setSearchQuery('');
                      searchFieldRef.current?.focus();
                    }}
                    style={{
                      alignItems: 'center',
                      backgroundColor: colors.surfaceContainerHigh,
                      borderRadius: 22,
                      height: 48,
                      justifyContent: 'center',
                      width: 48,
                    }}>
                    <MaterialIcons
                      name="close"
                      size={22}
                      color={colors.onSurfaceVariant}
                    />
                  </TVFocusable>
                )}
              </View>
            ) : (
              <View style={{marginBottom: 20}}>
                <SearchField
                  ref={searchFieldRef}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmit={saveSearch}
                  onClear={() => {
                    setSearchQuery('');
                    searchFieldRef.current?.blur();
                    setSearchFocused(false);
                    Keyboard.dismiss();
                  }}
                  onFocusChange={setSearchFocused}
                  placeholder="Search settings"
                />
              </View>
            )}
            {searching ? (
              results.length > 0 ? (
                <SettingsSection title="Search results">
                  {results.map((result, index) => result.route === 'Settings' ? (
                    <DnsPreference key={result.label} />
                  ) : (
                    <SettingsRow
                      key={result.label}
                      title={result.label}
                      description={result.page}
                      divider={index < results.length - 1}
                      onPress={() => {
                        saveSearch();
                        Keyboard.dismiss();
                        switch (result.route) {
                          case 'Settings':
                          case 'Extensions':
                          case 'HomeStack':
                          case 'FeedStack':
                          case 'SearchStack':
                          case 'WatchListStack':
                          case 'DownloadsStack':
                          case 'PlayerControlSettings':
                            navigation.navigate(result.route);
                            break;
                          default:
                            navigation.navigate(result.route, {setting: result.target ?? (result.label === result.page || result.page === 'Vega' ? undefined : result.label)});
                        }
                      }}
                    />
                  ))}
                </SettingsSection>
              ) : (
                <AppText
                  role="bodyMedium"
                  style={{color: colors.onSurfaceVariant}}>
                  No matching settings
                </AppText>
              )
            ) : searchFocused && searchHistory.length > 0 ? (
              <>
                <SettingsSection title="Recent searches">
                  {searchHistory.map((query, index) => (
                    <SettingsRow
                      key={query}
                      title={query}
                      icon="history"
                      divider={index < searchHistory.length - 1}
                      onPress={() => {
                        setSearchQuery(query);
                        Keyboard.dismiss();
                      }}
                    />
                  ))}
                </SettingsSection>
                <View style={{alignItems: 'center'}}>
                  <Button
                    variant="text"
                    onPress={() => {
                      settingsStorage.setSettingsSearchHistory([]);
                      setSearchHistory([]);
                      if (isTV) searchFieldRef.current?.focus();
                    }}>
                    Clear search history
                  </Button>
                </View>
              </>
            ) : (
              <>
                <View className="mb-6">
                  <AppText
                    role="labelLarge"
                    className="mb-3"
                    style={{color: colors.onSurfaceVariant}}>
                    Content Provider
                  </AppText>
                  <View
                    style={{
                      backgroundColor: isTV ? colors.surfaceContainerLow : 'transparent',
                      borderRadius: isTV ? 24 : 0,
                      height: isTV ? 116 : 44,
                      justifyContent: 'center',
                    }}>
                    <ScrollView
                      horizontal
                      nestedScrollEnabled
                      focusable={false}
                      accessible={false}
                      showsHorizontalScrollIndicator={false}
                      style={{flexGrow: 0}}
                      contentContainerStyle={{
                        alignItems: 'center',
                        paddingHorizontal: isTV ? 10 : 0,
                      }}>
                      <View
                        style={{flexDirection: 'row', alignItems: 'center'}}>
                        {providersList}
                      </View>
                      {installedProviders.length === 0 && (
                        <AppText
                          role="bodyMedium"
                          style={{color: colors.onSurfaceVariant}}>
                          No providers installed
                        </AppText>
                      )}
                    </ScrollView>
                  </View>
                </View>
                {hiddenTabs.length > 0 && (
                  <SettingsSection title="Navigation">
                    {hiddenTabs.map((tabId, index) => {
                      const meta = NAVIGATION_TAB_META[tabId];
                      return (
                        <SettingsRow
                          key={tabId}
                          title={meta.label}
                          description={meta.settingsDescription}
                          icon={meta.icon}
                          divider={index < hiddenTabs.length - 1}
                          onPress={() => navigation.navigate(tabId)}
                        />
                      );
                    })}
                  </SettingsSection>
                )}

                <SettingsSection title="Accounts">
                  <SettingsRow
                    title="Social & Tracking"
                    description={discordSupported ? "Trakt, MyAnimeList, AniList and Discord Rich Presence" : "Trakt, MyAnimeList and AniList"}
                    icon="broadcast"
                    divider={false}
                    onPress={() => navigation.navigate('DiscordPresence')}
                  />
                </SettingsSection>
                {!isTV ? (
                  <>
                    <SettingsChoices
                      rows={[
                        {
                          label: 'Downloads',
                          glyph: 'downloadSetting',
                          icon: 'download-circle-outline',
                          open: () => navigation.navigate('DownloadsStack'),
                        },
                        {
                          label: 'Playback',
                          glyph: 'playback',
                          icon: 'play-circle-outline',
                          open: () => navigation.navigate('PlayerSettings'),
                        },
                        {
                          label: 'Content Preferences',
                          glyph: 'preferences',
                          icon: 'tune-variant',
                          open: () => navigation.navigate('Preferences'),
                        },
                        {
                          label: 'Appearance',
                          glyph: 'appearance',
                          icon: 'brush',
                          open: () => navigation.navigate('Appearance'),
                        },
                        {
                          label: 'Provider Manager',
                          glyph: 'providers',
                          icon: 'puzzle-outline',
                          open: () => navigation.navigate('Extensions'),
                        },
                        {
                          label: 'Subtitles',
                          glyph: 'subtitles',
                          icon: 'subtitles-outline',
                          open: () =>
                            navigation.navigate('SubTitlesPreferences'),
                        },
                        {
                          label: 'Followed shows',
                          glyph: 'follow',
                          icon: 'bell-outline',
                          open: () => navigation.navigate('FollowedShows'),
                        },
                        {
                          label: 'Storage and Backup',
                          glyph: 'data',
                          icon: 'database-outline',
                          open: () => navigation.navigate('DataManagement'),
                        },
                        {
                          label: isPlayStore ? 'About Vega' : 'About & updates',
                          glyph: 'about',
                          icon: 'information-outline',
                          open: () => navigation.navigate('About'),
                        },
                      ]}
                    />
                    <SettingsSection title="Network">
                      {networkReady ? (
                        <DnsPreference />
                      ) : (
                        <View style={{height: 52}} />
                      )}
                    </SettingsSection>
                    <GitHubStarButton primary={colors.primary} />
                  </>
                ) : (
                  <>
                    <SettingsSection title="Provider tools">
                      <SettingsRow
                        ref={providerManagerRowRef}
                        hasTVPreferredFocus={
                          isTV && installedProviders.length === 0
                        }
                        title="Provider Manager"
                        description="Install, update, and test provider extensions"
                        icon="puzzle-outline"
                        divider={false}
                        onPress={() => navigation.navigate('Extensions')}
                      />
                    </SettingsSection>

                    <SettingsSection title="Network">
                      {networkReady ? (
                        <DnsPreference />
                      ) : (
                        <View style={{height: 520}} />
                      )}
                    </SettingsSection>

                    <SettingsSection title="Updates">
                      <SettingsRow
                        title="Followed shows"
                        description={followedShowsDescription}
                        icon="bell-outline"
                        divider={false}
                        onPress={() => navigation.navigate('FollowedShows')}
                      />
                    </SettingsSection>

                    <SettingsSection title="Options">
                      <SettingsRow
                        title="Appearance"
                        description="Theme mode, background, colors, and layout"
                        icon="palette-outline"
                        onPress={() => navigation.navigate('Appearance')}
                      />
                      <SettingsRow
                        title="Player settings"
                        description="Playback controls, subtitles, and gestures"
                        icon="play-circle-outline"
                        onPress={() => navigation.navigate('PlayerSettings')}
                      />
                      <SettingsRow
                        title="Preferences"
                        description="Downloads, search, and app behavior"
                        icon="tune-variant"
                        divider={false}
                        onPress={() => navigation.navigate('Preferences')}
                      />
                    </SettingsSection>

                    <SettingsSection title="Data Management">
                      <SettingsRow
                        title="Data management"
                        description="Backups, cache, watch progress, and sync"
                        icon="database-outline"
                        divider={false}
                        onPress={() => navigation.navigate('DataManagement')}
                      />
                    </SettingsSection>

                    <SettingsSection title="Vega">
                      <SettingsRow
                        title={isPlayStore ? 'About Vega' : 'About & updates'}
                        description={
                          isPlayStore
                            ? 'Version and app details'
                            : 'Version, updates, and diagnostics'
                        }
                        icon="information-outline"
                        onPress={() => navigation.navigate('About')}
                      />
                      <GitHubStarButton primary={colors.primary} />
                    </SettingsSection>
                  </>
                )}
              </>
            )}
          </View>
        </ScrollView>
        {blurElement}
        {!isTV && (
          <View style={{position: 'absolute', left: 14, top: Platform.OS === 'ios' ? top + 2 : 2, zIndex: 12}}>
            <RoundAction
              solid
              icon="chevron-left"
              label="Back"
              size={48}
              onPress={() => {
                if (navigation.canGoBack()) navigation.goBack();
                else tabNavigation.navigate('HomeStack');
              }}
            />
          </View>
        )}
      </TVFocusGuide>
    </ScreenSafeArea>
  );
};

export default Settings;
