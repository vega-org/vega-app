import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useFocusEffect} from '@react-navigation/native';
import React, {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AppState,
  Image,
  Platform,
  Pressable,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {Gesture, GestureDetector, type PanGesture} from 'react-native-gesture-handler';
import LinearGradient from 'react-native-linear-gradient';
import Animated, {
  FadeIn,
  FadeInDown,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {fitArtworkSize} from '../../lib/artworkLayout';
import {normalizeContentTags} from '../../lib/contentTags';
import {
  useFeedHeroMetadata,
  useFeedHeroRotation,
} from '../../lib/feed/feedHeroApi';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {useArtworkShape} from '../../lib/hooks/useHomePageData';
import {
  extractImageAmbientPalette,
  getCachedAmbientPalette,
} from '../../lib/imageAccent';
import type {ExternalListItem} from '../../lib/library/externalListTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useAmbientArtworkStore from '../../lib/zustand/ambientArtworkStore';
import useThemeStore from '../../lib/zustand/themeStore';
import {AmbientHeroScrim} from '../../theme/AmbientBackdrop';
import {
  hexToRgba as ambientHexToRgba,
  type AmbientArtworkColors,
} from '../../theme/ambientPalette';
import {
  resolveAmbientFluidMode,
  resolveAppBackgroundStyle,
  resolveThemeBackground,
} from '../../theme/backgrounds';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex, mixHex} from '../../theme/seeds';
import {useAmbientBackdrop} from '../../theme/ThemeBackdropContext';
import {TVFocusable} from '../tv';
import Button from '../ui/Button';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

export const FEED_HERO_HEIGHT = isTV ? 360 : 410;
const HERO_CONTENT_BOTTOM = 22;
const MIN_POSTER_HEIGHT = 110;
const IMAGE_COLOR_FALLBACK = '#FFFFFF';

const backdropColorAt = (stops: readonly string[], t: number): string => {
  const lerp = (a: string, b: string, k: number) => {
    const pa = a.replace('#', '');
    const pb = b.replace('#', '');
    const ch = (i: number) =>
      Math.round(
        parseInt(pa.slice(i, i + 2), 16) * (1 - k) +
          parseInt(pb.slice(i, i + 2), 16) * k,
      )
        .toString(16)
        .padStart(2, '0');
    return `#${ch(0)}${ch(2)}${ch(4)}`;
  };
  const x = Math.min(1, Math.max(0, t));
  return x <= 0.45
    ? lerp(stops[0], stops[1], x / 0.45)
    : lerp(stops[1], stops[2], (x - 0.45) / 0.55);
};

const hexToRgba = (hex: string, alpha: number): string => {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map(ch => ch + ch)
          .join('')
      : clean;
  const r = Number.parseInt(full.slice(0, 2), 16) || 0;
  const g = Number.parseInt(full.slice(2, 4), 16) || 0;
  const b = Number.parseInt(full.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

const getReadableContentColor = (backgroundColor: string) => {
  const hex = backgroundColor.replace('#', '').slice(0, 6);
  if (hex.length !== 6) return '#211F1E';
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 > 145
    ? '#211F1E'
    : '#FFFFFF';
};

const extractHeroArtworkPalette = async (
  imageUri: string,
): Promise<
  {palette: AmbientArtworkColors; buttonColor: string} | undefined
> => {
  const palette = await extractImageAmbientPalette(
    imageUri,
    'shared-image-accent-v3:' + imageUri,
  );
  if (!palette) return undefined;
  return {
    palette,
    buttonColor: mixHex(palette.primary, '#FFFFFF', 0.72),
  };
};

const useAppActive = () => {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state =>
      setActive(state === 'active'),
    );
    return () => subscription.remove();
  }, []);
  return active;
};

interface FeedHeroProps {
  pageGesture?: PanGesture;
  items: readonly ExternalListItem[];
  loadingPool?: boolean;
  isVisible?: boolean;
  paused?: boolean;
  topFocusNode?: number | null;
  onWatchNowNode?: (handle: number | null) => void;
  onPressItem: (item: FeedItem) => void;
}

const FeedHero = memo(
  ({
    pageGesture,
    items,
    loadingPool = false,
    isVisible = true,
    paused = false,
    topFocusNode,
    onWatchNowNode,
    onPressItem,
  }: FeedHeroProps) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
    const insets = useSafeAreaInsets();
    const {width: viewportWidth, height: viewportHeight} = useWindowDimensions();
    const [isFocused, setIsFocused] = useState(true);
    const watchNowRef = useRef<View | null>(null);
    const prevHeroRef = useRef<View | null>(null);
    const nextHeroRef = useRef<View | null>(null);
    const [watchNowNode, setWatchNowNode] = useState<number | null>(null);
    const [prevHeroNode, setPrevHeroNode] = useState<number | null>(null);
    const [nextHeroNode, setNextHeroNode] = useState<number | null>(null);

    const bindNodeRef = useCallback(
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
    const setWatchNowRef = useMemo(
      () => bindNodeRef(watchNowRef, setWatchNowNode),
      [bindNodeRef],
    );
    const setPrevHeroRef = useMemo(
      () => bindNodeRef(prevHeroRef, setPrevHeroNode),
      [bindNodeRef],
    );
    const setNextHeroRef = useMemo(
      () => bindNodeRef(nextHeroRef, setNextHeroNode),
      [bindNodeRef],
    );
    const updateWatchNowNode = useCallback(() => {
      if (!isTV) return;
      const handle = watchNowRef.current
        ? findNodeHandle(watchNowRef.current)
        : null;
      setWatchNowNode(prev => (prev === handle ? prev : handle));
    }, []);
    const updatePrevHeroNode = useCallback(() => {
      if (!isTV) return;
      const handle = prevHeroRef.current
        ? findNodeHandle(prevHeroRef.current)
        : null;
      setPrevHeroNode(prev => (prev === handle ? prev : handle));
    }, []);
    const updateNextHeroNode = useCallback(() => {
      if (!isTV) return;
      const handle = nextHeroRef.current
        ? findNodeHandle(nextHeroRef.current)
        : null;
      setNextHeroNode(prev => (prev === handle ? prev : handle));
    }, []);

    useEffect(() => {
      if (!isTV) return;
      onWatchNowNode?.(watchNowNode);
    }, [onWatchNowNode, watchNowNode]);

    useEffect(
      () => () => {
        if (isTV) onWatchNowNode?.(null);
      },
      [onWatchNowNode],
    );
    useFocusEffect(
      useCallback(() => {
        setIsFocused(true);
        return () => setIsFocused(false);
      }, []),
    );
    const appActive = useAppActive();

    const [logoFailed, setLogoFailed] = useState(false);
    const [buttonColor, setButtonColor] = useState(IMAGE_COLOR_FALLBACK);
    const [loadedImageUri, setLoadedImageUri] = useState('');
    const [failedImageUri, setFailedImageUri] = useState('');
    const [contentHeight, setContentHeight] = useState(0);

    const {
      item: heroItem,
      activeIndex,
      readyKeys,
      step,
    } = useFeedHeroRotation(
      items,
      paused || !isVisible || !isFocused || !appActive,
    );

    const {data: heroData, isFetching: metaFetching} = useFeedHeroMetadata(heroItem);

    const dragX = useSharedValue(0);
    const canSwipe = !isTV && readyKeys.length > 1;
    const swipeGesture = useMemo(
      () => {
        const gesture = Gesture.Pan()
          .enabled(canSwipe)
          .activeOffsetX([-15, 15])
          .failOffsetY([-12, 12])
          .onUpdate(event => {
            dragX.set(event.translationX * 0.35);
          })
          .onEnd(event => {
            const passed =
              Math.abs(event.translationX) > 60 ||
              Math.abs(event.velocityX) > 600;
            if (passed) {
              runOnJS(step)(event.translationX < 0 ? 1 : -1);
            }
            dragX.set(withSpring(0, {damping: 20, stiffness: 220}));
          })
          .onFinalize(() => {
            if (dragX.get() !== 0) {
              dragX.set(withSpring(0, {damping: 20, stiffness: 220}));
            }
          });
        if (pageGesture) gesture.blocksExternalGesture(pageGesture);
        return gesture;
      },
      [canSwipe, dragX, step, pageGesture],
    );
    const dragStyle = useAnimatedStyle(() => ({
      opacity: 1 - Math.min(Math.abs(dragX.get()) / 300, 0.35),
      transform: [{translateX: dragX.get()}],
    }));

    const imageUri =
      heroData?.background ||
      heroData?.poster ||
      heroItem?.poster ||
      '';
    const imageSource = useMemo(() => ({uri: imageUri}), [imageUri]);
    const {ready: artworkReady, posterLike, aspectRatio} = useArtworkShape(imageUri);

    const backgroundStyle =
      useThemeStore(state => state.backgroundStyle) ?? 'default';
    const rawAmbientFluidMode = useThemeStore(state => state.ambientFluidMode);
    const ambientFluidMode = resolveAmbientFluidMode(
      rawAmbientFluidMode,
      backgroundStyle,
    );
    const effectiveBackgroundStyle = resolveAppBackgroundStyle(
      backgroundStyle,
      ambientFluidMode,
    );
    const ambientBackdrop = useAmbientBackdrop();

    const textReady = !imageUri || failedImageUri === imageUri || artworkReady;
    const posterTop = insets.top + 8;
    const posterBottom = HERO_CONTENT_BOTTOM + contentHeight + 10;
    const posterSize = fitArtworkSize(
      aspectRatio ?? 2 / 3,
      viewportWidth - 48,
      Math.max(0, FEED_HERO_HEIGHT - posterTop - posterBottom),
    );
    const showPoster =
      posterLike &&
      failedImageUri !== imageUri &&
      contentHeight > 0 &&
      FEED_HERO_HEIGHT - posterTop - posterBottom >= MIN_POSTER_HEIGHT;

    useEffect(() => {
      setButtonColor(IMAGE_COLOR_FALLBACK);
    }, [heroItem?.key]);

    useEffect(() => {
      setLogoFailed(false);
    }, [heroData?.logo]);

    const updateLoadedUri = useCallback(
      () => setLoadedImageUri(imageUri || ''),
      [imageUri],
    );

    useEffect(() => {
      if (!imageUri || !isVisible || !isFocused || !appActive) return;
      const cached =
        getCachedAmbientPalette('shared-image-accent-v3:' + imageUri) ||
        getCachedAmbientPalette(`image:${imageUri}`);
      if (cached) {
        setButtonColor(mixHex(cached.primary, '#FFFFFF', 0.72));
        if (effectiveBackgroundStyle === 'ambient-fluid') {
          useAmbientArtworkStore.getState().setArtworkPalette(imageUri, cached);
        }
      }
    }, [appActive, effectiveBackgroundStyle, imageUri, isFocused, isVisible]);

    useEffect(() => {
      if (
        !isVisible ||
        paused ||
        !isFocused ||
        !appActive ||
        !imageUri ||
        loadedImageUri !== imageUri
      ) {
        return;
      }
      let cancelled = false;
      extractHeroArtworkPalette(imageUri).then(result => {
        if (!cancelled && result) {
          setButtonColor(result.buttonColor);
          if (effectiveBackgroundStyle === 'ambient-fluid') {
            useAmbientArtworkStore
              .getState()
              .setArtworkPalette(imageUri, result.palette);
          }
        }
      });
      return () => {
        cancelled = true;
      };
    }, [
      appActive,
      effectiveBackgroundStyle,
      imageUri,
      isFocused,
      isVisible,
      loadedImageUri,
      paused,
    ]);

    const genres = useMemo(
      () =>
        normalizeContentTags(heroData?.genres || []).slice(
          0,
          posterLike ? 2 : 3,
        ),
      [heroData?.genres, posterLike],
    );

    const openHeroItem = useCallback(() => {
      if (!heroItem) return;
      if (heroItem.directProvider && heroItem.providerLink && heroItem.providerValue) {
        onPressItem({
          kind: 'provider',
          key: heroItem.key,
          provider: heroItem.providerValue,
          link: heroItem.providerLink,
          title: heroItem.title,
          poster: heroData?.poster || heroItem.poster,
        });
        return;
      }
      onPressItem({
        kind: 'external',
        key: heroItem.key,
        item: {
          ...heroItem,
          poster: heroData?.poster || heroItem.poster,
          background: heroData?.background || heroItem.background,
          logo: heroData?.logo || heroItem.logo,
          description: heroData?.description || heroItem.description,
          genres: heroData?.genres?.length ? heroData.genres : heroItem.genres,
          imdbId: heroData?.imdbId || heroItem.imdbId,
          tmdbId: heroData?.tmdbId || heroItem.tmdbId,
        },
      });
    }, [heroData, heroItem, onPressItem]);

    const isLight = isLightHex(colors.background);
    const scheme = isLight ? 'light' : 'dark';
    const themeBackground = resolveThemeBackground(effectiveBackgroundStyle, scheme);
    const fadeColor = ambientBackdrop
      ? ambientBackdrop.baseColor
      : themeBackground.gradientColors
        ? backdropColorAt(
            themeBackground.gradientColors,
            FEED_HERO_HEIGHT / Math.max(1, viewportHeight),
          )
        : colors.background;
    const gradientColors = isLight
      ? [
          'rgba(0,0,0,0.22)',
          'rgba(0,0,0,0)',
          hexToRgba(fadeColor, 0),
          hexToRgba(fadeColor, 0.78),
          fadeColor,
        ]
      : ['rgba(0,0,0,0.2)', 'rgba(0,0,0,0.08)', 'rgba(0,0,0,0.72)', fadeColor];
    const gradientLocations = isLight ? [0, 0.24, 0.56, 0.82, 1] : [0, 0.28, 0.7, 1];
    const watchNowColor =
      isLight && buttonColor === IMAGE_COLOR_FALLBACK ? colors.primary : buttonColor;

    const displayTitle = heroData?.title || heroItem?.title;

    if (!heroItem) {
      return (
        <View
          testID="feed-hero-placeholder"
          style={{
            backgroundColor: colors.surfaceContainer,
            height: FEED_HERO_HEIGHT,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          {loadingPool || metaFetching ? (
            <LoadingIndicator size={36} />
          ) : (
            <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
              Add catalogs or a TMDB API key to load featured titles
            </AppText>
          )}
          <LinearGradient
            colors={gradientColors}
            locations={gradientLocations}
            style={{position: 'absolute', inset: 0}}
            pointerEvents="none"
          />
        </View>
      );
    }

    const heroTextInner = (
      <>
        {heroData?.logo && !logoFailed ? (
          <Image
            source={{uri: heroData.logo}}
            onError={() => setLogoFailed(true)}
            resizeMode="contain"
            resizeMethod="resize"
            style={
              posterLike
                ? {height: 60, width: 210}
                : {height: 94, width: 280}
            }
          />
        ) : displayTitle ? (
          <AppText
            numberOfLines={posterLike ? 1 : 2}
            role={posterLike ? 'titleLargeEmphasized' : 'headlineLarge'}
            style={{
              color: isLight ? colors.onBackground : '#FFFFFF',
              maxWidth: 300,
              textAlign: 'center',
            }}>
            {displayTitle}
          </AppText>
        ) : null}

        {genres.length > 0 ? (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 8,
              justifyContent: 'center',
              marginTop: posterLike ? 6 : 10,
            }}>
            {genres.map((genre: string) => (
              <View
                key={genre}
                style={{
                  backgroundColor:
                    ambientBackdrop?.kind === 'ambient-fluid'
                      ? isLight
                        ? 'rgba(255,255,255,0.48)'
                        : 'rgba(255,255,255,0.12)'
                      : isLight
                        ? hexToRgba(colors.surfaceContainerHigh, 0.88)
                        : 'rgba(32, 28, 28, 0.82)',
                  borderColor:
                    ambientBackdrop?.kind === 'ambient-fluid'
                      ? isLight
                        ? 'rgba(0,0,0,0.12)'
                        : 'rgba(255,255,255,0.24)'
                      : isLight
                        ? colors.outlineVariant
                        : 'rgba(255,255,255,0.24)',
                  borderRadius:
                    ambientBackdrop?.kind === 'ambient-fluid' ? 999 : 12,
                  borderWidth: 1,
                  flexShrink: 0,
                  paddingHorizontal: posterLike ? 10 : 12,
                  paddingVertical: posterLike ? 3 : 6,
                }}>
                <AppText
                  numberOfLines={1}
                  textBreakStrategy="simple"
                  role={
                    posterLike
                      ? 'labelSmallEmphasized'
                      : 'labelMediumEmphasized'
                  }
                  style={{
                    color: isLight ? colors.onSurface : '#FFFFFF',
                    flexShrink: 0,
                    letterSpacing: 0.1,
                  }}>
                  {genre}
                </AppText>
              </View>
            ))}
          </View>
        ) : null}
      </>
    );

    const heroBlockChildren = (
      <>
        {textReady ? (
          isTV ? (
            <View
              key={heroItem.key}
              style={{alignItems: 'center', width: '100%'}}>
              {heroTextInner}
            </View>
          ) : (
            <Animated.View
              key={heroItem.key}
              entering={FadeIn.duration(350)}
              style={{alignItems: 'center', width: '100%'}}>
              {heroTextInner}
            </Animated.View>
          )
        ) : null}

        <View
          style={{
            alignItems: 'center',
            flexDirection: 'row',
            gap: 12,
            justifyContent: 'center',
            marginTop: posterLike ? 10 : 14,
            width: '100%',
          }}>
          {ambientBackdrop?.kind === 'ambient-fluid' && !isTV ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Watch now"
              onPress={openHeroItem}>
              {({pressed}) => (
                <View
                  style={{
                    height: 48,
                    borderRadius: 24,
                    paddingHorizontal: 22,
                    backgroundColor: ambientHexToRgba(
                      ambientBackdrop.ctaFill,
                      pressed ? 0.96 : 0.86,
                    ),
                    borderColor: ambientBackdrop.ctaBorder,
                    borderWidth: 1,
                    shadowColor: ambientBackdrop.primaryGlow,
                    shadowOffset: {width: 0, height: 6},
                    shadowOpacity: 0.45,
                    shadowRadius: 14,
                    elevation: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}>
                  <MaterialCommunityIcons
                    name="play"
                    size={18}
                    color={ambientBackdrop.ctaText}
                  />
                  <AppText
                    role="labelLarge"
                    style={{
                      color: ambientBackdrop.ctaText,
                      fontWeight: '700',
                    }}>
                    Watch now
                  </AppText>
                </View>
              )}
            </Pressable>
          ) : Platform.OS === 'ios' && !isTV ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Watch now"
              onPress={openHeroItem}>
              {({pressed}) => (
                <View
                  style={{
                    height: 48,
                    borderRadius: 24,
                    paddingHorizontal: 22,
                    backgroundColor: ambientBackdrop
                      ? ambientHexToRgba(
                          ambientBackdrop.ctaFill,
                          pressed ? 0.96 : 0.9,
                        )
                      : pressed
                        ? '#3A3A3A'
                        : '#282828',
                    borderColor: ambientBackdrop
                      ? ambientBackdrop.ctaBorder
                      : '#404040',
                    borderWidth: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                  }}>
                  <MaterialCommunityIcons
                    name="play"
                    size={18}
                    color={ambientBackdrop ? ambientBackdrop.ctaText : '#FFFFFF'}
                  />
                  <AppText
                    role="labelLarge"
                    style={{
                      color: ambientBackdrop
                        ? ambientBackdrop.ctaText
                        : '#FFFFFF',
                      fontWeight: '700',
                    }}>
                    Watch now
                  </AppText>
                </View>
              )}
            </Pressable>
          ) : (
            <Button
              ref={setWatchNowRef}
              onLayout={updateWatchNowNode}
              variant="filled"
              hasTVPreferredFocus={isTV && !paused}
              containerColor={
                ambientBackdrop ? ambientBackdrop.ctaFill : watchNowColor
              }
              contentColor={
                ambientBackdrop
                  ? ambientBackdrop.ctaText
                  : getReadableContentColor(watchNowColor)
              }
              nextFocusUp={topFocusNode ?? undefined}
              nextFocusRight={
                isTV && readyKeys.length > 1
                  ? (prevHeroNode ?? undefined)
                  : undefined
              }
              onPress={openHeroItem}>
              Watch now
            </Button>
          )}
          {isTV && readyKeys.length > 1 && (
            <>
              <TVFocusable
                ref={setPrevHeroRef}
                onLayout={updatePrevHeroNode}
                accessibilityRole="button"
                accessibilityLabel="Previous featured title"
                onPress={() => step(-1)}
                borderRadius={24}
                focusScale={1.18}
                focusBorderColor={focusBorderColor}
                nextFocusLeft={watchNowNode ?? undefined}
                nextFocusRight={nextHeroNode ?? undefined}
                nextFocusUp={topFocusNode ?? undefined}
                style={{
                  alignItems: 'center',
                  backgroundColor: '#282828',
                  borderColor: '#404040',
                  borderRadius: 24,
                  borderWidth: 1,
                  height: 48,
                  justifyContent: 'center',
                  width: 48,
                }}>
                <MaterialCommunityIcons
                  name="chevron-left"
                  size={28}
                  color="#FFFFFF"
                />
              </TVFocusable>
              <TVFocusable
                ref={setNextHeroRef}
                onLayout={updateNextHeroNode}
                accessibilityRole="button"
                accessibilityLabel="Next featured title"
                onPress={() => step(1)}
                borderRadius={24}
                focusScale={1.18}
                focusBorderColor={focusBorderColor}
                nextFocusLeft={prevHeroNode ?? undefined}
                nextFocusRight={nextHeroNode ?? undefined}
                nextFocusUp={topFocusNode ?? undefined}
                style={{
                  alignItems: 'center',
                  backgroundColor: '#282828',
                  borderColor: '#404040',
                  borderRadius: 24,
                  borderWidth: 1,
                  height: 48,
                  justifyContent: 'center',
                  width: 48,
                }}>
                <MaterialCommunityIcons
                  name="chevron-right"
                  size={28}
                  color="#FFFFFF"
                />
              </TVFocusable>
            </>
          )}
        </View>
      </>
    );

    const heroContent = (
      <View
        testID="feed-hero"
        style={{
          backgroundColor: ambientBackdrop ? 'transparent' : fadeColor,
          height: FEED_HERO_HEIGHT,
          overflow: 'hidden',
        }}>
        {isTV ? (
          <View style={{position: 'absolute', inset: 0}}>
            {!imageUri || failedImageUri === imageUri ? (
              <View style={{flex: 1, backgroundColor: colors.surfaceContainer}} />
            ) : !artworkReady ? null : (
              <View
                key={`feed-hero-image-${imageUri}-${posterLike ? 'blur' : 'sharp'}`}
                style={{flex: 1}}>
                <Image
                  source={imageSource}
                  onLoad={updateLoadedUri}
                  onError={() => setFailedImageUri(imageUri)}
                  resizeMode="cover"
                  resizeMethod="resize"
                  blurRadius={posterLike ? 20 : 0}
                  style={{
                    flex: 1,
                    opacity: posterLike ? 0.55 : 1,
                    width: '100%',
                  }}
                />
              </View>
            )}
          </View>
        ) : (
          <Animated.View style={[{position: 'absolute', inset: 0}, dragStyle]}>
            {!imageUri || failedImageUri === imageUri ? (
              <View style={{flex: 1, backgroundColor: colors.surfaceContainer}} />
            ) : !artworkReady ? null : (
              <Animated.View
                key={`feed-hero-image-${imageUri}-${posterLike ? 'blur' : 'sharp'}`}
                entering={FadeIn.duration(400)}
                style={{flex: 1}}>
                <Image
                  source={imageSource}
                  onLoad={updateLoadedUri}
                  onError={() => setFailedImageUri(imageUri)}
                  resizeMode="cover"
                  resizeMethod="resize"
                  blurRadius={posterLike ? 20 : 0}
                  style={{
                    flex: 1,
                    opacity: posterLike ? 0.55 : 1,
                    width: '100%',
                  }}
                />
              </Animated.View>
            )}
          </Animated.View>
        )}

          {ambientBackdrop ? (
            <AmbientHeroScrim
              backdrop={ambientBackdrop}
              heroHeight={FEED_HERO_HEIGHT}
              viewportHeight={viewportHeight}
            />
          ) : (
            <LinearGradient
              colors={gradientColors}
              locations={gradientLocations}
              style={{position: 'absolute', inset: 0}}
            />
          )}

          {showPoster ? (
            isTV ? (
              <View
                pointerEvents="none"
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  bottom: posterBottom,
                  left: 0,
                  position: 'absolute',
                  right: 0,
                  top: posterTop,
                }}>
                <View
                  key={`feed-hero-poster-${imageUri}`}
                  style={{
                    width: posterSize.width,
                    height: posterSize.height,
                    borderRadius: 12,
                    overflow: 'hidden',
                  }}>
                  <Image
                    source={imageSource}
                    resizeMode="contain"
                    resizeMethod="resize"
                    style={{height: '100%', width: '100%'}}
                  />
                </View>
              </View>
            ) : (
              <Animated.View
                pointerEvents="none"
                style={[
                  {
                    alignItems: 'center',
                    justifyContent: 'center',
                    bottom: posterBottom,
                    left: 0,
                    position: 'absolute',
                    right: 0,
                    top: posterTop,
                  },
                  dragStyle,
                ]}>
                <Animated.View
                  key={`feed-hero-poster-${imageUri}`}
                  entering={FadeIn.duration(450)}
                  style={{
                    width: posterSize.width,
                    height: posterSize.height,
                    borderRadius: 12,
                    elevation: 12,
                    overflow: 'hidden',
                  }}>
                  <Image
                    source={imageSource}
                    resizeMode="contain"
                    resizeMethod="resize"
                    style={{height: '100%', width: '100%'}}
                  />
                </Animated.View>
              </Animated.View>
            )
          ) : null}

          {isTV ? (
            <View
              onLayout={event => setContentHeight(event.nativeEvent.layout.height)}
              style={{
                alignItems: 'center',
                bottom: HERO_CONTENT_BOTTOM,
                left: 20,
                position: 'absolute',
                right: 20,
              }}>
              {heroBlockChildren}
            </View>
          ) : (
            <Animated.View
              entering={FadeInDown.delay(100)
                .springify()
                .damping(18)
                .stiffness(180)}
              onLayout={event => setContentHeight(event.nativeEvent.layout.height)}
              style={{
                alignItems: 'center',
                bottom: HERO_CONTENT_BOTTOM,
                left: 20,
                position: 'absolute',
                right: 20,
              }}>
              {heroBlockChildren}
            </Animated.View>
          )}

          {readyKeys.length > 1 ? (
            <View
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              style={{
                alignSelf: 'center',
                bottom: 9,
                flexDirection: 'row',
                gap: 6,
                position: 'absolute',
              }}>
              {items.map((item, index) =>
                readyKeys.includes(item.key) ? (
                  <View
                    key={item.key}
                    style={{
                      backgroundColor:
                        index === activeIndex
                          ? isLight
                            ? colors.onBackground
                            : '#FFFFFF'
                          : isLight
                            ? 'rgba(0,0,0,0.28)'
                            : 'rgba(255,255,255,0.4)',
                      borderRadius: 3,
                      height: 6,
                      width: index === activeIndex ? 18 : 6,
                    }}
                  />
                ) : null,
              )}
            </View>
          ) : null}
      </View>
    );

    if (isTV) {
      return heroContent;
    }

    return <GestureDetector gesture={swipeGesture}>{heroContent}</GestureDetector>;
  },
);

FeedHero.displayName = 'FeedHero';

export default FeedHero;
