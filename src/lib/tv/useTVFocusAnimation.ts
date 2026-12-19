import {useCallback, useRef, useState} from 'react';
import {Animated, Easing} from 'react-native';
import {isLowMemoryTV} from './performance';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_PRESS_DURATION,
} from '../../theme/motion';

export const TV_NATIVE_EASE_OUT =
  typeof Easing?.bezier === 'function'
    ? Easing.bezier(0.23, 1, 0.32, 1)
    : Easing?.out?.(Easing.ease);

interface UseTVFocusAnimationOptions {
  focusScale: number;
  pressMinScale?: number;
  pressScaleFactor?: number;
  disabled?: boolean;
}

/** Shared native-driver focus scale, press feedback, and border fade animations for TV controls. */
const useAnimatedFeedback = ({
  focusScale,
  pressMinScale = 0.94,
  pressScaleFactor = 0.96,
  disabled = false,
}: UseTVFocusAnimationOptions) => {
  const [focused, setFocused] = useState(false);
  const focusedRef = useRef(false);
  const scale = useRef(new Animated.Value(1)).current;
  const borderOpacity = useRef(new Animated.Value(0)).current;

  const animateScale = useCallback(
    (target: number) => {
      Animated.spring(scale, {
        toValue: target,
        tension: 260,
        friction: 26,
        useNativeDriver: true,
      }).start();
    },
    [scale],
  );

  const handleFocus = useCallback(() => {
    focusedRef.current = true;
    setFocused(true);
    animateScale(focusScale);
    Animated.timing(borderOpacity, {
      toValue: 1,
      duration: TV_BORDER_IN_DURATION,
      easing: TV_NATIVE_EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [animateScale, borderOpacity, focusScale]);

  const handleBlur = useCallback(() => {
    focusedRef.current = false;
    setFocused(false);
    animateScale(1);
    Animated.timing(borderOpacity, {
      toValue: 0,
      duration: TV_BORDER_OUT_DURATION,
      easing: TV_NATIVE_EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [animateScale, borderOpacity]);

  const handlePressIn = useCallback(() => {
    if (disabled) return;
    Animated.timing(scale, {
      toValue: Math.max(pressMinScale, focusScale * pressScaleFactor),
      duration: TV_PRESS_DURATION,
      easing: TV_NATIVE_EASE_OUT,
      useNativeDriver: true,
    }).start();
  }, [disabled, focusScale, pressMinScale, pressScaleFactor, scale]);

  const handlePressOut = useCallback(() => {
    if (disabled) return;
    animateScale(focusedRef.current ? focusScale : 1);
  }, [animateScale, disabled, focusScale]);

  return {
    focused,
    scale,
    borderOpacity,
    handleFocus,
    handleBlur,
    handlePressIn,
    handlePressOut,
  };
};

const noPressAnimation = () => {};

// Player controls and grid cards use the native Animated API instead of
// Reanimated. Keep both kinds of controls on the same TV focus policy.
const useImmediateFeedback = ({focusScale}: UseTVFocusAnimationOptions) => {
  const [focused, setFocused] = useState(false);
  const handleFocus = useCallback(() => setFocused(true), []);
  const handleBlur = useCallback(() => setFocused(false), []);
  return {
    focused,
    scale: focused ? focusScale : 1,
    borderOpacity: focused ? 1 : 0,
    handleFocus,
    handleBlur,
    handlePressIn: noPressAnimation,
    handlePressOut: noPressAnimation,
  };
};

export const useTVFocusAnimation = isLowMemoryTV
  ? useImmediateFeedback
  : useAnimatedFeedback;
