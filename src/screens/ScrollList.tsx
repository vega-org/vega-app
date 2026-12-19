import LinearGradient from 'react-native-linear-gradient';
import {Share} from 'react-native';
import {RoundAction} from '../components/ui/Cinema';
import ScreenSafeArea from '../components/ui/ScreenSafeArea';
import {View, Pressable, useWindowDimensions} from 'react-native';
import React, {
  useEffect,
  useState,
  useRef,
  useMemo,
  useCallback,
  memo,
} from 'react';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {HomeStackParamList, SearchStackParamList} from '../App';
import {Post} from '../lib/providers/types';
import {Image} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useBrowsingProvider} from '../lib/hooks/useVisibleProviders';
import {settingsStorage} from '../lib/storage';
import {FlashList} from '@shopify/flash-list';
import {PosterCornerTag} from '../components/PosterCornerTag';
import SkeletonLoader from '../components/Skeleton';
import {providerManager} from '../lib/services/ProviderManager';
import IconButton from '../components/ui/IconButton';
import AppText from '../components/ui/Text';
import {useM3Colors} from '../theme/M3PaletteContext';
import {parseAspectRatio} from '../components/MediaPosterCard';
import {isTV, useTVRemote} from '../lib/tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import {
  useSafeIsNavFocused,
  useTVNavFocusMemory,
} from '../lib/tv/useTVNavFocusMemory';
import {useFloatingTabBarInset} from '../components/navigation/FloatingTabBarInsetContext';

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

const ScrollListCard = memo(
  ({
    item,
    viewType,
    gridPosterWidth,
    dominantRatio,
    hasTVPreferredFocus,
    onPress,
    onTVFocus,
  }: {
    item: Post;
    viewType: number;
    gridPosterWidth: number;
    dominantRatio: number;
    hasTVPreferredFocus: boolean;
    onPress: () => void;
    onTVFocus?: () => void;
  }) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
    const [isFocused, setIsFocused] = useState(false);
    const pressableRef = useRef<View>(null);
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
      if (now - lastPressTime.current < 300) return;
      lastPressTime.current = now;
      onPress();
    }, [onPress]);

    useTVRemote(evt => {
      if (
        isFocused &&
        (evt.eventType === 'select' || evt.eventType === 'playPause') &&
        (evt.eventKeyAction === undefined || evt.eventKeyAction === 1)
      ) {
        handlePress();
      }
    }, isTV && isFocused);

    const itemRatio = parseAspectRatio(item.aspectRatio, dominantRatio);
    const cardHeight = Math.round(gridPosterWidth / itemRatio);
    const activeBorderRadius =
      typeof item.borderRadius === 'number' && item.borderRadius >= 0
        ? item.borderRadius
        : isTV
          ? 10
          : 5;
    const extra = item as Post & {
      rating?: string | number;
      badge?: string;
      language?: string;
    };
    const language =
      extra.language ||
      item.title.match(
        /\[(Hindi|English|Tamil|Telugu|Malayalam|Kannada|Punjabi|Multilingual|Dubbed)\]/i,
      )?.[1];
    const rawTag =
      item.cornerTag ??
      item.tag ??
      extra.badge ??
      (isTV ? extra.rating : language);
    const activeTag = rawTag != null ? String(rawTag).trim() : '';

    const listWidth = itemRatio > 1.2 ? 110 : LIST_POSTER_WIDTH;
    const listHeight = Math.round(listWidth / itemRatio);
    const posterWidth = viewType === 1 ? gridPosterWidth : listWidth;

    return (
      <Pressable
        ref={pressableRef}
        accessibilityLabel={item.title}
        focusable={true}
        isTVSelectable={true}
        hasTVPreferredFocus={preferredFocus}
        onFocus={() => {
          setIsFocused(true);
          rememberFocus();
          onTVFocus?.();
        }}
        onBlur={() => {
          setIsFocused(false);
          forgetFocus();
        }}
        onPress={handlePress}
        style={{
          zIndex: isFocused ? 999 : 1,
          transform: [{scale: isFocused ? 1.05 : 1}],
        }}
        className={
          viewType === 1
            ? isTV
              ? 'flex flex-col m-3 items-center'
              : 'flex flex-col mx-1 my-2 items-center'
            : 'flex-row m-3 items-center'
        }>
        <View
          style={{
            position: 'relative',
            width: posterWidth,
            height: viewType === 1 ? cardHeight : listHeight,
            borderRadius: activeBorderRadius,
            overflow: 'hidden',
            backgroundColor: colors.surfaceContainerHigh,
            // Fixed width so focus does not shrink the poster.
            borderWidth: isTV ? 3 : 1,
            borderColor: isFocused ? focusBorderColor : colors.outlineVariant,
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
          {!isTV && extra.rating != null && (
            <AppText
              style={{
                position: 'absolute',
                bottom: 4,
                right: 5,
                fontSize: 13,
                color: '#FFDA82',
                fontWeight: '600',
                textShadowRadius: 6,
                textShadowColor: '#000',
              }}>
              {String(extra.rating)}
            </AppText>
          )}
          {activeTag.length > 0 ? (
            <PosterCornerTag
              tag={activeTag}
              posterWidth={posterWidth}
              posterBorderRadius={activeBorderRadius}
              zIndex={10}
            />
          ) : null}
        </View>
        {(isTV || viewType !== 1) && (
          <AppText
            role={viewType === 1 ? 'bodySmall' : 'bodyLargeEmphasized'}
            numberOfLines={2}
            style={
              viewType === 1
                ? {
                    width: gridPosterWidth,
                    marginTop: 6,
                    ...(!isTV && {
                      fontSize: 13,
                      lineHeight: 17,
                      textAlign: 'left' as const,
                    }),
                  }
                : undefined
            }
            className={
              viewType === 1
                ? `text-center text-m3-on-surface ${isFocused ? 'font-bold' : ''}`
                : `ml-3.5 flex-1 text-m3-on-surface ${isFocused ? 'font-bold' : ''}`
            }>
            {item.title}
          </AppText>
        )}
      </Pressable>
    );
  },
);

const ScrollList = ({route}: Props): React.ReactElement => {
  const colors = useM3Colors();
  const floatingTabBarInset = useFloatingTabBarInset();
  const {width: windowWidth} = useWindowDimensions();
  const navigation =
    useNavigation<NativeStackNavigationProp<SearchStackParamList>>();
  const [posts, setPosts] = useState<Post[]>([]);
  const {filter, providerValue} = route.params;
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
  }, [page, filter, activeProviderValue, isSearch]);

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
