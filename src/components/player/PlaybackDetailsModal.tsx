import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, {useEffect, useState} from 'react';
import {
  Clipboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {
  PlaybackDetailItem,
  PlaybackDetailsData,
} from '../../lib/player/playbackReport';
import {TVFocusGuide, TVFocusable} from '../tv';
import {isTV} from '../../lib/tv';

interface PlaybackDetailsModalProps {
  visible: boolean;
  details: PlaybackDetailsData;
  reportText: string;
  accentColor: string;
  onShare: () => void;
  onClose: () => void;
}

function DetailSection({
  title,
  rows,
  tone = 'default',
}: {
  title: string;
  rows: PlaybackDetailItem[];
  tone?: 'default' | 'error';
}) {
  if (rows.length === 0) return null;
  const isError = tone === 'error';
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, isError && styles.sectionTitleError]}>
        {title}
      </Text>
      <View
        style={[
          styles.sectionCard,
          isError && styles.sectionCardError,
        ]}>
        {rows.map((row, index) => (
          <View
            key={row.label}
            style={[
              styles.row,
              index < rows.length - 1 && styles.rowDivider,
            ]}>
            <Text style={styles.rowLabel}>{row.label}</Text>
            <Text style={styles.rowValue} numberOfLines={2}>
              {row.value}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

export default function PlaybackDetailsModal({
  visible,
  details,
  reportText,
  accentColor,
  onShare,
  onClose,
}: PlaybackDetailsModalProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!visible) setCopied(false);
  }, [visible]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!visible) return null;

  const handleCopy = () => {
    Clipboard.setString(reportText);
    setCopied(true);
  };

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
          style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerText}>
              <Text style={styles.title}>Playback details</Text>
              <Text style={styles.subtitle}>{details.subtitle}</Text>
            </View>
            {isTV ? (
              <TVFocusable
                registerScreenFocus={false}
                accessibilityRole="button"
                accessibilityLabel="Close playback details"
                onPress={onClose}
                focusBorderColor={accentColor}
                borderRadius={18}
                style={styles.closeIconButton}>
                <MaterialIcons name="close" size={18} color="#FFFFFF" />
              </TVFocusable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close playback details"
                hitSlop={10}
                onPress={onClose}
                style={({pressed}) => [
                  styles.closeIconButton,
                  pressed && styles.pressed,
                ]}>
                <MaterialIcons name="close" size={18} color="#FFFFFF" />
              </Pressable>
            )}
          </View>

          {details.badges.length > 0 && (
            <View style={styles.badgeRow}>
              {details.badges.map(badge => (
                <View key={badge} style={styles.badge}>
                  <Text style={styles.badgeText}>{badge}</Text>
                </View>
              ))}
            </View>
          )}

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}>
            <DetailSection title="Stream" rows={details.streamRows} />
            {details.videoRows.length > 0 ? (
              <DetailSection title="Video" rows={details.videoRows} />
            ) : (
              <View style={styles.emptyVideoBox}>
                <Text style={styles.emptyVideoText}>
                  Detailed video track information appears once playback begins.
                </Text>
              </View>
            )}
            <DetailSection
              title="Diagnostics"
              rows={details.errorRows}
              tone="error"
            />
          </ScrollView>

          <View style={styles.footer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copied ? 'Copied report' : 'Copy report'}
              onPress={handleCopy}
              style={({pressed}) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}>
              <MaterialIcons
                name={copied ? 'check' : 'content-copy'}
                size={16}
                color={copied ? accentColor : '#FFFFFF'}
              />
              <Text
                style={[
                  styles.secondaryActionText,
                  copied && {color: accentColor},
                ]}>
                {copied ? 'Copied' : 'Copy'}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Share report"
              onPress={onShare}
              style={({pressed}) => [
                styles.secondaryAction,
                pressed && styles.pressed,
              ]}>
              <MaterialIcons name="share" size={16} color="#FFFFFF" />
              <Text style={styles.secondaryActionText}>Share</Text>
            </Pressable>

            <View style={styles.footerSpacer} />

            {isTV ? (
              <TVFocusable
                registerScreenFocus={false}
                hasTVPreferredFocus
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                focusBorderColor={accentColor}
                borderRadius={14}
                style={styles.primaryAction}>
                <Text style={styles.primaryActionText}>Close</Text>
              </TVFocusable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                style={({pressed}) => [
                  styles.primaryAction,
                  pressed && styles.pressed,
                ]}>
                <Text style={styles.primaryActionText}>Close</Text>
              </Pressable>
            )}
          </View>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.64)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  card: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '84%',
    backgroundColor: 'rgba(18, 18, 22, 0.97)',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    padding: 18,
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
  },
  headerText: {
    flex: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  subtitle: {
    color: 'rgba(255, 255, 255, 0.56)',
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  closeIconButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 12,
  },
  badge: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: {
    color: 'rgba(255, 255, 255, 0.92)',
    fontSize: 11.5,
    fontWeight: '600',
  },
  scroll: {
    marginTop: 14,
    flexShrink: 1,
  },
  scrollContent: {
    gap: 12,
    paddingBottom: 2,
  },
  section: {
    gap: 6,
  },
  sectionTitle: {
    color: 'rgba(255, 255, 255, 0.54)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  sectionTitleError: {
    color: '#FCA5A5',
  },
  sectionCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    paddingHorizontal: 14,
  },
  sectionCardError: {
    backgroundColor: 'rgba(248, 113, 113, 0.08)',
    borderColor: 'rgba(248, 113, 113, 0.22)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingVertical: 11,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(255, 255, 255, 0.09)',
  },
  rowLabel: {
    color: 'rgba(255, 255, 255, 0.62)',
    fontSize: 13,
    fontWeight: '500',
  },
  rowValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
    flexShrink: 1,
  },
  emptyVideoBox: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.07)',
    padding: 12,
  },
  emptyVideoText: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 12.5,
    lineHeight: 18,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
  },
  footerSpacer: {
    flex: 1,
  },
  secondaryAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
  },
  secondaryActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  primaryAction: {
    height: 38,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.72,
  },
});
