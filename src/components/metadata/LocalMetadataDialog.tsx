import React, {useEffect, useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {MetadataPicker} from './MetadataPicker';
import MetadataEpisodeSwitch from './MetadataEpisodeSwitch';
import type {LocalTitle} from '../../lib/localContent/model';
import useLocalContentStore from '../../lib/zustand/localContentStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isTV} from '../../lib/tv';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';

function LocalMenuRow({
  label,
  accessibilityLabel,
  onPress,
  color,
  disabled = false,
  preferredFocus = false,
}: {
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  color: string;
  disabled?: boolean;
  preferredFocus?: boolean;
}) {
  return (
    <TVFocusable
      hasTVPreferredFocus={preferredFocus}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      disabled={disabled}
      onPress={onPress}
      style={{
        minHeight: 48,
        paddingHorizontal: 16,
        justifyContent: 'center',
      }}>
      <AppText style={{color}}>{label}</AppText>
    </TVFocusable>
  );
}

export default function LocalMetadataDialog({
  visible,
  onClose,
  title,
  onRescan,
  rescanning = false,
  externalServiceLabel,
  onOpenExternal,
  onShareTitle,
  onChangeLinkedSource,
  onUnlinkSource,
}: {
  visible: boolean;
  onClose: () => void;
  title: LocalTitle;
  onRescan?: () => void;
  rescanning?: boolean;
  externalServiceLabel?: string;
  onOpenExternal?: () => void;
  onShareTitle?: () => void;
  onChangeLinkedSource?: () => void;
  onUnlinkSource?: () => void;
}) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [picker, setPicker] = useState(false);
  useEffect(() => {
    if (!visible) setPicker(false);
  }, [visible]);
  const update = (
    patch: Partial<Pick<LocalTitle, 'metadata' | 'useMetadataTitles'>>,
  ) => {
    const latest = useLocalContentStore
      .getState()
      .titles.find(item => item.id === title.id);
    if (latest)
      useLocalContentStore.getState().saveTitles([{...latest, ...patch}]);
  };
  return (
    <Modal
      visible={visible}
      transparent={!picker}
      animationType="fade"
      onRequestClose={() => (picker ? setPicker(false) : onClose())}>
      {picker ? (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{
            flex: 1,
            backgroundColor: colors.background,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 16,
            paddingHorizontal: 20,
          }}>
          <MetadataPicker
            title={title}
            onBack={() => setPicker(false)}
            options={
              <MetadataEpisodeSwitch
                value={title.useMetadataTitles}
                onChange={enabled => update({useMetadataTitles: enabled})}
              />
            }
            onChoose={metadata => {
              update({metadata});
              setPicker(false);
              onClose();
            }}
          />
        </KeyboardAvoidingView>
      ) : (
        <View style={{flex: 1}}>
          <Pressable
            accessibilityLabel="Close metadata menu"
            onPress={onClose}
            style={{position: 'absolute', top: 0, right: 0, bottom: 0, left: 0}}
          />
          <TVFocusGuide
            autoFocus
            trapFocusLeft
            trapFocusRight
            trapFocusUp
            trapFocusDown
            style={{
              position: 'absolute',
              right: 16,
              top: isTV ? 90 : insets.top + 60,
              width: 232,
              paddingVertical: 8,
              borderRadius: 16,
              backgroundColor: colors.surfaceContainerHigh,
              elevation: 8,
            }}>
            <LocalMenuRow
              preferredFocus={isTV}
              label="Edit metadata"
              color={colors.onSurface}
              onPress={() => setPicker(true)}
            />
            {onRescan && (
              <LocalMenuRow
                accessibilityLabel="Rescan folder"
                label={rescanning ? 'Rescanning…' : 'Rescan folder'}
                disabled={rescanning}
                color={colors.onSurface}
                onPress={() => {
                  if (rescanning) return;
                  onClose();
                  onRescan();
                }}
              />
            )}
            {title.metadata && (
              <LocalMenuRow
                label="Use folder and file names"
                color={colors.onSurface}
                onPress={() => {
                  update({metadata: undefined, useMetadataTitles: false});
                  onClose();
                }}
              />
            )}
            {onOpenExternal && externalServiceLabel && (
              <LocalMenuRow
                label={`Open on ${externalServiceLabel}`}
                color={colors.onSurface}
                onPress={() => {
                  onClose();
                  onOpenExternal();
                }}
              />
            )}
            {onShareTitle && (
              <LocalMenuRow
                label="Share title"
                color={colors.onSurface}
                onPress={() => {
                  onClose();
                  onShareTitle();
                }}
              />
            )}
            {onChangeLinkedSource && (
              <LocalMenuRow
                label="Change linked source"
                color={colors.onSurface}
                onPress={() => {
                  onClose();
                  onChangeLinkedSource();
                }}
              />
            )}
            {onUnlinkSource && (
              <LocalMenuRow
                label="Unlink source"
                color={colors.error || colors.onSurface}
                onPress={() => {
                  onClose();
                  onUnlinkSource();
                }}
              />
            )}
          </TVFocusGuide>
        </View>
      )}
    </Modal>
  );
}
