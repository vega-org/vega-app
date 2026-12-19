import React from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  TouchableOpacity,
  type TouchableOpacityProps,
} from 'react-native';
import {isTV, TV_FOCUS_BORDER_WIDTH} from '../../lib/tv/constants';
import {isLowMemoryTV} from '../../lib/tv/performance';
import {NativeTVFocusRing, nativeFocusRingAnimated} from './NativeTVFocusRing';
import {useTVFocusAnimation} from '../../lib/tv/useTVFocusAnimation';

export interface TVTouchableProps extends TouchableOpacityProps {
  className?: string;
  focusBorderColor?: string;
  focusBorderRadius?: number;
  focusScale?: number;
  hasTVPreferredFocus?: boolean;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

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
    pressMinScale: 0.94,
    pressScaleFactor: 0.96,
    disabled: Boolean(props.disabled),
  });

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
        handlePressIn();
        onPressIn?.(event as any);
      }}
      onPressOut={event => {
        handlePressOut();
        onPressOut?.(event as any);
      }}
      onFocus={event => {
        handleFocus();
        onFocus?.(event);
      }}
      onBlur={event => {
        handleBlur();
        onBlur?.(event);
      }}
      style={[
        style,
        {transform: [{scale}]},
        !isLowMemoryTV && focused ? {zIndex: 999} : undefined,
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

const NativeTVTouchable = ({
  children,
  style,
  focusBorderColor = '#FFFFFF',
  focusBorderRadius = 8,
  focusScale = 1.03,
  activeOpacity: _activeOpacity,
  onFocus,
  onBlur,
  ...props
}: TVTouchableProps) => {
  const isFocusedRef = React.useRef(false);
  const [holdDisabledFocus, setHoldDisabledFocus] = React.useState(false);

  React.useEffect(() => {
    if (props.disabled && isFocusedRef.current) {
      setHoldDisabledFocus(prev => (prev ? prev : true));
    } else if (!props.disabled) {
      setHoldDisabledFocus(prev => (prev ? false : prev));
    }
  }, [props.disabled]);

  const nativeDisabled = Boolean(props.disabled && !holdDisabledFocus);

  return (
    <Pressable
      {...(props as any)}
      disabled={nativeDisabled}
      onPress={props.disabled ? undefined : props.onPress}
      onLongPress={props.disabled ? undefined : props.onLongPress}
      focusable={!nativeDisabled}
      onFocus={event => {
        isFocusedRef.current = true;
        onFocus?.(event);
      }}
      onBlur={event => {
        isFocusedRef.current = false;
        setHoldDisabledFocus(prev => (prev ? false : prev));
        onBlur?.(event);
      }}
      style={style}>
      {children}
      {NativeTVFocusRing ? (
        <NativeTVFocusRing
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
          ringColor={focusBorderColor}
          ringRadius={focusBorderRadius}
          ringWidth={TV_FOCUS_BORDER_WIDTH}
          focusScale={focusScale}
          animateFocus={nativeFocusRingAnimated}
        />
      ) : null}
    </Pressable>
  );
};

const TVTouchable = !isTV
  ? MobileTouchable
  : NativeTVFocusRing
    ? NativeTVTouchable
    : TVTouchableImpl;

export default TVTouchable;
