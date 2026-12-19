import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  BackHandler,
  Keyboard,
  StyleSheet,
  TextInput,
  UIManager,
  View,
  findNodeHandle,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import AppText from '../ui/Text';
import TVFocusable from './TVFocusable';

export interface TVTextFieldProps extends TextInputProps {
  focusBorderColor?: string;
  borderRadius?: number;
  focusScale?: number;
  containerStyle?: StyleProp<ViewStyle>;
  nextFocusUp?: number | null;
  nextFocusDown?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  onNodeHandle?: (handle: number | null) => void;
}

const TVTextField = ({
  focusBorderColor,
  borderRadius = 14,
  focusScale = 1,
  containerStyle,
  nextFocusUp,
  nextFocusDown,
  nextFocusLeft,
  nextFocusRight,
  onNodeHandle,
  style,
  value,
  placeholder,
  placeholderTextColor,
  accessibilityLabel,
  onSubmitEditing,
  onBlur,
  autoFocus: _autoFocus,
  ...rest
}: TVTextFieldProps) => {
  const resolvedFocusBorderColor = useTVFocusBorderColor(focusBorderColor);
  const [editing, setEditing] = useState(false);
  const triggerRef = useRef<View | null>(null);
  const inputRef = useRef<TextInput | null>(null);
  const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const restoreTriggerFocus = useCallback(() => {
    if (restoreTimerRef.current) {
      clearTimeout(restoreTimerRef.current);
    }
    restoreTimerRef.current = setTimeout(() => {
      restoreTimerRef.current = null;
      const handle = triggerRef.current
        ? findNodeHandle(triggerRef.current)
        : null;
      if (handle) {
        UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
      }
    }, 60);
  }, []);

  useEffect(
    () => () => {
      if (restoreTimerRef.current) {
        clearTimeout(restoreTimerRef.current);
        restoreTimerRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!isTV || !editing) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 50);
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      Keyboard.dismiss();
      setEditing(false);
      restoreTriggerFocus();
      return true;
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setEditing(false);
      restoreTriggerFocus();
    });
    return () => {
      clearTimeout(focusTimer);
      backSub.remove();
      hideSub.remove();
    };
  }, [editing, restoreTriggerFocus]);

  const setTriggerNodeRef = useCallback(
    (node: View | null) => {
      triggerRef.current = node;
      if (!isTV || !onNodeHandle) return;
      onNodeHandle(node ? findNodeHandle(node) : null);
    },
    [onNodeHandle],
  );

  if (!isTV) {
    return (
      <TextInput
        {...rest}
        autoFocus={_autoFocus}
        value={value}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        accessibilityLabel={accessibilityLabel}
        onSubmitEditing={onSubmitEditing}
        onBlur={onBlur}
        style={style}
      />
    );
  }

  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle & ViewStyle;
  const {
    color = '#FFFFFF',
    fontSize = 15,
    fontWeight,
    textAlign,
    ...boxStyle
  } = flat;
  const resolvedRadius =
    typeof boxStyle.borderRadius === 'number'
      ? boxStyle.borderRadius
      : borderRadius;

  if (editing) {
    return (
      <View
        style={[
          boxStyle,
          containerStyle,
          {
            borderColor: resolvedFocusBorderColor,
            borderRadius: resolvedRadius,
            borderWidth: 2.5,
            justifyContent: 'center',
          },
        ]}>
        <TextInput
          {...rest}
          ref={inputRef}
          autoFocus
          value={value}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor}
          accessibilityLabel={accessibilityLabel}
          onSubmitEditing={event => {
            Keyboard.dismiss();
            setEditing(false);
            restoreTriggerFocus();
            onSubmitEditing?.(event);
          }}
          onBlur={event => {
            setEditing(false);
            onBlur?.(event);
          }}
          style={{
            color,
            fontSize,
            fontWeight,
            textAlign,
            paddingVertical: 0,
            paddingHorizontal: 0,
          }}
        />
      </View>
    );
  }

  return (
    <TVFocusable
      ref={setTriggerNodeRef}
      onLayout={() => {
        if (!onNodeHandle) return;
        const handle = triggerRef.current
          ? findNodeHandle(triggerRef.current)
          : null;
        onNodeHandle(handle);
      }}
      registerScreenFocus={false}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || placeholder}
      borderRadius={resolvedRadius}
      focusScale={focusScale}
      focusBorderColor={resolvedFocusBorderColor}
      nextFocusUp={nextFocusUp ?? undefined}
      nextFocusDown={nextFocusDown ?? undefined}
      nextFocusLeft={nextFocusLeft ?? undefined}
      nextFocusRight={nextFocusRight ?? undefined}
      onPress={() => setEditing(true)}
      style={[
        boxStyle,
        containerStyle,
        {
          borderRadius: resolvedRadius,
          justifyContent: 'center',
        },
      ]}>
      <AppText
        numberOfLines={1}
        style={{
          color: value ? color : placeholderTextColor || color,
          fontSize,
          fontWeight,
          textAlign,
        }}>
        {value || placeholder}
      </AppText>
    </TVFocusable>
  );
};

export default TVTextField;
