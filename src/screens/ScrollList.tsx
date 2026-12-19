import LinearGradient from 'react-native-linear-gradient';
import {Share} from 'react-native';
import {RoundAction} from '../components/ui/Cinema';
import ScreenSafeArea from '../components/ui/ScreenSafeArea';
import { Animated, Pressable, View, useWindowDimensions } from 'react-native';
import React, { useEffect, useState, useRef, useMemo, useCallback, memo } from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { HomeStackParamList, SearchStackParamList } from '../App';
import { Post } from '../lib/providers/types';
import { Image } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {useBrowsingProvider} from '../lib/hooks/useVisibleProviders';
import {settingsStorage} from '../lib/storage';
import {FlashList} from '@shopify/flash-list';
import {PosterCornerTag} from '../components/PosterCornerTag';
import SkeletonLoader from '../components/Skeleton';
import {providerManager} from '../lib/services/ProviderManager';
import IconButton from '../components/ui/IconButton';
import AppText from '../components/ui/Text';
import { useM3Colors } from '../theme/M3PaletteContext';
import { parseAspectRatio } from '../components/MediaPosterCard';
import { isTV, useTVRemote } from '../lib/tv';
import { useTVFocusAnimation } from '../lib/tv/useTVFocusAnimation';
import { useTVFocusBorderColor } from '../lib/tv/useTVFocusBorderColor';
import {
  useSafeIsNavFocused,
  useTVNavFocusMemory,
} from '../lib/tv/useTVNavFocusMemory';
import {useFloatingTabBarInset} from '../components/navigation/FloatingTabBarInsetContext';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Props = NativeStackScreenProps<HomeStackParamList, 'ScrollList'>;

type ListItem = Post | {id: string; isSkeleton: true};

const GRID_POSTER_WIDTH = 100;
const GRID_POSTER_HEIGHT = 150;
const LIST_POSTER_WIDTH = 70;
const LIST_POSTER_HEIGHT = 100;
// Keep calculated widths in sync with the margins used by grid cells.
const GRID_SCREEN_PADDING = 16;
const GRID_ITEM_MARGIN = isTV ? 12 : 4;
const GRID_POSTER_ASPECT_RATIO = GRID_POSTER_HEIGHT / GRID_POSTER_WIDTH;

interface ScrollListCardProps {
  item: Post;
  viewType: number;
  gridPosterWidth: number;
  dominantRatio: number;
  hasTVPreferredFocus: boolean;
  onPress: () => void;
  onTVFocus?: () => void;
}

const getScrollListCardLayout = (
  item: Post,
  viewType: number,
  gridPosterWidth: number,
  dominantRatio: number,
) => {
  const itemRatio = parseAspectRatio(item.aspectRatio, dominantRatio);
  const cardHeight = Math.round(gridPosterWidth / itemRatio);
  const activeBorderRadius =
    typeof item.borderRadius === 'number' && item.borderRadius >= 0
      ? item.borderRadius
      : 10;
  const rawTag =
    item.cornerTag ??
    item.tag ??
    (item as any).badge ??
    (item as any).rating;
  const activeTag = rawTag != null ? String(rawTag).trim() : '';
  const listWidth = itemRatio > 1.2 ? 110 : LIST_POSTER_WIDTH;
  const listHeight = Math.round(listWidth / itemRatio);
  const posterWidth = viewType === 1 ? gridPosterWidth : listWidth;
  return {
    posterWidth,
    posterHeight: viewType === 1 ? cardHeight : listHeight,
    activeBorderRadius,
    activeTag,
  };
};

const ScrollListCardBody = ({
  item,
  viewType,
  gridPosterWidth,
  posterWidth,
  posterHeight,
  activeBorderRadius,
  activeTag,
  isFocused,
  borderOverlay,
}: {
  item: Post;
  viewType: number;
  gridPosterWidth: number;
  posterWidth: number;
  posterHeight: number;
  activeBorderRadius: number;
  activeTag: string;
  isFocused: boolean;
  borderOverlay?: React.ReactNode;
}) => {
  const colors = useM3Colors();
  return (
    <>
      <View
        style={{
          position: 'relative',
          width: posterWidth,
          height: posterHeight,
          borderRadius: activeBorderRadius,
          overflow: 'hidden',
          backgroundColor: colors.surfaceContainerHigh,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
        }}>
        <Image
          source={{
            uri:
              item.image ||
              'https://placehold.jp/24/363636/ffffff/100x150.png?text=Vega',
          }}
          resizeMode="cover"
          resizeMethod="resize"
          style={{
            width: '100%',
            height: '100%',
          }}
        />
        {activeTag.length > 0 ? (
          <PosterCornerTag
            tag={activeTag}
            posterWidth={posterWidth}
            posterBorderRadius={activeBorderRadius}
            zIndex={10}
          />
        ) : null}
        {borderOverlay}
      </View>
      {(isTV || viewType !== 1) && (<AppText
        role={viewType === 1 ? 'bodySmall' : 'bodyLargeEmphasized'}
        numberOfLines={2}
        style={
          viewType === 1
            ? { width: gridPosterWidth, marginTop: 6 }
            : undefined
        }
        className={
          viewType === 1
            ? `text-center text-m3-on-surface ${isFocused ? 'font-bold' : ''}`
            : `ml-3.5 flex-1 text-m3-on-surface ${isFocused ? 'font-bold' : ''}`
        }>
        {item.title}
      </AppText>)}
    </>
  );
};

const MobileScrollListCard = ({
  item,
  viewType,
  gridPosterWidth,
  dominantRatio,
  onPress,
}: ScrollListCardProps) => {
  const lastPressTime = useRef<number>(0);
  const handlePress = useCallback(() => {
    const now = Date.now();
    if (now - lastPressTime.current < 300) return;
    lastPressTime.current = now;
    onPress();
  }, [onPress]);

  const layout = getScrollListCardLayout(
    item,
    viewType,
    gridPosterWidth,
    dominantRatio,
  );

  return (
    <Pressable
      accessibilityLabel={item.title}
      onPress={handlePress}
      style={{zIndex: 1}}
      className={
        viewType === 1
          ? 'flex flex-col m-3 items-center'
          : 'flex-row m-3 items-center'
      }>
      <ScrollListCardBody
        item={item}
        viewType={viewType}
        gridPosterWidth={gridPosterWidth}
        {...layout}
        isFocused={false}
      />
    </Pressable>
  );
};

const TVScrollListCard = ({
  item,
  viewType,
  gridPosterWidth,
  dominantRatio,
  hasTVPreferredFocus,
  onPress,
  onTVFocus,
}: ScrollListCardProps) => {
  const focusBorderColor = useTVFocusBorderColor();
  const pressableRef = useRef<View>(null);
  const {
    focused: isFocused,
    scale,
    borderOpacity,
    handleFocus,
    handleBlur,
    handlePressIn,
    handlePressOut,
  } = useTVFocusAnimation({
    focusScale: 1.05,
    pressMinScale: 0.95,
    pressScaleFactor: 0.95,
  });
  const isNavFocused = useSafeIsNavFocused();
  const {
    preferredFocus,
    onFocus: rememberFocus,
    onBlur: forgetFocus,
  } = useTVNavFocusMemory({
    ref: pressableRef,
    isNavFocused,
    hasTVPreferredFocus,
  });

  const lastPressTime = useRef<number>(0);
  const handlePress = useCallback(() => {
    const now = Date.now();
    if (now - lastPressTime.current < 200) return;
    lastPressTime.current = now;
    onPress();
  }, [onPress]);

  useTVRemote(
    evt => {
      if (
        isFocused &&
        (evt.eventType === 'select' || evt.eventType === 'playPause') &&
        (evt.eventKeyAction === undefined || evt.eventKeyAction === 1)
      ) {
        handlePress();
      }
    },
    isTV && isFocused,
  );

  const layout = getScrollListCardLayout(
    item,
    viewType,
    gridPosterWidth,
    dominantRatio,
  );

  return (
    <AnimatedPressable
      ref={pressableRef as any}
      focusable={true}
      isTVSelectable={true}
      hasTVPreferredFocus={preferredFocus}
      onFocus={() => {
        handleFocus();
        rememberFocus();
        onTVFocus?.();
      }}
      onBlur={() => {
        handleBlur();
        forgetFocus();
      }}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      onPress={handlePress}
      style={[
        {zIndex: isFocused ? 999 : 1},
        {transform: [{scale}]},
      ]}
      className={
        viewType === 1
          ? 'flex flex-col m-3 items-center'
          : 'flex-row m-3 items-center'
      }>
      <ScrollListCardBody
        item={item}
        viewType={viewType}
        gridPosterWidth={gridPosterWidth}
        {...layout}
        isFocused={isFocused}
        borderOverlay={
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderRadius: layout.activeBorderRadius,
              borderWidth: 3,
              borderColor: focusBorderColor,
              zIndex: 20,
              opacity: borderOpacity,
            }}
          />
        }
      />
    </AnimatedPressable>
  );
};

const ScrollListCard = memo(isTV ? TVScrollListCard : MobileScrollListCard);

const ScrollList = ({route}: Props): React.ReactElement => {
  const colors = useM3Colors();
  const floatingTabBarInset = useFloatingTabBarInset();
  const {width: windowWidth} = useWindowDimensions();
  const navigation =
    useNavigation<NativeStackNavigationProp<SearchStackParamList>>();
  const [posts, setPosts] = useState<Post[]>([]);
  const { filter, filters, providerValue } = route.params;
  const [page, setPage] = useState<number>(1);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isEnd, setIsEnd] = useState<boolean>(false);
  const provider = useBrowsingProvider();
  const [viewType, setViewType] = useState<number>(
    settingsStorage.getListViewType(),
  );
  // FlashList recycles cells, so "index === 0" turns true again whenever a
  // cell is reused for the first item. Only claim focus until a card has it.
  const [initialCardFocused, setInitialCardFocused] = useState(false);
  const markInitialCardFocused = useCallback(
    () => setInitialCardFocused(true),
    [],
  );

  // Compute dominant aspect ratio from posts to size grid columns appropriately
  const dominantRatio = useMemo(() => {
    const postWithRatio = posts.find(p => p && p.aspectRatio != null);
    return postWithRatio
      ? parseAspectRatio(postWithRatio.aspectRatio, 2 / 3)
      : 2 / 3;
  }, [posts]);

  // Derive the grid from the available width and aspect ratio
  const gridAvailableWidth = windowWidth - GRID_SCREEN_PADDING * 2;
  const isLandscapeCatalog = dominantRatio > 1.2;
  const targetPosterWidth = isLandscapeCatalog ? 160 : GRID_POSTER_WIDTH;
  const minColumns = isLandscapeCatalog
    ? windowWidth < 360
      ? 1
      : 2
    : windowWidth < 350
      ? 2
      : 3;
  const gridColumns =
    !isTV && !isLandscapeCatalog && windowWidth < 600
      ? 3
      : Math.max(
          minColumns,
          Math.floor(
            gridAvailableWidth / (targetPosterWidth + GRID_ITEM_MARGIN * 2),
          ),
        );
  const gridPosterWidth =
    Math.floor(gridAvailableWidth / gridColumns) - GRID_ITEM_MARGIN * 2;
  const numColumns = viewType === 1 ? gridColumns : 1;

  const [sorted, setSorted] = useState(false);
  const isSearch = Boolean(route.params?.isSearch);
  const activeProviderValue = providerValue || provider?.value || '';

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const signal = controller.signal;

    const fetchPosts = async () => {
      if (isEnd) return;

      if (!activeProviderValue) {
        setIsLoading(false);
        return;
      }

      setIsLoading(true);

      // Promise chain instead of try/catch/finally: React Compiler skips any
      // component with a finally clause or conditionals inside a try block.
      const getNewPosts = isSearch
        ? providerManager.getSearchPosts({
            searchQuery: filter,
            page,
            providerValue: activeProviderValue,
            signal,
          })
        : providerManager.getPosts({
            filter,
            filters: filters as Record<string, unknown> | undefined,
            page,
            providerValue: activeProviderValue,
            signal,
          });

      await getNewPosts
        .then(newPosts => {
          if (cancelled || signal.aborted) return;

          if (!newPosts || newPosts.length === 0) {
            setIsEnd(true);
            return;
          }

          setPosts(prev => (page === 1 ? newPosts : [...prev, ...newPosts]));
        })
        .catch(error => {
          if (
            cancelled ||
            signal.aborted ||
            (error as any)?.name === 'AbortError'
          )
            return;
          console.error('Error fetching posts:', error);
          setIsEnd(true);
        });

      if (!cancelled) {
        setIsLoading(false);
      }
    };

    fetchPosts();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [page, filter, filters, activeProviderValue, isSearch]);

  const onEndReached = async () => {
    // Don't trigger more loading if we're already loading, at the end, or initial posts haven't arrived
    if (isLoading || isEnd || posts.length === 0) {
      return;
    }
    setPage(prevPage => prevPage + 1);
  };

  const skeletons: ListItem[] = Array.from({
    length: viewType === 1 ? gridColumns * 3 : 6,
  }).map((_, i) => ({id: `skeleton-${i}`, isSkeleton: true}));
  const listData: ListItem[] =
    posts.length === 0 && isLoading
      ? skeletons
      : sorted
        ? [...posts].sort((a, b) => a.title.localeCompare(b.title))
        : posts;

  const renderSkeletonItem = () => {
    const defaultSkeletonHeight = Math.round(gridPosterWidth / dominantRatio);
    const listSkeletonWidth = dominantRatio > 1.2 ? 110 : LIST_POSTER_WIDTH;
    const listSkeletonHeight = Math.round(listSkeletonWidth / dominantRatio);

    return (
      <View
        className={
          viewType === 1
            ? isTV
              ? 'flex flex-col m-3 items-center'
              : 'flex flex-col mx-1 my-2 items-center'
            : 'flex-row m-3 items-center'
        }>
        <SkeletonLoader
          height={viewType === 1 ? defaultSkeletonHeight : listSkeletonHeight}
          width={viewType === 1 ? gridPosterWidth : listSkeletonWidth}
          marginVertical={0}
        />
        <SkeletonLoader
          height={viewType === 1 ? 12 : 18}
          width={viewType === 1 ? gridPosterWidth : '65%'}
          marginVertical={viewType === 1 ? 8 : 0}
          style={viewType === 1 ? undefined : {marginLeft: 12}}
        />
      </View>
    );
  };

  // The footer sits outside the grid, so it is not laid out into columns.
  // Render a full row of placeholders instead of a single stray one.
  const renderLoadingMoreSkeletons = () => (
    <View className={viewType === 1 ? 'flex-row flex-wrap' : ''}>
      {Array.from({length: viewType === 1 ? gridColumns : 2}).map((_, i) => (
        <View key={`footer-skeleton-${i}`}>{renderSkeletonItem()}</View>
      ))}
    </View>
  );

  return (
    <ScreenSafeArea className="h-full w-full bg-m3-background p-4">
      {!isTV ? (
        <View
          style={{
            marginHorizontal: -16,
            marginTop: -16,
            paddingTop: 10,
            paddingBottom: 14,
            paddingHorizontal: 18,
          }}>
          <View
            style={{position: 'absolute', inset: 0, flexDirection: 'row'}}
            pointerEvents="none">
            {posts
              .slice(0, 4)
              .map(
                (post, index) =>
                  post.image && (
                    <Image
                      key={index}
                      source={{uri: post.image}}
                      style={{flex: 1}}
                      blurRadius={2}
                    />
                  ),
              )}
            <LinearGradient
              colors={['#13163288', colors.background]}
              style={{position: 'absolute', inset: 0}}
            />
          </View>
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
            <RoundAction
              icon="chevron-left"
              label="Back"
              onPress={() => navigation.goBack()}
            />
            <View style={{flex: 1}} />
            <RoundAction
              icon={viewType === 1 ? 'view-list' : 'view-grid'}
              label={
                viewType === 1 ? 'Switch to list view' : 'Switch to grid view'
              }
              onPress={() => {
                const next = viewType === 1 ? 2 : 1;
                setViewType(next);
                settingsStorage.setListViewType(next);
              }}
            />
            <RoundAction
              icon="share-variant"
              label="Share collection"
              onPress={() => {
                void Share.share({message: route.params.title || filter}).catch(
                  () => {},
                );
              }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginTop: 25,
            }}>
            <AppText
              numberOfLines={2}
              style={{
                fontSize: 25,
                lineHeight: 30,
                fontWeight: '600',
                color: colors.onBackground,
                flex: 1,
              }}>
              {route.params.title || filter}
            </AppText>
            <Pressable
              accessibilityRole="button"
              hitSlop={7}
              onPress={() => setSorted(value => !value)}
              style={{
                borderWidth: 1,
                borderRadius: 20,
                borderColor: colors.onBackground,
                paddingHorizontal: 10,
                paddingVertical: 4,
              }}>
              <AppText style={{color: colors.onBackground}}>
                {sorted ? 'A–Z ⇅' : 'Default ⇅'}
              </AppText>
            </Pressable>
          </View>
          <AppText style={{color: colors.onSurfaceVariant, marginTop: 9}}>
            {provider.value === activeProviderValue
              ? provider.display_name
              : activeProviderValue}
          </AppText>
          <AppText
            style={{
              textAlign: 'center',
              marginTop: 15,
              color: colors.onSurfaceVariant,
            }}>
            {posts.length} titles
          </AppText>
        </View>
      ) : (
        <View className="w-full px-4 font-semibold my-6 flex-row justify-between items-center">
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              flex: 1,
            }}>
            <IconButton
              icon="arrow-left"
              label="Back"
              onPress={() => navigation.goBack()}
            />
            <AppText
              role="headlineLargeEmphasized"
              numberOfLines={1}
              className="flex-1 text-m3-on-background">
              {route.params.title}
            </AppText>
          </View>
          <IconButton
            icon={viewType === 1 ? 'view-grid-outline' : 'view-list-outline'}
            label={
              viewType === 1 ? 'Switch to list view' : 'Switch to grid view'
            }
            onPress={() => {
              const newViewType = viewType === 1 ? 2 : 1;
              setViewType(newViewType);
              settingsStorage.setListViewType(newViewType);
            }}
          />
        </View>
      )}
      <View className="flex-1 w-full">
        <FlashList
          ListFooterComponent={
            <View className={posts.length > 0 && isLoading ? 'mb-16' : ''}>
              {posts.length > 0 && isLoading
                ? renderLoadingMoreSkeletons()
                : null}
              <View className="h-32" />
            </View>
          }
          data={listData}
          numColumns={numColumns}
          key={`view-type-${viewType}-${numColumns}-${Math.round(dominantRatio * 100)}`}
          contentContainerStyle={{paddingBottom: 80 + floatingTabBarInset}}
          keyExtractor={(item, i) =>
            'isSkeleton' in item ? item.id : `${item.title}-${i}`
          }
          renderItem={({item, index}) => {
            if ('isSkeleton' in item) {
              return renderSkeletonItem();
            }

            return (
              <ScrollListCard
                item={item}
                viewType={viewType}
                gridPosterWidth={gridPosterWidth}
                dominantRatio={dominantRatio}
                hasTVPreferredFocus={isTV && index === 0 && !initialCardFocused}
                onTVFocus={
                  initialCardFocused ? undefined : markInitialCardFocused
                }
                onPress={() =>
                  navigation.navigate('Info', {
                    link: item.link,
                    provider: route.params.providerValue || provider.value,
                    poster: item?.image,
                  })
                }
              />
            );
          }}
          onEndReached={onEndReached}
          onEndReachedThreshold={0.5}
        />
        {!isLoading && posts.length === 0 ? (
          <View className="w-full h-full flex items-center justify-center">
            <AppText
              role="titleLargeEmphasized"
              className="text-center text-m3-on-surface-variant">
              No Content Found
            </AppText>
          </View>
        ) : null}
      </View>
    </ScreenSafeArea>
  );
};

export default ScrollList;
