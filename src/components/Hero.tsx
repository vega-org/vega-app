import {CinemaActions, ProfileAction, screenHeading} from './ui/Cinema';
import {CastButton} from 'react-native-google-cast';
import {normalizeContentTags} from '../lib/contentTags';
import {fitArtworkSize} from '../lib/artworkLayout';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {settingsStorage} from '../lib/storage';
import {useIsFocused, useNavigation} from '@react-navigation/native';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  useWindowDimensions,
  AppState,
  StyleSheet,
  Image,
  Platform,
  Pressable,
  UIManager,
  View,
  findNodeHandle,
} from 'react-native';
import {
  extractImageAmbientPalette,
  getCachedAmbientPalette,
} from '../lib/imageAccent';
import LinearGradient from 'react-native-linear-gradient';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {
  FadeIn,
  FadeInDown,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {HomeStackParamList} from '../App';
import {
  useArtworkShape,
  useHeroMetadata,
  useHeroRotation,
} from '../lib/hooks/useHomePageData';
import {useBrowsingProvider} from '../lib/hooks/useVisibleProviders';
import useAmbientArtworkStore from '../lib/zustand/ambientArtworkStore';
import useHeroStore from '../lib/zustand/herostore';
import useWatchListStore, {type WatchList} from '../lib/zustand/watchListStore';
import useNavigationPreferencesStore from '../lib/zustand/navigationPreferencesStore';
import LibraryCollectionDialog from './library/LibraryCollectionDialog';
import {useM3Colors} from '../theme/M3PaletteContext';
import {isLightHex, mixHex} from '../theme/seeds';
import {
  resolveAmbientFluidMode,
  resolveAppBackgroundStyle,
  resolveThemeBackground,
} from '../theme/backgrounds';
import {hexToRgba as ambientHexToRgba, type AmbientArtworkColors} from '../theme/ambientPalette';
import {AmbientHeroScrim} from '../theme/AmbientBackdrop';
import {useAmbientBackdrop} from '../theme/ThemeBackdropContext';
import useThemeStore from '../lib/zustand/themeStore';

// Color of the theme backdrop (M3ThemeProvider draws it full-screen with stops at
// 0, 0.45 and 1) at a given fraction of the screen height.
const backdropColorAt = (stops: readonly string[], t: number): string => {
  const lerp = (a: string, b: string, k: number) => {
    const pa = a.replace('#', ''),
      pb = b.replace('#', '');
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

import Button from './ui/Button';
import AppText from './ui/Text';
import {isTV} from '../lib/tv';
import {TVFocusable, TVFocusGuide} from './tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';

import HomeProviderSearch from './HomeProviderSearch';

interface HeroProps {
  externalControls?: boolean;
  isDrawerOpen: boolean;
  isVisible?: boolean;
  onOpenDrawer: () => void;
}

const IMAGE_COLOR_FALLBACK = '#FFFFFF';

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
  if (hex.length !== 6) {
    return '#211F1E';
  }
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 > 145
    ? '#211F1E'
    : '#FFFFFF';
};

// Kept outside the component: React Compiler cannot compile a component whose
// try block contains conditional expressions.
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

export const phoneHeroHeight = (height: number) =>
  Math.max(350, Math.min(600, Math.round(height * 0.63)));
const HERO_HEIGHT = isTV ? 360 : 410;
const HERO_CONTENT_BOTTOM = 22;
const MIN_POSTER_HEIGHT = 110;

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

export const HeroTopButton = React.forwardRef<
  View,
  {
    disabled?: boolean;
    filled?: boolean;
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
    iconColor: string;
    label: string;
    onPress: () => void;
    nextFocusDown?: number | null;
    nextFocusLeft?: number | null;
    nextFocusRight?: number | null;
    nextFocusUp?: number | null;
    hasTVPreferredFocus?: boolean;
    onLayout?: (event: any) => void;
  }
>(
  (
    {
      disabled = false,
      filled = false,
      icon,
      iconColor,
      label,
      onPress,
      nextFocusDown,
      nextFocusLeft,
      nextFocusRight,
      nextFocusUp,
      hasTVPreferredFocus,
      onLayout,
    },
    ref,
  ) => {
    const focusBorderColor = useTVFocusBorderColor();

    if (isTV) {
      return (
        <TVFocusable
          ref={ref}
          onLayout={onLayout}
          accessibilityLabel={label}
          accessibilityRole="button"
          disabled={disabled}
          hasTVPreferredFocus={hasTVPreferredFocus}
          nextFocusDown={nextFocusDown}
          nextFocusLeft={nextFocusLeft}
          nextFocusRight={nextFocusRight}
          nextFocusUp={nextFocusUp}
          onPress={onPress}
          borderRadius={24}
          focusScale={1.18}
          focusBorderColor={focusBorderColor}
          style={{
            alignItems: 'center',
            backgroundColor: filled ? '#282828' : 'rgba(0, 0, 0, 0.45)',
            borderColor: filled ? '#404040' : 'rgba(255, 255, 255, 0.15)',
            borderRadius: 24,
            borderWidth: 1,
            height: 48,
            justifyContent: 'center',
            opacity: disabled ? 0 : 1,
            width: 48,
          }}>
          {({focused}) => (
            <MaterialCommunityIcons
              name={icon}
              size={28}
              color={filled ? '#FFFFFF' : focused ? '#FFFFFF' : iconColor}
            />
          )}
        </TVFocusable>
      );
    }

    return (
      <Pressable
        ref={ref as any}
        onLayout={onLayout}
        accessibilityLabel={label}
        accessibilityRole="button"
        disabled={disabled}
        onPress={onPress}
        android_ripple={{
          color: filled ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.18)',
          borderless: false,
        }}
        style={{
          backgroundColor: filled ? '#282828' : undefined,
          borderRadius: filled ? 24 : undefined,
          borderColor: filled ? '#404040' : undefined,
          borderWidth: filled ? 1 : 0,
          alignItems: 'center',
          height: 48,
          justifyContent: 'center',
          opacity: disabled ? 0 : 1,
          overflow: 'hidden',
          width: 48,
        }}>
        <MaterialCommunityIcons
          name={icon}
          size={filled ? 26 : 30}
          color={filled ? '#FFFFFF' : iconColor}
        />
      </Pressable>
    );
  },
);

const Hero = memo(
  ({
    isDrawerOpen,
    isVisible = true,
    externalControls = false,
    onOpenDrawer,
  }: HeroProps) => {
    const colors = useM3Colors();
    const insets = useSafeAreaInsets();
    const [logoFailed, setLogoFailed] = useState(false);
    const [searchActive, setSearchActive] = useState(false);
    const [libraryItem, setLibraryItem] = useState<WatchList | null>(null);
    const [searchButtonColor, setSearchButtonColor] = useState('#FFFFFF');
    const [loadedImageUri, setLoadedImageUri] = useState('');
    const [failedImageUri, setFailedImageUri] = useState('');
    const hamburgerRef = useRef<View | null>(null);
    const searchRef = useRef<View | null>(null);
    const watchNowRef = useRef<View | null>(null);
    const libraryRef = useRef<View | null>(null);
    const prevHeroRef = useRef<View | null>(null);
    const nextHeroRef = useRef<View | null>(null);

    const [hamburgerNode, setHamburgerNode] = useState<number | null>(null);
    const [searchNode, setSearchNode] = useState<number | null>(null);
    const [watchNowNode, setWatchNowNode] = useState<number | null>(null);
    const [libraryNode, setLibraryNode] = useState<number | null>(null);
    const [prevHeroNode, setPrevHeroNode] = useState<number | null>(null);
    const [nextHeroNode, setNextHeroNode] = useState<number | null>(null);

    const wasDrawerOpenRef = useRef(false);
    const wasSearchActiveRef = useRef(false);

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

    const setHamburgerRef = useMemo(
      () => bindNodeRef(hamburgerRef, setHamburgerNode),
      [bindNodeRef],
    );
    const setSearchRef = useMemo(
      () => bindNodeRef(searchRef, setSearchNode),
      [bindNodeRef],
    );
    const setWatchNowRef = useMemo(
      () => bindNodeRef(watchNowRef, setWatchNowNode),
      [bindNodeRef],
    );
    const setLibraryRef = useMemo(
      () => bindNodeRef(libraryRef, setLibraryNode),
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

    const updateHamburgerNode = useCallback(() => {
      if (!isTV) return;
      const handle = hamburgerRef.current
        ? findNodeHandle(hamburgerRef.current)
        : null;
      setHamburgerNode(prev => (prev === handle ? prev : handle));
    }, []);

    const updateSearchNode = useCallback(() => {
      if (!isTV) return;
      const handle = searchRef.current
        ? findNodeHandle(searchRef.current)
        : null;
      setSearchNode(prev => (prev === handle ? prev : handle));
    }, []);

    const updateWatchNowNode = useCallback(() => {
      if (!isTV) return;
      const handle = watchNowRef.current
        ? findNodeHandle(watchNowRef.current)
        : null;
      setWatchNowNode(prev => (prev === handle ? prev : handle));
    }, []);

    const updateLibraryNode = useCallback(() => {
      if (!isTV) return;
      const handle = libraryRef.current
        ? findNodeHandle(libraryRef.current)
        : null;
      setLibraryNode(prev => (prev === handle ? prev : handle));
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
      if (wasDrawerOpenRef.current && !isDrawerOpen) {
        const timer = setTimeout(() => {
          const handle = hamburgerRef.current
            ? findNodeHandle(hamburgerRef.current)
            : null;
          if (handle) {
            UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
          }
        }, 70);
        wasDrawerOpenRef.current = false;
        return () => clearTimeout(timer);
      }
      wasDrawerOpenRef.current = Boolean(isDrawerOpen);
    }, [isDrawerOpen]);

    useEffect(() => {
      if (!isTV) return;
      if (wasSearchActiveRef.current && !searchActive) {
        const timer = setTimeout(() => {
          const handle = searchRef.current
            ? findNodeHandle(searchRef.current)
            : null;
          if (handle) {
            UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
          }
        }, 70);
        wasSearchActiveRef.current = false;
        return () => clearTimeout(timer);
      }
      wasSearchActiveRef.current = Boolean(searchActive);
    }, [searchActive]);

    const provider = useBrowsingProvider();
    const heroes = useHeroStore(state => state.heroes);
    const isFocused = useIsFocused();
    const appActive = useAppActive();
    const {
      post: hero,
      activeIndex,
      readyLinks,
      step,
    } = useHeroRotation(
      heroes,
      provider.value,
      searchActive ||
        !!libraryItem ||
        isDrawerOpen ||
        !isVisible ||
        !isFocused ||
        !appActive,
    );
    const navigation =
      useNavigation<NativeStackNavigationProp<HomeStackParamList>>();

    // Horizontal swipe changes the hero. The artwork follows the finger a
    // little, then springs back while the next hero fades in.
    const dragX = useSharedValue(0);
    const canSwipe = !isTV && readyLinks.length > 1;
    const swipeGesture = useMemo(
      () =>
        Gesture.Pan()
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
          }),
      [canSwipe, dragX, step],
    );
    const dragStyle = useAnimatedStyle(() => ({
      opacity: 1 - Math.min(Math.abs(dragX.get()) / 300, 0.35),
      transform: [{translateX: dragX.get()}],
    }));
    const {data: heroData} = useHeroMetadata(hero?.link || '', provider.value);

    const showHeroLibraryButton = useNavigationPreferencesStore(
      state => state.showHeroLibraryButton,
    );
    const showHamburgerMenu = useNavigationPreferencesStore(
      state => state.showHamburgerMenu ?? true,
    );
    const disableDrawer = useNavigationPreferencesStore(state =>
      Boolean(state.disableDrawer),
    );
    const showMenuButton = showHamburgerMenu && (isTV || !disableDrawer);
    const effectiveHamburgerNode = showMenuButton ? hamburgerNode : null;
    const topFocusNode = effectiveHamburgerNode ?? searchNode ?? undefined;
    useEffect(() => {
      if (!isTV) return;
      const t = setTimeout(() => {
        updateHamburgerNode();
        updateSearchNode();
        updateWatchNowNode();
        updateLibraryNode();
        updatePrevHeroNode();
        updateNextHeroNode();
      }, 150);
      return () => clearTimeout(t);
    }, [
      updateHamburgerNode,
      updateSearchNode,
      updateWatchNowNode,
      updateLibraryNode,
      updatePrevHeroNode,
      updateNextHeroNode,
      isDrawerOpen,
      showMenuButton,
      showHeroLibraryButton,
      readyLinks.length,
      isFocused,
    ]);
    const inLibrary = useWatchListStore(
      state =>
        showHeroLibraryButton &&
        state.watchList.some(item => item.link === hero?.link),
    );

    const toggleLibrary = () => {
      if (!hero?.link || !provider.value) {
        return;
      }
      if (settingsStorage.isHapticFeedbackEnabled()) {
        ReactNativeHapticFeedback.trigger('effectTick', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
      const item = {
        title: heroData?.title || hero.title,
        poster: heroData?.poster || heroData?.image || hero.image || '',
        link: hero.link,
        provider: provider.value,
      };
      const {collections, removeItem, setItemCollections} =
        useWatchListStore.getState();
      if (collections.length !== 1) {
        setLibraryItem(item);
      } else if (inLibrary) {
        removeItem(item.link);
      } else {
        setItemCollections(item, [collections[0].id]);
      }
    };

    const imageSource = useMemo(
      () => ({
        uri:
          (!isTV && heroData?.poster) ||
          heroData?.background ||
          heroData?.image ||
          heroData?.poster ||
          hero?.image ||
          '',
      }),
      [hero?.image, heroData],
    );
    const imageUri = imageSource.uri;
    // Posters and small images are shown blurred instead of stretched sharp.
    // The image is drawn once its size is known, so it never jumps from sharp
    // to blurred.
    const {
      ready: artworkReady,
      posterLike,
      aspectRatio,
    } = useArtworkShape(imageUri);
    const {width: viewportWidth, height: viewportHeight} =
      useWindowDimensions();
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
    // The title block waits for the same measurement, so it appears once at
    // its final size instead of shrinking when poster mode kicks in.
    const textReady = !imageUri || failedImageUri === imageUri || artworkReady;
    // The poster fills the space between the top buttons and the title block.
    // It is left out when that space is too small to show it well.
    const [contentHeight, setContentHeight] = useState(0);
    // Poster mode also uses a smaller logo and title to leave it more room.
    const posterTop = insets.top + 8;
    const posterBottom = HERO_CONTENT_BOTTOM + contentHeight + 10;
    const posterSize = fitArtworkSize(
      aspectRatio ?? 2 / 3,
      viewportWidth - 48,
      Math.max(0, HERO_HEIGHT - posterTop - posterBottom),
    );
    const showPoster =
      posterLike &&
      failedImageUri !== imageUri &&
      contentHeight > 0 &&
      HERO_HEIGHT - posterTop - posterBottom >= MIN_POSTER_HEIGHT;

    useEffect(() => {
      setSearchButtonColor(IMAGE_COLOR_FALLBACK);
    }, [hero?.link]);

    useEffect(() => {
      setLogoFailed(false);
    }, [heroData?.logo]);

    const updateSearchButtonColor = useCallback(
      () => setLoadedImageUri(imageUri || ''),
      [imageUri],
    );
    useEffect(() => {
      if (!imageUri || !isVisible || !isFocused || !appActive) return;
      const cached =
        getCachedAmbientPalette('shared-image-accent-v3:' + imageUri) ||
        getCachedAmbientPalette(`image:${imageUri}`);
      if (cached) {
        setSearchButtonColor(mixHex(cached.primary, '#FFFFFF', 0.72));
        if (effectiveBackgroundStyle === 'ambient-fluid') {
          useAmbientArtworkStore.getState().setArtworkPalette(imageUri, cached);
        }
      }
    }, [appActive, effectiveBackgroundStyle, imageUri, isFocused, isVisible]);

    useEffect(() => {
      if (
        !isVisible ||
        isDrawerOpen ||
        !isFocused ||
        !appActive ||
        !imageUri ||
        loadedImageUri !== imageUri
      )
        return;
      let cancelled = false;
      extractHeroArtworkPalette(imageUri).then(result => {
        if (!cancelled && result) {
          setSearchButtonColor(result.buttonColor);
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
      imageUri,
      loadedImageUri,
      isVisible,
      isDrawerOpen,
      isFocused,
      appActive,
      effectiveBackgroundStyle,
    ]);
    const genres = useMemo(
      // Poster mode keeps genres to one short row to leave the poster room.
      () =>
        normalizeContentTags(
          heroData?.genres || heroData?.genre || heroData?.tags || [],
        ).slice(0, posterLike ? 2 : 3),
      [heroData, posterLike],
    );
    const openDetails = useCallback(() => {
      if (!hero?.link) {
        return;
      }
      navigation.navigate('Info', {
        link: hero.link,
        provider: provider.value,
        poster: heroData?.poster || heroData?.image || heroData?.background,
      });
    }, [hero, heroData, navigation, provider.value]);

    const isLight = isLightHex(colors.background);
    const scheme = isLight ? 'light' : 'dark';
    // The hero must fade into whatever the active background shows right below it,
    // including gradient presets, in both light and dark mode.
    const themeBackground = resolveThemeBackground(
      effectiveBackgroundStyle,
      scheme,
    );
    const fadeColor = ambientBackdrop
      ? ambientBackdrop.baseColor
      : themeBackground.gradientColors
        ? backdropColorAt(
            themeBackground.gradientColors,
            HERO_HEIGHT / Math.max(1, viewportHeight),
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
    const gradientLocations = isLight
      ? [0, 0.24, 0.56, 0.82, 1]
      : [0, 0.28, 0.7, 1];
    const watchNowColor =
      isLight && searchButtonColor === IMAGE_COLOR_FALLBACK
        ? colors.primary
        : searchButtonColor;

    if (!isTV) {
      const fullTitle = heroData?.name || heroData?.title || hero?.title || '';
      const language = fullTitle.match(
        /\[(Hindi|English|Tamil|Telugu|Malayalam|Kannada|Bengali|Marathi|Punjabi|Urdu|Multi(?:lingual)?|Dubbed)\]/i,
      );
      const title = language
        ? fullTitle.replace(language[0], '').replace(/\s+/g, ' ').trim()
        : fullTitle;
      const tag = hero?.cornerTag || hero?.tag;
      const badge =
        tag &&
        /new|season|premiere|winner|exclusive|episode|trending/i.test(tag)
          ? tag
          : null;
      const kind =
        heroData?.type === 'movie'
          ? 'Movie'
          : heroData?.type === 'series'
            ? 'TV Show'
            : undefined;
      const meta = [
        kind,
        ...genres.slice(0, language ? 1 : 2),
        language?.[1],
        heroData?.year,
      ]
        .filter(Boolean)
        .join(' · ');
      return (
        <GestureDetector gesture={swipeGesture}>
          <View
            style={{
              minHeight: phoneHeroHeight(viewportHeight),
              backgroundColor: fadeColor,
              overflow: 'hidden',
              justifyContent: 'flex-end',
            }}>
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, dragStyle]}>
              {!!imageUri && failedImageUri !== imageUri && (
                <Image
                  key={imageUri}
                  source={imageSource}
                  onLoad={updateSearchButtonColor}
                  onError={() => setFailedImageUri(imageUri)}
                  resizeMode="cover"
                  resizeMethod="resize"
                  style={{width: '100%', height: '100%'}}
                />
              )}
            </Animated.View>
            <LinearGradient
              pointerEvents="none"
              colors={[
                'rgba(0,0,0,0.42)',
                'transparent',
                'rgba(0,0,0,0.08)',
                'rgba(0,0,0,0.84)',
                fadeColor,
              ]}
              locations={[0, 0.23, 0.42, 0.81, 1]}
              style={StyleSheet.absoluteFill}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={title || 'More Info'}
              onPress={openDetails}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={{
                position: 'absolute',
                top: insets.top + 6,
                left: 20,
                right: 20,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
              }}>
              <Pressable
                disabled={!showMenuButton}
                accessibilityRole={showMenuButton ? 'button' : 'header'}
                accessibilityLabel={
                  showMenuButton ? 'Open provider drawer' : 'VEGA'
                }
                style={{flex: 1, alignItems: 'center', flexDirection: 'row'}}
                onPress={onOpenDrawer}>
                <AppText style={[screenHeading, {color: '#fff'}]}>VEGA</AppText>
                {showMenuButton && (
                  <MaterialCommunityIcons
                    name="chevron-down"
                    size={22}
                    color="#fff"
                  />
                )}
              </Pressable>
              <View
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: 'rgba(60,60,65,0.48)',
                }}>
                <CastButton
                  accessibilityLabel="Cast options"
                  tintColor="white"
                  style={{width: 24, height: 24}}
                />
              </View>
              <ProfileAction />
            </View>
            <View
              pointerEvents="box-none"
              style={{
                alignItems: 'center',
                paddingHorizontal: 20,
                paddingTop: insets.top + 62,
                paddingBottom: 14,
              }}>
              <Animated.View
                key={hero?.link || 'none'}
                entering={FadeIn.duration(260)}
                pointerEvents="none"
                style={{alignItems: 'center', width: '100%'}}>
                {!!badge && (
                  <View
                    style={{
                      backgroundColor: '#2C2C2E',
                      borderColor: '#ffffff36',
                      borderWidth: 1,
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 8,
                      marginBottom: 12,
                    }}>
                    <AppText
                      numberOfLines={1}
                      style={{color: 'white', fontWeight: '600', fontSize: 13}}>
                      {badge}
                    </AppText>
                  </View>
                )}
                {heroData?.logo && !logoFailed ? (
                  <Image
                    source={{uri: heroData.logo}}
                    onError={() => setLogoFailed(true)}
                    resizeMode="contain"
                    style={{width: '90%', height: 62, tintColor: '#fff'}}
                  />
                ) : (
                  <AppText
                    adjustsFontSizeToFit
                    minimumFontScale={0.68}
                    numberOfLines={2}
                    style={{
                      fontWeight: '900',
                      fontSize: 34,
                      lineHeight: 37,
                      letterSpacing: -1.1,
                      color: 'white',
                      textAlign: 'center',
                    }}>
                    {title}
                  </AppText>
                )}
                {!!meta && (
                  <AppText
                    numberOfLines={1}
                    style={{
                      fontSize: 15,
                      lineHeight: 20,
                      color: 'white',
                      marginTop: 10,
                    }}>
                    {meta}
                  </AppText>
                )}
              </Animated.View>
              <CinemaActions
                label="More Info"
                onPress={openDetails}
                saved={inLibrary}
                onSave={showHeroLibraryButton ? toggleLibrary : undefined}
              />
              <Pressable
                onPress={() => setSearchActive(true)}
                accessibilityRole="button"
                accessibilityLabel={`Search in ${provider.display_name}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingVertical: 9,
                  marginBottom: 5,
                }}>
                <MaterialCommunityIcons
                  name="magnify"
                  size={15}
                  color="#C7C7CC"
                />
                <AppText
                  numberOfLines={1}
                  style={{color: '#C7C7CC', fontSize: 13}}>
                  Search in {provider.display_name}
                </AppText>
              </Pressable>
              {readyLinks.length > 1 && (
                <View
                  style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
                  {heroes.map(
                    (post, index) =>
                      readyLinks.includes(post.link) && (
                        <View
                          key={post.link}
                          style={{
                            backgroundColor: '#FFFFFF80',
                            height: 7,
                            width: index === activeIndex ? 24 : 7,
                            borderRadius: 4,
                          }}>
                          {index === activeIndex && (
                            <View
                              style={{
                                width: 8,
                                height: 7,
                                borderRadius: 4,
                                backgroundColor: '#fff',
                              }}
                            />
                          )}
                        </View>
                      ),
                  )}
                </View>
              )}
            </View>
            {libraryItem && (
              <LibraryCollectionDialog
                visible
                item={libraryItem}
                onClose={() => setLibraryItem(null)}
              />
            )}
            <HomeProviderSearch
              searchActive={searchActive}
              setSearchActive={setSearchActive}
            />
          </View>
        </GestureDetector>
      );
    }

    const heroContent = (
      <View
        style={{
          backgroundColor: ambientBackdrop ? 'transparent' : fadeColor,
          height: HERO_HEIGHT,
          overflow: 'hidden',
        }}>
        {isTV ? (
          <View style={{position: 'absolute', inset: 0}}>
            {!imageUri || failedImageUri === imageUri ? (
              <View
                style={{
                  flex: 1,
                  backgroundColor: colors.surfaceContainer,
                }}
              />
            ) : !artworkReady ? null : (
              <View
                key={`hero-image-${imageUri}-${posterLike ? 'blur' : 'sharp'}`}
                style={{flex: 1}}>
                <Image
                  source={imageSource}
                  onLoad={updateSearchButtonColor}
                  onError={() => {
                    setFailedImageUri(imageUri);
                  }}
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
              <View
                style={{
                  flex: 1,
                  backgroundColor: colors.surfaceContainer,
                }}
              />
            ) : !artworkReady ? null : (
              <Animated.View
                key={`hero-image-${imageUri}-${posterLike ? 'blur' : 'sharp'}`}
                entering={FadeIn.duration(400)}
                style={{flex: 1}}>
                <Image
                  source={imageSource}
                  onLoad={updateSearchButtonColor}
                  onError={() => {
                    setFailedImageUri(imageUri);
                  }}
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
              heroHeight={HERO_HEIGHT}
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
            // The sharp poster sits over its blurred copy, between the top
            // buttons and the title block, never behind the text.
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
                  key={`poster-${imageUri}`}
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
                  key={`poster-${imageUri}`}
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

          {!externalControls && <TVFocusGuide
            trapFocusUp={true}
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              justifyContent: showMenuButton ? 'space-between' : 'flex-end',
              left: isTV ? 24 : 16,
              position: 'absolute',
              right: isTV ? 48 : 16,
              top: insets.top + (isTV ? 16 : 6),
              zIndex: 30,
            }}>
            {showMenuButton ? (
              <HeroTopButton
                ref={setHamburgerRef}
                onLayout={updateHamburgerNode}
                icon="menu"
                iconColor={searchButtonColor}
                label="Open provider drawer"
                disabled={isDrawerOpen}
                hasTVPreferredFocus={false}
                nextFocusRight={searchNode ?? undefined}
                nextFocusDown={watchNowNode ?? undefined}
                nextFocusUp={effectiveHamburgerNode ?? undefined}
                onPress={onOpenDrawer}
              />
            ) : null}
            <HeroTopButton
              ref={setSearchRef}
              onLayout={updateSearchNode}
              icon="magnify"
              iconColor={searchButtonColor}
              label={`Search in ${provider.display_name}`}
              hasTVPreferredFocus={false}
              nextFocusLeft={effectiveHamburgerNode ?? undefined}
              nextFocusRight={searchNode ?? undefined}
              nextFocusDown={watchNowNode ?? undefined}
              nextFocusUp={searchNode ?? undefined}
              onPress={() => setSearchActive(true)}
            />
          </TVFocusGuide>}

          <Animated.View
            entering={
              isTV
                ? undefined
                : FadeInDown.delay(100)
                    .springify()
                    .damping(18)
                    .stiffness(180)
            }
            onLayout={event =>
              setContentHeight(event.nativeEvent.layout.height)
            }
            style={{
              alignItems: 'center',
              bottom: HERO_CONTENT_BOTTOM,
              left: 20,
              position: 'absolute',
              right: 20,
            }}>
            {textReady ? (
              <Animated.View
                key={hero?.link || 'empty'}
                entering={isTV ? undefined : FadeIn.duration(350)}
                style={{alignItems: 'center', width: '100%'}}>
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
                ) : heroData?.title || hero?.title ? (
                  <AppText
                    numberOfLines={posterLike ? 1 : 2}
                    role={posterLike ? 'titleLargeEmphasized' : 'headlineLarge'}
                    style={{
                      color: isLight ? colors.onBackground : '#FFFFFF',
                      maxWidth: 300,
                      textAlign: 'center',
                    }}>
                    {heroData?.title || hero?.title}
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
                          paddingHorizontal: posterLike ? 8 : 10,
                          paddingVertical: posterLike ? 3 : 6,
                        }}>
                        <AppText
                          role={
                            posterLike
                              ? 'labelSmallEmphasized'
                              : 'labelMediumEmphasized'
                          }
                          style={{color: isLight ? colors.onSurface : '#FFFFFF'}}>
                          {genre}
                        </AppText>
                      </View>
                    ))}
                  </View>
                ) : null}
              </Animated.View>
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
                  ref={watchNowRef as any}
                  onLayout={updateWatchNowNode}
                  accessibilityRole="button"
                  accessibilityLabel="Watch now"
                  onPress={openDetails}>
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
                  ref={watchNowRef as any}
                  onLayout={updateWatchNowNode}
                  accessibilityRole="button"
                  accessibilityLabel="Watch now"
                  onPress={openDetails}>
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
                  hasTVPreferredFocus={
                    isTV && !isDrawerOpen && !searchActive && !libraryItem
                  }
                  containerColor={
                    ambientBackdrop ? ambientBackdrop.ctaFill : watchNowColor
                  }
                  contentColor={
                    ambientBackdrop
                      ? ambientBackdrop.ctaText
                      : getReadableContentColor(watchNowColor)
                  }
                  nextFocusUp={topFocusNode}
                  nextFocusRight={
                    (showHeroLibraryButton
                      ? libraryNode
                      : readyLinks.length > 1
                        ? prevHeroNode
                        : undefined) ?? undefined
                  }
                  onPress={openDetails}>
                  Watch now
                </Button>
              )}
              {showHeroLibraryButton && (
                <HeroTopButton
                  ref={setLibraryRef}
                  onLayout={updateLibraryNode}
                  filled
                  icon={inLibrary ? 'check' : 'plus'}
                  iconColor="#FFFFFF"
                  label={inLibrary ? 'Saved to Library' : 'Add to Library'}
                  onPress={toggleLibrary}
                  nextFocusLeft={watchNowNode}
                  nextFocusRight={
                    isTV && readyLinks.length > 1 ? prevHeroNode : undefined
                  }
                  nextFocusUp={topFocusNode}
                />
              )}
              {isTV && readyLinks.length > 1 && (
                <>
                  <HeroTopButton
                    ref={setPrevHeroRef}
                    onLayout={updatePrevHeroNode}
                    filled
                    icon="chevron-left"
                    iconColor="#FFFFFF"
                    label="Previous featured title"
                    onPress={() => step(-1)}
                    nextFocusLeft={
                      showHeroLibraryButton ? libraryNode : watchNowNode
                    }
                    nextFocusRight={nextHeroNode ?? undefined}
                    nextFocusUp={topFocusNode}
                  />
                  <HeroTopButton
                    ref={setNextHeroRef}
                    onLayout={updateNextHeroNode}
                    filled
                    icon="chevron-right"
                    iconColor="#FFFFFF"
                    label="Next featured title"
                    onPress={() => step(1)}
                    nextFocusLeft={prevHeroNode ?? undefined}
                    nextFocusRight={nextHeroNode ?? undefined}
                    nextFocusUp={topFocusNode}
                  />
                </>
              )}
            </View>
          </Animated.View>
          {/* The dots sit below the title block so they never take space from
            the poster. */}
          {readyLinks.length > 1 ? (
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
              {heroes.map((post, index) =>
                readyLinks.includes(post.link) ? (
                  <View
                    key={post.link}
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

          {libraryItem && (
            <LibraryCollectionDialog
              visible
              item={libraryItem}
              onClose={() => setLibraryItem(null)}
            />
          )}

          {/* Full-screen Search Overlay with Auto-completion Suggestions */}
{!externalControls && <HomeProviderSearch searchActive={searchActive} setSearchActive={setSearchActive} />}
      </View>
    );

    if (isTV) {
      return heroContent;
    }

    return <GestureDetector gesture={swipeGesture}>{heroContent}</GestureDetector>;
  },
);

Hero.displayName = 'Hero';

export default Hero;
