import {scheduleWhenIdle} from '../lib/performance/idleWork';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useQueryClient} from '@tanstack/react-query';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import FocusedStatusBar from '../components/ui/FocusedStatusBar';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BackHandler,
  Clipboard,
  FlatList,
  Platform,
  ScrollView,
  Share,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import ReactNativeHapticFeedback, {
  HapticFeedbackTypes,
} from 'react-native-haptic-feedback';
import type {WatchListStackParamList} from '../App';
import MediaPosterCard from '../components/MediaPosterCard';
import ExternalLibraryView from '../components/library/ExternalLibraryView';
import ExternalTitleAttachModal from '../components/library/ExternalTitleAttachModal';
import {useFeedTitleActions} from '../components/feed/useFeedTitleActions';
import {libraryFeedItem} from '../lib/feed/feedTypes';
import ImportExternalListDialog from '../components/library/ImportExternalListDialog';
import LibraryCollectionDialog from '../components/library/LibraryCollectionDialog';
import LibraryIcon from '../components/library/LibraryIcon';
import LibrarySourcePickerModal from '../components/library/LibrarySourcePickerModal';
import {TrackerLogo} from '../components/tracking/TrackerLogo';
import {ManageOnlineLists} from '../components/library/ManageOnlineLists';
import {
  librarySourceKey,
  type ExternalListTab,
  type LibrarySourceSelection,
} from '../lib/library/externalListTypes';
import {
  resolveExternalListShareTarget,
  type ExternalListShareTarget,
} from '../lib/library/externalListShare';
import {Toast} from '../platform/feedback';
import {trackers} from '../lib/tracking/registry';
import {subscribeTrackingStorage} from '../lib/tracking/storage';
import {navigateToSettingsScreen} from '../lib/navigation/navigationTabs';
import useExternalListStore from '../lib/zustand/externalListStore';
import SettingsChoiceDialog from '../components/ui/SettingsChoiceDialog';
import SearchField, {type SearchFieldRef} from '../components/ui/SearchField';
import AppText from '../components/ui/Text';
import {
  getItemCollectionIds,
  mainStorage,
  settingsStorage,
  type LibraryCollection,
  type WatchListItem,
} from '../lib/storage';
import {findTitleIdByProviderLink} from '../lib/account/mediaRegistry';
import usePersonalTrackingStore from '../lib/account/personalTrackingStore';
import {syncFromSharedFolderIfDue} from '../lib/sync/syncService';
import {showAppDialog} from '../lib/zustand/appDialogStore';
import useWatchListStore from '../lib/zustand/watchListStore';
import useLocalContentStore from '../lib/zustand/localContentStore';
import {forgetLocalImports} from '../lib/localContent/forget';
import {localLibraryItem} from '../lib/localContent/library';
import {matchesLibraryQuery, splitLibrarySearchQuery} from '../lib/library/search';
import {useM3Colors} from '../theme/M3PaletteContext';
import {useThemeBackdrop} from '../theme/ThemeBackdropContext';
import {isLightHex} from '../theme/seeds';
import {isTV} from '../lib/tv';
import {tvScrollAnimationEnabled} from '../lib/tv/performance';
import {TVFocusable, TVFocusGuide} from '../components/tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import useTVNavigationStore from '../lib/zustand/tvNavigationStore';
import {useFloatingTabBarInset} from '../components/navigation/FloatingTabBarInsetContext';

/** Chip id for every saved title, across categories. */
const ALL_FILTER = '__all__';
const LOCAL_IMPORTS = '__local_imports__';
/** Last selected chip, kept on this device only (not synced). */
const SELECTED_FILTER_KEY = 'library-selected-filter';
const LIBRARY_SORT_KEY = 'library-sort-order';
const librarySortChoices = [
  {value: 'recent', label: 'Recently saved', description: 'Keep the default Library order'},
  {value: 'title-asc', label: 'Title A–Z', description: 'Sort alphabetically by title'},
  {value: 'title-desc', label: 'Title Z–A', description: 'Sort in reverse alphabetical order'},
] as const;
const externalSortChoices = [
  {value: 'recent', label: 'Default list order', description: 'Keep the order from the list'},
  {value: 'title-asc', label: 'Title A–Z', description: 'Sort alphabetically by title'},
  {value: 'title-desc', label: 'Title Z–A', description: 'Sort in reverse alphabetical order'},
  {value: 'rating-desc', label: 'Highest rated', description: 'Sort by your score or rating'},
] as const;
type LibrarySort = (typeof externalSortChoices)[number]['value'];
const titleCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

type EditorState =
  | {visible: false}
  | {visible: true; collection?: LibraryCollection};

const Library = () => {
  const insets = useSafeAreaInsets();
  const colors = useM3Colors();
  const ThemeBackdrop = useThemeBackdrop();
  const statusBarStyle = isLightHex(colors?.background) ? 'dark' : 'light';
  const floatingTabBarInset = useFloatingTabBarInset();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth} = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(screenWidth);
  const navigation =
    useNavigation<NativeStackNavigationProp<WatchListStackParamList>>();
  const queryClient = useQueryClient();
  const {handleItemPress, modalProps} = useFeedTitleActions(navigation);
  const remoteWatchList = useWatchListStore(state => state.watchList);
  const localTitles = useLocalContentStore(state => state.titles);
  const watchList = useMemo(() => [...remoteWatchList, ...localTitles.filter(title => title.inLibrary !== false).map(localLibraryItem)], [remoteWatchList, localTitles]);
  const collections = useWatchListStore(state => state.collections);
  const personalStatuses = usePersonalTrackingStore(state => state.statuses);
  const personalRatings = usePersonalTrackingStore(state => state.ratings);
  const [personalFilter, setPersonalFilter] = useState<'all' | 'watching' | 'watched' | 'rated'>('all');
  const hasPersonalFilters = false;
  const removeItem = useWatchListStore(state => state.removeItem);
  const removeFromCollection = useWatchListStore(
    state => state.removeFromCollection,
  );
  const activeSource = useExternalListStore(state => state.activeSource);
  const importedLists = useExternalListStore(state => state.importedLists);
  const setActiveSource = useExternalListStore(state => state.setActiveSource);
  const removeImportedList = useExternalListStore(state => state.removeImportedList);
  const [trackingRev, setTrackingRev] = useState(0);
  useEffect(
    () => subscribeTrackingStorage(() => setTrackingRev(value => value + 1)),
    [],
  );
  const connectedTrackers = useMemo(
    () => (trackingRev >= 0 ? trackers.filter(t => Boolean(t.account())) : []),
    [trackingRev],
  );
  const hasDisconnectedTrackers = trackers.some(t => !t.account());
  useEffect(() => {
    if (
      activeSource.type === 'connected' &&
      !connectedTrackers.some(t => t.id === activeSource.service)
    ) {
      setActiveSource({type: 'local'});
    } else if (
      activeSource.type === 'imported' &&
      !importedLists.some(item => item.id === activeSource.id)
    ) {
      setActiveSource({type: 'local'});
    }
  }, [activeSource, connectedTrackers, importedLists, setActiveSource]);
  const [sourcePickerVisible, setSourcePickerVisible] = useState(false);
  const [importDialogVisible, setImportDialogVisible] = useState(false);
  const [filter, setFilter] = useState<string>(
    () => mainStorage.getString(SELECTED_FILTER_KEY) || ALL_FILTER,
  );
  const [sort, setSort] = useState<LibrarySort>(() => {
    const saved = mainStorage.getString(LIBRARY_SORT_KEY);
    return externalSortChoices.find(choice => choice.value === saved)?.value ?? 'recent';
  });
  const [sortPickerVisible, setSortPickerVisible] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [editor, setEditor] = useState<EditorState>({visible: false});
  const [manageAccount, setManageAccount] = useState<string>();
  const [activeExternalTab, setActiveExternalTab] = useState<ExternalListTab>();
  const [selectedLinks, setSelectedLinks] = useState<Set<string>>(new Set());
  const [isSelectionModeActive, setIsSelectionModeActive] = useState(false);

  const selectButtonRef = React.useRef<View>(null);
  const firstCardRef = React.useRef<View>(null);
  const activeChipRef = React.useRef<View>(null);
  // Claim focus for the first card only until a card has had focus, so
  // leaving selection mode or a list remount does not pull focus back.
  const [initialCardFocused, setInitialCardFocused] = useState(false);
  const [selectButtonNode, setSelectButtonNode] = useState<number | null>(null);
  const [firstCardNode, setFirstCardNode] = useState<number | null>(null);
  const [activeChipNode, setActiveChipNode] = useState<number | null>(null);
  const searchFieldRef = useRef<SearchFieldRef>(null);

  const updateNode = useCallback(
    (ref: React.RefObject<View | null>, setNode: (handle: number) => void) => {
      if (!isTV) return;
      if (ref.current) {
        const handle = findNodeHandle(ref.current);
        if (handle) {
          setNode(handle);
        }
      }
    },
    [],
  );
  const updateSelectButtonNode = useCallback(
    () => updateNode(selectButtonRef, setSelectButtonNode),
    [updateNode],
  );
  const updateFirstCardNode = useCallback(
    () => updateNode(firstCardRef, setFirstCardNode),
    [updateNode],
  );
  const updateActiveChipNode = useCallback(
    () => updateNode(activeChipRef, setActiveChipNode),
    [updateNode],
  );

  // A deleted category (here or synced from another device) falls back to All.
  const hasLocalImports = localTitles.length > 0;
  const isLocalImports = filter === LOCAL_IMPORTS && hasLocalImports;
  const activeCollection =
    filter === ALL_FILTER || isLocalImports ? undefined : collections.find(c => c.id === filter);
  useEffect(() => {
    if (filter !== ALL_FILTER && !isLocalImports && !activeCollection) {
      setFilter(ALL_FILTER);
    }
  }, [filter, activeCollection, isLocalImports]);
  useEffect(() => {
    mainStorage.setString(SELECTED_FILTER_KEY, filter);
  }, [filter]);

  const existingIds = useMemo(
    () => new Set(collections.map(c => c.id)),
    [collections],
  );
  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const item of watchList) {
      for (const id of getItemCollectionIds(item, existingIds)) {
        result[id] = (result[id] || 0) + 1;
      }
    }
    return result;
  }, [watchList, existingIds]);
  const searchTokens = useMemo(
    () => splitLibrarySearchQuery(searchQuery),
    [searchQuery],
  );
  const activeLocalSort = sort === 'rating-desc' ? 'recent' : sort;
  const visibleItems = useMemo(() => {
    const items = isLocalImports
      ? localTitles.map(localLibraryItem)
      : activeCollection
      ? watchList.filter(item =>
          getItemCollectionIds(item, existingIds).includes(activeCollection.id),
        )
      : watchList;
    const matched =
      searchTokens.length > 0
        ? items.filter(item => matchesLibraryQuery(item.title, searchTokens))
        : items;
    const statusFiltered =
      personalFilter === 'all'
        ? matched
        : matched.filter(item => {
            const titleId = item.link.startsWith('vega:')
              ? item.link.slice(5)
              : findTitleIdByProviderLink(item.provider, item.link);
            if (!titleId) return false;
            if (personalFilter === 'watching') return personalStatuses[titleId]?.state === 'watching';
            if (personalFilter === 'watched') return personalStatuses[titleId]?.state === 'watched';
            return (personalRatings[titleId]?.score ?? null) !== null;
          });
    const sorted = [...statusFiltered].reverse();
    if (activeLocalSort === 'recent') return sorted;

    const direction = activeLocalSort === 'title-asc' ? 1 : -1;
    return sorted.sort(
      (a, b) => direction * titleCollator.compare(a.title, b.title),
    );
  }, [watchList, localTitles, isLocalImports, activeCollection, existingIds, activeLocalSort, searchTokens, personalFilter, personalStatuses, personalRatings]);

  useEffect(() => {
    if (activeSource.type !== 'local' || visibleItems.length === 0) {
      setFirstCardNode(null);
    }
    const t = setTimeout(() => {
      updateSelectButtonNode();
      if (activeSource.type === 'local' && visibleItems.length > 0) {
        updateFirstCardNode();
      }
      updateActiveChipNode();
    }, 150);
    return () => clearTimeout(t);
  }, [
    activeSource.type,
    visibleItems.length,
    sort,
    filter,
    collections.length,
    isSelectionModeActive,
    selectedLinks.size,
    updateSelectButtonNode,
    updateFirstCardNode,
    updateActiveChipNode,
  ]);

  useEffect(() => {
    if (!isTV || !searchOpen) return;
    const frame = requestAnimationFrame(() =>
      searchFieldRef.current?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [searchOpen]);

  const isSelectionMode = isSelectionModeActive || selectedLinks.size > 0;

  useFocusEffect(
    useCallback(() => {
      if (!isTV) return;
      const handle =
        visibleItems.length > 0
          ? (firstCardNode ?? activeChipNode)
          : activeChipNode;
      useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
      // The card focused before opening Info restores itself on return.
      return () => {
        const store = useTVNavigationStore.getState();
        if (store.activeScreenFocusHandle === handle) {
          store.setActiveScreenFocusHandle(null);
        }
      };
    }, [visibleItems.length, firstCardNode, activeChipNode]),
  );

  useFocusEffect(
    useCallback(() => {
      return scheduleWhenIdle(() => syncFromSharedFolderIfDue(), 1500);
    }, []),
  );

  const triggerHaptic = (
    type: HapticFeedbackTypes = HapticFeedbackTypes.effectTick,
  ) => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger(type, {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  };

  const toggleSelected = (link: string) =>
    setSelectedLinks(prev => {
      const next = new Set(prev);
      if (next.has(link)) {
        next.delete(link);
      } else {
        next.add(link);
      }
      return next;
    });

  const handleCardPress = (item: WatchListItem) => {
    if (isSelectionMode) {
      triggerHaptic(HapticFeedbackTypes.effectTick);
      toggleSelected(item.link);
    } else {
      handleItemPress(libraryFeedItem(item));
    }
  };

  const handleCardLongPress = (item: WatchListItem) => {
    triggerHaptic(HapticFeedbackTypes.impactMedium);
    // Selection mode replaces the search toolbar, so close search and drop any active query.
    setSearchOpen(false);
    setSearchQuery('');
    setIsSelectionModeActive(true);
    toggleSelected(item.link);
  };

  const handleExitSelection = () => {
    triggerHaptic(HapticFeedbackTypes.effectClick);
    setSelectedLinks(new Set());
    setIsSelectionModeActive(false);
  };

  // Declared after handleExitSelection: React Compiler skips components that
  // read a value before its declaration.
  useEffect(() => {
    if (!isSelectionMode && !searchOpen) return;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isSelectionMode) {
        handleExitSelection();
        return true;
      }
      if (searchOpen) {
        setSearchQuery('');
        setSearchOpen(false);
        return true;
      }
      return false;
    });
    return () => backSub.remove();
  }, [isSelectionMode, searchOpen]);

  const selectFilter = (id: string) => {
    if (id === filter) return;
    triggerHaptic(HapticFeedbackTypes.effectTick);
    setFilter(id);
    setSelectedLinks(new Set());
  };

  const handleToggleSelectAll = () => {
    triggerHaptic(HapticFeedbackTypes.effectClick);
    if (selectedLinks.size === visibleItems.length) {
      setSelectedLinks(new Set());
    } else {
      setSelectedLinks(new Set(visibleItems.map(item => item.link)));
    }
  };

  const handleInvertSelection = () => {
    triggerHaptic(HapticFeedbackTypes.effectClick);
    setSelectedLinks(prev => {
      const next = new Set<string>();
      visibleItems.forEach(item => {
        if (!prev.has(item.link)) {
          next.add(item.link);
        }
      });
      return next;
    });
  };

  const handleDeletePress = () => {
    if (selectedLinks.size === 0) return;

    triggerHaptic(HapticFeedbackTypes.effectHeavyClick);
    const count = selectedLinks.size;
    const titles = `${count} ${count === 1 ? 'title' : 'titles'}`;

    showAppDialog({
      title: isLocalImports
        ? 'Forget from Vega?'
        : activeCollection
        ? `Remove from ${activeCollection.name}?`
        : 'Remove from Library?',
      message: isLocalImports
        ? `Forget ${titles} from Vega, including saved progress, metadata and links? Your files and online lists will stay untouched.`
        : activeCollection
        ? `Remove ${titles} from ${activeCollection.name}? Titles in other categories stay in your library.`
        : `Remove ${titles} from your library and all categories?` +
          (localTitles.some(title => selectedLinks.has(localLibraryItem(title).link))
            ? ' Local files remain available in the Local tab.'
            : ''),
      variant: 'warning',
      actions: [
        {label: 'Cancel'},
        {
          label: isLocalImports ? 'Forget' : 'Remove',
          variant: 'destructive',
          onPress: () => {
            if (isLocalImports) {
              forgetLocalImports(selectedLinks, queryClient).catch(() => {
                showAppDialog({
                  title: 'Could not forget imports',
                  message: 'Please try again. Your video files are safe.',
                  actions: [{label: 'OK'}],
                });
              });
            } else if (activeCollection) {
              removeFromCollection([...selectedLinks], activeCollection.id);
            } else {
              selectedLinks.forEach(link => removeItem(link));
            }
            setSelectedLinks(new Set());
            setIsSelectionModeActive(false);
          },
        },
      ],
    });
  };

  const isAllSelected =
    visibleItems.length > 0 && selectedLinks.size === visibleItems.length;

  // Calculate how many items can fit per row
  const containerPadding = 12;
  const itemSpacing = 10;
  const availableWidth = containerWidth - containerPadding * 2;
  const targetItemWidth = isTV ? 160 : 100;
  const numColumns = Math.max(
    1,
    Math.floor(
      (availableWidth + itemSpacing) / (targetItemWidth + itemSpacing),
    ),
  );
  const itemWidth =
    (availableWidth - itemSpacing * (numColumns - 1)) / numColumns;

  const iconButtonStyle = {
    alignItems: 'center' as const,
    borderRadius: 20,
    justifyContent: 'center' as const,
    minHeight: 40,
    minWidth: 40,
    padding: 4,
  };
  const headerIconButtonStyle = {
    alignItems: 'center' as const,
    backgroundColor: colors.surfaceContainerHigh,
    borderRadius: 18,
    height: 36,
    justifyContent: 'center' as const,
    width: 36,
  };

  const chips: Array<{
    id: string;
    name: string;
    icon: string;
    color?: string;
    count: number;
  }> = [
    {
      id: ALL_FILTER,
      name: 'All',
      icon: 'list',
      count: watchList.length,
    },
    ...(hasLocalImports
      ? [{id: LOCAL_IMPORTS, name: 'Local', icon: 'folder', count: localTitles.length}]
      : []),
    ...collections.map(c => ({
      id: c.id,
      name: c.name,
      icon: c.icon,
      color: c.color,
      count: counts[c.id] || 0,
    })),
  ];

  const renderChips = () => (
    <ScrollView
      horizontal
      scrollAnimationEnabled={tvScrollAnimationEnabled}
      showsHorizontalScrollIndicator={false}
      style={{flexGrow: 0, marginBottom: 14}}
      contentContainerStyle={{
        gap: 8,
        paddingLeft: isTV ? 12 : 6,
        paddingRight: isTV ? 48 : 6,
        paddingVertical: 4,
      }}>
      {chips.map(chip => {
        const selected = chip.id === filter;
        const isCategory = chip.id !== ALL_FILTER && chip.id !== LOCAL_IMPORTS;
        return (
          <TVFocusable
            key={chip.id}
            ref={selected ? activeChipRef : undefined}
            onLayout={isTV && selected ? updateActiveChipNode : undefined}
            accessibilityRole="tab"
            accessibilityState={{selected}}
            accessibilityLabel={`${chip.name}, ${chip.count} titles`}
            onPress={() => selectFilter(chip.id)}
            onLongPress={
              isCategory
                ? () => {
                    triggerHaptic(HapticFeedbackTypes.impactMedium);
                    setEditor({
                      visible: true,
                      collection: collections.find(c => c.id === chip.id),
                    });
                  }
                : undefined
            }
            nextFocusDown={firstCardNode ?? undefined}
            borderRadius={18}
            focusScale={1.06}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: selected
                ? colors.secondaryContainer
                : colors.surfaceContainerHigh,
              borderColor: selected ? colors.secondary : colors.outlineVariant,
              borderRadius: 18,
              borderWidth: 1,
              flexDirection: 'row',
              gap: 7,
              height: isTV ? 44 : 38,
              paddingLeft: 10,
              paddingRight: 12,
            }}>
            <LibraryIcon
              icon={chip.icon}
              color={chip.color}
              size={isTV ? 19 : 17}
              glyphColor={
                chip.color ||
                (selected ? colors.onSecondaryContainer : colors.primary)
              }
            />
            <AppText
              role="labelLargeEmphasized"
              numberOfLines={1}
              style={{
                color: selected
                  ? colors.onSecondaryContainer
                  : colors.onSurface,
                maxWidth: 160,
              }}>
              {chip.name}
            </AppText>
            <AppText
              role="labelMedium"
              style={{
                color: selected
                  ? colors.onSecondaryContainer
                  : colors.onSurfaceVariant,
                opacity: 0.8,
              }}>
              {chip.count}
            </AppText>
          </TVFocusable>
        );
      })}
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel="New category"
        onPress={() => setEditor({visible: true})}
        nextFocusDown={firstCardNode ?? undefined}
        borderRadius={18}
        focusScale={1.06}
        focusBorderColor={focusBorderColor}
        style={{
          alignItems: 'center',
          borderColor: colors.outlineVariant,
          borderRadius: 18,
          borderStyle: 'dashed',
          borderWidth: 1.5,
          flexDirection: 'row',
          gap: 6,
          height: isTV ? 44 : 38,
          paddingHorizontal: 12,
        }}>
        <MaterialCommunityIcons name="plus" size={18} color={colors.primary} />
        <AppText role="labelLargeEmphasized" style={{color: colors.primary}}>
          New
        </AppText>
      </TVFocusable>
    </ScrollView>
  );

  const renderLibraryCard = ({item, index}: {item: WatchListItem; index: number}) => {
    const isTopRow = index < numColumns;
    return (
      <MediaPosterCard
        ref={index === 0 ? firstCardRef : undefined}
        onLayout={isTV && index === 0 ? updateFirstCardNode : undefined}
        title={item.title}
        poster={item.poster}
        width={itemWidth}
        selected={selectedLinks.has(item.link)}
        selectionMode={isSelectionMode}
        hasTVPreferredFocus={
          isTV &&
          !isSelectionMode &&
          index === 0 &&
          !initialCardFocused
        }
        onFocus={
          initialCardFocused
            ? undefined
            : () => setInitialCardFocused(true)
        }
        nextFocusUp={
          isTopRow && !isSelectionMode
            ? (activeChipNode ?? undefined)
            : undefined
        }
        onPress={() => handleCardPress(item)}
        onLongPress={() => handleCardLongPress(item)}
      />
    );
  };

  const editableCollection = activeSource.type === 'local' ? activeCollection : undefined;
  const activeImported =
    activeSource.type === 'imported'
      ? importedLists.find(item => item.id === activeSource.id)
      : undefined;
  const activeConnected =
    activeSource.type === 'connected'
      ? connectedTrackers.find(item => item.id === activeSource.service)
      : undefined;
  const activeConnectedAccount = activeConnected?.account();
  const activeSourceKey = librarySourceKey(activeSource);
  useEffect(() => {
    setActiveExternalTab(undefined);
  }, [activeSourceKey]);
  const shareTarget = useMemo(
    () =>
      resolveExternalListShareTarget({
        activeSource,
        activeTab: activeExternalTab,
        connectedAccount: activeConnectedAccount,
        importedConfig: activeImported,
      }),
    [activeSource, activeExternalTab, activeConnectedAccount, activeImported],
  );
  const activeService =
    activeSource.type === 'connected'
      ? activeSource.service
      : activeImported?.service;
  const sourceTitle =
    activeSource.type === 'local'
      ? 'Library'
      : activeConnected?.shortName || activeConnected?.name || activeImported?.name || 'Library';

  const selectLibrarySource = (next: LibrarySourceSelection) => {
    setManageAccount(undefined);
    setActiveExternalTab(undefined);
    setSelectedLinks(new Set());
    setIsSelectionModeActive(false);
    setActiveSource(next);
  };

  const openConnectAccounts = () => {
    navigateToSettingsScreen(navigation, 'DiscordPresence');
  };

  const shareExternalList = (target: ExternalListShareTarget) => {
    if (isTV) {
      Clipboard.setString(target.url);
      Toast.show('List link copied', Toast.SHORT);
      return;
    }
    const payload =
      Platform.OS === 'ios'
        ? {title: target.title, url: target.url}
        : {title: target.title, message: target.url};
    void Share.share(payload).catch(() => Toast.show('Could not share list', Toast.SHORT));
  };

  const handleShareExternal = () => {
    if (!shareTarget) return;
    triggerHaptic(HapticFeedbackTypes.effectClick);
    if (shareTarget.privacy === 'private' || shareTarget.privacy === 'friends') {
      const visibilityLabel =
        shareTarget.privacy === 'private' ? 'private' : 'friends-only';
      showAppDialog({
        title: `Share ${visibilityLabel} list?`,
        message: `${shareTarget.title} is set to ${visibilityLabel} on Trakt. Others may not be able to open this link unless you change its privacy on Trakt.`,
        variant: 'warning',
        actions: [
          {label: 'Cancel'},
          {
            label: isTV ? 'Copy link' : 'Share link',
            onPress: () => shareExternalList(shareTarget),
          },
        ],
      });
      return;
    }
    shareExternalList(shareTarget);
  };

  return (
    <TVFocusGuide
      trapFocusRight={true}
      trapFocusDown={true}
      trapFocusUp={true}
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: isTV ? 0 : insets.top,
      }}>
      <ThemeBackdrop />
      <FocusedStatusBar style={statusBarStyle} />

      {/* Top Selection Header Toolbar */}
      {isSelectionMode ? (
        <View
          style={{
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderBottomColor: colors.outlineVariant,
            borderBottomWidth: 1,
            flexDirection: 'row',
            justifyContent: 'space-between',
            paddingBottom: 12,
            paddingLeft: isTV ? 20 : 16,
            paddingRight: isTV ? 48 : 16,
            paddingTop: Platform.OS === 'android' ? (isTV ? 20 : 36) : 14,
            zIndex: 10,
          }}>
          <View style={{alignItems: 'center', flexDirection: 'row', gap: 16}}>
            <TVFocusable
              hasTVPreferredFocus={isTV}
              accessibilityRole="button"
              accessibilityLabel="Exit selection"
              onPress={handleExitSelection}
              borderRadius={20}
              focusScale={1.1}
              focusBorderColor={focusBorderColor}
              style={iconButtonStyle}>
              <MaterialCommunityIcons
                name="close"
                size={26}
                color={colors.onSurface}
              />
            </TVFocusable>
            <AppText
              role="titleLargeEmphasized"
              style={{color: colors.onSurface}}>
              {selectedLinks.size} selected
            </AppText>
          </View>

          <View style={{alignItems: 'center', flexDirection: 'row', gap: 12}}>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Invert selection"
              onPress={handleInvertSelection}
              borderRadius={20}
              focusScale={1.1}
              focusBorderColor={focusBorderColor}
              style={iconButtonStyle}>
              <MaterialCommunityIcons
                name="select-inverse"
                size={24}
                color={colors.onSurfaceVariant}
              />
            </TVFocusable>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Select all"
              onPress={handleToggleSelectAll}
              borderRadius={20}
              focusScale={1.1}
              focusBorderColor={focusBorderColor}
              style={iconButtonStyle}>
              <MaterialIcons
                name="select-all"
                size={24}
                color={isAllSelected ? colors.primary : colors.onSurface}
              />
            </TVFocusable>
          </View>
        </View>
      ) : (
        <View
          className="w-full"
          style={{
            paddingTop: Platform.OS === 'android' ? (isTV ? 4 : 15) : 0,
          }}
        />
      )}

      <View className="flex-1 w-full px-3" onLayout={event => {
        const width = event.nativeEvent.layout.width;
        if (width > 0) setContainerWidth(previous => previous === width ? previous : width);
      }}>
        {!isSelectionMode ? (
          <>
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
                gap: 12,
                justifyContent: 'space-between',
                marginBottom: 12,
                marginTop: isTV ? 16 : 8,
                paddingLeft: isTV ? 12 : 6,
                paddingRight: isTV ? 48 : 6,
              }}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Library source: ${sourceTitle}. Switch source`}
                onPress={() => {
                  triggerHaptic(HapticFeedbackTypes.effectClick);
                  setSourcePickerVisible(true);
                }}
                borderRadius={16}
                focusScale={1.04}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  flexDirection: 'row',
                  flexShrink: 1,
                  gap: 8,
                  paddingHorizontal: 4,
                  paddingVertical: 2,
                }}>
                {activeService ? <TrackerLogo id={activeService} size={24} /> : null}
                <AppText
                  role="headlineLargeEmphasized"
                  numberOfLines={1}
                  style={{flexShrink: 1}}
                  className="text-m3-on-background">
                  {sourceTitle}
                </AppText>
                <MaterialCommunityIcons
                  name="chevron-down"
                  size={26}
                  color={colors.onSurfaceVariant}
                />
              </TVFocusable>
              <View
                style={{
                  alignItems: 'center',
                  flexDirection: 'row',
                  flexShrink: 0,
                  gap: 6,
                }}>
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel={
                    searchOpen ? 'Close search' : 'Search library'
                  }
                  onPress={() => {
                    triggerHaptic(HapticFeedbackTypes.effectClick);
                    if (searchOpen) setSearchQuery('');
                    setSearchOpen(!searchOpen);
                  }}
                  borderRadius={18}
                  focusBorderColor={focusBorderColor}
                  style={headerIconButtonStyle}>
                  <MaterialCommunityIcons
                    name={searchOpen ? 'close' : 'magnify'}
                    size={20}
                    color={colors.primary}
                  />
                </TVFocusable>
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel={
                    'Sort titles, ' +
                    (activeSource.type === 'local'
                      ? librarySortChoices.find(choice => choice.value === activeLocalSort)?.label
                      : externalSortChoices.find(choice => choice.value === sort)?.label)
                  }
                  onPress={() => setSortPickerVisible(true)}
                  borderRadius={18}
                  focusBorderColor={focusBorderColor}
                  style={headerIconButtonStyle}>
                  <MaterialCommunityIcons name="sort" size={20} color={colors.primary} />
                </TVFocusable>
                {activeConnected?.changeList ? (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel={'Manage ' + activeConnected.name + ' lists'}
                    onPress={() => setManageAccount(activeConnected.account())}
                    borderRadius={18}
                    focusScale={1.08}
                    focusBorderColor={focusBorderColor}
                    style={headerIconButtonStyle}>
                    <MaterialCommunityIcons
                      name="playlist-edit"
                      size={20}
                      color={colors.primary}
                    />
                  </TVFocusable>
                ) : null}
                {activeSource.type === 'local' ? (
                  <>
                    <TVFocusable
                      accessibilityRole="button"
                      accessibilityLabel="Local content"
                      onPress={() => navigation.navigate('LocalContent', {collectionId: activeCollection?.id})}
                      borderRadius={18}
                      focusBorderColor={focusBorderColor}
                      style={headerIconButtonStyle}>
                      <MaterialCommunityIcons name="folder-play-outline" size={20} color={colors.primary} />
                    </TVFocusable>
                    {editableCollection ? (
                      <TVFocusable
                        accessibilityRole="button"
                        accessibilityLabel={`Edit ${editableCollection.name}`}
                        onPress={() =>
                          setEditor({visible: true, collection: editableCollection})
                        }
                        borderRadius={18}
                        focusScale={1.08}
                        focusBorderColor={focusBorderColor}
                        style={headerIconButtonStyle}>
                        <MaterialCommunityIcons
                          name="pencil-outline"
                          size={18}
                          color={colors.primary}
                        />
                      </TVFocusable>
                    ) : null}
                    {visibleItems.length > 0 ? (
                      <TVFocusable
                        ref={selectButtonRef}
                        onLayout={isTV ? updateSelectButtonNode : undefined}
                        accessibilityRole="button"
                        accessibilityLabel="Select items"
                        nextFocusRight={selectButtonNode ?? undefined}
                        nextFocusUp={selectButtonNode ?? undefined}
                        nextFocusDown={activeChipNode ?? undefined}
                        onPress={() => {
                          triggerHaptic(HapticFeedbackTypes.effectClick);
                          setSearchOpen(false);
                          setSearchQuery('');
                          setIsSelectionModeActive(true);
                        }}
                        borderRadius={18}
                        focusScale={1.08}
                        focusBorderColor={focusBorderColor}
                        style={{
                          alignItems: 'center',
                          backgroundColor: colors.surfaceContainerHigh,
                          borderRadius: 18,
                          flexDirection: 'row',
                          gap: 6,
                          height: 36,
                          justifyContent: 'center',
                          paddingHorizontal: isTV ? 14 : 0,
                          width: isTV ? undefined : 36,
                        }}>
                        <MaterialCommunityIcons
                          name="checkbox-multiple-marked-outline"
                          size={19}
                          color={colors.primary}
                        />
                        {isTV ? (
                          <AppText
                            role="labelLargeEmphasized"
                            style={{color: colors.primary}}>
                            Select
                          </AppText>
                        ) : null}
                      </TVFocusable>
                    ) : null}
                  </>
                ) : shareTarget ? (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel="Share list"
                    onPress={handleShareExternal}
                    borderRadius={18}
                    focusScale={1.08}
                    focusBorderColor={focusBorderColor}
                    style={headerIconButtonStyle}>
                    <MaterialCommunityIcons
                      name="share-variant-outline"
                      size={19}
                      color={colors.primary}
                    />
                  </TVFocusable>
                ) : null}
              </View>
            </View>
            {searchOpen ? (
              <View
                style={{
                  paddingLeft: isTV ? 12 : 6,
                  paddingRight: isTV ? 48 : 6,
                  marginBottom: 10,
                }}>
                <SearchField
                  ref={searchFieldRef}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  onSubmit={() => {}}
                  onClear={() => setSearchQuery('')}
                  nextFocusDown={
                    activeSource.type === 'local'
                      ? (activeChipNode ?? firstCardNode ?? undefined)
                      : undefined
                  }
                  placeholder={activeSource.type === 'local' ? 'Search library' : `Search ${sourceTitle}`}
                />
              </View>
            ) : null}
            {activeSource.type === 'local' ? renderChips() : null}
            {activeSource.type === 'local' && hasPersonalFilters ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{gap: 8, paddingBottom: 10, paddingHorizontal: 6}}>
                {(
                  [
                    {id: 'all', label: 'All status'},
                    {id: 'watching', label: 'Watching'},
                    {id: 'watched', label: 'Watched'},
                    {id: 'rated', label: 'Rated'},
                  ] as const
                ).map(chip => {
                  const selected = personalFilter === chip.id;
                  return (
                    <TVFocusable
                      key={chip.id}
                      borderRadius={16}
                      onPress={() => setPersonalFilter(chip.id)}
                      style={{
                        paddingHorizontal: 12,
                        paddingVertical: 6,
                        borderRadius: 16,
                        backgroundColor: selected
                          ? colors.secondaryContainer
                          : colors.surfaceContainerHigh,
                      }}>
                      <AppText
                        role="labelMedium"
                        style={{
                          color: selected
                            ? colors.onSecondaryContainer
                            : colors.onSurfaceVariant,
                        }}>
                        {chip.label}
                      </AppText>
                    </TVFocusable>
                  );
                })}
              </ScrollView>
            ) : null}
          </>
        ) : null}

        {activeSource.type !== 'local' ? (
          <ExternalLibraryView
            activeSource={activeSource}
            searchQuery={searchQuery}
            sort={sort}
            itemWidth={itemWidth}
            numColumns={numColumns}
            itemSpacing={itemSpacing}
            onOpenConnectAccounts={openConnectAccounts}
            onActiveTabChange={setActiveExternalTab}
          />
        ) : visibleItems.length > 0 ? (isTV ? (
          <ScrollView
            style={{flex: 1}}
            scrollAnimationEnabled={tvScrollAnimationEnabled}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{paddingTop: isSelectionMode ? 14 : 0, paddingBottom: isSelectionMode ? 120 : 50}}>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: itemSpacing}}>
              {visibleItems.map((item, index) => (
                <React.Fragment key={`${item.provider}\0${item.link}`}>
                  {renderLibraryCard({item, index})}
                </React.Fragment>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            style={{flex: 1, minHeight: 0}}
            key={`library-cols-${numColumns}-${filter}`}
            data={visibleItems}
            renderItem={renderLibraryCard}
            keyExtractor={item => `${item.provider}\0${item.link}`}
            windowSize={isTV ? 21 : 7}
            maxToRenderPerBatch={isTV ? 10 : 8}
            initialNumToRender={isTV ? 10 : numColumns * 4}
            numColumns={numColumns}
            columnWrapperStyle={
              numColumns > 1
                ? {gap: itemSpacing, justifyContent: 'flex-start'}
                : undefined
            }
            contentContainerStyle={{
              paddingTop: isSelectionMode ? 14 : 0,
              paddingBottom: (isSelectionMode ? 120 : 50) + floatingTabBarInset,
            }}
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          />
        )) : (
          <View className="flex-1">
            <View className="items-center justify-center mt-16 mb-12 px-6">
              {searchTokens.length > 0 ? (
                <MaterialCommunityIcons
                  name="magnify-close"
                  size={72}
                  color={colors.onSurfaceVariant}
                />
              ) : activeCollection ? (
                <LibraryIcon
                  icon={activeCollection.icon}
                  color={activeCollection.color}
                  size={40}
                  tile
                />
              ) : (
                <MaterialCommunityIcons
                  name="bookmark-off-outline"
                  size={72}
                  color={colors.onSurfaceVariant}
                />
              )}
              <AppText
                role="titleMedium"
                className="mt-4 text-center"
                style={{color: colors.onSurface}}>
                {searchTokens.length > 0
                  ? `No matches for "${searchQuery.trim()}"`
                  : activeCollection
                    ? `${activeCollection.name} is empty`
                    : 'Your library is empty'}
              </AppText>
              <AppText
                role="bodyMedium"
                className="mt-2 text-center text-m3-on-surface-variant">
                {searchTokens.length > 0
                  ? 'Try a different title, or clear the search.'
                  : 'Use Save on a title to add it here.'}
              </AppText>
            </View>
          </View>
        )}
      </View>

      {/* Bottom Action Bar in Selection Mode */}
      {isSelectionMode ? (
        <View
          style={{
            bottom: isTV ? 20 : 24 + floatingTabBarInset,
            left: isTV ? 24 : 16,
            position: 'absolute',
            right: isTV ? 48 : 16,
            zIndex: 20,
          }}>
          <View
            style={{
              alignItems: 'center',
              backgroundColor: colors.surfaceContainerHighest,
              borderColor: colors.outlineVariant,
              borderRadius: 24,
              borderWidth: 1,
              elevation: 8,
              flexDirection: 'row',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingVertical: 10,
              shadowColor: '#000',
              shadowOffset: {width: 0, height: 4},
              shadowOpacity: 0.35,
              shadowRadius: 10,
            }}>
            <View style={{alignItems: 'center', flexDirection: 'row', gap: 16}}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Select all"
                onPress={handleToggleSelectAll}
                borderRadius={18}
                focusScale={1.1}
                focusBorderColor={focusBorderColor}
                style={{
                  ...iconButtonStyle,
                  borderRadius: 18,
                  minHeight: 36,
                  minWidth: 36,
                }}>
                <MaterialIcons
                  name="select-all"
                  size={24}
                  color={
                    isAllSelected ? colors.primary : colors.onSurfaceVariant
                  }
                />
              </TVFocusable>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Invert selection"
                onPress={handleInvertSelection}
                borderRadius={18}
                focusScale={1.1}
                focusBorderColor={focusBorderColor}
                style={{
                  ...iconButtonStyle,
                  borderRadius: 18,
                  minHeight: 36,
                  minWidth: 36,
                }}>
                <MaterialCommunityIcons
                  name="select-inverse"
                  size={24}
                  color={colors.onSurfaceVariant}
                />
              </TVFocusable>
              <AppText
                role="labelMediumEmphasized"
                style={{color: colors.onSurfaceVariant}}>
                {selectedLinks.size} selected
              </AppText>
            </View>

            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={isLocalImports ? 'Forget from Vega' : 'Remove selected items'}
              disabled={selectedLinks.size === 0}
              onPress={handleDeletePress}
              borderRadius={16}
              focusScale={1.06}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor:
                  selectedLinks.size > 0
                    ? colors.errorContainer
                    : colors.surfaceContainerHigh,
                borderRadius: 16,
                flexDirection: 'row',
                gap: 6,
                opacity: selectedLinks.size === 0 ? 0.45 : 1,
                paddingHorizontal: 16,
                paddingVertical: 10,
              }}>
              <MaterialCommunityIcons
                name="trash-can-outline"
                size={20}
                color={
                  selectedLinks.size > 0
                    ? colors.onErrorContainer
                    : colors.onSurfaceVariant
                }
              />
              <AppText
                role="labelLargeEmphasized"
                style={{
                  color:
                    selectedLinks.size > 0
                      ? colors.onErrorContainer
                      : colors.onSurfaceVariant,
                  fontWeight: '700',
                }}>
                {isLocalImports ? 'Forget' : 'Remove'}
              </AppText>
            </TVFocusable>
          </View>
        </View>
      ) : null}

      {sortPickerVisible && (
        <SettingsChoiceDialog
          title={activeSource.type === 'local' ? 'Sort Library' : `Sort ${sourceTitle}`}
          choices={activeSource.type === 'local' ? librarySortChoices : externalSortChoices}
          selected={activeSource.type === 'local' ? activeLocalSort : sort}
          onSelect={value => {
            mainStorage.setString(LIBRARY_SORT_KEY, value);
            setSort(value);
            setSortPickerVisible(false);
          }}
          onDismiss={() => setSortPickerVisible(false)}
        />
      )}

      {sourcePickerVisible && (
        <LibrarySourcePickerModal
          visible={sourcePickerVisible}
          activeSource={activeSource}
          localCount={watchList.length}
          connectedTrackers={connectedTrackers}
          importedLists={importedLists}
          hasDisconnectedTrackers={hasDisconnectedTrackers}
          onSelect={selectLibrarySource}
          onOpenImport={() => setImportDialogVisible(true)}
          onOpenConnectAccounts={openConnectAccounts}
          onRemoveImported={list => {
            setSourcePickerVisible(false);
            showAppDialog({
              title: `Remove ${list.name}?`,
              message: 'Remove this imported list from Library? Any linked titles keep their saved links if you re-import it later.',
              variant: 'warning',
              actions: [
                {label: 'Cancel'},
                {
                  label: 'Remove',
                  variant: 'destructive',
                  onPress: () => removeImportedList(list.id),
                },
              ],
            });
          }}
          onClose={() => setSourcePickerVisible(false)}
        />
      )}

      {importDialogVisible && (
        <ImportExternalListDialog
          visible={importDialogVisible}
          onClose={() => setImportDialogVisible(false)}
          onImported={created => {
            setImportDialogVisible(false);
            selectLibrarySource({type: 'imported', id: created.id});
          }}
        />
      )}

      {manageAccount && activeConnected?.changeList && activeConnected.account() === manageAccount && (
        <ManageOnlineLists tracker={activeConnected} account={manageAccount}
          onClose={() => setManageAccount(undefined)}/>
      )}
      {modalProps.attachTarget && (
        <ExternalTitleAttachModal
          visible
          item={modalProps.attachTarget}
          currentAttachment={modalProps.attachAttachment}
          onAttach={modalProps.onAttach}
          onImportLocalFolder={modalProps.onImportLocalFolder}
          onClose={modalProps.onCloseAttach}
        />
      )}
      {editor.visible && (
        <LibraryCollectionDialog
          visible={editor.visible}
          collection={editor.collection}
          onClose={() => setEditor({visible: false})}
          onSaved={collection => {
            if (!editor.collection) {
              setFilter(collection.id);
            }
          }}
        />
      )}
    </TVFocusGuide>
  );
};

export default Library;
