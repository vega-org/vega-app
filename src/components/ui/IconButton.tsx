import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState, useRef, useEffect} from 'react';
import {
  Animated,
  ColorValue,
  Easing,
  Pressable,
  View,
  findNodeHandle,
} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isTV} from '../../lib/tv/constants';
import {useTVRemote} from '../../lib/tv/useTVRemote';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {
  TV_BORDER_IN_DURATION,
  TV_BORDER_OUT_DURATION,
  TV_PRESS_DURATION,
} from '../../theme/motion';

interface IconButtonProps {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  selected?: boolean;
  filled?: boolean;
  size?: number;
  buttonSize?: number;
  buttonWidth?: number;
  containerColor?: ColorValue;
  contentColor?: ColorValue;
  disabled?: boolean | null;
  onPress?: () => void;
  testID?: string;
  nextFocusUp?: number | null;
  nextFocusDown?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  onNodeHandle?: (handle: number | null) => void;
}

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const TV_NATIVE_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const MobileIconButton = React.forwardRef<View, IconButtonProps>(
  (
    {
      icon,
      label,
      selected = false,
      filled = false,
      size = 22,
      buttonSize = 40,
      buttonWidth,
      containerColor,
      contentColor,
      disabled,
      onPress,
      testID,
    },
    forwardedRef,
  ) => {
    const colors = useM3Colors();
    const hasContainer = selected || filled;
    const resolvedContentColor =
      contentColor || (selected ? colors.onSecondaryContainer : colors.primary);
    const resolvedButtonWidth = buttonWidth || buttonSize;
    const touchWidth = Math.max(resolvedButtonWidth, 48);
    const touchHeight = Math.max(buttonSize, 48);
    const borderRadius = buttonWidth ? buttonSize / 2.8 : touchHeight / 2;

    return (
      <Pressable
        ref={forwardedRef as any}
        testID={testID}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{disabled: Boolean(disabled), selected}}
        disabled={Boolean(disabled)}
        hitSlop={8}
        onPress={disabled ? undefined : onPress}
        pressRetentionOffset={24}
        android_ripple={{
          borderless: !buttonWidth,
          color: colors.onSurfaceVariant,
          radius: Math.max(touchWidth, touchHeight) / 2,
        }}
        style={({pressed}) => ({
          alignItems: 'center',
          backgroundColor: hasContainer
            ? containerColor || colors.secondaryContainer
            : pressed
              ? colors.surfaceContainerHigh
              : 'transparent',
          borderRadius,
          height: touchHeight,
          justifyContent: 'center',
          opacity: disabled ? 0.38 : pressed ? 0.8 : 1,
          width: touchWidth,
        })}>
        <MaterialCommunityIcons
          name={icon}
          size={size}
          color={resolvedContentColor}
          pointerEvents="none"
        />
      </Pressable>
    );
  },
);

const TVIconButton = React.forwardRef<View, IconButtonProps>(
  (
    {
      icon,
      label,
      selected = false,
      filled = false,
      size = 22,
      buttonSize = 40,
      buttonWidth,
      containerColor,
      contentColor,
      disabled,
      onPress,
      testID,
      nextFocusUp,
      nextFocusDown,
      nextFocusLeft,
      nextFocusRight,
      onNodeHandle,
    },
    forwardedRef,
  ) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
    const resolvedFocusScale = 1.12;
    const [isFocused, setIsFocused] = useState(false);
    const isFocusedRef = useRef(false);
    const buttonRef = useRef<View | null>(null);
    const scale = useRef(new Animated.Value(1)).current;
    const borderOpacity = useRef(new Animated.Value(0)).current;

    const setButtonRef = React.useCallback(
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

    useEffect(() => {
      if (buttonRef.current && onNodeHandle) {
        const handle = findNodeHandle(buttonRef.current);
        onNodeHandle(handle);
      }
    }, [onNodeHandle]);

    const hasContainer = selected || filled;
    const resolvedContentColor =
      contentColor || (selected ? colors.onSecondaryContainer : colors.primary);
    const resolvedButtonWidth = buttonWidth || buttonSize;
    const touchWidth = Math.max(resolvedButtonWidth, 48);
    const touchHeight = Math.max(buttonSize, 48);
    const borderRadius = buttonWidth ? buttonSize / 2.8 : touchHeight / 2;
    const lastPressTime = React.useRef<number>(0);

    const handlePress = React.useCallback(() => {
      if (disabled || !onPress) return;
      const now = Date.now();
      if (now - lastPressTime.current < 200) return;
      lastPressTime.current = now;
      onPress();
    }, [disabled, onPress]);

    const animateScale = React.useCallback(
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

    useTVRemote(
      evt => {
        if (
          isFocused &&
          onPress &&
          !disabled &&
          (evt.eventType === 'select' || evt.eventType === 'playPause') &&
          (evt.eventKeyAction === undefined || evt.eventKeyAction === 1)
        ) {
          handlePress();
        }
      },
      isFocused && Boolean(onPress),
    );

    return (
      <AnimatedPressable
        ref={setButtonRef as any}
        testID={testID}
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{disabled: Boolean(disabled), selected}}
        // On TV keep a focused button focusable when it turns disabled, or focus
        // is lost. handlePress still ignores presses while disabled.
        disabled={Boolean(disabled) && !isFocused}
        focusable={!disabled || isFocused}
        isTVSelectable={!disabled || isFocused}
        nextFocusUp={nextFocusUp ?? undefined}
        nextFocusDown={nextFocusDown ?? undefined}
        nextFocusLeft={nextFocusLeft ?? undefined}
        nextFocusRight={nextFocusRight ?? undefined}
        onFocus={() => {
          isFocusedRef.current = true;
          setIsFocused(true);
          animateScale(resolvedFocusScale);
          Animated.timing(borderOpacity, {
            toValue: 1,
            duration: TV_BORDER_IN_DURATION,
            easing: TV_NATIVE_EASE_OUT,
            useNativeDriver: true,
          }).start();
        }}
        onBlur={() => {
          isFocusedRef.current = false;
          setIsFocused(false);
          animateScale(1);
          Animated.timing(borderOpacity, {
            toValue: 0,
            duration: TV_BORDER_OUT_DURATION,
            easing: TV_NATIVE_EASE_OUT,
            useNativeDriver: true,
          }).start();
        }}
        onPressIn={() => {
          if (!disabled) {
            Animated.timing(scale, {
              toValue: Math.max(0.92, resolvedFocusScale * 0.94),
              duration: TV_PRESS_DURATION,
              easing: TV_NATIVE_EASE_OUT,
              useNativeDriver: true,
            }).start();
          }
        }}
        onPressOut={() => {
          if (!disabled) {
            animateScale(isFocusedRef.current ? resolvedFocusScale : 1);
          }
        }}
        hitSlop={8}
        onPress={handlePress}
        pressRetentionOffset={24}
        style={[
          {
            alignItems: 'center',
            backgroundColor: hasContainer
              ? containerColor || colors.secondaryContainer
              : isFocused
                ? colors.surfaceContainerHighest
                : 'transparent',
            borderRadius,
            height: touchHeight,
            justifyContent: 'center',
            opacity: disabled ? 0.38 : 1,
            width: touchWidth,
          },
          {transform: [{scale}]},
          isFocused ? {zIndex: 999} : undefined,
        ]}>
        <MaterialCommunityIcons
          name={icon}
          size={size}
          color={resolvedContentColor}
          pointerEvents="none"
        />
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius,
            borderWidth: 2,
            borderColor: focusBorderColor,
            opacity: borderOpacity,
          }}
        />
      </AnimatedPressable>
    );
  },
);

const IconButton = isTV ? TVIconButton : MobileIconButton;
IconButton.displayName = 'IconButton';

export default IconButton;
