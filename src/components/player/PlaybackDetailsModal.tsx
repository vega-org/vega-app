import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, {useEffect, useState} from 'react';
import {
  Clipboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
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
  accentColor,
  copiedRowLabel,
  onCopyRow,
  collapsible = false,
  expanded = true,
  onToggleExpand,
}: {
  title: string;
  rows: PlaybackDetailItem[];
  tone?: 'default' | 'error';
  accentColor: string;
  copiedRowLabel: string | null;
  onCopyRow: (row: PlaybackDetailItem) => void;
  collapsible?: boolean;
  expanded?: boolean;
  onToggleExpand?: () => void;
}) {
  if (rows.length === 0) return null;
  const isError = tone === 'error';
  return (
    <View style={styles.section}>
      {collapsible ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{expanded}}
          onPress={onToggleExpand}>
          {({pressed}) => (
            <View
              style={[
                styles.collapsibleHeader,
                pressed && styles.pressed,
              ]}>
              <Text
                style={[styles.sectionTitle, isError && styles.sectionTitleError]}>
                {title}
              </Text>
              <View style={styles.collapsibleToggle}>
                <Text style={[styles.collapsibleToggleText, {color: accentColor}]}>
                  {expanded ? 'Hide' : 'Show'}
                </Text>
                <MaterialIcons
                  name={expanded ? 'expand-less' : 'chevron-right'}
                  size={16}
                  color={accentColor}
                />
              </View>
            </View>
          )}
        </Pressable>
      ) : (
        <Text
          style={[styles.sectionTitle, isError && styles.sectionTitleError]}>
          {title}
        </Text>
      )}
      {expanded ? (
        <View
          style={[
            styles.sectionCard,
            isError && styles.sectionCardError,
          ]}>
          {rows.map((row, index) => {
            const isRowCopied = copiedRowLabel === row.label;
            return (
              <Pressable
                key={row.label}
                accessibilityRole="button"
                accessibilityLabel={`Copy ${row.label}`}
                onPress={() => onCopyRow(row)}>
                {({pressed}) => (
                  <View
                    style={[
                      styles.row,
                      index < rows.length - 1 && styles.rowDivider,
                      pressed && styles.pressed,
                    ]}>
                    <Text style={styles.rowLabel}>{row.label}</Text>
                    <View style={styles.rowValueWrap}>
                      <Text
                        style={[
                          styles.rowValue,
                          isRowCopied && {color: accentColor},
                        ]}
                        numberOfLines={2}>
                        {isRowCopied ? 'Copied' : row.value}
                      </Text>
                      <MaterialIcons
                        name={isRowCopied ? 'check' : 'content-copy'}
                        size={12}
                        color={
                          isRowCopied ? accentColor : 'rgba(255, 255, 255, 0.36)'
                        }
                      />
                    </View>
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      ) : null}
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
  const {width, height} = useWindowDimensions();
  const isLandscape = width > height;
  const [copied, setCopied] = useState(false);
  const [copiedRowLabel, setCopiedRowLabel] = useState<string | null>(null);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = useState(false);

  useEffect(() => {
    if (!visible) {
      setCopied(false);
      setCopiedRowLabel(null);
      setDiagnosticsExpanded(false);
    }
  }, [visible]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  useEffect(() => {
    if (!copiedRowLabel) return;
    const timer = setTimeout(() => setCopiedRowLabel(null), 1500);
    return () => clearTimeout(timer);
  }, [copiedRowLabel]);

  if (!visible) return null;

  const handleCopy = () => {
    Clipboard.setString(reportText);
    setCopied(true);
  };

  const handleCopyRow = (row: PlaybackDetailItem) => {
    Clipboard.setString(row.value);
    setCopiedRowLabel(row.label);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={[
        'portrait',
        'portrait-upside-down',
        'landscape',
        'landscape-left',
        'landscape-right',
      ]}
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
            isLandscape && styles.cardLandscape,
          ]}>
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
                onPress={onClose}>
                {({pressed}) => (
                  <View
                    style={[
                      styles.closeIconButton,
                      pressed && styles.pressed,
                    ]}>
                    <MaterialIcons name="close" size={18} color="#FFFFFF" />
                  </View>
                )}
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
            <DetailSection
              title="Stream"
              rows={details.streamRows}
              accentColor={accentColor}
              copiedRowLabel={copiedRowLabel}
              onCopyRow={handleCopyRow}
            />
            {details.videoRows.length > 0 ? (
              <DetailSection
                title="Video"
                rows={details.videoRows}
                accentColor={accentColor}
                copiedRowLabel={copiedRowLabel}
                onCopyRow={handleCopyRow}
              />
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
              accentColor={accentColor}
              copiedRowLabel={copiedRowLabel}
              onCopyRow={handleCopyRow}
              collapsible
              expanded={diagnosticsExpanded}
              onToggleExpand={() =>
                setDiagnosticsExpanded(current => !current)
              }
            />
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.footerSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={copied ? 'Copied report' : 'Copy report'}
                onPress={handleCopy}>
                {({pressed}) => (
                  <View
                    style={[
                      styles.footerAction,
                      styles.secondaryAction,
                      pressed && styles.pressed,
                    ]}>
                    <MaterialIcons
                      name={copied ? 'check' : 'content-copy'}
                      size={15}
                      color={copied ? accentColor : '#FFFFFF'}
                    />
                    <Text
                      style={[
                        styles.secondaryActionText,
                        copied && {color: accentColor},
                      ]}>
                      {copied ? 'Copied' : 'Copy'}
                    </Text>
                  </View>
                )}
              </Pressable>
            </View>

            <View style={styles.footerSlot}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share report"
                onPress={onShare}>
                {({pressed}) => (
                  <View
                    style={[
                      styles.footerAction,
                      styles.secondaryAction,
                      pressed && styles.pressed,
                    ]}>
                    <MaterialIcons name="share" size={15} color="#FFFFFF" />
                    <Text style={styles.secondaryActionText}>Share</Text>
                  </View>
                )}
              </Pressable>
            </View>

            {isTV ? (
              <TVFocusable
                registerScreenFocus={false}
                hasTVPreferredFocus
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={onClose}
                focusBorderColor={accentColor}
                borderRadius={14}
                style={[styles.footerSlot, styles.footerAction, styles.primaryAction]}>
                <Text style={styles.primaryActionText}>Close</Text>
              </TVFocusable>
            ) : (
              <View style={styles.footerSlot}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  onPress={onClose}>
                  {({pressed}) => (
                    <View
                      style={[
                        styles.footerAction,
                        styles.primaryAction,
                        pressed && styles.pressed,
                      ]}>
                      <Text style={styles.primaryActionText}>Close</Text>
                    </View>
                  )}
                </Pressable>
              </View>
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
    maxWidth: 420,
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
  cardLandscape: {
    maxWidth: 520,
    maxHeight: '88%',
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
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  collapsibleToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 4,
  },
  collapsibleToggleText: {
    fontSize: 12,
    fontWeight: '600',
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
    gap: 12,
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
    minWidth: 92,
    flexShrink: 0,
  },
  rowValue: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'right',
    flexShrink: 1,
  },
  rowValueWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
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
  footerSlot: {
    flex: 1,
  },
  footerAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 40,
    borderRadius: 12,
  },
  secondaryAction: {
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
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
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
