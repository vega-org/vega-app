import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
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
  title: string;
  options: FullNamePickerOption[];
  focusBorderColor: string;
  onSelect: (option: FullNamePickerOption, index: number) => void;
  onClose: () => void;
}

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
 * Responsive iPhone/iPad modal for selecting a stream or season format
 * with full unwrapped names and parsed quality/codec badges.
 */
const FullNamePickerModal: React.FC<FullNamePickerModalProps> = ({
  visible,
  title,
  options,
  focusBorderColor,
  onSelect,
  onClose,
}) => {
  const colors = useM3Colors();
  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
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
              backgroundColor: colors.surfaceContainerLow,
              borderColor: colors.outlineVariant,
            },
          ]}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text
                role="titleMedium"
                style={{color: colors.onSurface, fontWeight: '700'}}>
                {title}
              </Text>
              <View
                style={[
                  styles.countPill,
                  {
                    backgroundColor: colors.surfaceContainerHigh,
                    borderColor: colors.outlineVariant,
                  },
                ]}>
                <Text
                  role="labelSmall"
                  style={{color: colors.onSurfaceVariant, fontWeight: '700'}}>
                  {options.length}
                </Text>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Close ${title}`}
              hitSlop={8}
              onPress={onClose}
              style={({pressed}) => [
                styles.closeButton,
                {
                  backgroundColor: colors.surfaceContainerHigh,
                  borderColor: colors.outlineVariant,
                },
                pressed && styles.pressed,
              ]}>
              <Text
                role="labelMedium"
                style={{color: colors.onSurface, fontWeight: '600'}}>
                Close ×
              </Text>
            </Pressable>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            {options.map((option, index) => {
              const selected = Boolean(option.selected);
              const cardStyle = [
                styles.optionCard,
                {
                  borderColor: selected ? colors.primary : colors.outlineVariant,
                  backgroundColor: selected
                    ? colors.surfaceContainerHigh
                    : colors.surfaceContainer,
                },
              ];

              const inner = (
                <View style={styles.optionInner}>
                  <Text
                    role="bodyMedium"
                    style={{
                      color: colors.onSurface,
                      fontWeight: '600',
                      lineHeight: 20,
                    }}>
                    {option.fullTitle}
                  </Text>
                  <View style={styles.optionFooter}>
                    <View style={styles.badgesWrap}>
                      {(option.badges || []).map((badge, bIdx) => {
                        const isPrimaryBadge = selected && bIdx === 0;
                        return (
                          <View
                            key={`${badge}-${bIdx}`}
                            style={[
                              styles.badge,
                              {
                                backgroundColor: isPrimaryBadge
                                  ? colors.primary
                                  : colors.surfaceContainerHighest,
                              },
                            ]}>
                            <Text
                              role="labelSmall"
                              style={{
                                color: isPrimaryBadge
                                  ? colors.onPrimary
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
                    <Text
                      role="labelMedium"
                      style={{
                        color: selected
                          ? colors.primary
                          : colors.onSurfaceVariant,
                        fontWeight: selected ? '700' : '600',
                      }}>
                      {option.actionLabel ||
                        (selected ? 'Selected ✓' : 'Select ›')}
                    </Text>
                  </View>
                </View>
              );

              if (isTV) {
                return (
                  <TVFocusable
                    key={option.key}
                    hasTVPreferredFocus={selected || index === 0}
                    registerScreenFocus={false}
                    accessibilityRole="button"
                    accessibilityLabel={option.fullTitle}
                    borderRadius={14}
                    focusScale={1.01}
                    focusBorderColor={focusBorderColor}
                    onPress={() => onSelect(option, index)}
                    style={cardStyle}>
                    {inner}
                  </TVFocusable>
                );
              }

              return (
                <Pressable
                  key={option.key}
                  accessibilityRole="button"
                  accessibilityLabel={option.fullTitle}
                  onPress={() => onSelect(option, index)}
                  style={({pressed}) => [
                    ...cardStyle,
                    pressed && styles.pressed,
                  ]}>
                  {inner}
                </Pressable>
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
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '80%',
    backgroundColor: 'rgba(20, 20, 26, 0.98)',
    borderRadius: 22,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    padding: 16,
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 24,
    elevation: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  countPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  closeButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    gap: 10,
    paddingBottom: 2,
  },
  optionCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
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
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  pressed: {
    opacity: 0.72,
  },
});

export default FullNamePickerModal;
