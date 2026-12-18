import React, {useCallback, useRef, useState} from 'react';
import {
  Animated,
  Easing,
  Pressable,
  TouchableOpacity,
  type TouchableOpacityProps,
} from 'react-native';
import {isTV, TV_FOCUS_BORDER_WIDTH} from '../../lib/tv/constants';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_PRESS_DURATION,
} from '../../theme/motion';

export interface TVTouchableProps extends TouchableOpacityProps {
  className?: string;
  focusBorderColor?: string;
  focusBorderRadius?: number;
  focusScale?: number;
  hasTVPreferredFocus?: boolean;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const TV_NATIVE_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const MobileTouchable = ({
  children,
  style,
  focusBorderColor: _focusBorderColor,
  focusBorderRadius: _focusBorderRadius,
  focusScale: _focusScale,
  hasTVPreferredFocus: _hasTVPreferredFocus,
  activeOpacity,
  onFocus,
  onBlur,
  ...props
}: TVTouchableProps) => (
  <TouchableOpacity
    {...props}
    activeOpacity={activeOpacity}
    onFocus={onFocus}
    onBlur={onBlur}
    style={style}>
    {children}
  </TouchableOpacity>
);

/**
 * Drop-in TouchableOpacity that shows a smooth focus ring on TV.
 *
 * Uses no theme or navigation context, so it also works inside error
 * boundaries and dialogs mounted outside the providers.
 */
const TVTouchableImpl = ({
  children,
  style,
  focusBorderColor = '#FFFFFF',
  focusBorderRadius = 8,
  focusScale = 1.03,
  activeOpacity: _activeOpacity,
  onFocus,
  onBlur,
  onPressIn,
  onPressOut,
  ...props
}: TVTouchableProps) => {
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

  return (
    <AnimatedPressable
      {...(props as any)}
      // Keep a focused button focusable when it turns disabled, or focus is
      // lost. Presses stay blocked.
      disabled={props.disabled && !focused}
      onPress={props.disabled ? undefined : props.onPress}
      onLongPress={props.disabled ? undefined : props.onLongPress}
      focusable={!props.disabled || focused}
      onPressIn={event => {
        if (!props.disabled) {
          Animated.timing(scale, {
            toValue: Math.max(0.94, focusScale * 0.96),
            duration: TV_PRESS_DURATION,
            easing: TV_NATIVE_EASE_OUT,
            useNativeDriver: true,
          }).start();
        }
        onPressIn?.(event as any);
      }}
      onPressOut={event => {
        if (!props.disabled) {
          animateScale(focusedRef.current ? focusScale : 1);
        }
        onPressOut?.(event as any);
      }}
      onFocus={event => {
        focusedRef.current = true;
        setFocused(true);
        animateScale(focusScale);
        Animated.timing(borderOpacity, {
          toValue: 1,
          duration: TV_BORDER_IN_DURATION,
          easing: TV_NATIVE_EASE_OUT,
          useNativeDriver: true,
        }).start();
        onFocus?.(event);
      }}
      onBlur={event => {
        focusedRef.current = false;
        setFocused(false);
        animateScale(1);
        Animated.timing(borderOpacity, {
          toValue: 0,
          duration: TV_BORDER_OUT_DURATION,
          easing: TV_NATIVE_EASE_OUT,
          useNativeDriver: true,
        }).start();
        onBlur?.(event);
      }}
      style={[
        style,
        {transform: [{scale}]},
        focused ? {zIndex: 999} : undefined,
      ]}>
      {children}
      <Animated.View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: focusBorderRadius,
          borderWidth: TV_FOCUS_BORDER_WIDTH,
          borderColor: focusBorderColor,
          opacity: borderOpacity,
        }}
      />
    </AnimatedPressable>
  );
};

const TVTouchable = isTV ? TVTouchableImpl : MobileTouchable;

export default TVTouchable;
