import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {Platform, Pressable, View, type ViewStyle} from 'react-native';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import {rippleColor} from '../ui/rippleColor';
import AppText from '../ui/Text';

type Variant = 'primary' | 'tonal' | 'outlined' | 'text' | 'destructive';
type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface AccountActionButtonProps {
  label: string;
  icon?: IconName;
  variant?: Variant;
  compact?: boolean;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  onPress: () => void;
  style?: ViewStyle;
}

export default function AccountActionButton({
  label,
  icon,
  variant = 'primary',
  compact = false,
  loading = false,
  disabled = false,
  fullWidth = true,
  onPress,
  style,
}: AccountActionButtonProps) {
  const colors = useM3Colors();
  const isDisabled = disabled || loading;

  const palette =
    variant === 'primary'
      ? {
          bg: colors.primary,
          fg: colors.onPrimary,
          border: 'transparent',
          borderWidth: 0,
        }
      : variant === 'tonal'
        ? {
            bg: colors.secondaryContainer,
            fg: colors.onSecondaryContainer,
            border: 'transparent',
            borderWidth: 0,
          }
        : variant === 'outlined'
          ? {
              bg: 'transparent',
              fg: colors.onSurface,
              border: colors.outlineVariant,
              borderWidth: 1,
            }
          : variant === 'destructive'
            ? {
                bg: colors.errorContainer,
                fg: colors.onErrorContainer,
                border: 'transparent',
                borderWidth: 0,
              }
            : {
                bg: 'transparent',
                fg: colors.primary,
                border: 'transparent',
                borderWidth: 0,
              };

  const radius = compact ? 18 : 24;
  const content = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingHorizontal: compact ? 14 : 20,
        minHeight: compact ? 40 : 48,
      }}>
      {loading ? (
        <LoadingIndicator size={18} color={palette.fg} />
      ) : icon ? (
        <MaterialCommunityIcons name={icon} size={compact ? 18 : 20} color={palette.fg} />
      ) : null}
      <AppText
        role={compact ? 'labelLarge' : 'labelLargeEmphasized'}
        numberOfLines={1}
        style={{color: palette.fg}}>
        {label}
      </AppText>
    </View>
  );

  const containerStyle: ViewStyle = {
    alignSelf: fullWidth ? 'stretch' : 'flex-start',
    backgroundColor: palette.bg,
    borderColor: palette.border,
    borderRadius: radius,
    borderWidth: palette.borderWidth,
    opacity: disabled && !loading ? 0.45 : 1,
    overflow: 'hidden',
  };

  if (isTV) {
    return (
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={label}
        borderRadius={radius}
        disabled={isDisabled}
        onPress={onPress}
        style={[containerStyle, style]}>
        {content}
      </TVFocusable>
    );
  }

  return (
    <View style={[containerStyle, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{disabled: isDisabled}}
        android_ripple={{color: rippleColor(palette.fg)}}
        disabled={isDisabled}
        onPress={onPress}
        style={({pressed}) => ({
          opacity: pressed && Platform.OS !== 'android' ? 0.78 : 1,
        })}>
        {content}
      </Pressable>
    </View>
  );
}
