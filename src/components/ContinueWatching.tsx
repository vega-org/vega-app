import {tvScrollAnimationEnabled} from '../lib/tv/performance';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useCallback, useMemo, useRef, useState} from 'react';
import {FlatList, TouchableOpacity, View, findNodeHandle} from 'react-native';
import {Gesture, GestureDetector, type PanGesture} from 'react-native-gesture-handler';
import ReactNativeHapticFeedback, {
  HapticFeedbackTypes,
} from 'react-native-haptic-feedback';
import type {HomeStackParamList} from '../App';
import {useImageAccent} from '../lib/hooks/useImageAccent';
import {latestHistoryTitles} from '../lib/player/historyTitles';
import {getContinueWatchingRow} from '../lib/player/upNext';
import {settingsStorage} from '../lib/storage';
import {showAppDialog} from '../lib/zustand/appDialogStore';
import useContinueWatchingStore, {
  type ContinueWatchingItem,
} from '../lib/zustand/continueWatchingStore';
import {useM3Colors} from '../theme/M3PaletteContext';
import MediaPosterCard from './MediaPosterCard';
import AppText from './ui/Text';
import {isTV} from '../lib/tv/constants';
import {TVFocusable, TVFocusGuide} from './tv';
import useLocalContentStore from '../lib/zustand/localContentStore';
import {localContentId, localContentInfo, localContentLink} from '../lib/localContent/library';
import {getLocalContinueWatching} from '../lib/localContent/playback';
import {watchProgressStorage} from '../lib/storage';
import {getAdultProviderValues} from '../lib/providers/adultProvider';
import useContentStore from '../lib/zustand/contentStore';
import useNavigationPreferencesStore from '../lib/zustand/navigationPreferencesStore';

interface ContinueWatchingCardProps {
  item: ContinueWatchingItem;
  width?: number;
  isLast?: boolean;
  nextFocusUp?: number;
  selected?: boolean;
  selectionMode?: boolean;
  onOpen: (item: ContinueWatchingItem) => void;
  onLongPress: (item: ContinueWatchingItem) => void;
}

const ContinueWatchingSeparator = () => <View style={{width: 14}} />;

const ContinueWatchingCard = React.memo(({
  item,
  width = 124,
  isLast = false,
  nextFocusUp,
  selected = false,
  selectionMode = false,
  onOpen,
  onLongPress,
}: ContinueWatchingCardProps) => {
  const colors = useM3Colors();
  const cardRef = useRef<View | null>(null);
  const [cardHandle, setCardHandle] = useState<number | null>(null);
  const setCardNodeRef = useCallback(
    (node: View | null) => {
      cardRef.current = node;
      if (!isTV || !isLast) return;
      const handle = node ? findNodeHandle(node) : null;
      setCardHandle(prev => (prev === handle ? prev : handle));
    },
    [isLast],
  );
  const onCardLayout = useCallback(() => {
    if (!isTV || !isLast) return;
    const handle = cardRef.current ? findNodeHandle(cardRef.current) : null;
    setCardHandle(prev => (prev === handle ? prev : handle));
  }, [isLast]);
  const poster = item.poster || item.background;
  const episodeTitle =
    item.episodeTitle ||
    (item.episode?.title && item.episode.title !== item.title
      ? item.episode.title
      : undefined);
  const progressColor = useImageAccent(poster, colors.primary);
  const progress =
    item.duration > 0
      ? Math.min(100, Math.max(0, (item.position / item.duration) * 100))
      : 0;

  return (
    <View style={{width, overflow: 'visible'}}>
      <MediaPosterCard
        ref={isTV && isLast ? setCardNodeRef : undefined}
        onLayout={isTV && isLast ? onCardLayout : undefined}
        nextFocusRight={isTV && isLast ? (cardHandle ?? undefined) : undefined}
        nextFocusUp={nextFocusUp}
        title={item.title}
        subtitle={episodeTitle}
        poster={poster}
        width={width}
        selected={selected}
        selectionMode={selectionMode}
        onPress={() => onOpen(item)}
        onLongPress={() => onLongPress(item)}
      />
      <View
        style={{
          backgroundColor: colors.surfaceContainerHighest,
          borderRadius: 2,
          height: 3,
          marginTop: selected ? 4 : 7,
          overflow: 'hidden',
          width: '100%',
        }}>
        <View
          style={{
            backgroundColor: progressColor,
            height: 3,
            width: `${progress}%`,
          }}
        />
      </View>
    </View>
  );
});

interface ContinueWatchingProps {
  localOnly?: boolean;
  feed?: {
    title: string;
    pageGesture?: PanGesture;
    nextFocusUp?: number | null;
  };
}

const ContinueWatching = ({localOnly = false, feed}: ContinueWatchingProps) => {
  const title = feed?.title ?? 'Continue watching';
  const horizontalInset = feed && isTV ? 48 : 20;
  const pageGesture = feed?.pageGesture;
  const rowGesture = useMemo(
    () =>
      pageGesture
        ? Gesture.Native().disallowInterruption(true).blocksExternalGesture(pageGesture)
        : undefined,
    [pageGesture],
  );
  const colors = useM3Colors();
  const navigation = useNavigation<
    NativeStackNavigationProp<Pick<HomeStackParamList, 'Info'>>
  >();
  const storedItems = useContinueWatchingStore(state => state.items);
  const localTitles = useLocalContentStore(state => state.titles);
  const installedProviders = useContentStore(state => state.installedProviders);
  // A provider update may introduce a link rule after history hydrated.
  React.useEffect(() => {
    if (!installedProviders.some(provider => provider.linkIdentity)) return;
    const current = useContinueWatchingStore.getState().items;
    const items = latestHistoryTitles(current);
    if (items.length < current.length) useContinueWatchingStore.setState({items});
  }, [installedProviders]);
  const hideAdultFromContinueWatching = useNavigationPreferencesStore(
    state => state.hideAdultFromContinueWatching,
  );
  const removeItem = useContinueWatchingStore(state => state.removeItem);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const selectBtnRef = useRef<View | null>(null);
  const [selectBtnHandle, setSelectBtnHandle] = useState<number | null>(null);
  const setSelectBtnNodeRef = useCallback((node: View | null) => {
    selectBtnRef.current = node;
    if (!isTV) return;
    const handle = node ? findNodeHandle(node) : null;
    setSelectBtnHandle(prev => (prev === handle ? prev : handle));
  }, []);
  const onSelectBtnLayout = useCallback(() => {
    if (!isTV) return;
    const handle = selectBtnRef.current
      ? findNodeHandle(selectBtnRef.current)
      : null;
    setSelectBtnHandle(prev => (prev === handle ? prev : handle));
  }, []);

  const isSelectionMode = selectedIds.size > 0;

  const adultProviders = useMemo(() => {
    if (installedProviders.length > 0) {
      const values = new Set<string>();
      for (const provider of installedProviders) {
        if (provider?.adult === true && provider.value) {
          values.add(provider.value);
        }
      }
      return values;
    }
    return getAdultProviderValues();
  }, [installedProviders]);

  // Watched movies stay in the store (and synced history), only the row
  // leaves them out.
  const items = useMemo(
    () => {
      const localItems: ContinueWatchingItem[] = localTitles.flatMap(title => {
        const target = getLocalContinueWatching(title, uri => {
          return watchProgressStorage.getProgress(uri) || undefined;
        });
        if (!target) return [];
        const link = localContentLink(title.id);
        return [{id: link, infoUrl: link, providerValue: 'local',
          title: title.metadata?.title || title.name, episodeTitle: target.title, seasonTitle: target.seasonTitle,
          episode: {id: target.episode.uri, link: target.episode.uri, title: target.title},
          type: localContentInfo(title).type || 'series', poster: title.metadata?.poster, background: title.metadata?.background,
          position: target.position, duration: target.duration, updatedAt: target.updatedAt}];
      });
      const visibleStoredItems = hideAdultFromContinueWatching
        ? storedItems.filter(item => !adultProviders.has(item.providerValue))
        : storedItems;
      return getContinueWatchingRow([...(localOnly ? [] : visibleStoredItems), ...localItems]);
    },
    [storedItems, localTitles, localOnly, adultProviders, hideAdultFromContinueWatching],
  );

  const triggerHaptic = useCallback(
    (type: HapticFeedbackTypes = HapticFeedbackTypes.effectTick) => {
      if (settingsStorage.isHapticFeedbackEnabled()) {
        ReactNativeHapticFeedback.trigger(type, {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
    },
    [],
  );

  const handleCardPress = useCallback(
    (item: ContinueWatchingItem) => {
      if (isSelectionMode) {
        triggerHaptic(HapticFeedbackTypes.effectTick);
        setSelectedIds(prev => {
          const next = new Set(prev);
          if (next.has(item.id)) {
            next.delete(item.id);
          } else {
            next.add(item.id);
          }
          return next;
        });
      } else {
        navigation.navigate('Info', {
          link: item.infoUrl,
          provider: item.providerValue,
          poster: item.poster || item.background,
        });
      }
    },
    [isSelectionMode, navigation, triggerHaptic],
  );

  const handleCardLongPress = useCallback(
    (item: ContinueWatchingItem) => {
      triggerHaptic(HapticFeedbackTypes.impactMedium);
      setSelectedIds(prev => {
        const next = new Set(prev);
        if (next.has(item.id)) {
          next.delete(item.id);
        } else {
          next.add(item.id);
        }
        return next;
      });
    },
    [triggerHaptic],
  );

  const handleExitSelection = useCallback(() => {
    triggerHaptic(HapticFeedbackTypes.effectClick);
    setSelectedIds(new Set());
  }, [triggerHaptic]);

  const handleStartSelection = useCallback(() => {
    if (items[0]) handleCardLongPress(items[0]);
  }, [items, handleCardLongPress]);

  const handleToggleSelectAll = useCallback(() => {
    triggerHaptic(HapticFeedbackTypes.effectClick);
    if (selectedIds.size === items.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map(item => item.id)));
    }
  }, [items, selectedIds.size, triggerHaptic]);

  const handleDeletePress = useCallback(() => {
    if (selectedIds.size === 0) return;

    triggerHaptic(HapticFeedbackTypes.effectHeavyClick);
    const count = selectedIds.size;

    showAppDialog({
      title: `Clear History?`,
      message: `Are you sure you want to remove ${count} ${
        count === 1 ? 'title' : 'titles'
      } from your continue watching history?`,
      variant: 'warning',
      actions: [
        {label: 'Cancel'},
        {
          label: 'Clear',
          variant: 'destructive',
          onPress: () => {
            selectedIds.forEach(id => {
              const localId = localContentId(id);
              if (localId) useLocalContentStore.getState().clearPlayback(localId);
              else removeItem(id);
            });
            setSelectedIds(new Set());
          },
        },
      ],
    });
  }, [selectedIds, removeItem, triggerHaptic]);

  if (items.length === 0) {
    return feed ? (
      <View style={{gap: 10, marginTop: 22, paddingHorizontal: horizontalInset}}>
        <AppText role="titleMediumEmphasized" style={{color: colors.onBackground}}>
          {title}
        </AppText>
        <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
          Videos you start watching will appear here.
        </AppText>
      </View>
    ) : null;
  }

  const isAllSelected = selectedIds.size === items.length;
  const row = (
    <FlatList
      scrollAnimationEnabled={tvScrollAnimationEnabled}
      initialNumToRender={isTV ? 7 : 6}
      windowSize={3}
      maxToRenderPerBatch={4}
      horizontal
      data={items}
      keyExtractor={item => item.id}
      showsHorizontalScrollIndicator={false}
      style={{overflow: 'visible'}}
      contentContainerStyle={{
        paddingVertical: 12,
        paddingHorizontal: horizontalInset,
        overflow: 'visible',
      }}
      ItemSeparatorComponent={ContinueWatchingSeparator}
      renderItem={({item, index}) => (
        <ContinueWatchingCard
          item={item}
          width={feed && isTV ? 156 : undefined}
          isLast={index === items.length - 1}
          nextFocusUp={feed?.nextFocusUp ?? undefined}
          selected={selectedIds.has(item.id)}
          selectionMode={isSelectionMode}
          onOpen={handleCardPress}
          onLongPress={handleCardLongPress}
        />
      )}
    />
  );

  return (
    <View style={{gap: 14, marginTop: feed ? 22 : 28}}>
      <View
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          justifyContent: 'space-between',
          paddingHorizontal: horizontalInset,
        }}>
        {isSelectionMode ? (
          <View
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              gap: 8,
              flex: 1,
              marginRight: 8,
            }}>
            {isTV ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Exit Continue Watching selection"
                onPress={handleExitSelection}
                borderRadius={12}
                focusScale={1.08}
                style={{padding: 6, borderRadius: 12}}>
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={colors.onBackground}
                />
              </TVFocusable>
            ) : (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleExitSelection}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}>
                <MaterialCommunityIcons
                  name="close"
                  size={22}
                  color={colors.onBackground}
                />
              </TouchableOpacity>
            )}
            <AppText
              role="titleLargeEmphasized"
              numberOfLines={1}
              style={{color: colors.onBackground, flex: 1}}>
              {title}
            </AppText>
          </View>
        ) : (
          <AppText
            role="titleLargeEmphasized"
            numberOfLines={1}
            style={{color: colors.onBackground, flex: 1}}>
            {title}
          </AppText>
        )}

        {/* Delete button where the see all button appears in slider */}
        {isSelectionMode ? (
          <View style={{alignItems: 'center', flexDirection: 'row', gap: 6}}>
            {isTV ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Select all Continue Watching items"
                onPress={handleToggleSelectAll}
                borderRadius={12}
                focusScale={1.08}
                style={{
                  alignItems: 'center',
                  borderRadius: 12,
                  justifyContent: 'center',
                  padding: 6,
                }}>
                <MaterialIcons
                  name="select-all"
                  size={22}
                  color={
                    isAllSelected ? colors.primary : colors.onSurfaceVariant
                  }
                />
              </TVFocusable>
            ) : (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleToggleSelectAll}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 6,
                }}>
                <MaterialIcons
                  name="select-all"
                  size={22}
                  color={
                    isAllSelected ? colors.primary : colors.onSurfaceVariant
                  }
                />
              </TouchableOpacity>
            )}
            {isTV ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Clear selected Continue Watching items"
                disabled={selectedIds.size === 0}
                onPress={handleDeletePress}
                borderRadius={10}
                focusScale={1.08}
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.errorContainer,
                  borderRadius: 10,
                  width: 32,
                  height: 32,
                }}>
                <MaterialCommunityIcons
                  name="trash-can-outline"
                  size={18}
                  color={colors.onErrorContainer}
                />
              </TVFocusable>
            ) : (
              <TouchableOpacity
                activeOpacity={0.75}
                disabled={selectedIds.size === 0}
                onPress={handleDeletePress}
                hitSlop={{top: 8, bottom: 8, left: 8, right: 8}}
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.errorContainer,
                  borderRadius: 10,
                  width: 32,
                  height: 32,
                }}>
                <MaterialCommunityIcons
                  name="trash-can-outline"
                  size={18}
                  color={colors.onErrorContainer}
                />
              </TouchableOpacity>
            )}
          </View>
        ) : isTV ? (
          <TVFocusable
            ref={setSelectBtnNodeRef}
            onLayout={onSelectBtnLayout}
            nextFocusRight={selectBtnHandle ?? undefined}
            accessibilityRole="button"
            accessibilityLabel="Select Continue Watching items"
            onPress={handleStartSelection}
            borderRadius={12}
            focusScale={1.05}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 8,
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 12,
            }}>
            <AppText
              role="labelMediumEmphasized"
              style={{color: colors.onSurface}}>
              Select items
            </AppText>
          </TVFocusable>
        ) : null}
      </View>

      <TVFocusGuide autoFocus={!feed}>
        {rowGesture ? <GestureDetector gesture={rowGesture}>{row}</GestureDetector> : row}
      </TVFocusGuide>
    </View>
  );
};

export default ContinueWatching;
