import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {settingsStorage} from '../../lib/storage';
import {isTV} from '../../lib/tv';
import type {MaterialColors} from '../../theme/colors';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex, mixHex, readableOnColor} from '../../theme/seeds';
import {TVFocusable, TVFocusGuide} from '../tv';
import {rippleColor} from '../ui/rippleColor';
import Text from '../ui/Text';

export interface FullNamePickerOption {
  key: string;
  fullTitle: string;
  badges?: string[];
  selected?: boolean;
  actionLabel?: string;
}

interface FullNamePickerModalProps {
  visible: boolean;
  title?: string;
  options: FullNamePickerOption[];
  focusBorderColor: string;
  onSelect: (option: FullNamePickerOption, index: number) => void;
  onClose: () => void;
}

export interface PickerPalette {
  isLight: boolean;
  backdropBg: string;
  cardBg: string;
  cardBorder: string;
  separatorColor: string;
  selectedBg: string;
  selectedBorder: string;
  selectedText: string;
  pressedBg: string;
  selectedPressedBg: string;
  rippleDefault: string;
  rippleSelected: string;
}

const HEX6_REGEX = /^#[0-9a-f]{6}$/i;

const safeMix = (color: string, target: string, amount: number): string =>
  HEX6_REGEX.test(color) && HEX6_REGEX.test(target)
    ? mixHex(color, target, amount)
    : color;

const safeReadableOnColor = (color: string): string =>
  HEX6_REGEX.test(color) ? readableOnColor(color) : '#FFFFFF';

export const resolvePickerPalette = (colors: MaterialColors): PickerPalette => {
  const isLight = isLightHex(colors.background);
  const cardBg = isLight
    ? colors.surfaceContainerLowest
    : colors.surfaceContainerLow;

  let selectedBg: string;
  let selectedText: string;
  let selectedBorder: string;
  let pressedBg: string;
  let selectedPressedBg: string;
  let separatorColor: string;

  if (isLight) {
    const hasDistinctContainer =
      HEX6_REGEX.test(colors.primaryContainer) &&
      colors.primaryContainer.toLowerCase() !== cardBg.toLowerCase();
    selectedBg = hasDistinctContainer
      ? colors.primaryContainer
      : safeMix(cardBg, colors.primary, 0.14);
    selectedText = !isLightHex(colors.primary)
      ? safeMix(colors.primary, '#111111', 0.25)
      : !isLightHex(colors.onPrimaryContainer)
      ? colors.onPrimaryContainer
      : safeReadableOnColor(selectedBg);
    selectedBorder = safeMix(selectedBg, colors.primary, 0.32);
    pressedBg = colors.surfaceContainerHigh;
    selectedPressedBg = safeMix(selectedBg, colors.primary, 0.16);
    separatorColor = safeMix(cardBg, colors.outlineVariant, 0.7);
  } else {
    if (isLightHex(colors.primary) || isLightHex(colors.primaryContainer)) {
      selectedBg = safeMix(cardBg, colors.primary, 0.22);
      selectedText = isLightHex(colors.primary) ? colors.primary : '#FFFFFF';
    } else {
      selectedBg =
        colors.primaryContainer.toLowerCase() !== cardBg.toLowerCase()
          ? colors.primaryContainer
          : safeMix(cardBg, '#FFFFFF', 0.14);
      selectedText = isLightHex(colors.onPrimaryContainer)
        ? colors.onPrimaryContainer
        : '#FFFFFF';
    }
    selectedBorder = safeMix(selectedBg, colors.primary, 0.38);
    pressedBg = safeMix(cardBg, '#FFFFFF', 0.12);
    selectedPressedBg = safeMix(selectedBg, '#FFFFFF', 0.12);
    separatorColor = safeMix(cardBg, '#FFFFFF', 0.11);
  }

  return {
    isLight,
    backdropBg: isLight ? 'rgba(0, 0, 0, 0.56)' : 'rgba(0, 0, 0, 0.72)',
    cardBg,
    cardBorder: colors.outlineVariant,
    separatorColor,
    selectedBg,
    selectedBorder,
    selectedText,
    pressedBg,
    selectedPressedBg,
    rippleDefault: rippleColor(colors.onSurface),
    rippleSelected: rippleColor(selectedText),
  };
};

const TOKEN_BADGE_REGEX =
  /\b(2160p|4k|1080p|720p|480p|360p|hevc|x265|x264|h\.?265|h\.?264|avc|av1|hdr10\+?|hdr|sdr|dolby\s*vision|dovi|dv|web-?dl|webrip|bluray|blu-ray|bdrip|remux|10bit|dual\s*audio|multi\s*audio|subbed|dubbed)\b/gi;

export const extractStreamBadges = (
  title: string,
  extraQuality?: string,
): string[] => {
  const badges: string[] = [];
  if (extraQuality?.trim()) {
    badges.push(extraQuality.trim());
  }
  const matches = title.match(TOKEN_BADGE_REGEX);
  if (matches) {
    for (const m of matches) {
      const token = m.trim();
      if (
        token &&
        !badges.some(b => b.toLowerCase() === token.toLowerCase())
      ) {
        badges.push(token);
      }
      if (badges.length >= 4) break;
    }
  }
  return badges;
};

/**
 * Responsive modal for selecting a stream or season format with full unwrapped
 * names, parsed quality/codec badges, and mode-aware selection styling.
 */
const FullNamePickerModal: React.FC<FullNamePickerModalProps> = ({
  visible,
  options,
  focusBorderColor,
  onSelect,
  onClose,
}) => {
  const colors = useM3Colors();
  if (!visible) return null;

  const palette = resolvePickerPalette(colors);

  const handleOptionPress = (option: FullNamePickerOption, index: number) => {
    if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    onSelect(option, index);
  };

  const renderInner = (option: FullNamePickerOption, selected: boolean) => {
    const badges = option.badges || [];
    return (
      <View style={styles.optionInner}>
        <Text
          role="bodyMedium"
          style={{
            color: selected ? palette.selectedText : colors.onSurface,
            fontWeight: selected ? '700' : '500',
            lineHeight: 20,
          }}>
          {option.fullTitle}
        </Text>
        {badges.length > 0 && (
          <View style={styles.optionFooter}>
            <View style={styles.badgesWrap}>
              {badges.map((badge, bIdx) => {
                const isPrimaryBadge = selected && bIdx === 0;
                return (
                  <View
                    key={`${badge}-${bIdx}`}
                    style={[
                      styles.badge,
                      {
                        backgroundColor: isPrimaryBadge
                          ? palette.selectedText
                          : selected
                          ? palette.isLight
                            ? 'rgba(0, 0, 0, 0.08)'
                            : 'rgba(255, 255, 255, 0.12)'
                          : palette.isLight
                          ? colors.surfaceContainerHigh
                          : colors.surfaceContainerHighest,
                      },
                    ]}>
                    <Text
                      role="labelSmall"
                      style={{
                        color: isPrimaryBadge
                          ? safeReadableOnColor(palette.selectedText)
                          : selected
                          ? palette.selectedText
                          : colors.onSurfaceVariant,
                        fontWeight: '700',
                        fontSize: 10.5,
                      }}>
                      {badge}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View style={[styles.backdrop, {backgroundColor: palette.backdropBg}]}>
        <Pressable
          accessible={false}
          focusable={false}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <TVFocusGuide
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
          style={[
            styles.card,
            {
              backgroundColor: palette.cardBg,
              borderColor: palette.cardBorder,
            },
          ]}>
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {options.map((option, index) => {
              const selected = Boolean(option.selected);
              const separator =
                index > 0 ? (
                  <View
                    style={[
                      styles.separator,
                      {backgroundColor: palette.separatorColor},
                    ]}
                  />
                ) : null;

              if (isTV) {
                return (
                  <React.Fragment key={option.key}>
                    {separator}
                    <TVFocusable
                      hasTVPreferredFocus={selected || index === 0}
                      registerScreenFocus={false}
                      accessibilityRole="button"
                      accessibilityState={{selected}}
                      accessibilityLabel={option.fullTitle}
                      borderRadius={12}
                      focusScale={1.01}
                      focusBorderColor={focusBorderColor}
                      focusedStyle={{
                        backgroundColor: selected
                          ? palette.selectedPressedBg
                          : palette.pressedBg,
                      }}
                      onPress={() => handleOptionPress(option, index)}
                      style={[
                        styles.optionRow,
                        {
                          backgroundColor: selected
                            ? palette.selectedBg
                            : 'transparent',
                          borderColor: selected
                            ? palette.selectedBorder
                            : 'transparent',
                        },
                      ]}>
                      {renderInner(option, selected)}
                    </TVFocusable>
                  </React.Fragment>
                );
              }

              return (
                <React.Fragment key={option.key}>
                  {separator}
                  <View style={styles.rowClip}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{selected}}
                      accessibilityLabel={option.fullTitle}
                      android_ripple={{
                        color: selected
                          ? palette.rippleSelected
                          : palette.rippleDefault,
                        borderless: false,
                        foreground: true,
                      }}
                      onPress={() => handleOptionPress(option, index)}>
                      {({pressed}) => (
                        <View
                          style={[
                            styles.optionRow,
                            {
                              backgroundColor: pressed
                                ? selected
                                  ? palette.selectedPressedBg
                                  : palette.pressedBg
                                : selected
                                ? palette.selectedBg
                                : 'transparent',
                              borderColor: selected
                                ? palette.selectedBorder
                                : 'transparent',
                            },
                          ]}>
                          {renderInner(option, selected)}
                        </View>
                      )}
                    </Pressable>
                  </View>
                </React.Fragment>
              );
            })}
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '78%',
    borderRadius: 20,
    borderWidth: 1,
    padding: 8,
    overflow: 'hidden',
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingVertical: 2,
  },
  rowClip: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  separator: {
    height: 1,
    marginHorizontal: 12,
    marginVertical: 3,
  },
  optionRow: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  optionInner: {
    gap: 8,
  },
  optionFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  badge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
});

export default FullNamePickerModal;
