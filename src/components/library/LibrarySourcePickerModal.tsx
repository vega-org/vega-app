import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from 'react-native';
import type {
  ImportedListConfig,
  LibrarySourceSelection,
} from '../../lib/library/externalListTypes';
import type {Tracker} from '../../lib/tracking/types';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {readableOnColor} from '../../theme/seeds';
import {TrackerLogo} from '../tracking/TrackerLogo';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';

interface LibrarySourcePickerModalProps {
  visible: boolean;
  activeSource: LibrarySourceSelection;
  localCount: number;
  connectedTrackers: readonly Tracker[];
  importedLists: readonly ImportedListConfig[];
  hasDisconnectedTrackers: boolean;
  onSelect: (source: LibrarySourceSelection) => void;
  onOpenImport: () => void;
  onOpenConnectAccounts: () => void;
  onRemoveImported: (list: ImportedListConfig) => void;
  onClose: () => void;
}

const SourcePickerRow = ({
  label,
  subtitle,
  selected,
  leading,
  onPress,
  trailing,
  preferredFocus = false,
  flexRow = false,
}: {
  label: string;
  subtitle?: string;
  selected: boolean;
  leading: React.ReactNode;
  onPress: () => void;
  trailing?: React.ReactNode;
  preferredFocus?: boolean;
  flexRow?: boolean;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const textColor = selected ? colors.onSecondaryContainer : colors.onSurface;
  const subColor = selected ? colors.onSecondaryContainer : colors.onSurfaceVariant;

  return (
    <TVFocusable
      accessibilityRole="radio"
      accessibilityState={{selected}}
      accessibilityLabel={subtitle ? `${label}, ${subtitle}` : label}
      onPress={onPress}
      hasTVPreferredFocus={isTV && preferredFocus}
      registerScreenFocus={false}
      borderRadius={18}
      focusScale={1.03}
      focusBorderColor={focusBorderColor}
      style={[
        {
          alignItems: 'center',
          backgroundColor: selected
            ? colors.secondaryContainer
            : colors.surfaceContainerHighest,
          borderRadius: 18,
          flexDirection: 'row',
          gap: 12,
          minHeight: isTV ? 60 : 56,
          paddingHorizontal: 12,
        },
        flexRow ? {flex: 1} : undefined,
      ]}>
      {leading}
      <View style={{flex: 1}}>
        <AppText role="bodyLarge" numberOfLines={1} style={{color: textColor}}>
          {label}
        </AppText>
        {subtitle ? (
          <AppText role="bodySmall" numberOfLines={1} style={{color: subColor}}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {selected ? (
        <MaterialCommunityIcons
          name="check-circle"
          size={22}
          color={colors.onSecondaryContainer}
        />
      ) : (
        trailing
      )}
    </TVFocusable>
  );
};

const LibrarySourcePickerModal = ({
  visible,
  activeSource,
  localCount,
  connectedTrackers,
  importedLists,
  hasDisconnectedTrackers,
  onSelect,
  onOpenImport,
  onOpenConnectAccounts,
  onRemoveImported,
  onClose,
}: LibrarySourcePickerModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();
  const dialogWidth = Math.min(screenWidth - 32, isTV ? 560 : 400);
  const isLocalSelected = activeSource.type === 'local';

  const badgeStyle = (backgroundColor: string) => ({
    alignItems: 'center' as const,
    backgroundColor,
    borderRadius: 11,
    height: 34,
    justifyContent: 'center' as const,
    width: 34,
  });

  const modalFrameStyle = {
    backgroundColor: colors.surfaceContainerHigh,
    borderColor: colors.outlineVariant,
    borderRadius: 28,
    borderWidth: isTV ? 1 : 0,
    maxHeight: screenHeight * 0.85,
    padding: isTV ? 26 : 22,
    width: dialogWidth,
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.62)',
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: 16,
        }}>
        <Pressable
          focusable={false}
          accessible={false}
          importantForAccessibility="no"
          style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}}
          onPress={onClose}
        />
        <TVFocusGuide autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={modalFrameStyle}>
          <View style={{alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between', marginBottom: 14}}>
            <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
              Library source
            </AppText>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              registerScreenFocus={false}
              borderRadius={18}
              focusBorderColor={focusBorderColor}
              style={{alignItems: 'center', height: 36, justifyContent: 'center', width: 36}}>
              <MaterialCommunityIcons name="close" size={22} color={colors.onSurfaceVariant} />
            </TVFocusable>
          </View>

          <ScrollView
            style={{flexGrow: 0, maxHeight: screenHeight * 0.54}}
            contentContainerStyle={{gap: 8}}
            showsVerticalScrollIndicator={false}>
            <SourcePickerRow
              label="Library"
              subtitle={`${localCount} ${localCount === 1 ? 'title' : 'titles'}`}
              selected={isLocalSelected}
              preferredFocus={isLocalSelected}
              onPress={() => {
                onSelect({type: 'local'});
                onClose();
              }}
              leading={
                <View style={badgeStyle(colors.primaryContainer)}>
                  <MaterialCommunityIcons
                    name="bookmark"
                    size={18}
                    color={colors.onPrimaryContainer}
                  />
                </View>
              }
            />

            {connectedTrackers.length > 0 ? (
              <>
                <AppText
                  role="labelMediumEmphasized"
                  style={{
                    color: colors.onSurfaceVariant,
                    marginTop: 6,
                    paddingHorizontal: 4,
                  }}>
                  Connected lists
                </AppText>
                {connectedTrackers.map(tracker => {
                  const selected =
                    activeSource.type === 'connected' &&
                    activeSource.service === tracker.id;
                  const account = tracker.account();
                  return (
                    <SourcePickerRow
                      key={tracker.id}
                      label={tracker.name}
                      subtitle={account ? `@${account}` : undefined}
                      selected={selected}
                      preferredFocus={selected}
                      onPress={() => {
                        onSelect({
                          type: 'connected',
                          service: tracker.id as 'trakt' | 'myanimelist' | 'anilist',
                        });
                        onClose();
                      }}
                      leading={
                        <View style={badgeStyle(colors.surfaceContainer)}>
                          <TrackerLogo id={tracker.id} size={22} />
                        </View>
                      }
                    />
                  );
                })}
              </>
            ) : null}

            {importedLists.length > 0 ? (
              <>
                <AppText
                  role="labelMediumEmphasized"
                  style={{
                    color: colors.onSurfaceVariant,
                    marginTop: 6,
                    paddingHorizontal: 4,
                  }}>
                  Imported lists
                </AppText>
                {importedLists.map(list => {
                  const selected =
                    activeSource.type === 'imported' && activeSource.id === list.id;
                  return (
                    <View
                      key={list.id}
                      style={{alignItems: 'center', flexDirection: 'row', gap: 6}}>
                      <SourcePickerRow
                        label={list.name}
                        subtitle={list.subtitle}
                        selected={selected}
                        preferredFocus={selected}
                        flexRow
                        onPress={() => {
                          onSelect({type: 'imported', id: list.id});
                          onClose();
                        }}
                        leading={
                          <View style={badgeStyle(colors.surfaceContainer)}>
                            <TrackerLogo id={list.service} size={22} />
                          </View>
                        }
                      />
                      <TVFocusable
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${list.name}`}
                        onPress={() => onRemoveImported(list)}
                        registerScreenFocus={false}
                        borderRadius={16}
                        focusScale={1.06}
                        focusBorderColor={focusBorderColor}
                        style={{
                          alignItems: 'center',
                          backgroundColor: colors.surfaceContainerHighest,
                          borderRadius: 16,
                          height: isTV ? 56 : 52,
                          justifyContent: 'center',
                          width: 44,
                        }}>
                        <MaterialCommunityIcons
                          name="trash-can-outline"
                          size={20}
                          color={colors.onSurfaceVariant}
                        />
                      </TVFocusable>
                    </View>
                  );
                })}
              </>
            ) : null}
          </ScrollView>

          <View style={{gap: 8, marginTop: 16}}>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Import list"
              onPress={() => {
                onClose();
                onOpenImport();
              }}
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1.03}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.primary,
                borderRadius: 16,
                flexDirection: 'row',
                gap: 8,
                height: isTV ? 52 : 48,
                justifyContent: 'center',
                paddingHorizontal: 14,
              }}>
              <MaterialCommunityIcons
                name="playlist-plus"
                size={20}
                color={readableOnColor(colors.primary)}
              />
              <AppText
                role="labelLargeEmphasized"
                style={{color: readableOnColor(colors.primary)}}>
                Import list
              </AppText>
            </TVFocusable>

            {hasDisconnectedTrackers ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Connect accounts"
                onPress={() => {
                  onClose();
                  onOpenConnectAccounts();
                }}
                registerScreenFocus={false}
                borderRadius={16}
                focusScale={1.03}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 16,
                  flexDirection: 'row',
                  gap: 8,
                  height: isTV ? 50 : 46,
                  justifyContent: 'center',
                  paddingHorizontal: 14,
                }}>
                <MaterialCommunityIcons
                  name="account-plus-outline"
                  size={20}
                  color={colors.onSurface}
                />
                <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                  Connect accounts
                </AppText>
              </TVFocusable>
            ) : null}
          </View>
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default LibrarySourcePickerModal;
