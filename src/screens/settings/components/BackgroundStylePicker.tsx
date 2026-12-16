import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import AppText from '../../../components/ui/Text';
import {rippleColor} from '../../../components/ui/rippleColor';
import {TVFocusable} from '../../../components/tv';
import {settingsStorage} from '../../../lib/storage';
import {isTV} from '../../../lib/tv';
import {
  THEME_BACKGROUND_PRESETS,
  type AmbientFluidMode,
  type BackgroundPreset,
  type BaseBackgroundPresetId,
} from '../../../theme/backgrounds';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {isLightHex, readableOnColor} from '../../../theme/seeds';
import AmbientFluidCard from './AmbientFluidCard';

const HEX6_REGEX = /^#[0-9a-f]{6}$/i;

const safeReadableOnColor = (color: string): string =>
  HEX6_REGEX.test(color) ? readableOnColor(color) : '#FFFFFF';

type BaseBackgroundPreset = BackgroundPreset & {id: BaseBackgroundPresetId};

const SOLID_BACKGROUNDS = THEME_BACKGROUND_PRESETS.filter(
  (preset): preset is BaseBackgroundPreset => preset.kind === 'color',
);
const GRADIENT_BACKGROUNDS = THEME_BACKGROUND_PRESETS.filter(
  (preset): preset is BaseBackgroundPreset => preset.kind === 'gradient',
);

interface BackgroundStylePickerProps {
  backgroundStyle: BaseBackgroundPresetId;
  ambientFluidMode: AmbientFluidMode;
  onSelectBackgroundStyle: (id: BaseBackgroundPresetId) => void;
  onSelectAmbientFluidMode: (mode: AmbientFluidMode) => void;
}

const BackgroundStylePicker: React.FC<BackgroundStylePickerProps> = ({
  backgroundStyle,
  ambientFluidMode,
  onSelectBackgroundStyle,
  onSelectAmbientFluidMode,
}) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const badgeIconColor = safeReadableOnColor(colors.primary);
  const basePresetsOverridden = ambientFluidMode === 'all';
  const unselectedBorder = isLight
    ? 'rgba(0, 0, 0, 0.12)'
    : 'rgba(255, 255, 255, 0.14)';
  const placeholderStrong = isLight
    ? 'rgba(0, 0, 0, 0.09)'
    : 'rgba(255, 255, 255, 0.12)';
  const placeholderSoft = isLight
    ? 'rgba(0, 0, 0, 0.06)'
    : 'rgba(255, 255, 255, 0.07)';
  const swatchRipple = rippleColor(isLight ? '#000000' : '#FFFFFF');

  const handleSelect = (id: BaseBackgroundPresetId) => {
    if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    onSelectBackgroundStyle(id);
  };

  const renderTile = (preset: BaseBackgroundPreset) => {
    const selected = !basePresetsOverridden && backgroundStyle === preset.id;
    const variant = isLight ? preset.light : preset.dark;

    const swatch = (
      <View
        style={[
          styles.swatch,
          {
            backgroundColor: variant.base,
            borderWidth: selected ? 2 : 1,
            borderColor: selected ? colors.primary : unselectedBorder,
          },
        ]}>
        {variant.gradient ? (
          <LinearGradient
            colors={[...variant.gradient]}
            locations={[0, 0.45, 1]}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View pointerEvents="none" style={styles.previewCanvas}>
          <View
            style={[
              styles.previewBarPrimary,
              {backgroundColor: placeholderStrong},
            ]}
          />
          <View
            style={[
              styles.previewBarSecondary,
              {backgroundColor: placeholderSoft},
            ]}
          />
        </View>
        {selected ? (
          <View
            style={[
              styles.selectedBadge,
              {backgroundColor: colors.primary},
            ]}>
            <MaterialCommunityIcons
              name="check"
              size={12}
              color={badgeIconColor}
            />
          </View>
        ) : null}
      </View>
    );

    const label = (
      <AppText
        role="labelSmall"
        numberOfLines={1}
        style={[
          styles.tileLabel,
          {
            color: selected ? colors.onSurface : colors.onSurfaceVariant,
            fontWeight: selected ? '700' : '500',
          },
        ]}>
        {preset.label}
      </AppText>
    );

    if (isTV) {
      return (
        <TVFocusable
          key={preset.id}
          testID={`background-style-${preset.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${preset.label} background`}
          accessibilityState={{selected}}
          borderRadius={14}
          focusScale={1.04}
          onPress={() => handleSelect(preset.id)}
          style={styles.tvTile}>
          {swatch}
          {label}
        </TVFocusable>
      );
    }

    return (
      <View key={preset.id} style={styles.tileSlot}>
        <View style={styles.swatchClip}>
          <Pressable
            testID={`background-style-${preset.id}`}
            accessibilityRole="button"
            accessibilityLabel={`${preset.label} background`}
            accessibilityState={{selected}}
            android_ripple={{
              color: swatchRipple,
              borderless: false,
              foreground: true,
            }}
            onPress={() => handleSelect(preset.id)}>
            {({pressed}) => (
              <View style={pressed ? styles.pressed : undefined}>{swatch}</View>
            )}
          </Pressable>
        </View>
        {label}
      </View>
    );
  };

  return (
    <View>
      <AppText
        role="labelMedium"
        style={[styles.groupTitle, {color: colors.onSurfaceVariant}]}>
        Colors
      </AppText>
      <View
        style={[
          styles.gridRow,
          basePresetsOverridden ? styles.overriddenRow : undefined,
        ]}>
        {SOLID_BACKGROUNDS.map(renderTile)}
      </View>

      <AppText
        role="labelMedium"
        style={[styles.groupTitle, {color: colors.onSurfaceVariant}]}>
        Gradients
      </AppText>
      <View
        style={[
          styles.gridRow,
          basePresetsOverridden ? styles.overriddenRow : undefined,
        ]}>
        {GRADIENT_BACKGROUNDS.map(renderTile)}
      </View>

      <AmbientFluidCard
        mode={ambientFluidMode}
        onSelect={onSelectAmbientFluidMode}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  groupTitle: {
    marginTop: 14,
    marginBottom: 8,
  },
  gridRow: {
    flexDirection: 'row',
    gap: 10,
  },
  overriddenRow: {
    opacity: 0.58,
  },
  tileSlot: {
    flex: 1,
    minWidth: 0,
  },
  tvTile: {
    flex: 1,
    minWidth: 0,
    padding: 2,
  },
  swatchClip: {
    borderRadius: 14,
    overflow: 'hidden',
  },
  swatch: {
    width: '100%',
    height: 56,
    borderRadius: 14,
    overflow: 'hidden',
  },
  previewCanvas: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: 7,
    gap: 4,
  },
  previewBarPrimary: {
    height: 5,
    width: '62%',
    borderRadius: 3,
  },
  previewBarSecondary: {
    height: 8,
    width: '100%',
    borderRadius: 4,
  },
  selectedBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileLabel: {
    marginTop: 6,
    fontSize: 11,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
});

export default BackgroundStylePicker;
