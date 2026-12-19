import React, {type ReactNode} from 'react';
import {
  TouchableOpacity,
  Text,
  View,
  type ColorValue,
  type ViewStyle,
} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
type ButtonVariant =
  | 'filled'
  | 'tonal'
  | 'outlined'
  | 'text'
  | 'destructive'
  | 'white';

interface ButtonProps {
  children: ReactNode;
  variant?: ButtonVariant;
  compact?: boolean;
  disabled?: boolean | null;
  onPress?: () => void;
  style?: ViewStyle;
  testID?: string;
  containerColor?: ColorValue;
  contentColor?: ColorValue;
  hasTVPreferredFocus?: boolean;
  nextFocusUp?: number | null;
  nextFocusDown?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  onLayout?: (event: any) => void;
}

const Button = React.forwardRef<View, ButtonProps>(
  (
    {
      children,
      variant = 'filled',
      compact,
      disabled,
      onPress,
      style,
      testID,
      containerColor,
      contentColor,
      onLayout,
    },
    ref,
  ) => {
    const c = useM3Colors();
    const background =
      containerColor ||
      (variant === 'destructive'
        ? c.error
        : variant === 'white'
          ? '#fff'
          : variant === 'filled'
            ? c.primary
            : variant === 'tonal'
              ? c.secondaryContainer
              : 'transparent');
    const foreground =
      contentColor ||
      (variant === 'destructive'
        ? c.onError
        : variant === 'white'
          ? '#171717'
          : variant === 'filled'
            ? c.onPrimary
            : variant === 'tonal'
              ? c.onSecondaryContainer
              : c.primary);
    return (
      <TouchableOpacity
        ref={ref}
        onLayout={onLayout}
        testID={testID}
        onPress={onPress}
        disabled={Boolean(disabled)}
        accessibilityRole="button"
        accessibilityState={{disabled: Boolean(disabled)}}
        style={[
          {
            minHeight: 44,
            minWidth: compact ? 64 : 80,
            alignSelf: 'flex-start',
            alignItems: 'center',
            justifyContent: 'center',
            paddingVertical: 10,
            paddingHorizontal: compact ? 16 : 24,
            borderRadius: 24,
            backgroundColor: background,
            borderWidth: variant === 'outlined' ? 1 : 0,
            borderColor: c.outline,
            opacity: disabled ? 0.4 : 1,
          },
          style,
        ]}>
        {typeof children === 'string' ? (
          <Text
            style={{
              color: foreground,
              fontSize: compact ? 13 : 15,
              fontWeight: '700',
            }}>
            {children}
          </Text>
        ) : (
          children
        )}
      </TouchableOpacity>
    );
  },
);
export default Button;
