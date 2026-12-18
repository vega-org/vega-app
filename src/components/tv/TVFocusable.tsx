import React, {useRef, useCallback} from 'react';
import {NavigationContext} from '@react-navigation/native';
import * as RN from 'react-native';
import {
  TouchableOpacity,
  Pressable,
  View,
  ViewStyle,
  StyleProp,
  StyleSheet,
  findNodeHandle,
} from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  useSharedValue,
  useAnimatedStyle,
  useReducedMotion,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {
  isTV,
  TV_FOCUS_BORDER_WIDTH,
  TV_FOCUS_ANIMATION_DURATION,
} from '../../lib/tv/constants';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_FOCUS_SPRING,
  TV_PRESS_DURATION,
} from '../../theme/motion';

import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {
  useSafeIsNavFocused,
  useTVNavFocusMemory,
} from '../../lib/tv/useTVNavFocusMemory';

const TVFocusGuideView = (RN as any).TVFocusGuideView;
const AnimatedPressable = isTV
  ? Animated.createAnimatedComponent(Pressable)
  : Pressable;
const useSafeReducedMotion =
  typeof useReducedMotion === 'function' ? useReducedMotion : () => false;

const TV_EASE_OUT =
  typeof Easing?.bezier === 'function'
    ? Easing.bezier(0.23, 1, 0.32, 1)
    : Easing?.out?.(Easing.ease);
const TV_FOCUS_SPRING_CONFIG = {
  ...TV_FOCUS_SPRING,
  ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
};

const animateFocusScale = (
  sv: {set: (val: number) => void},
  target: number,
  durationFallback = TV_FOCUS_ANIMATION_DURATION,
) => {
  if (typeof withSpring === 'function') {
    sv.set(withSpring(target, TV_FOCUS_SPRING_CONFIG));
    return;
  }
  sv.set(
    withTiming(target, {
      duration: durationFallback,
      easing: TV_EASE_OUT,
    }),
  );
};

export interface TVFocusableProps {
  children: React.ReactNode | ((state: {focused: boolean}) => React.ReactNode);
  onPress?: () => void;
  onLongPress?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  style?: StyleProp<ViewStyle>;
  focusedStyle?: ViewStyle;
  disabled?: boolean;
  hasTVPreferredFocus?: boolean;
  nextFocusUp?: number | null;
  nextFocusDown?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  focusScale?: number;
  focusBorderColor?: string;
  showFocusBorder?: boolean;
  borderRadius?: number;
  /** Save this element as the navigation rail's D-pad right target. */
  registerScreenFocus?: boolean;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityRole?: RN.AccessibilityRole | string;
  accessibilityState?: RN.AccessibilityState;
  onLayout?: (event: RN.LayoutChangeEvent) => void;
}

const TVFocusableImpl = React.forwardRef<View, TVFocusableProps>(
  (
    {
      children,
      onPress,
      onLongPress,
      onFocus,
      onBlur,
      onLayout,
      style,
      focusedStyle,
      disabled = false,
      hasTVPreferredFocus = false,
      nextFocusUp,
      nextFocusDown,
      nextFocusLeft,
      nextFocusRight,
      focusScale = 1.03,
      focusBorderColor,
      showFocusBorder = true,
      borderRadius = 8,
      registerScreenFocus = true,
      testID,
      accessibilityLabel,
      accessibilityRole,
      accessibilityState,
    },
    forwardedRef,
  ) => {
    const effectiveFocusBorderColor = useTVFocusBorderColor(focusBorderColor);
    const reducedMotion = useSafeReducedMotion();
    const resolvedFocusScale = reducedMotion ? 1 : focusScale;

    const isNavFocused = useSafeIsNavFocused();
    const isCurrentlyFocusable = !disabled && isNavFocused;

    const buttonRef = useRef<View>(null);
    React.useImperativeHandle(forwardedRef, () => buttonRef.current as View);
    const {
      preferredFocus,
      onFocus: rememberFocus,
      onBlur: forgetFocus,
    } = useTVNavFocusMemory({
      ref: buttonRef,
      isNavFocused,
      hasTVPreferredFocus,
      registerScreenFocus,
    });

    const [isFocused, setIsFocused] = React.useState(false);
    const isFocusedRef = useRef(false);
    // A view that turns disabled while focused (loading, busy, deleting) drops
    // TV focus and nothing takes it. Keep it focusable until focus moves away;
    // presses stay blocked.
    const nativeFocusable =
      isCurrentlyFocusable || (isTV && isNavFocused && disabled && isFocused);
    const lastPressTime = useRef<number>(0);
    const scale = useSharedValue(1);
    const borderOpacity = useSharedValue(0);

    React.useEffect(() => {
      if (!isNavFocused && isFocused) {
        isFocusedRef.current = false;
        setIsFocused(false);
        animateFocusScale(scale, 1);
        borderOpacity.set(
          withTiming(0, {
            duration: TV_BORDER_OUT_DURATION,
            easing: TV_EASE_OUT,
            ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
          }),
        );
      }
    }, [isNavFocused, isFocused, scale, borderOpacity]);

    const handlePress = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      if (isTV) {
        const now = Date.now();
        if (now - lastPressTime.current < 200) return;
        lastPressTime.current = now;
      }
      onPress?.();
    }, [isCurrentlyFocusable, onPress]);

    const handlePressIn = useCallback(() => {
      if (!isCurrentlyFocusable || reducedMotion) return;
      const pressScale = Math.max(0.94, resolvedFocusScale * 0.96);
      scale.set(
        withTiming(pressScale, {
          duration: TV_PRESS_DURATION,
          easing: TV_EASE_OUT,
          ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
        }),
      );
    }, [isCurrentlyFocusable, reducedMotion, resolvedFocusScale, scale]);

    const handlePressOut = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      animateFocusScale(scale, isFocusedRef.current ? resolvedFocusScale : 1);
    }, [isCurrentlyFocusable, resolvedFocusScale, scale]);

    const handleFocus = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      isFocusedRef.current = true;
      setIsFocused(true);
      rememberFocus();
      animateFocusScale(scale, resolvedFocusScale);
      borderOpacity.set(
        withTiming(1, {
          duration: TV_BORDER_IN_DURATION,
          easing: TV_EASE_OUT,
          ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
        }),
      );
      onFocus?.();
    }, [
      onFocus,
      scale,
      borderOpacity,
      isCurrentlyFocusable,
      rememberFocus,
      resolvedFocusScale,
    ]);

    const handleBlur = useCallback(() => {
      isFocusedRef.current = false;
      setIsFocused(false);
      forgetFocus();
      animateFocusScale(scale, 1);
      borderOpacity.set(
        withTiming(0, {
          duration: TV_BORDER_OUT_DURATION,
          easing: TV_EASE_OUT,
          ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
        }),
      );
      onBlur?.();
    }, [onBlur, scale, borderOpacity, forgetFocus]);

    const animatedStyle = useAnimatedStyle(() => {
      'worklet';
      return {
        transform: [{scale: scale.get()}],
      };
    });

    const borderAnimatedStyle = useAnimatedStyle(() => {
      'worklet';
      return {
        opacity: borderOpacity.get(),
      };
    });

    const renderedChildren =
      typeof children === 'function'
        ? children({focused: isFocused})
        : children;

    return (
      <AnimatedPressable
        ref={buttonRef as any}
        onLayout={onLayout}
        onPress={isCurrentlyFocusable ? handlePress : undefined}
        onPressIn={isCurrentlyFocusable ? handlePressIn : undefined}
        onPressOut={isCurrentlyFocusable ? handlePressOut : undefined}
        onLongPress={isCurrentlyFocusable ? onLongPress : undefined}
        onFocus={handleFocus}
        onBlur={handleBlur}
        disabled={!nativeFocusable}
        hasTVPreferredFocus={preferredFocus && !disabled}
        nextFocusUp={nextFocusUp ?? undefined}
        nextFocusDown={nextFocusDown ?? undefined}
        nextFocusLeft={nextFocusLeft ?? undefined}
        nextFocusRight={nextFocusRight ?? undefined}
        focusable={nativeFocusable}
        isTVSelectable={nativeFocusable}
        testID={testID}
        accessibilityLabel={accessibilityLabel}
        accessibilityRole={accessibilityRole as any}
        accessibilityState={accessibilityState}
        style={[
          style,
          animatedStyle,
          isFocused && focusedStyle,
          isFocused ? {zIndex: 999} : undefined,
        ]}>
        {renderedChildren}
        {showFocusBorder && (
          <Animated.View
            style={[
              styles.focusBorder,
              {
                borderColor: effectiveFocusBorderColor,
                borderRadius: borderRadius,
              },
              borderAnimatedStyle,
            ]}
            pointerEvents="none"
          />
        )}
      </AnimatedPressable>
    );
  },
);

export interface TVFocusGuideProps {
  children: React.ReactNode;
  destinations?: React.RefObject<any>[];
  autoFocus?: boolean;
  enabled?: boolean;
  focusable?: boolean;
  trapFocusLeft?: boolean;
  trapFocusRight?: boolean;
  trapFocusUp?: boolean;
  trapFocusDown?: boolean;
  style?: StyleProp<ViewStyle>;
}

const MobileFocusable = React.forwardRef<View, TVFocusableProps>(
  (props, ref) => {
    const navigation = React.useContext(NavigationContext);
    const {
      disabled,
      onPress: pressCallback,
      onLongPress: longPressCallback,
    } = props;
    const onPress = useCallback(() => {
      if (!disabled && navigation?.isFocused() !== false) pressCallback?.();
    }, [navigation, disabled, pressCallback]);
    const onLongPress = useCallback(() => {
      if (!disabled && navigation?.isFocused() !== false) longPressCallback?.();
    }, [navigation, disabled, longPressCallback]);
    return (
      <TouchableOpacity
        ref={ref as any}
        onLayout={props.onLayout}
        onPress={onPress}
        onLongPress={props.onLongPress ? onLongPress : undefined}
        disabled={props.disabled}
        style={props.style}
        activeOpacity={0.7}
        testID={props.testID}
        accessibilityLabel={props.accessibilityLabel}
        accessibilityRole={props.accessibilityRole as any}
        accessibilityState={props.accessibilityState}>
        {typeof props.children === 'function'
          ? props.children({focused: false})
          : props.children}
      </TouchableOpacity>
    );
  },
);

export const TVFocusable = isTV ? TVFocusableImpl : MobileFocusable;

const TVFocusGuideImpl: React.FC<TVFocusGuideProps> = ({
  children,
  destinations,
  autoFocus = false,
  enabled = true,
  focusable,
  trapFocusLeft = false,
  trapFocusRight = false,
  trapFocusUp = false,
  trapFocusDown = false,
  style,
}) => {
  const [destinationHandles, setDestinationHandles] = React.useState<number[]>(
    [],
  );
  React.useLayoutEffect(() => {
    const next = (destinations || [])
      .map(ref => (ref.current ? findNodeHandle(ref.current) : null))
      .filter((handle): handle is number => handle != null);
    setDestinationHandles(previous =>
      previous.length === next.length &&
      previous.every((handle, index) => handle === next[index])
        ? previous
        : next,
    );
  });

  return (
    <TVFocusGuideView
      style={style}
      enabled={enabled}
      focusable={focusable}
      destinations={destinationHandles}
      autoFocus={autoFocus}
      trapFocusLeft={trapFocusLeft}
      trapFocusRight={trapFocusRight}
      trapFocusUp={trapFocusUp}
      trapFocusDown={trapFocusDown}>
      {children}
    </TVFocusGuideView>
  );
};

const MobileFocusGuide = ({children, style}: TVFocusGuideProps) => (
  <View style={style}>{children}</View>
);
export const TVFocusGuide =
  isTV && TVFocusGuideView ? TVFocusGuideImpl : MobileFocusGuide;

const styles = StyleSheet.create({
  focusBorder: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderWidth: TV_FOCUS_BORDER_WIDTH,
    borderRadius: 8,
    backgroundColor: 'transparent',
  },
});

export default TVFocusable;
