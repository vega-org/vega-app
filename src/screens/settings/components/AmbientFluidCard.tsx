import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {SettingsSearchAnchor} from '../../../components/ui/SettingsSearchTarget';
import AppText from '../../../components/ui/Text';
import {
  THEME_BACKGROUND_PRESETS,
  type AmbientFluidMode,
} from '../../../theme/backgrounds';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {isLightHex, readableOnColor} from '../../../theme/seeds';
import ThemeSegmentedControl, {
  type ThemeSegmentedOption,
} from './ThemeSegmentedControl';

const HEX6_REGEX = /^#[0-9a-f]{6}$/i;

const safeReadableOnColor = (color: string): string =>
  HEX6_REGEX.test(color) ? readableOnColor(color) : '#FFFFFF';

const AMBIENT_PRESET =
  THEME_BACKGROUND_PRESETS.find(preset => preset.id === 'ambient-fluid') ??
  THEME_BACKGROUND_PRESETS[THEME_BACKGROUND_PRESETS.length - 1];

const AMBIENT_FLUID_OPTIONS: ReadonlyArray<
  ThemeSegmentedOption<AmbientFluidMode>
> = [
  {
    value: 'off',
    label: 'Off',
    testID: 'ambient-fluid-mode-off',
    accessibilityLabel: 'Ambient Fluid off',
  },
  {
    value: 'info',
    label: 'Info page',
    testID: 'ambient-fluid-mode-info',
    accessibilityLabel: 'Ambient Fluid on info page',
  },
  {
    value: 'all',
    label: 'All pages',
    testID: 'ambient-fluid-mode-all',
    accessibilityLabel: 'Ambient Fluid on all pages',
  },
];

const AMBIENT_SUBTITLES: Record<AmbientFluidMode, string> = {
  off: 'Dynamic colors matched to artwork',
  info: 'On title info pages · base style elsewhere',
  all: 'Dynamic artwork backdrop across all screens',
};

interface AmbientFluidCardProps {
  mode: AmbientFluidMode;
  onSelect: (mode: AmbientFluidMode) => void;
}

const AmbientFluidCard: React.FC<AmbientFluidCardProps> = ({
  mode,
  onSelect,
}) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const active = mode !== 'off';
  const variant = isLight ? AMBIENT_PRESET.light : AMBIENT_PRESET.dark;
  const unselectedBorder = isLight
    ? 'rgba(0, 0, 0, 0.12)'
    : 'rgba(255, 255, 255, 0.14)';
  const badgeIconColor = safeReadableOnColor(colors.primary);
  const bannerTitleColor = isLight ? '#141418' : '#FFFFFF';
  const bannerSubtitleColor = isLight
    ? 'rgba(20, 20, 24, 0.7)'
    : 'rgba(255, 255, 255, 0.74)';
  const footerBg = isLight
    ? colors.surfaceContainerLowest
    : colors.surfaceContainerLow;

  return (
    <SettingsSearchAnchor label="Ambient Fluid">
      <View>
        <AppText
          role="labelMedium"
          style={[styles.groupTitle, {color: colors.onSurfaceVariant}]}>
          Ambient
        </AppText>
        <View
          style={[
            styles.card,
            {
              borderWidth: active ? 1.5 : 1,
              borderColor: active ? colors.primary : unselectedBorder,
            },
          ]}>
          <View style={[styles.banner, {backgroundColor: variant.base}]}>
            {variant.gradient ? (
              <LinearGradient
                colors={[...variant.gradient]}
                locations={[0, 0.45, 1]}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            <View
              pointerEvents="none"
              style={[
                styles.warmOrb,
                {
                  backgroundColor: isLight
                    ? 'rgba(212, 132, 74, 0.32)'
                    : 'rgba(212, 132, 74, 0.44)',
                },
              ]}
            />
            <View
              pointerEvents="none"
              style={[
                styles.coolOrb,
                {
                  backgroundColor: isLight
                    ? 'rgba(59, 100, 108, 0.28)'
                    : 'rgba(59, 100, 108, 0.48)',
                },
              ]}
            />
            <View style={styles.bannerContent}>
              <View style={styles.bannerText}>
                <AppText
                  role="titleSmallEmphasized"
                  numberOfLines={1}
                  style={{color: bannerTitleColor}}>
                  Ambient Fluid
                </AppText>
                <AppText
                  role="bodySmall"
                  numberOfLines={2}
                  style={[styles.bannerSubtitle, {color: bannerSubtitleColor}]}>
                  {AMBIENT_SUBTITLES[mode]}
                </AppText>
              </View>
              {active ? (
                <View
                  style={[
                    styles.activeBadge,
                    {backgroundColor: colors.primary},
                  ]}>
                  <MaterialCommunityIcons
                    name="check"
                    size={13}
                    color={badgeIconColor}
                  />
                </View>
              ) : null}
            </View>
          </View>
          <View
            style={[
              styles.footer,
              {
                backgroundColor: footerBg,
                borderTopColor: unselectedBorder,
              },
            ]}>
            <ThemeSegmentedControl
              options={AMBIENT_FLUID_OPTIONS}
              value={mode}
              onSelect={onSelect}
              style={styles.segmentedTrack}
            />
          </View>
        </View>
      </View>
    </SettingsSearchAnchor>
  );
};

const styles = StyleSheet.create({
  groupTitle: {
    marginTop: 14,
    marginBottom: 8,
  },
  card: {
    borderRadius: 16,
    overflow: 'hidden',
  },
  banner: {
    minHeight: 74,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  warmOrb: {
    position: 'absolute',
    top: -12,
    right: -16,
    width: 112,
    height: 76,
    borderRadius: 56,
  },
  coolOrb: {
    position: 'absolute',
    bottom: -20,
    left: -16,
    width: 118,
    height: 74,
    borderRadius: 59,
  },
  bannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  bannerText: {
    flex: 1,
    minWidth: 0,
  },
  bannerSubtitle: {
    marginTop: 2,
  },
  activeBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    padding: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  segmentedTrack: {
    marginTop: 0,
    borderRadius: 12,
  },
});

export default AmbientFluidCard;
