import React, {useCallback, useMemo, useRef, useState} from 'react';
import {
  Keyboard,
  Pressable,
  ScrollView,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {NativeStackNavigationProp, NativeStackScreenProps} from '@react-navigation/native-stack';
import {useNavigation} from '@react-navigation/native';
import {MaterialIcons} from '@expo/vector-icons';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import ScreenSafeArea from '../../components/ui/ScreenSafeArea';
import ProviderAdultBadge from '../../components/ProviderAdultBadge';
import ProviderIcon from '../../components/ProviderIcon';
import Button from '../../components/ui/Button';
import SearchField, {type SearchFieldRef} from '../../components/ui/SearchField';
import SettingsRow from '../../components/ui/SettingsRow';
import SettingsSection from '../../components/ui/SettingsSection';
import {useSettingsTopBlur} from '../../components/ui/SettingsTopBlur';
import AppText from '../../components/ui/Text';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';
import {
  useBrowsingProvider,
  useVisibleInstalledProviders,
} from '../../lib/hooks/useVisibleProviders';
import {getEpisodeUpdateIntervalLabel} from '../../lib/storage/FollowedShowsStorage';
import {ProviderExtension, settingsStorage} from '../../lib/storage';
import useContentStore from '../../lib/zustand/contentStore';
import useFollowedShowsStore from '../../lib/zustand/followedShowsStore';
import {accountBackendEnabled} from '../../lib/account/config';
import {
  getHiddenNavigationTabsInOrder,
  isNavigationTabHidden,
  NAVIGATION_TAB_META,
} from '../../lib/navigation/navigationTabs';
import useNavigationPreferencesStore from '../../lib/zustand/navigationPreferencesStore';
import useThemeStore from '../../lib/zustand/themeStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {SettingsStackParamList, TabStackParamList} from '../../App';
import AccountSettingsCard from './components/AccountSettingsCard';
import DnsPreference from './components/DnsPreference';
import GitHubStarButton from './components/GitHubStarButton';
import {searchSettings} from './settingsSearch';

type Props = NativeStackScreenProps<SettingsStackParamList, 'Settings'>;

const THEME_MODE_LABELS: Record<string, string> = {
  system: 'Automatic',
  auto: 'Automatic',
  dark: 'Dark',
  light: 'Light',
};

const Settings = ({navigation}: Props) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [searchHistory, setSearchHistory] = useState(() =>
    settingsStorage.getSettingsSearchHistory(),
  );
  const searchFieldRef = useRef<SearchFieldRef>(null);

  const colors = useM3Colors();
  const {top} = useSafeAreaInsets();
  const {onScroll: handleTopBlurScroll, blurElement} = useSettingsTopBlur();
  const floatingTabBarInset = useFloatingTabBarInset();
  const tabNavigation =
    useNavigation<NativeStackNavigationProp<TabStackParamList>>();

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
  const themeMode = useThemeStore(state => state.mode);
  const followedShowsCount = useFollowedShowsStore(state => state.shows.length);
  const followedUpdateInterval = useFollowedShowsStore(
    state => state.updateInterval,
  );
  const followedShowsDescription =
    followedShowsCount > 0
      ? `Updates ${getEpisodeUpdateIntervalLabel(followedUpdateInterval).toLowerCase()}`
      : `Automatic updates: ${getEpisodeUpdateIntervalLabel(followedUpdateInterval)}`;

  const searching = searchQuery.trim().length > 0;
  const results = useMemo(
    () =>
      searching
        ? searchSettings(searchQuery, {isTV: false, isPlayStore: true, isIOS: true})
        : [],
    [searchQuery, searching],
  );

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

  const handleProviderSelect = useCallback(
    (item: ProviderExtension) => {
      setProvider(item);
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
      tabNavigation.navigate('HomeStack');
    },
    [hiddenNavigationTabs, navigation, setProvider, tabNavigation],
  );

  return (
    <ScreenSafeArea className="bg-m3-background" edges={['left', 'right']}>
      <ScrollView
        className="h-full w-full"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        bounces
        onScroll={handleTopBlurScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingTop: 12 + top,
          paddingBottom: 24 + floatingTabBarInset,
          flexGrow: 1,
        }}>
        <View style={{paddingHorizontal: 16, paddingTop: 4}}>
          <AppText
            role="headlineLargeEmphasized"
            style={{color: colors.onBackground, marginBottom: 14}}>
            Settings
          </AppText>

          <View style={{marginBottom: 18}}>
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

          {searching ? (
            results.length > 0 ? (
              <SettingsSection title="Search results">
                {results.map((result, index) =>
                  result.route === 'Settings' ? (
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
                            navigation.navigate(result.route, {
                              setting:
                                result.target ??
                                (result.label === result.page ||
                                result.page === 'Vega'
                                  ? undefined
                                  : result.label),
                            });
                        }
                      }}
                    />
                  ),
                )}
              </SettingsSection>
            ) : (
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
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
                  }}>
                  Clear search history
                </Button>
              </View>
            </>
          ) : (
            <>
              {accountBackendEnabled && (
                <AccountSettingsCard onPress={() => navigation.navigate('AccountSync')} />
              )}

              {/* Content Provider at the top only, with Manage action in header */}
              <View style={{marginBottom: 22}}>
                <View
                  style={{
                    marginBottom: 8,
                    paddingHorizontal: 14,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}>
                  <AppText
                    role="labelMedium"
                    style={{
                      color: colors.onSurfaceVariant,
                      textTransform: 'uppercase',
                      letterSpacing: 0.5,
                      fontWeight: '600',
                    }}>
                    Content Provider
                  </AppText>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => navigation.navigate('Extensions')}
                    hitSlop={8}>
                    <AppText
                      role="labelLarge"
                      style={{color: colors.primary, fontWeight: '600'}}>
                      Manage ›
                    </AppText>
                  </Pressable>
                </View>

                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{
                    gap: 10,
                    paddingHorizontal: 2,
                    paddingVertical: 4,
                  }}>
                  {installedProviders.map(item => {
                    const isSelected = provider.value === item.value;
                    return (
                      <Pressable
                        key={item.value}
                        accessibilityRole="button"
                        onPress={() => handleProviderSelect(item)}>
                        {({pressed}) => (
                          <View
                            style={{
                              minWidth: 106,
                              height: 46,
                              paddingHorizontal: 14,
                              borderRadius: 14,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 8,
                              backgroundColor: isSelected
                                ? colors.secondaryContainer
                                : pressed
                                  ? colors.surfaceContainerHigh
                                  : colors.surfaceContainerLow,
                              borderWidth: isSelected ? 1.5 : 1,
                              borderColor: isSelected
                                ? colors.primary
                                : colors.outlineVariant,
                            }}>
                            <ProviderIcon
                              uri={item.icon}
                              name={item.display_name}
                              size={22}
                              background={
                                isSelected
                                  ? colors.primary
                                  : colors.surfaceContainerHigh
                              }
                              color={
                                isSelected
                                  ? colors.onPrimary
                                  : colors.onSurface
                              }
                            />
                            <AppText
                              numberOfLines={1}
                              role="labelLarge"
                              style={{
                                color: isSelected
                                  ? colors.onSecondaryContainer
                                  : colors.onSurface,
                                fontWeight: isSelected ? '700' : '500',
                              }}>
                              {item.display_name}
                            </AppText>
                            {item.adult === true ? <ProviderAdultBadge /> : null}
                            {isSelected ? (
                              <MaterialIcons
                                name="check-circle"
                                size={16}
                                color={colors.primary}
                              />
                            ) : null}
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                  {installedProviders.length === 0 ? (
                    <AppText
                      role="bodyMedium"
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                        color: colors.onSurfaceVariant,
                      }}>
                      No providers installed
                    </AppText>
                  ) : null}
                </ScrollView>
              </View>

              <SettingsSection title="Network">
                <DnsPreference />
              </SettingsSection>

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

              <SettingsSection title="Options">
                <SettingsRow title="Social & Tracking" description="Trakt, MyAnimeList and AniList" icon="broadcast"
                  onPress={() => navigation.navigate('DiscordPresence')} />
                <SettingsRow
                  title="Followed shows"
                  description={followedShowsDescription}
                  icon="bell-outline"
                  trailing={
                    followedShowsCount > 0 ? (
                      <AppText
                        role="bodyMedium"
                        style={{color: colors.onSurfaceVariant}}>
                        {followedShowsCount}
                      </AppText>
                    ) : undefined
                  }
                  onPress={() => navigation.navigate('FollowedShows')}
                />
                <SettingsRow
                  title="Appearance"
                  description="Theme mode, background, colors, and layout"
                  icon="palette-outline"
                  trailing={
                    <AppText
                      role="bodyMedium"
                      style={{color: colors.onSurfaceVariant}}>
                      {THEME_MODE_LABELS[themeMode] ?? 'Automatic'}
                    </AppText>
                  }
                  onPress={() => navigation.navigate('Appearance')}
                />
                <SettingsRow
                  title="Player settings"
                  description="Playback controls, subtitles, and gestures"
                  icon="play-circle-outline"
                  onPress={() => navigation.navigate('PlayerSettings')}
                />
                <SettingsRow
                  title="Data management"
                  description="Backups, cache, watch progress, and sync"
                  icon="database-outline"
                  onPress={() => navigation.navigate('DataManagement')}
                />
                <SettingsRow
                  title="Preferences"
                  description="Downloads, search, and app behavior"
                  icon="tune-variant"
                  divider={false}
                  onPress={() => navigation.navigate('Preferences')}
                />
              </SettingsSection>

              <SettingsSection title="Vega">
                <SettingsRow
                  title="About Vega"
                  description="Version and app details"
                  icon="information-outline"
                  onPress={() => navigation.navigate('About')}
                />
                <GitHubStarButton primary={colors.primary} />
              </SettingsSection>
            </>
          )}
        </View>
      </ScrollView>
      {blurElement}
    </ScreenSafeArea>
  );
};

export default Settings;
