import React, {forwardRef, useCallback, useRef, useState} from 'react';
import {Animated, Easing, Pressable, View} from 'react-native';
import {isTV} from '../../lib/tv/constants';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_PRESS_DURATION,
} from '../../theme/motion';

type Props = React.ComponentProps<typeof Pressable> & {
  focusRadius?: number;
  focusWidth?: number;
  focusScale?: number;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const TV_NATIVE_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const MobileFallbackPressable = forwardRef<View, Props>(
  function MobileFallbackPressableView(
    {children, focusRadius: _r, focusWidth: _w, focusScale: _s, ...props},
    ref,
  ) {
    return (
      <Pressable {...props} ref={ref}>
        {children}
      </Pressable>
    );
  },
);

// Keep layout styles static: NativeWind does not preserve the player's layout
// when a focus-dependent style function is passed through its Pressable wrapper.
const TVFocusPressableImpl = forwardRef<View, Props>(
  function TVFocusPressableView(
    {
      children,
      focusRadius = 12,
      focusWidth = 2.5,
      focusScale = 1.06,
      style,
      onFocus,
      onBlur,
      onPressIn,
      onPressOut,
      disabled,
      ...props
    },
    ref,
  ) {
    const color = useTVFocusBorderColor();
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
        {...props}
        disabled={disabled}
        ref={ref as any}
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
        onPressIn={event => {
          if (!disabled) {
            Animated.timing(scale, {
              toValue: Math.max(0.92, focusScale * 0.94),
              duration: TV_PRESS_DURATION,
              easing: TV_NATIVE_EASE_OUT,
              useNativeDriver: true,
            }).start();
          }
          onPressIn?.(event);
        }}
        onPressOut={event => {
          if (!disabled) {
            animateScale(focusedRef.current ? focusScale : 1);
          }
          onPressOut?.(event);
        }}
        style={[
          style as any,
          {transform: [{scale}]},
          focused ? {zIndex: 999} : undefined,
        ]}>
        {state => (
          <>
            {typeof children === 'function' ? children(state) : children}
            <Animated.View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: 0,
                right: 0,
                bottom: 0,
                left: 0,
                borderRadius: focusRadius,
                borderWidth: focusWidth,
                borderColor: color,
                opacity: borderOpacity,
              }}
            />
          </>
        )}
      </AnimatedPressable>
    );
  },
);

const TVFocusPressable = isTV ? TVFocusPressableImpl : MobileFallbackPressable;

export default TVFocusPressable;
