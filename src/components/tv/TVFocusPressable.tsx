import React, {forwardRef} from 'react';
import {Animated, Pressable, View} from 'react-native';
import {isTV} from '../../lib/tv/constants';
import {useTVFocusAnimation} from '../../lib/tv/useTVFocusAnimation';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';

type Props = React.ComponentProps<typeof Pressable> & {
  focusRadius?: number;
  focusWidth?: number;
  focusScale?: number;
  focusBorderColor?: string;
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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

    return (
      <AnimatedPressable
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
