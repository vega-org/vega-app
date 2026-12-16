import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import AppText from '../../../components/ui/Text';
import {rippleColor} from '../../../components/ui/rippleColor';
import {TVFocusable} from '../../../components/tv';
import {settingsStorage} from '../../../lib/storage';
import {isTV} from '../../../lib/tv';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {isLightHex, mixHex} from '../../../theme/seeds';

const HEX6_REGEX = /^#[0-9a-f]{6}$/i;

const safeMix = (color: string, target: string, amount: number): string =>
  HEX6_REGEX.test(color) && HEX6_REGEX.test(target)
    ? mixHex(color, target, amount)
    : color;

export interface ThemeSegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  testID?: string;
  accessibilityLabel: string;
}

interface ThemeSegmentedControlProps<T extends string> {
  options: ReadonlyArray<ThemeSegmentedOption<T>>;
  value: T;
  onSelect: (value: T) => void;
  style?: StyleProp<ViewStyle>;
}

function ThemeSegmentedControl<T extends string>({
  options,
  value,
  onSelect,
  style,
}: ThemeSegmentedControlProps<T>) {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);

  const trackBg = isLight
    ? colors.surfaceContainer
    : safeMix(colors.surfaceContainerLow, '#000000', 0.45);
  const activeBg = isLight
    ? colors.surfaceContainerLowest
    : safeMix(colors.surfaceContainerHighest, colors.primary, 0.14);
  const activeBorder = isLight
    ? colors.outlineVariant
    : safeMix(colors.surfaceContainerHighest, '#FFFFFF', 0.14);
  const activeIconColor = isLight
    ? !isLightHex(colors.primary)
      ? colors.primary
      : colors.onSurface
    : isLightHex(colors.primary)
      ? colors.primary
      : colors.onSurface;
  const inactivePressedBg = isLight
    ? 'rgba(0, 0, 0, 0.05)'
    : 'rgba(255, 255, 255, 0.06)';

  const handlePress = (nextValue: T) => {
    if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    onSelect(nextValue);
  };

  return (
    <View
      style={[
        styles.track,
        {
          backgroundColor: trackBg,
          borderColor: colors.outlineVariant,
        },
        style,
      ]}>
      {options.map(option => {
        const selected = value === option.value;
        const iconColor = selected ? activeIconColor : colors.onSurfaceVariant;
        const textColor = selected ? colors.onSurface : colors.onSurfaceVariant;

        const segmentStyle = [
          styles.segment,
          selected && isLight ? styles.activeLightShadow : undefined,
          {
            backgroundColor: selected ? activeBg : 'transparent',
            borderColor: selected ? activeBorder : 'transparent',
          },
        ];

        const content = (
          <>
            {option.icon ? (
              <MaterialCommunityIcons
                name={option.icon}
                size={16}
                color={iconColor}
              />
            ) : null}
            <AppText
              role="labelMediumEmphasized"
              numberOfLines={1}
              style={{
                color: textColor,
                fontWeight: selected ? '700' : '500',
              }}>
              {option.label}
            </AppText>
          </>
        );

        if (isTV) {
          return (
            <TVFocusable
              key={option.value}
              testID={option.testID}
              accessibilityRole="button"
              accessibilityLabel={option.accessibilityLabel}
              accessibilityState={{selected}}
              borderRadius={12}
              focusScale={1}
              onPress={() => handlePress(option.value)}
              style={[styles.tvSlot, ...segmentStyle]}>
              {content}
            </TVFocusable>
          );
        }

        return (
          <View key={option.value} style={styles.segmentClip}>
            <Pressable
              testID={option.testID}
              accessibilityRole="button"
              accessibilityLabel={option.accessibilityLabel}
              accessibilityState={{selected}}
              android_ripple={{
                color: rippleColor(colors.onSurface),
                borderless: false,
                foreground: true,
              }}
              onPress={() => handlePress(option.value)}>
              {({pressed}) => (
                <View
                  style={[
                    ...segmentStyle,
                    !selected && pressed
                      ? {backgroundColor: inactivePressedBg}
                      : selected && pressed
                        ? {opacity: 0.85}
                        : undefined,
                  ]}>
                  {content}
                </View>
              )}
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    borderRadius: 16,
    padding: 4,
    gap: 4,
    borderWidth: 1,
  },
  segmentClip: {
    flex: 1,
    borderRadius: 12,
    overflow: 'hidden',
  },
  tvSlot: {
    flex: 1,
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  activeLightShadow: {
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 1},
    elevation: 2,
  },
});

export default ThemeSegmentedControl;
