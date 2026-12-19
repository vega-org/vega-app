import React, {forwardRef} from 'react';
import {Animated, Pressable, StyleSheet, View} from 'react-native';
import {NativeTVFocusRing, nativeFocusRingAnimated} from './NativeTVFocusRing';
import {isTV} from '../../lib/tv/constants';
import {isLowMemoryTV} from '../../lib/tv/performance';
import {useTVFocusAnimation} from '../../lib/tv/useTVFocusAnimation';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';

type Props = React.ComponentProps<typeof Pressable> & {
  focusRadius?: number;
  focusWidth?: number;
  focusScale?: number;
  focusBorderColor?: string;
};

const FocusPressable = isLowMemoryTV ? Pressable : Animated.createAnimatedComponent(Pressable);
const FocusRing = isLowMemoryTV ? View : Animated.View;

const MobileFallbackPressable = forwardRef<View, Props>(
  function MobileFallbackPressableView(
    {
      children,
      focusRadius: _r,
      focusWidth: _w,
      focusScale: _s,
      focusBorderColor: _c,
      ...props
    },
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
      focusBorderColor,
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
    const color = useTVFocusBorderColor(focusBorderColor);
    const {
      focused,
      scale,
      borderOpacity,
      handleFocus,
      handleBlur,
      handlePressIn,
      handlePressOut,
    } = useTVFocusAnimation({
      focusScale,
      pressMinScale: 0.92,
      pressScaleFactor: 0.94,
      disabled: Boolean(disabled),
    });

    React.useEffect(() => {
      if ((disabled || props.focusable === false) && focused) {
        handleBlur();
      }
    }, [disabled, props.focusable, focused, handleBlur]);

    const ring = (
      <FocusRing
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
    );

    return (
      <FocusPressable
        {...props}
        disabled={disabled}
        ref={ref as any}
        onFocus={event => {
          handleFocus();
          onFocus?.(event);
        }}
        onBlur={event => {
          handleBlur();
          onBlur?.(event);
        }}
        onPressIn={event => {
          handlePressIn();
          onPressIn?.(event);
        }}
        onPressOut={event => {
          handlePressOut();
          onPressOut?.(event);
        }}
        style={[
          style as any,
          {transform: [{scale}]},
          !isLowMemoryTV && focused ? {zIndex: 999} : undefined,
        ]}>
        {typeof children === 'function'
          ? state => <>{children(state)}{ring}</>
          : <>{children}{ring}</>}
      </FocusPressable>
    );
  },
);

const NativeFocusPressable = forwardRef<View, Props>(
  function NativeFocusPressableView(
    {children, focusRadius = 12, focusWidth = 2.5, focusScale = 1.06,
      focusBorderColor, ...props},
    ref,
  ) {
    const color = useTVFocusBorderColor(focusBorderColor);
    const ring = NativeTVFocusRing && (
      <NativeTVFocusRing
        pointerEvents="none"
        style={StyleSheet.absoluteFill}
        ringColor={color}
        ringRadius={focusRadius}
        ringWidth={focusWidth}
        focusScale={focusScale}
        animateFocus={nativeFocusRingAnimated}
      />
    );
    return (
      <Pressable {...props} ref={ref}>
        {typeof children === 'function'
          ? state => <>{children(state)}{ring}</>
          : <>{children}{ring}</>}
      </Pressable>
    );
  },
);

const TVFocusPressable = !isTV ? MobileFallbackPressable
  : NativeTVFocusRing ? NativeFocusPressable : TVFocusPressableImpl;

export default TVFocusPressable;
