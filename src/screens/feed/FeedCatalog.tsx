import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {memo, useCallback, useRef, useState} from 'react';
import {
  BackHandler,
  FlatList,
  Platform,
  RefreshControl,
  ScrollView,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {FeedStackParamList} from '../../App';
import MediaPosterCard from '../../components/MediaPosterCard';
import CatalogEditorModal from '../../components/feed/CatalogEditorModal';
import {FeedServiceBadge} from '../../components/feed/FeedServiceBadge';
import FeedTitleModals from '../../components/feed/FeedTitleModals';
import {useFeedTitleActions} from '../../components/feed/useFeedTitleActions';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import FocusedStatusBar from '../../components/ui/FocusedStatusBar';
import LoadingIndicator from '../../components/ui/LoadingIndicator';
import AppText from '../../components/ui/Text';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {
  useFeedCatalogInfinite,
  useFeedPersonalTrackingSync,
} from '../../lib/feed/useFeedCatalog';
import {isTV} from '../../lib/tv';
import {tvScrollAnimationEnabled} from '../../lib/tv/performance';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useFeedStore from '../../lib/zustand/feedStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {useThemeBackdrop} from '../../theme/ThemeBackdropContext';
import {isLightHex} from '../../theme/seeds';

type Props = NativeStackScreenProps<FeedStackParamList, 'FeedCatalog'>;

const FeedGridCard = memo(
  ({
    item,
    itemWidth,
    trapRight,
    getCardDisplay,
    onPressItem,
    onMenuItem,
  }: {
    item: FeedItem;
    itemWidth: number;
    trapRight: boolean;
    getCardDisplay: (item: FeedItem) => {
      title: string;
      poster?: string;
      subtitle?: string;
      borderRadius?: number;
      cornerTag?: string;
    };
    onPressItem: (item: FeedItem) => void;
    onMenuItem: (item: FeedItem) => void;
  }) => {
    const cardRef = useRef<View | null>(null);
    const [cardHandle, setCardHandle] = useState<number | null>(null);
    const setCardNodeRef = useCallback(
      (node: View | null) => {
        cardRef.current = node;
        if (!isTV || !trapRight) return;
        const handle = node ? findNodeHandle(node) : null;
        setCardHandle(prev => (prev === handle ? prev : handle));
      },
      [trapRight],
    );
    const onCardLayout = useCallback(() => {
      if (!isTV || !trapRight) return;
      const handle = cardRef.current ? findNodeHandle(cardRef.current) : null;
      setCardHandle(prev => (prev === handle ? prev : handle));
    }, [trapRight]);
    const display = getCardDisplay(item);
    return (
      <MediaPosterCard
        ref={isTV && trapRight ? setCardNodeRef : undefined}
        onLayout={isTV && trapRight ? onCardLayout : undefined}
        nextFocusRight={isTV && trapRight ? (cardHandle ?? undefined) : undefined}
        title={display.title}
        poster={display.poster}
        subtitle={display.subtitle}
        borderRadius={display.borderRadius}
        cornerTag={display.cornerTag}
        width={itemWidth}
        onPress={() => onPressItem(item)}
        onLongPress={() => onMenuItem(item)}
      />
    );
  },
);

const FeedCatalog = ({route, navigation}: Props) => {
  const insets = useSafeAreaInsets();
  const colors = useM3Colors();
  const ThemeBackdrop = useThemeBackdrop();
  const statusBarStyle = isLightHex(colors?.background) ? 'dark' : 'light';
  const floatingTabBarInset = useFloatingTabBarInset();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth} = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(screenWidth);
  const [editorVisible, setEditorVisible] = useState(false);

  const backRef = useRef<View | null>(null);
  const editRef = useRef<View | null>(null);
  const loadMoreRef = useRef<View | null>(null);
  const [backHandle, setBackHandle] = useState<number | null>(null);
  const [editHandle, setEditHandle] = useState<number | null>(null);
  const [loadMoreHandle, setLoadMoreHandle] = useState<number | null>(null);

  const setBackNodeRef = useCallback((node: View | null) => {
    backRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setBackHandle(prev => (prev === h ? prev : h));
  }, []);
  const setEditNodeRef = useCallback((node: View | null) => {
    editRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setEditHandle(prev => (prev === h ? prev : h));
  }, []);
  const setLoadMoreNodeRef = useCallback((node: View | null) => {
    loadMoreRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setLoadMoreHandle(prev => (prev === h ? prev : h));
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android' && !isTV) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!navigation.canGoBack()) return false;
        navigation.goBack();
        return true;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  const catalog = useFeedStore(state =>
    state.catalogs.find(item => item.id === route.params.catalogId),
  );
  const updateCatalog = useFeedStore(state => state.updateCatalog);

  const trackingRev = useFeedPersonalTrackingSync();
  const {
    items,
    isLoading,
    isRefetching,
    isFetchingNextPage,
    hasNextPage,
    error,
    fetchNextPage,
    refetch,
  } = useFeedCatalogInfinite(catalog, trackingRev);

  const titleActions = useFeedTitleActions(navigation);

  const containerPadding = isTV ? 48 : 12;
  const itemSpacing = isTV ? 16 : 10;
  const availableWidth = Math.max(200, containerWidth - containerPadding * 2);
  const targetWidth = isTV ? 160 : 104;
  const numColumns = Math.max(
    1,
    Math.floor((availableWidth + itemSpacing) / (targetWidth + itemSpacing)),
  );
  const itemWidth =
    (availableWidth - itemSpacing * (numColumns - 1)) / numColumns;

  const renderCard = useCallback(
    ({item}: {item: FeedItem}) => {
      const display = titleActions.getCardDisplay(item);
      return (
        <MediaPosterCard
          title={display.title}
          poster={display.poster}
          subtitle={display.subtitle}
          borderRadius={display.borderRadius}
          cornerTag={display.cornerTag}
          width={itemWidth}
          onPress={() => titleActions.handleItemPress(item)}
          onLongPress={() => titleActions.handleItemMenu(item)}
        />
      );
    },
    [itemWidth, titleActions],
  );

  const handleEndReached = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) {
      fetchNextPage().catch(() => {});
    }
  }, [fetchNextPage, hasNextPage, isFetchingNextPage]);

  const handleRefresh = useCallback(() => {
    refetch().catch(() => {});
  }, [refetch]);

  if (!catalog) {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: colors.background,
          flex: 1,
          gap: 12,
          justifyContent: 'center',
          paddingHorizontal: 24,
        }}>
        <ThemeBackdrop />
        <FocusedStatusBar style={statusBarStyle} />
        <AppText role="titleMedium" style={{color: colors.onSurface}}>
          Catalog not found
        </AppText>
        <TVFocusable
          ref={setBackNodeRef}
          onLayout={() => {
            if (!isTV) return;
            const h = backRef.current ? findNodeHandle(backRef.current) : null;
            setBackHandle(prev => (prev === h ? prev : h));
          }}
          hasTVPreferredFocus={isTV}
          nextFocusUp={backHandle ?? undefined}
          nextFocusRight={editHandle ?? undefined}
          accessibilityRole="button"
          accessibilityLabel="Back to Feed"
          onPress={() => navigation.goBack()}
          borderRadius={16}
          focusBorderColor={focusBorderColor}
          style={{
            backgroundColor: colors.primaryContainer,
            borderRadius: 16,
            paddingHorizontal: 18,
            paddingVertical: 10,
          }}>
          <AppText
            role="labelLargeEmphasized"
            style={{color: colors.onPrimaryContainer}}>
            Go back
          </AppText>
        </TVFocusable>
      </View>
    );
  }

  return (
    <TVFocusGuide
      trapFocusRight
      trapFocusDown
      trapFocusUp
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: isTV ? 0 : insets.top,
      }}>
      <ThemeBackdrop />
      <FocusedStatusBar style={statusBarStyle} />

      <View
        style={{
          alignItems: 'center',
          flexDirection: 'row',
          gap: 10,
          paddingBottom: 10,
          paddingHorizontal: isTV ? 48 : 14,
          paddingTop: isTV ? 20 : 10,
        }}>
        <TVFocusable
          ref={setBackNodeRef}
          onLayout={() => {
            if (!isTV) return;
            const h = backRef.current ? findNodeHandle(backRef.current) : null;
            setBackHandle(prev => (prev === h ? prev : h));
          }}
          hasTVPreferredFocus={isTV}
          nextFocusUp={backHandle ?? undefined}
          nextFocusRight={editHandle ?? undefined}
          accessibilityRole="button"
          accessibilityLabel="Back to Feed"
          onPress={() => navigation.goBack()}
          borderRadius={18}
          focusBorderColor={focusBorderColor}
          style={{
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: 18,
            height: 36,
            justifyContent: 'center',
            width: 36,
          }}>
          <MaterialCommunityIcons
            name="arrow-left"
            size={20}
            color={colors.onSurface}
          />
        </TVFocusable>
        <FeedServiceBadge service={catalog.service} catalog={catalog} size={20} />
        <AppText
          role="titleLargeEmphasized"
          numberOfLines={1}
          style={{color: colors.onBackground, flex: 1}}>
          {catalog.name}
        </AppText>
        <TVFocusable
          ref={setEditNodeRef}
          onLayout={() => {
            if (!isTV) return;
            const h = editRef.current ? findNodeHandle(editRef.current) : null;
            setEditHandle(prev => (prev === h ? prev : h));
          }}
          nextFocusUp={editHandle ?? undefined}
          nextFocusLeft={backHandle ?? undefined}
          nextFocusRight={editHandle ?? undefined}
          accessibilityRole="button"
          accessibilityLabel="Edit catalog"
          onPress={() => setEditorVisible(true)}
          borderRadius={18}
          focusBorderColor={focusBorderColor}
          style={{
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: 18,
            height: 36,
            justifyContent: 'center',
            width: 36,
          }}>
          <MaterialCommunityIcons
            name="pencil-outline"
            size={18}
            color={colors.primary}
          />
        </TVFocusable>
      </View>

      <View
        style={{flex: 1, paddingHorizontal: containerPadding}}
        onLayout={event => {
          const w = event.nativeEvent.layout.width;
          if (w > 0) setContainerWidth(w);
        }}>
        {isLoading && items.length === 0 ? (
          <View
            style={{
              alignItems: 'center',
              flex: 1,
              gap: 12,
              justifyContent: 'center',
            }}>
            <LoadingIndicator size={38} />
            <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
              Loading catalog…
            </AppText>
          </View>
        ) : error && items.length === 0 ? (
          <View
            style={{
              alignItems: 'center',
              flex: 1,
              gap: 12,
              justifyContent: 'center',
              paddingHorizontal: 24,
            }}>
            <MaterialCommunityIcons
              name="cloud-alert-outline"
              size={52}
              color={colors.onSurfaceVariant}
            />
            <AppText
              role="titleMedium"
              style={{color: colors.onSurface, textAlign: 'center'}}>
              Could not load catalog
            </AppText>
            <AppText
              role="bodyMedium"
              style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
              {error.message}
            </AppText>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Retry"
              onPress={handleRefresh}
              borderRadius={16}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.primaryContainer,
                borderRadius: 16,
                paddingHorizontal: 18,
                paddingVertical: 10,
              }}>
              <AppText
                role="labelLargeEmphasized"
                style={{color: colors.onPrimaryContainer}}>
                Retry
              </AppText>
            </TVFocusable>
          </View>
        ) : items.length === 0 ? (
          <View
            style={{
              alignItems: 'center',
              flex: 1,
              justifyContent: 'center',
              paddingHorizontal: 24,
            }}>
            <AppText role="titleMedium" style={{color: colors.onSurfaceVariant}}>
              No titles found
            </AppText>
          </View>
        ) : isTV ? (
          <ScrollView
            focusable={false}
            accessible={false}
            scrollAnimationEnabled={tvScrollAnimationEnabled}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{paddingBottom: 48}}>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: itemSpacing}}>
              {items.map((item, idx) => (
                <FeedGridCard
                  key={item.key}
                  item={item}
                  itemWidth={itemWidth}
                  trapRight={(idx + 1) % numColumns === 0 || idx === items.length - 1}
                  getCardDisplay={titleActions.getCardDisplay}
                  onPressItem={titleActions.handleItemPress}
                  onMenuItem={titleActions.handleItemMenu}
                />
              ))}
            </View>
            {hasNextPage ? (
              <View style={{alignItems: 'center', marginTop: 20}}>
                <TVFocusable
                  ref={setLoadMoreNodeRef}
                  onLayout={() => {
                    const h = loadMoreRef.current
                      ? findNodeHandle(loadMoreRef.current)
                      : null;
                    setLoadMoreHandle(prev => (prev === h ? prev : h));
                  }}
                  nextFocusRight={loadMoreHandle ?? undefined}
                  nextFocusDown={loadMoreHandle ?? undefined}
                  accessibilityRole="button"
                  accessibilityLabel="Load more titles"
                  onPress={handleEndReached}
                  borderRadius={16}
                  focusBorderColor={focusBorderColor}
                  style={{
                    backgroundColor: colors.secondaryContainer,
                    borderRadius: 16,
                    paddingHorizontal: 20,
                    paddingVertical: 11,
                  }}>
                  <AppText
                    role="labelLargeEmphasized"
                    style={{color: colors.onSecondaryContainer}}>
                    {isFetchingNextPage ? 'Loading…' : 'Load more'}
                  </AppText>
                </TVFocusable>
              </View>
            ) : null}
          </ScrollView>
        ) : (
          <FlatList
            style={{flex: 1}}
            key={`feed-grid-${numColumns}-${catalog.id}`}
            data={items}
            renderItem={renderCard}
            keyExtractor={item => item.key}
            numColumns={numColumns}
            columnWrapperStyle={
              numColumns > 1
                ? {gap: itemSpacing, justifyContent: 'flex-start'}
                : undefined
            }
            contentContainerStyle={{paddingBottom: 48 + floatingTabBarInset}}
            onEndReached={handleEndReached}
            onEndReachedThreshold={0.4}
            ListFooterComponent={
              isFetchingNextPage ? (
                <View style={{alignItems: 'center', paddingVertical: 16}}>
                  <LoadingIndicator size={28} />
                </View>
              ) : null
            }
            refreshControl={
              <RefreshControl
                colors={[colors.primary]}
                progressBackgroundColor={colors.surfaceContainer}
                refreshing={isRefetching}
                onRefresh={handleRefresh}
              />
            }
            showsVerticalScrollIndicator={false}
          />
        )}
      </View>

      <CatalogEditorModal
        visible={editorVisible}
        editingCatalog={catalog}
        onSaveEdit={(id, patch) => updateCatalog(id, patch)}
        onSaveNew={() => {}}
        onClose={() => setEditorVisible(false)}
      />

      <FeedTitleModals {...titleActions.modalProps} />
    </TVFocusGuide>
  );
};

export default FeedCatalog;
