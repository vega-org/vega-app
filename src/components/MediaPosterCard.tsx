import {NavigationContext} from '@react-navigation/native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {
  Image,
  Pressable,
  TouchableOpacity,
  View,
  type PressableStateCallbackType,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {PosterCornerTag} from './PosterCornerTag';
import {useM3Colors} from '../theme/M3PaletteContext';
import AppText from './ui/Text';
import {isTV} from '../lib/tv/constants';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import {useTVRemote} from '../lib/tv/useTVRemote';
import {
  useSafeIsNavFocused,
  useTVNavFocusMemory,
} from '../lib/tv/useTVNavFocusMemory';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_FOCUS_SPRING,
  TV_PRESS_DURATION,
} from '../theme/motion';

const TV_EASE_OUT =
  typeof Easing?.bezier === 'function'
    ? Easing.bezier(0.23, 1, 0.32, 1)
    : Easing?.out?.(Easing.ease);
const TV_FOCUS_SPRING_CONFIG = {
  ...TV_FOCUS_SPRING,
  ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
};

const useSafeReducedMotion =
  typeof useReducedMotion === 'function' ? useReducedMotion : () => false;

export const parseAspectRatio = (
  ratio?: number | string,
  fallback: number = 2 / 3,
): number => {
  if (typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0) {
    return ratio;
  }
  if (typeof ratio === 'string') {
    const trimmed = ratio.trim();
    if (trimmed.includes(':')) {
      const [w, h] = trimmed.split(':').map(Number);
      if (w > 0 && h > 0) return w / h;
    }
    if (trimmed.includes('/')) {
      const [w, h] = trimmed.split('/').map(Number);
      if (w > 0 && h > 0) return w / h;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return fallback;
};

export const getResponsiveCardWidth = (
  _windowWidth?: number,
  aspectRatio?: number | string,
): number => {
  const ratio = parseAspectRatio(aspectRatio, 2 / 3);
  if (ratio > 1.2) return 220;
  if (ratio > 0.85) return 150;
  return 124;
};

interface MediaPosterCardProps {
  title: string;
  poster?: string;
  width: number;
  subtitle?: string;
  badge?: number | string;
  aspectRatio?: number | string;
  borderRadius?: number;
  tag?: string;
  cornerTag?: string;
  selected?: boolean;
  selectionMode?: boolean;
  hasTVPreferredFocus?: boolean;
  nextFocusUp?: number | null;
  nextFocusDown?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  onPress: () => void;
  onLongPress?: () => void;
  onTouchRelease?: () => void;
  onFocus?: () => void;
  onLayout?: (event: any) => void;
}

// TV boxes have little GPU headroom, and a row of cards entering at once
// competes with D-pad focus animations. Cards appear without a transition there.

// Native opacity feedback avoids rerendering poster contents on every phone press.
const IDLE_PRESSABLE_STATE = {
  pressed: false,
  focused: false,
  hovered: false,
} as PressableStateCallbackType;

const MobilePosterTouchable = React.forwardRef<
  View,
  React.ComponentProps<typeof Pressable>
>(({style, children, delayLongPress, ...props}, ref) => (
  <TouchableOpacity
    {...(props as React.ComponentProps<typeof TouchableOpacity>)}
    delayLongPress={delayLongPress ?? undefined}
    ref={ref as any}
    activeOpacity={0.65}
    style={typeof style === 'function' ? style(IDLE_PRESSABLE_STATE) : style}>
    {typeof children === 'function' ? children(IDLE_PRESSABLE_STATE) : children}
  </TouchableOpacity>
));

interface PosterArtworkProps {
  title: string;
  poster?: string;
  subtitle?: string;
  badge?: number | string;
  activeTag?: string;
  width: number;
  selected: boolean;
  selectionMode: boolean;
  activeAspectRatio: number;
  activeBorderRadius: number;
  focusBorderColor: string;
  borderAnimatedStyle?: ReturnType<typeof useAnimatedStyle>;
}

const PosterCardInner: React.FC<PosterArtworkProps> = ({
  title,
  poster,
  subtitle,
  badge,
  activeTag,
  width,
  selected,
  selectionMode,
  activeAspectRatio,
  activeBorderRadius,
  focusBorderColor,
  borderAnimatedStyle,
}) => {
  const colors = useM3Colors();
  return (
    <>
      <View
        style={{
          backgroundColor: colors.surfaceContainerHigh,
          borderRadius: activeBorderRadius,
          overflow: 'hidden',
          width: selected ? width - 8 : width,
          position: 'relative',
          borderWidth: selected ? 2 : 0,
          borderColor: selected ? colors.primary : 'transparent',
        }}>
        {badge != null ? (
          <View
            style={{
              position: 'absolute',
              top: 6,
              left: 6,
              backgroundColor: colors.primaryContainer,
              borderRadius: Math.min(8, activeBorderRadius),
              paddingHorizontal: 7,
              paddingVertical: 2,
              zIndex: 5,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
            }}>
            <AppText
              role="labelSmallEmphasized"
              style={{
                color: colors.onPrimaryContainer,
                fontWeight: '800',
                fontSize: 11,
              }}>
              {badge}
            </AppText>
          </View>
        ) : activeTag != null && activeTag.trim().length > 0 ? (
          <PosterCornerTag
            tag={activeTag}
            posterWidth={selected ? width - 8 : width}
            posterBorderRadius={activeBorderRadius}
          />
        ) : null}

        {selectionMode ? (
          <View
            style={{
              position: 'absolute',
              top: 6,
              right: 6,
              backgroundColor: selected ? colors.primary : 'rgba(0,0,0,0.55)',
              borderRadius: 12,
              width: 22,
              height: 22,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 5,
              borderWidth: 1,
              borderColor: selected ? colors.primary : 'rgba(255,255,255,0.6)',
            }}>
            {selected ? (
              <MaterialCommunityIcons
                name="check"
                size={14}
                color={colors.onPrimary}
              />
            ) : null}
          </View>
        ) : null}

        {poster ? (
          <Image
            source={{uri: poster}}
            resizeMode="cover"
            // Decode at card size. Android otherwise decodes remote
            // images at full resolution, which wastes memory and
            // causes jank while scrolling on low-end phones and TVs.
            resizeMethod="resize"
            style={{
              aspectRatio: activeAspectRatio,
              width: '100%',
            }}
          />
        ) : (
          <View
            style={{
              alignItems: 'center',
              aspectRatio: activeAspectRatio,
              backgroundColor: colors.surfaceContainerHighest,
              justifyContent: 'center',
              width: selected ? width - 8 : width,
            }}>
            <AppText
              role="headlineMediumEmphasized"
              style={{color: colors.onSurfaceVariant}}>
              {title.slice(0, 1).toUpperCase()}
            </AppText>
          </View>
        )}

        {borderAnimatedStyle ? (
          // Drawn over the poster and kept mounted so TV focus fades cleanly.
          <Animated.View
            pointerEvents="none"
            style={[
              {
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                borderRadius: activeBorderRadius,
                borderWidth: 2.5,
                borderColor: focusBorderColor,
                zIndex: 10,
              },
              borderAnimatedStyle,
            ]}
          />
        ) : null}
      </View>
      {isTV && <>
      <AppText
        role="labelMediumEmphasized"
        ellipsizeMode="tail"
        numberOfLines={1}
        style={{
          color: selected ? colors.onPrimaryContainer : colors.onSurface,
          marginTop: selected ? 4 : 7,
          marginHorizontal: selected ? 4 : 0,
        }}>
        {title}
      </AppText>
      {subtitle ? (
        <AppText
          role="labelSmall"
          ellipsizeMode="tail"
          numberOfLines={1}
          style={{
            color: selected
              ? colors.onPrimaryContainer
              : colors.onSurfaceVariant,
            marginTop: 1,
            marginHorizontal: selected ? 4 : 0,
          }}>
          {subtitle}
        </AppText>
      ) : null}
      </>}
    </>
  );
};

const MobileMediaPosterCard = React.forwardRef<View, MediaPosterCardProps>(
  (
    {
      title,
      poster,
      width,
      subtitle,
      badge,
      aspectRatio,
      borderRadius,
      tag,
      cornerTag,
      selected = false,
      selectionMode = false,
      onPress,
      onLongPress,
      onTouchRelease,
      onLayout,
    },
    ref,
  ) => {
    const colors = useM3Colors();
    const navigation = React.useContext(NavigationContext);
    const activeAspectRatio = parseAspectRatio(aspectRatio, 2 / 3);
    const activeBorderRadius =
      typeof borderRadius === 'number' && borderRadius >= 0 ? borderRadius : 18;
    const activeTag = cornerTag || tag;

    const handlePress = React.useCallback(() => {
      if (navigation?.isFocused() === false) return;
      onPress();
    }, [navigation, onPress]);

    const handleLongPress = React.useCallback(() => {
      if (!onLongPress || navigation?.isFocused() === false) return;
      onLongPress();
    }, [navigation, onLongPress]);

    return (
      <View
        onTouchEnd={onTouchRelease}
        onTouchCancel={onTouchRelease}
        style={{
          width,
          paddingVertical: 6,
          overflow: 'visible',
          zIndex: 1,
        }}>
        <MobilePosterTouchable
          accessibilityLabel={title}
          accessibilityHint={subtitle}
          ref={ref as any}
          onLayout={onLayout}
          onPress={handlePress}
          onLongPress={onLongPress ? handleLongPress : undefined}
          delayLongPress={350}
          style={{
            borderRadius: activeBorderRadius + 4,
            backgroundColor: selected
              ? colors.primaryContainer
              : 'transparent',
            padding: selected ? 4 : 0,
            paddingBottom: selected ? 8 : 0,
            overflow: selected ? 'hidden' : 'visible',
          }}>
          <PosterCardInner
            title={title}
            poster={poster}
            subtitle={subtitle}
            badge={badge}
            activeTag={activeTag}
            width={width}
            selected={selected}
            selectionMode={selectionMode}
            activeAspectRatio={activeAspectRatio}
            activeBorderRadius={activeBorderRadius}
            focusBorderColor="transparent"
          />
        </MobilePosterTouchable>
      </View>
    );
  },
);

const TVMediaPosterCard = React.forwardRef<View, MediaPosterCardProps>(
  (
    {
      title,
      poster,
      width,
      subtitle,
      badge,
      aspectRatio,
      borderRadius,
      tag,
      cornerTag,
      selected = false,
      selectionMode = false,
      hasTVPreferredFocus = false,
      nextFocusUp,
      nextFocusDown,
      nextFocusLeft,
      nextFocusRight,
      onPress,
      onLongPress,
      onTouchRelease,
      onFocus,
      onLayout,
    },
    ref,
  ) => {
    const colors = useM3Colors();
    const reducedMotion = useSafeReducedMotion();
    const resolvedFocusScale = reducedMotion ? 1 : 1.05;
    const navigation = React.useContext(NavigationContext);
    const isNavFocused = useSafeIsNavFocused();
    const isCurrentlyFocusable = isNavFocused;
    const pressableRef = React.useRef<View>(null);
    React.useImperativeHandle(ref, () => pressableRef.current as View);
    const {
      preferredFocus,
      onFocus: rememberFocus,
      onBlur: forgetFocus,
    } = useTVNavFocusMemory({
      ref: pressableRef,
      isNavFocused,
      hasTVPreferredFocus,
    });
    const [isFocused, setIsFocused] = React.useState(false);
    const isFocusedRef = React.useRef(false);
    const scale = useSharedValue(1);
    const borderOpacity = useSharedValue(0);
    const activeAspectRatio = parseAspectRatio(aspectRatio, 2 / 3);
    const activeBorderRadius =
      typeof borderRadius === 'number' && borderRadius >= 0 ? borderRadius : 18;
    const activeTag = cornerTag || tag;
    const focusBorderColor = useTVFocusBorderColor();

    const animateScale = React.useCallback(
      (target: number) => {
        if (typeof withSpring === 'function') {
          scale.set(withSpring(target, TV_FOCUS_SPRING_CONFIG));
          return;
        }
        scale.set(withTiming(target, {duration: 150, easing: TV_EASE_OUT}));
      },
      [scale],
    );

    React.useEffect(() => {
      if (!isNavFocused && isFocused) {
        isFocusedRef.current = false;
        setIsFocused(false);
        animateScale(1);
        borderOpacity.set(
          withTiming(0, {
            duration: TV_BORDER_OUT_DURATION,
            easing: TV_EASE_OUT,
            ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
          }),
        );
      }
    }, [isNavFocused, isFocused, animateScale, borderOpacity]);

    const lastPressTime = React.useRef<number>(0);
    const handlePress = React.useCallback(() => {
      if (!isCurrentlyFocusable || navigation?.isFocused() === false) return;
      const now = Date.now();
      if (now - lastPressTime.current < 200) return;
      lastPressTime.current = now;
      onPress();
    }, [isCurrentlyFocusable, onPress, navigation]);

    // A long select can reach both Pressable.onLongPress and the remote
    // listener. Run once, or selection toggles on and straight back off.
    const lastLongPressTime = React.useRef<number>(0);
    const handleLongPress = React.useCallback(() => {
      if (
        !onLongPress ||
        !isCurrentlyFocusable ||
        navigation?.isFocused() === false
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastLongPressTime.current < 800) return;
      lastLongPressTime.current = now;
      onLongPress();
    }, [onLongPress, isCurrentlyFocusable, navigation]);

    useTVRemote(
      evt => {
        if (!isFocused || !isCurrentlyFocusable) return;
        if (
          (evt.eventType === 'longSelect' || evt.eventType === 'menu') &&
          onLongPress &&
          (evt.eventKeyAction === undefined || evt.eventKeyAction === 1)
        ) {
          handleLongPress();
        }
      },
      isFocused && isCurrentlyFocusable,
    );

    const animatedCardStyle = useAnimatedStyle(() => {
      'worklet';
      return {transform: [{scale: scale.get()}]};
    });

    const borderAnimatedStyle = useAnimatedStyle(() => {
      'worklet';
      return {opacity: borderOpacity.get()};
    });

    return (
      <Animated.View
        onTouchEnd={onTouchRelease}
        onTouchCancel={onTouchRelease}
        style={[
          {
            width,
            paddingVertical: 6,
            overflow: 'visible',
            zIndex: isFocused ? 999 : 1,
          },
          animatedCardStyle,
        ]}>
        <Pressable
          ref={pressableRef as any}
          onLayout={onLayout}
          focusable={isCurrentlyFocusable}
          isTVSelectable={isCurrentlyFocusable}
          hasTVPreferredFocus={preferredFocus}
          nextFocusUp={nextFocusUp ?? undefined}
          nextFocusDown={nextFocusDown ?? undefined}
          nextFocusLeft={nextFocusLeft ?? undefined}
          nextFocusRight={nextFocusRight ?? undefined}
          onFocus={() => {
            if (isCurrentlyFocusable) {
              isFocusedRef.current = true;
              setIsFocused(true);
              rememberFocus();
              animateScale(resolvedFocusScale);
              borderOpacity.set(
                withTiming(1, {
                  duration: TV_BORDER_IN_DURATION,
                  easing: TV_EASE_OUT,
                  ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
                }),
              );
              onFocus?.();
            }
          }}
          onBlur={() => {
            isFocusedRef.current = false;
            setIsFocused(false);
            forgetFocus();
            animateScale(1);
            borderOpacity.set(
              withTiming(0, {
                duration: TV_BORDER_OUT_DURATION,
                easing: TV_EASE_OUT,
                ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
              }),
            );
          }}
          onPressIn={() => {
            if (isCurrentlyFocusable && !reducedMotion) {
              scale.set(
                withTiming(Math.max(0.95, resolvedFocusScale * 0.95), {
                  duration: TV_PRESS_DURATION,
                  easing: TV_EASE_OUT,
                  ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
                }),
              );
            }
          }}
          onPressOut={() => {
            if (isCurrentlyFocusable) {
              animateScale(isFocusedRef.current ? resolvedFocusScale : 1);
            }
          }}
          onPress={isCurrentlyFocusable ? handlePress : undefined}
          onLongPress={
            isCurrentlyFocusable && onLongPress ? handleLongPress : undefined
          }
          delayLongPress={350}
          style={{
            borderRadius: activeBorderRadius + 4,
            backgroundColor: selected
              ? colors.primaryContainer
              : 'transparent',
            padding: selected ? 4 : 0,
            paddingBottom: selected ? 8 : 0,
            overflow: 'visible',
          }}>
          <PosterCardInner
            title={title}
            poster={poster}
            subtitle={subtitle}
            badge={badge}
            activeTag={activeTag}
            width={width}
            selected={selected}
            selectionMode={selectionMode}
            activeAspectRatio={activeAspectRatio}
            activeBorderRadius={activeBorderRadius}
            focusBorderColor={focusBorderColor}
            borderAnimatedStyle={borderAnimatedStyle}
          />
        </Pressable>
      </Animated.View>
    );
  },
);

const MediaPosterCard = React.memo(
  isTV ? TVMediaPosterCard : MobileMediaPosterCard,
);

export default MediaPosterCard;
