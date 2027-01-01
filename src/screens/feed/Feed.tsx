import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useQueryClient} from '@tanstack/react-query';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BackHandler,
  FlatList,
  Platform,
  RefreshControl,
  UIManager,
  useWindowDimensions,
  View,
  findNodeHandle,
  type ViewToken,
} from 'react-native';
import ReactNativeHapticFeedback, {
  HapticFeedbackTypes,
} from 'react-native-haptic-feedback';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {FeedStackParamList} from '../../App';
import ContinueWatching from '../../components/ContinueWatching';
import AddCatalogModal, {
  type AddCatalogDbService,
} from '../../components/feed/AddCatalogModal';
import CatalogEditorModal from '../../components/feed/CatalogEditorModal';
import FeedCatalogRow from '../../components/feed/FeedCatalogRow';
import FeedEmptyState from '../../components/feed/FeedEmptyState';
import FeedHero from '../../components/feed/FeedHero';
import {
  chunkSearchItems,
  FeedTmdbSearchGridRow,
  FeedTmdbSearchStatus,
} from '../../components/feed/FeedTmdbSearchViews';
import FeedTitleModals from '../../components/feed/FeedTitleModals';
import ManageFeedModal from '../../components/feed/ManageFeedModal';
import {useFeedTitleActions} from '../../components/feed/useFeedTitleActions';
import {useFeedTmdbSearch} from '../../components/feed/useFeedTmdbSearch';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import FocusedStatusBar from '../../components/ui/FocusedStatusBar';
import SearchDialog from '../../components/SearchDialog';
import StatusBarScrim from '../../components/ui/StatusBarScrim';
import AppText from '../../components/ui/Text';
import {CalendarPage, FeedPager, FeedTabs, useFeedPages} from '../../components/feed/FeedTabs';
import ReleaseCalendar from '../../components/feed/ReleaseCalendar';
import {
  clearFeedHeroCache,
  useFeedHeroItems,
} from '../../lib/feed/feedHeroApi';
import type {
  FeedCatalog,
  FeedCatalogDraft,
  FeedItem,
} from '../../lib/feed/feedTypes';
import {useFeedPersonalTrackingSync} from '../../lib/feed/useFeedCatalog';
import {navigateToSettingsScreen} from '../../lib/navigation/navigationTabs';
import {settingsStorage} from '../../lib/storage';
import {isTV} from '../../lib/tv';
import {tvScrollAnimationEnabled} from '../../lib/tv/performance';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useContentStore from '../../lib/zustand/contentStore';
import useFeedStore from '../../lib/zustand/feedStore';
import useNavigationPreferencesStore from '../../lib/zustand/navigationPreferencesStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';
import {useThemeBackdrop} from '../../theme/ThemeBackdropContext';

const INITIAL_ACTIVE_ROWS = isTV ? 4 : 3;

type FeedListRow =
  | {kind: 'catalog'; catalog: FeedCatalog; index: number}
  | {kind: 'search-row'; key: string; items: FeedItem[]};

const Feed = () => {
  const insets = useSafeAreaInsets();
  const colors = useM3Colors();
  const ThemeBackdrop = useThemeBackdrop();
  const lightSurface = isLightHex(colors?.background);
  const statusBarStyle = lightSurface ? 'dark' : 'light';
  const floatingTabBarInset = useFloatingTabBarInset();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth} = useWindowDimensions();
  const navigation =
    useNavigation<NativeStackNavigationProp<FeedStackParamList>>();
  const queryClient = useQueryClient();

  const catalogs = useFeedStore(state => state.catalogs);
  const showHero = useFeedStore(state => state.showHero);
  const showSearch = useFeedStore(state => state.showSearch);
  const addCatalog = useFeedStore(state => state.addCatalog);
  const updateCatalog = useFeedStore(state => state.updateCatalog);
  const restoreDefaults = useFeedStore(state => state.restoreDefaults);
  const installedProviders = useContentStore(state => state.installedProviders);
  const hideAdult = useNavigationPreferencesStore(state => state.hideAdultProviders);
  const showContinueWatching = useNavigationPreferencesStore(state => state.showContinueWatching);

  const visibleCatalogs = useMemo(
    () =>
      catalogs.filter(item => {
        if (item.hidden) return false;
        if (item.source.kind === 'library-continue-watching') return showContinueWatching;
        if (hideAdult && item.source.kind === 'provider-catalog') {
          const pv = item.source.providerValue;
          if (installedProviders.find(p => p.value === pv)?.adult === true) return false;
        }
        return true;
      }),
    [catalogs, hideAdult, installedProviders, showContinueWatching],
  );
  const trackingRev = useFeedPersonalTrackingSync();

  const [activatedIds, setActivatedIds] = useState<Set<string>>(() => new Set());
  const [refreshing, setRefreshing] = useState(false);
  const [heroRefreshCount, setHeroRefreshCount] = useState(0);
  const [addVisible, setAddVisible] = useState(false);
  const [manageVisible, setManageVisible] = useState(false);
  const [editingCatalog, setEditingCatalog] = useState<FeedCatalog>();
  const [draftCatalog, setDraftCatalog] = useState<FeedCatalogDraft>();
  const [publicImportService, setPublicImportService] =
    useState<AddCatalogDbService>();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [heroVisible, setHeroVisible] = useState(true);
  const [statusBarScrimVisible, setStatusBarScrimVisible] = useState(false);

  const searchBtnRef = useRef<View | null>(null);
  const clearBtnRef = useRef<View | null>(null);
  const calendarBtnRef = useRef<View | null>(null);
  const manageBtnRef = useRef<View | null>(null);
  const [searchBtnHandle, setSearchBtnHandle] = useState<number | null>(null);
  const [clearBtnHandle, setClearBtnHandle] = useState<number | null>(null);
  const [calendarBtnHandle, setCalendarBtnHandle] = useState<number | null>(null);
  const [manageBtnHandle, setManageBtnHandle] = useState<number | null>(null);
  const [watchNowHandle, setWatchNowHandle] = useState<number | null>(null);

  const bindHandle = useCallback(
    (
      targetRef: React.MutableRefObject<View | null>,
      setter: React.Dispatch<React.SetStateAction<number | null>>,
    ) =>
      (node: View | null) => {
        targetRef.current = node;
        if (!isTV) return;
        const handle = node ? findNodeHandle(node) : null;
        setter(prev => (prev === handle ? prev : handle));
      },
    [],
  );
  const setSearchBtnRef = useMemo(
    () => bindHandle(searchBtnRef, setSearchBtnHandle),
    [bindHandle],
  );
  const setClearBtnRef = useMemo(
    () => bindHandle(clearBtnRef, setClearBtnHandle),
    [bindHandle],
  );
  const setCalendarBtnRef = useMemo(
    () => bindHandle(calendarBtnRef, setCalendarBtnHandle),
    [bindHandle],
  );
  const setManageBtnRef = useMemo(
    () => bindHandle(manageBtnRef, setManageBtnHandle),
    [bindHandle],
  );
  const topFocusNode =
    (showSearch ? searchBtnHandle : null) ??
    calendarBtnHandle ??
    manageBtnHandle ??
    undefined;

  const flatListRef = useRef<FlatList<FeedListRow>>(null);
  const titleActions = useFeedTitleActions(navigation);

  useEffect(() => {
    if (!showSearch) {
      setSearchOpen(false);
      setSearchQuery('');
    }
  }, [showSearch]);

  const wasSearchOpenRef = useRef(false);
  useEffect(() => {
    if (!isTV) return;
    if (wasSearchOpenRef.current && !searchOpen) {
      wasSearchOpenRef.current = false;
      const timer = setTimeout(() => {
        const handle = searchBtnRef.current
          ? findNodeHandle(searchBtnRef.current)
          : null;
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 70);
      return () => clearTimeout(timer);
    }
    wasSearchOpenRef.current = searchOpen;
  }, [searchOpen]);

  const isSearching = showSearch && searchQuery.trim().length > 0;
  const heroOverlayMode = showHero && !isSearching;
  const [pageWidth, setPageWidth] = useState(screenWidth);
  const pages = useFeedPages(pageWidth, !isTV && !isSearching);
  const {calendar, select, gesture} = pages;

  const wasCalendarOpenRef = useRef(false);
  useEffect(() => {
    if (!isTV) return;
    if (wasCalendarOpenRef.current && !calendar) {
      wasCalendarOpenRef.current = false;
      const timer = setTimeout(() => {
        const handle = calendarBtnRef.current
          ? findNodeHandle(calendarBtnRef.current)
          : null;
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 70);
      return () => clearTimeout(timer);
    }
    wasCalendarOpenRef.current = calendar;
  }, [calendar]);

  useFocusEffect(
    useCallback(() => {
      if (!calendar && (!isTV || !isSearching)) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (calendar) select(false);
        else setSearchQuery('');
        return true;
      });
      return () => sub.remove();
    }, [calendar, isSearching, select]),
  );
  const tmdbSearch = useFeedTmdbSearch(showSearch, searchQuery);

  const wasSearchingRef = useRef(false);
  useEffect(() => {
    if (isSearching && !wasSearchingRef.current) {
      flatListRef.current?.scrollToOffset({offset: 0, animated: false});
    }
    wasSearchingRef.current = isSearching;
  }, [isSearching]);

  const {items: heroItems, loading: loadingHeroPool} = useFeedHeroItems(
    heroOverlayMode,
    visibleCatalogs,
    trackingRev,
    heroRefreshCount,
  );

  const triggerClick = useCallback(() => {
    if (settingsStorage?.isHapticFeedbackEnabled?.()) {
      ReactNativeHapticFeedback.trigger(HapticFeedbackTypes.effectClick, {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  }, []);

  const viewabilityConfig = useRef({itemVisiblePercentThreshold: 10}).current;
  const onViewableItemsChanged = useRef(
    ({viewableItems}: {viewableItems: ViewToken[]}) => {
      if (!viewableItems.length) return;
      setActivatedIds(prev => {
        let changed = false;
        const next = new Set(prev);
        for (const token of viewableItems) {
          const row = token.item as FeedListRow | FeedCatalog | undefined;
          const id =
            row && 'kind' in row
              ? row.kind === 'catalog'
                ? row.catalog.id
                : undefined
              : row?.id;
          if (id && !next.has(id)) {
            next.add(id);
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
  ).current;

  const handleRefresh = useCallback(() => {
    setRefreshing(true);
    clearFeedHeroCache();
    setHeroRefreshCount(count => count + 1);
    const refreshPromise = isSearching
      ? tmdbSearch.refetch()
      : queryClient.refetchQueries({queryKey: ['feed-catalog'], type: 'active'});
    Promise.race([
      refreshPromise,
      new Promise(resolve => setTimeout(resolve, 10000)),
    ])
      .catch(() => {})
      .then(() => {
        setRefreshing(false);
      });
  }, [isSearching, queryClient, tmdbSearch]);

  const openPreferences = useCallback(() => {
    navigateToSettingsScreen(navigation, 'Preferences');
  }, [navigation]);

  const openSocialTracking = useCallback(() => {
    navigateToSettingsScreen(navigation, 'DiscordPresence');
  }, [navigation]);

  const openExtensions = useCallback(() => {
    navigateToSettingsScreen(navigation, 'Extensions');
  }, [navigation]);

  const openCatalog = useCallback(
    (catalog: FeedCatalog) => {
      navigation.navigate('FeedCatalog', {catalogId: catalog.id});
    },
    [navigation],
  );

  const headerHorizontal = isTV ? 48 : 20;
  const searchPadding = headerHorizontal;
  const searchSpacing = isTV ? 16 : 10;
  const searchAvailableWidth = Math.max(200, screenWidth - searchPadding * 2);
  const searchTargetWidth = isTV ? 160 : 104;
  const searchCols = Math.max(
    1,
    Math.floor((searchAvailableWidth + searchSpacing) / (searchTargetWidth + searchSpacing)),
  );
  const searchItemWidth =
    (searchAvailableWidth - searchSpacing * (searchCols - 1)) / searchCols;

  const listData = useMemo<FeedListRow[]>(() => {
    if (isSearching) {
      return chunkSearchItems(tmdbSearch.items, searchCols).map((items, index) => ({
        kind: 'search-row',
        key: `search:${index}:${items.map(i => i.key).join('|')}`,
        items,
      }));
    }
    return visibleCatalogs.map((catalog, index) => ({
      kind: 'catalog',
      catalog,
      index,
    }));
  }, [isSearching, searchCols, tmdbSearch.items, visibleCatalogs]);

  const renderRow = useCallback(
    ({item}: {item: FeedListRow}) => {
      if (item.kind === 'search-row') {
        return (
          <FeedTmdbSearchGridRow
            items={item.items}
            itemWidth={searchItemWidth}
            itemSpacing={searchSpacing}
            horizontalInset={searchPadding}
            getCardDisplay={titleActions.getCardDisplay}
            onPressItem={titleActions.handleItemPress}
            onMenuItem={titleActions.handleItemMenu}
          />
        );
      }
      const nextFocusUp = item.index === 0 && !heroOverlayMode ? topFocusNode : undefined;
      if (item.catalog.source.kind === 'library-continue-watching') {
        return (
          <ContinueWatching
            feed={{title: item.catalog.name, pageGesture: gesture, nextFocusUp}}
          />
        );
      }
      return (
        <FeedCatalogRow
          pageGesture={gesture}
          catalog={item.catalog}
          enabled={item.index < INITIAL_ACTIVE_ROWS || activatedIds.has(item.catalog.id)}
          trackingRev={trackingRev}
          nextFocusUp={nextFocusUp}
          getCardDisplay={titleActions.getCardDisplay}
          onOpenCatalog={openCatalog}
          onPressItem={titleActions.handleItemPress}
          onMenuItem={titleActions.handleItemMenu}
          onOpenPreferences={openPreferences}
          onOpenSocialTracking={openSocialTracking}
          onOpenExtensions={openExtensions}
        />
      );
    },
    [
      activatedIds,
      gesture,
      heroOverlayMode,
      openCatalog,
      openExtensions,
      openPreferences,
      openSocialTracking,
      searchItemWidth,
      searchPadding,
      searchSpacing,
      titleActions.getCardDisplay,
      titleActions.handleItemPress,
      titleActions.handleItemMenu,
      topFocusNode,
      trackingRev,
    ],
  );

  const handleScroll = useCallback(
    (event: any) => {
      if (!showHero) return;
      const offsetY = event.nativeEvent?.contentOffset?.y ?? 0;
      setStatusBarScrimVisible(offsetY > 12);
      setHeroVisible(offsetY < 410);
    },
    [showHero],
  );

  const modalPaused =
    searchOpen ||
    addVisible ||
    manageVisible ||
    Boolean(editingCatalog || draftCatalog || publicImportService) ||
    Boolean(titleActions.modalProps.attachTarget) ||
    Boolean(titleActions.modalProps.menuTarget) ||
    Boolean(titleActions.modalProps.saveDialogItem);

  const headerTopPadding = isTV ? 20 : heroOverlayMode ? insets.top + 8 : 2;

  const overlayHeader = heroOverlayMode && !calendar;
  const headerButtonBg = overlayHeader
    ? 'rgba(0, 0, 0, 0.42)'
    : colors.surfaceContainerHigh;
  const headerIconColor = overlayHeader ? '#FFFFFF' : colors.primary;

  const headerButtonSize = isTV ? 48 : 38;
  const headerButtonRadius = headerButtonSize / 2;
  const headerIconSize = isTV ? 26 : 20;

  const headerAction = (
    icon: 'magnify' | 'calendar-month-outline' | 'tune' | 'arrow-left',
    label: string,
    onPress: () => void,
    focusConfig?: {
      ref?: (node: View | null) => void;
      onLayout?: () => void;
      nextFocusUp?: number;
      nextFocusRight?: number;
      nextFocusLeft?: number;
      nextFocusDown?: number;
    },
  ) => (
    <TVFocusable
      ref={focusConfig?.ref}
      onLayout={focusConfig?.onLayout}
      nextFocusUp={focusConfig?.nextFocusUp}
      nextFocusRight={focusConfig?.nextFocusRight}
      nextFocusLeft={focusConfig?.nextFocusLeft}
      nextFocusDown={focusConfig?.nextFocusDown}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        triggerClick();
        onPress();
      }}
      borderRadius={headerButtonRadius}
      focusScale={1.06}
      focusBorderColor={focusBorderColor}
      style={{
        width: headerButtonSize,
        height: headerButtonSize,
        borderRadius: headerButtonRadius,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: headerButtonBg,
      }}>
      <MaterialCommunityIcons name={icon} size={headerIconSize} color={headerIconColor} />
    </TVFocusable>
  );

  const headerBar = (
    <View
      pointerEvents="box-none"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 12,
        paddingHorizontal: headerHorizontal,
        paddingTop: headerTopPadding,
        paddingBottom: 6,
        ...(heroOverlayMode
          ? {position: 'absolute', top: 0, left: 0, right: 0, zIndex: 30}
          : {}),
      }}>
      {!isTV && !isSearching && !heroOverlayMode && (
        <View style={{flex: 1}}>
          <FeedTabs pages={pages} />
        </View>
      )}
      {isTV && !showHero && !showSearch && (
        <AppText
          role="headlineLargeEmphasized"
          numberOfLines={1}
          style={{flex: 1, color: colors.onBackground}}>
          Feed
        </AppText>
      )}
      {!calendar && showSearch && (
        <View style={{flex: isTV || isSearching ? 1 : undefined, flexDirection: 'row', alignItems: 'center', gap: 8}}>
          {headerAction('magnify', 'Search TMDB', () => setSearchOpen(true), {
            ref: setSearchBtnRef,
            onLayout: () => {
              if (!isTV) return;
              const h = searchBtnRef.current
                ? findNodeHandle(searchBtnRef.current)
                : null;
              setSearchBtnHandle(prev => (prev === h ? prev : h));
            },
            nextFocusUp: searchBtnHandle ?? undefined,
            nextFocusRight:
              (isSearching
                ? clearBtnHandle
                : isTV
                  ? (calendarBtnHandle ?? manageBtnHandle)
                  : manageBtnHandle) ?? undefined,
            nextFocusDown: heroOverlayMode ? (watchNowHandle ?? undefined) : undefined,
          })}
          {isSearching && (
            <>
              <AppText role="titleMedium" numberOfLines={1} style={{flex: 1, color: colors.onBackground}}>
                {searchQuery}
              </AppText>
              <TVFocusable
                ref={setClearBtnRef}
                onLayout={() => {
                  if (!isTV) return;
                  const h = clearBtnRef.current
                    ? findNodeHandle(clearBtnRef.current)
                    : null;
                  setClearBtnHandle(prev => (prev === h ? prev : h));
                }}
                nextFocusUp={clearBtnHandle ?? undefined}
                nextFocusLeft={searchBtnHandle ?? undefined}
                nextFocusRight={manageBtnHandle ?? undefined}
                accessibilityRole="button"
                accessibilityLabel="Clear results"
                borderRadius={headerButtonRadius}
                onPress={() => setSearchQuery('')}
                style={{width: headerButtonSize, height: headerButtonSize, alignItems: 'center', justifyContent: 'center'}}>
                <MaterialCommunityIcons name="close" size={headerIconSize} color={headerIconColor} />
              </TVFocusable>
            </>
          )}
        </View>
      )}
      {isTV && !calendar && !isSearching && headerAction('calendar-month-outline', 'Release calendar', () => select(true), {
        ref: setCalendarBtnRef,
        onLayout: () => {
          const h = calendarBtnRef.current
            ? findNodeHandle(calendarBtnRef.current)
            : null;
          setCalendarBtnHandle(prev => (prev === h ? prev : h));
        },
        nextFocusUp: calendarBtnHandle ?? undefined,
        nextFocusRight: manageBtnHandle ?? undefined,
        nextFocusLeft: (showSearch ? searchBtnHandle : undefined) ?? undefined,
        nextFocusDown: heroOverlayMode ? (watchNowHandle ?? undefined) : undefined,
      })}
      {!calendar && headerAction('tune', 'Manage catalogs', () => setManageVisible(true), {
        ref: setManageBtnRef,
        onLayout: () => {
          if (!isTV) return;
          const h = manageBtnRef.current
            ? findNodeHandle(manageBtnRef.current)
            : null;
          setManageBtnHandle(prev => (prev === h ? prev : h));
        },
        nextFocusUp: manageBtnHandle ?? undefined,
        nextFocusRight: manageBtnHandle ?? undefined,
        nextFocusLeft:
          (isSearching
            ? clearBtnHandle
            : isTV
              ? (calendarBtnHandle ?? (showSearch ? searchBtnHandle : undefined))
              : showSearch
                ? searchBtnHandle
                : undefined) ?? undefined,
        nextFocusDown: heroOverlayMode ? (watchNowHandle ?? undefined) : undefined,
      })}
    </View>
  );

  const listHeader = (
    <View>
      {heroOverlayMode && (
        <View>
          <FeedHero
            pageGesture={gesture}
            items={heroItems}
            loadingPool={loadingHeroPool}
            isVisible={heroVisible && !calendar}
            paused={modalPaused || calendar}
            topFocusNode={topFocusNode}
            onWatchNowNode={setWatchNowHandle}
            onPressItem={titleActions.handleItemPress}
          />
        </View>
      )}
      {(isTV || heroOverlayMode) && headerBar}
    </View>
  );

  const listFooter = useMemo(() => {
    if (isSearching) {
      return (
        <FeedTmdbSearchStatus
          query={tmdbSearch.debouncedQuery}
          isLoading={tmdbSearch.isLoading}
          isFetchingNextPage={tmdbSearch.isFetchingNextPage}
          hasItems={tmdbSearch.items.length > 0}
          error={tmdbSearch.error}
          horizontalInset={searchPadding}
          onRetry={() => {
            tmdbSearch.refetch().catch(() => {});
          }}
          onOpenPreferences={openPreferences}
        />
      );
    }
    if (visibleCatalogs.length === 0) {
      return (
        <FeedEmptyState
          hasHiddenCatalogs={catalogs.length > 0}
          onAddCatalog={() => setAddVisible(true)}
          onManageCatalogs={() => setManageVisible(true)}
          onRestoreDefaults={restoreDefaults}
        />
      );
    }
    return null;
  }, [
    catalogs.length,
    isSearching,
    openPreferences,
    restoreDefaults,
    searchPadding,
    tmdbSearch,
    visibleCatalogs.length,
  ]);

  return (
    <TVFocusGuide
      trapFocusRight
      trapFocusDown
      trapFocusUp
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: isTV || heroOverlayMode ? 0 : insets.top,
      }}>
      <ThemeBackdrop />
      <FocusedStatusBar
        style={
          heroOverlayMode && !calendar
            ? lightSurface && statusBarScrimVisible
              ? 'dark'
              : 'light'
            : statusBarStyle
        }
      />
      {isTV && calendar ? (
        <TVFocusGuide autoFocus style={{flex: 1}}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 16,
              paddingHorizontal: headerHorizontal,
              paddingTop: 20,
              paddingBottom: 6,
            }}>
            {headerAction('arrow-left', 'Back to Feed', () => select(false))}
            <AppText
              role="headlineLargeEmphasized"
              numberOfLines={1}
              style={{flex: 1, color: colors.onBackground}}>
              Release Calendar
            </AppText>
          </View>
          <ReleaseCalendar
            active={calendar}
            bottom={floatingTabBarInset}
            onOpen={titleActions.handleItemPress}
          />
        </TVFocusGuide>
      ) : (
        <View
          onLayout={event => setPageWidth(event.nativeEvent.layout.width)}
          style={{flex: 1, overflow: 'hidden'}}>
          {!isTV && !heroOverlayMode && headerBar}
          <FeedPager pages={pages} width={pageWidth}>
            <View
              style={{width: pageWidth}}
              pointerEvents={calendar ? 'none' : 'auto'}
              accessibilityElementsHidden={calendar}
              importantForAccessibility={calendar ? 'no-hide-descendants' : 'auto'}>
              <FlatList
                ref={flatListRef}
                scrollAnimationEnabled={tvScrollAnimationEnabled}
                // Keep nested scroll handlers attached when the pager moves Feed offscreen.
                removeClippedSubviews={Platform.OS === 'android' && !isTV ? false : undefined}
                data={listData}
                renderItem={renderRow}
                keyExtractor={item =>
                  item.kind === 'catalog' ? item.catalog.id : item.key
                }
                viewabilityConfig={viewabilityConfig}
                onViewableItemsChanged={onViewableItemsChanged}
                onScroll={heroOverlayMode ? handleScroll : undefined}
                scrollEventThrottle={isTV ? 100 : 32}
                onEndReached={() => {
                  if (
                    isSearching &&
                    tmdbSearch.hasNextPage &&
                    !tmdbSearch.isFetchingNextPage
                  ) {
                    tmdbSearch.fetchNextPage().catch(() => {});
                  }
                }}
                onEndReachedThreshold={0.4}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                ListHeaderComponent={listHeader}
                ListFooterComponent={listFooter}
                contentContainerStyle={{
                  flexGrow: listData.length === 0 ? 1 : 0,
                  paddingBottom: 42 + floatingTabBarInset,
                }}
                refreshControl={
                  isTV ? undefined : (
                    <RefreshControl
                      colors={[colors.primary]}
                      progressBackgroundColor={colors.surfaceContainer}
                      progressViewOffset={
                        heroOverlayMode && Platform.OS === 'android'
                          ? insets.top
                          : 0
                      }
                      refreshing={refreshing}
                      onRefresh={handleRefresh}
                    />
                  )
                }
              />
            </View>
            {!isTV && (
              <CalendarPage visible={calendar}>
                <View
                  style={{
                    width: pageWidth,
                    paddingTop: heroOverlayMode ? insets.top : 0,
                  }}
                  pointerEvents={calendar ? 'auto' : 'none'}
                  accessibilityElementsHidden={!calendar}
                  importantForAccessibility={
                    calendar ? 'auto' : 'no-hide-descendants'
                  }>
                  {heroOverlayMode && (
                    <View
                      style={{
                        paddingHorizontal: headerHorizontal,
                        paddingTop: 2,
                        paddingBottom: 6,
                      }}>
                      <FeedTabs pages={pages} />
                    </View>
                  )}
                  <ReleaseCalendar
                    active={pages.active}
                    bottom={floatingTabBarInset}
                    onOpen={titleActions.handleItemPress}
                  />
                </View>
              </CalendarPage>
            )}
          </FeedPager>
        </View>
      )}

      {heroOverlayMode && !calendar && Platform.OS !== 'ios' && (
        <StatusBarScrim visible={statusBarScrimVisible} />
      )}

      {showSearch && searchOpen && (
        <SearchDialog
          placeholder="Search TMDB"
          initialQuery={searchQuery}
          onClose={() => setSearchOpen(false)}
          onSearch={setSearchQuery}
        />
      )}

      <AddCatalogModal
        visible={addVisible}
        canAddContinueWatching={
          showContinueWatching &&
          !catalogs.some(item => item.source.kind === 'library-continue-watching')
        }
        onClose={() => setAddVisible(false)}
        onOpenSocialTracking={openSocialTracking}
        onOpenExtensions={openExtensions}
        onSelectDraft={draft => {
          if (draft.source.kind === 'library-continue-watching') {
            addCatalog(draft);
            return;
          }
          setEditingCatalog(undefined);
          setPublicImportService(undefined);
          setDraftCatalog(draft);
        }}
        onSelectPublicImport={service => {
          setEditingCatalog(undefined);
          setDraftCatalog(undefined);
          setPublicImportService(service);
        }}
      />

      <CatalogEditorModal
        visible={Boolean(editingCatalog || draftCatalog || publicImportService)}
        editingCatalog={editingCatalog}
        draft={draftCatalog}
        publicImportService={publicImportService}
        onSaveEdit={(id, patch) => updateCatalog(id, patch)}
        onSaveNew={draft => addCatalog(draft)}
        onClose={() => {
          setEditingCatalog(undefined);
          setDraftCatalog(undefined);
          setPublicImportService(undefined);
        }}
      />

      <ManageFeedModal
        visible={manageVisible}
        onClose={() => setManageVisible(false)}
        onOpenAddCatalog={() => setAddVisible(true)}
        onEditCatalog={catalog => {
          setDraftCatalog(undefined);
          setPublicImportService(undefined);
          setEditingCatalog(catalog);
        }}
      />

      <FeedTitleModals {...titleActions.modalProps} />
    </TVFocusGuide>
  );
};

export default Feed;
