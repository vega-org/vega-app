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

import {isLowMemoryTV} from '../../lib/tv/performance';
import {NativeTVFocusRing, nativeFocusRingAnimated} from './NativeTVFocusRing';

const FocusBorder = isLowMemoryTV ? View : Animated.View;
const AnimatedPressable = isTV && !isLowMemoryTV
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

const useAnimatedFocus = (_focused: boolean, focusScale: number) => {
  const focusedRef = useRef(false);
  const scale = useSharedValue(1);
  const borderOpacity = useSharedValue(0);

  const setFocus = useCallback((focused: boolean) => {
    focusedRef.current = focused;
    animateFocusScale(scale, focused ? focusScale : 1);
    borderOpacity.set(withTiming(focused ? 1 : 0, {
      duration: focused ? TV_BORDER_IN_DURATION : TV_BORDER_OUT_DURATION,
      easing: TV_EASE_OUT,
      ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
    }));
  }, [scale, borderOpacity, focusScale]);

  const pressIn = useCallback(() => {
    scale.set(withTiming(Math.max(0.94, focusScale * 0.96), {
      duration: TV_PRESS_DURATION,
      easing: TV_EASE_OUT,
      ...(ReduceMotion ? {reduceMotion: ReduceMotion.System} : {}),
    }));
  }, [focusScale, scale]);
  const pressOut = useCallback(() => {
    animateFocusScale(scale, focusedRef.current ? focusScale : 1);
  }, [focusScale, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{scale: scale.get()}],
  }));
  const borderAnimatedStyle = useAnimatedStyle(() => ({
    opacity: borderOpacity.get(),
  }));
  return {animatedStyle, borderAnimatedStyle, setFocus, pressIn, pressOut};
};

// Resolve this once per device. A low-memory TV can paint the focus ring in
// the same commit as the new selection without running two worklets per item.
const noAnimation = () => {};
const useStaticFocus = (focused: boolean, focusScale: number) => ({
  animatedStyle: {transform: [{scale: focused ? focusScale : 1}]},
  borderAnimatedStyle: {opacity: focused ? 1 : 0},
  setFocus: noAnimation,
  pressIn: undefined,
  pressOut: undefined,
});
const useFocusMotion = isLowMemoryTV ? useStaticFocus : useAnimatedFocus;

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

    const buttonRef = useRef<View | null>(null);
    const setButtonRef = useCallback(
      (node: View | null) => {
        buttonRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );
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
    // A view that turns disabled while focused (loading, busy, deleting) drops
    // TV focus and nothing takes it. Keep it focusable until focus moves away;
    // presses stay blocked.
    const nativeFocusable =
      isCurrentlyFocusable || (isTV && isNavFocused && disabled && isFocused);
    const lastPressTime = useRef<number>(0);
    const {animatedStyle, borderAnimatedStyle, setFocus, pressIn, pressOut} =
      useFocusMotion(isFocused, resolvedFocusScale);

    React.useEffect(() => {
      if (!isNavFocused && isFocused) {
        setIsFocused(false);
        setFocus(false);
      }
    }, [isNavFocused, isFocused, setFocus]);

    const handlePress = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      if (isTV) {
        const now = Date.now();
        if (now - lastPressTime.current < 200) return;
        lastPressTime.current = now;
      }
      onPress?.();
    }, [isCurrentlyFocusable, onPress]);

    const handleFocus = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      setIsFocused(true);
      rememberFocus();
      setFocus(true);
      onFocus?.();
    }, [onFocus, setFocus, isCurrentlyFocusable, rememberFocus]);

    const handleBlur = useCallback(() => {
      setIsFocused(false);
      forgetFocus();
      setFocus(false);
      onBlur?.();
    }, [onBlur, setFocus, forgetFocus]);

    const renderedChildren =
      typeof children === 'function'
        ? children({focused: isFocused})
        : children;

    return (
      <AnimatedPressable
        ref={setButtonRef as any}
        onLayout={onLayout}
        onPress={isCurrentlyFocusable ? handlePress : undefined}
        onPressIn={isCurrentlyFocusable && !reducedMotion ? pressIn : undefined}
        onPressOut={isCurrentlyFocusable ? pressOut : undefined}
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
          !isLowMemoryTV && isFocused ? {zIndex: 999} : undefined,
        ]}>
        {renderedChildren}
        {showFocusBorder && (
          <FocusBorder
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

export type {TVFocusGuideProps} from './TVFocusGuide';
export {TVFocusGuide} from './TVFocusGuide';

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

const NativeTVFocusableImpl = React.forwardRef<View, TVFocusableProps>(
  (
    {
      children,
      onPress,
      onLongPress,
      onFocus,
      onBlur,
      onLayout,
      style,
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
    const buttonRef = useRef<View | null>(null);
    const setButtonRef = useCallback(
      (node: View | null) => {
        buttonRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef],
    );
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
    const isFocusedRef = useRef(false);
    const [holdDisabledFocus, setHoldDisabledFocus] = React.useState(false);

    React.useEffect(() => {
      if (!isNavFocused) {
        isFocusedRef.current = false;
        setHoldDisabledFocus(prev => (prev ? false : prev));
      } else if (disabled && isFocusedRef.current) {
        setHoldDisabledFocus(prev => (prev ? prev : true));
      } else if (!disabled) {
        setHoldDisabledFocus(prev => (prev ? false : prev));
      }
    }, [disabled, isNavFocused]);

    const nativeFocusable =
      isCurrentlyFocusable || (isTV && isNavFocused && disabled && holdDisabledFocus);
    const lastPressTime = useRef<number>(0);

    const handlePress = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      if (isTV) {
        const now = Date.now();
        if (now - lastPressTime.current < 200) return;
        lastPressTime.current = now;
      }
      onPress?.();
    }, [isCurrentlyFocusable, onPress]);

    const handleFocus = useCallback(() => {
      if (!isCurrentlyFocusable) return;
      isFocusedRef.current = true;
      rememberFocus();
      onFocus?.();
    }, [onFocus, isCurrentlyFocusable, rememberFocus]);

    const handleBlur = useCallback(() => {
      isFocusedRef.current = false;
      setHoldDisabledFocus(prev => (prev ? false : prev));
      forgetFocus();
      onBlur?.();
    }, [onBlur, forgetFocus]);

    return (
      <Pressable
        ref={setButtonRef as any}
        onLayout={onLayout}
        onPress={isCurrentlyFocusable ? handlePress : undefined}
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
        style={style}>
        {children as React.ReactNode}
        {NativeTVFocusRing ? (
          <NativeTVFocusRing
            pointerEvents="none"
            style={StyleSheet.absoluteFill}
            ringColor={effectiveFocusBorderColor}
            ringRadius={borderRadius}
            ringWidth={showFocusBorder ? TV_FOCUS_BORDER_WIDTH : 0}
            focusScale={resolvedFocusScale}
            animateFocus={nativeFocusRingAnimated && !reducedMotion}
          />
        ) : null}
      </Pressable>
    );
  },
);

const TVFocusableRouter = React.forwardRef<View, TVFocusableProps>(
  (props, ref) =>
    NativeTVFocusRing && !props.focusedStyle && typeof props.children !== 'function' ? (
      <NativeTVFocusableImpl {...props} ref={ref} />
    ) : (
      <TVFocusableImpl {...props} ref={ref} />
    ),
);

export const TVFocusable = isTV ? TVFocusableRouter : MobileFocusable;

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
