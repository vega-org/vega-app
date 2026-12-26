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
import AddCatalogModal, {
  type AddCatalogDbService,
} from '../../components/feed/AddCatalogModal';
import CatalogEditorModal from '../../components/feed/CatalogEditorModal';
import FeedCatalogRow from '../../components/feed/FeedCatalogRow';
import FeedEmptyState from '../../components/feed/FeedEmptyState';
import FeedHero from '../../components/feed/FeedHero';
import FeedSetupBanner from '../../components/feed/FeedSetupBanner';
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
import AppText from '../../components/ui/Text';
import StatusBarScrim from '../../components/ui/StatusBarScrim';
import {
  clearFeedHeroCache,
  useFeedHeroItems,
} from '../../lib/feed/feedHeroApi';
import type {
  FeedCatalog,
  FeedCatalogDraft,
  FeedItem,
} from '../../lib/feed/feedTypes';
import {accountBackendEnabled} from '../../lib/account/config';
import {resolveLocalFeedDependencies} from '../../lib/account/categoryAdapters';
import usePersonalTrackingStore from '../../lib/account/personalTrackingStore';
import {trackers} from '../../lib/tracking/registry';
import useExternalListStore from '../../lib/zustand/externalListStore';
import useWatchListStore from '../../lib/zustand/watchListStore';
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

  const visibleCatalogs = useMemo(
    () =>
      catalogs.filter(item => {
        if (item.hidden) return false;
        if (hideAdult && item.source.kind === 'provider-catalog') {
          const pv = item.source.providerValue;
          if (installedProviders.find(p => p.value === pv)?.adult === true) return false;
        }
        return true;
      }),
    [catalogs, hideAdult, installedProviders],
  );
  const trackingRev = useFeedPersonalTrackingSync();
  const importedLists = useExternalListStore(state => state.importedLists);
  const collections = useWatchListStore(state => state.collections);
  const customLists = usePersonalTrackingStore(state => state.customLists);

  const resolvedCatalogs = useMemo(() => {
    const connectedAccounts: Partial<Record<'trakt' | 'anilist' | 'myanimelist', string>> = {};
    for (const tracker of trackers) {
      const account = tracker.account();
      if (
        account &&
        (tracker.id === 'trakt' ||
          tracker.id === 'anilist' ||
          tracker.id === 'myanimelist')
      ) {
        connectedAccounts[tracker.id] = account;
      }
    }
    return resolveLocalFeedDependencies(visibleCatalogs, {
      maxCatalogVersion: 1,
      installedProviders: installedProviders.map(p => ({
        sourceRef: p.source?.author || '',
        providerValue: p.value,
        enabled: !p.disabled,
      })),
      connectedAccounts,
      collectionIds: collections.map(c => c.id),
      importedListIds: importedLists.map(l => l.id),
      customListIds: Object.keys(customLists),
    });
  }, [visibleCatalogs, installedProviders, collections, importedLists, customLists, trackingRev]);

  const readyCatalogs = useMemo(
    () => resolvedCatalogs.filter(r => r.status === 'ready').map(r => r.catalog),
    [resolvedCatalogs],
  );
  const blockedCatalogs = useMemo(
    () => resolvedCatalogs.filter(r => r.status !== 'ready'),
    [resolvedCatalogs],
  );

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
  const manageBtnRef = useRef<View | null>(null);
  const [searchBtnHandle, setSearchBtnHandle] = useState<number | null>(null);
  const [clearBtnHandle, setClearBtnHandle] = useState<number | null>(null);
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
  const setManageBtnRef = useMemo(
    () => bindHandle(manageBtnRef, setManageBtnHandle),
    [bindHandle],
  );
  const topFocusNode = (showSearch ? searchBtnHandle : null) ?? manageBtnHandle ?? undefined;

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

  useFocusEffect(
    useCallback(() => {
      if (!isTV || !isSearching) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setSearchQuery('');
        return true;
      });
      return () => sub.remove();
    }, [isSearching]),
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
    readyCatalogs,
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

  const openAccountSync = useCallback(() => {
    navigateToSettingsScreen(navigation, 'AccountSync');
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
    return readyCatalogs.map((catalog, index) => ({
      kind: 'catalog',
      catalog,
      index,
    }));
  }, [isSearching, searchCols, tmdbSearch.items, readyCatalogs]);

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
      return (
        <FeedCatalogRow
          catalog={item.catalog}
          enabled={item.index < INITIAL_ACTIVE_ROWS || activatedIds.has(item.catalog.id)}
          trackingRev={trackingRev}
          nextFocusUp={item.index === 0 && !heroOverlayMode ? topFocusNode : undefined}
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
      heroOverlayMode,
      openCatalog,
      openExtensions,
      openPreferences,
      openSocialTracking,
      searchItemWidth,
      searchPadding,
      searchSpacing,
      titleActions,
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

  const headerTopPadding = isTV ? 20 : heroOverlayMode ? insets.top + 8 : 12;

  const headerButtonBg = heroOverlayMode
    ? 'rgba(0, 0, 0, 0.42)'
    : colors.surfaceContainerHigh;
  const headerIconColor = heroOverlayMode ? '#FFFFFF' : colors.primary;

  const headerButtonSize = isTV ? 48 : 38;
  const headerButtonRadius = headerButtonSize / 2;
  const headerIconSize = isTV ? 26 : 20;

  const headerAction = (
    icon: 'magnify' | 'pencil-outline',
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
      {!showHero && !showSearch && (
        <AppText
          role="headlineLargeEmphasized"
          numberOfLines={1}
          style={{flex: 1, color: colors.onBackground}}>
          Feed
        </AppText>
      )}
      {showSearch && (
        <View style={{flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8}}>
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
            nextFocusRight: (isSearching ? clearBtnHandle : manageBtnHandle) ?? undefined,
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
      {headerAction('pencil-outline', 'Manage catalogs', () => setManageVisible(true), {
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
        <FeedHero
          items={heroItems}
          loadingPool={loadingHeroPool}
          isVisible={heroVisible}
          paused={modalPaused}
          topFocusNode={topFocusNode}
          onWatchNowNode={setWatchNowHandle}
          onPressItem={titleActions.handleItemPress}
        />
      )}
      {headerBar}
      {!isSearching && blockedCatalogs.length > 0 ? (
        <FeedSetupBanner
          blockedCatalogs={blockedCatalogs}
          horizontalInset={headerHorizontal}
          onOpenExtensions={openExtensions}
          onOpenSocialTracking={openSocialTracking}
          onOpenAccountSync={accountBackendEnabled ? openAccountSync : undefined}
          onManageFeed={() => setManageVisible(true)}
        />
      ) : null}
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
          heroOverlayMode
            ? lightSurface && statusBarScrimVisible
              ? 'dark'
              : 'light'
            : statusBarStyle
        }
      />

      <FlatList
        ref={flatListRef}
        scrollAnimationEnabled={tvScrollAnimationEnabled}
        data={listData}
        renderItem={renderRow}
        keyExtractor={item =>
          item.kind === 'catalog' ? item.catalog.id : item.key
        }
        viewabilityConfig={viewabilityConfig}
        onViewableItemsChanged={onViewableItemsChanged}
        onScroll={handleScroll}
        scrollEventThrottle={isTV ? 100 : 16}
        onEndReached={() => {
          if (isSearching && tmdbSearch.hasNextPage && !tmdbSearch.isFetchingNextPage) {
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
                heroOverlayMode && Platform.OS === 'android' ? insets.top : 0
              }
              refreshing={refreshing}
              onRefresh={handleRefresh}
            />
          )
        }
      />

      {heroOverlayMode && Platform.OS !== 'ios' && (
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
        onClose={() => setAddVisible(false)}
        onOpenSocialTracking={openSocialTracking}
        onOpenExtensions={openExtensions}
        onSelectDraft={draft => {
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
