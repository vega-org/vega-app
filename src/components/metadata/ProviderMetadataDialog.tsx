import React, {useEffect, useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {isTV} from '../../lib/tv/constants';
import {useM3Colors} from '../../theme/M3PaletteContext';
import type {Info} from '../../lib/providers/types';
import useMetadataOverrideStore, {
  metadataOverrideKey,
} from '../../lib/zustand/metadataOverrideStore';
import AppText from '../ui/Text';
import {TVFocusable, TVFocusGuide} from '../tv';
import MetadataEpisodeSwitch from './MetadataEpisodeSwitch';
import {MetadataPicker} from './MetadataPicker';

interface MenuActionRowProps {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  accessibilityLabel?: string;
  onPress: () => void;
  danger?: boolean;
  preferredFocus?: boolean;
  textColor: string;
}

function MenuActionRow({
  icon,
  label,
  accessibilityLabel,
  onPress,
  preferredFocus = false,
  textColor,
}: MenuActionRowProps) {
  return (
    <TVFocusable
      hasTVPreferredFocus={preferredFocus}
      borderRadius={10}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || label}
      onPress={onPress}
      style={{
        minHeight: 48,
        paddingHorizontal: 16,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}>
      <MaterialCommunityIcons name={icon} size={20} color={textColor} />
      <AppText
        style={{
          color: textColor,
          fontSize: 14,
          fontWeight: '400',
          letterSpacing: 0,
          flex: 1,
        }}>
        {label}
      </AppText>
    </TVFocusable>
  );
}

export default function ProviderMetadataDialog({
  visible,
  onClose,
  info,
  provider,
  link,
  onSearchTitle,
  externalServiceLabel,
  onOpenExternal,
  onShareTitle,
  onChangeLinkedSource,
  onUnlinkSource,
}: {
  visible: boolean;
  onClose: () => void;
  info: Info;
  provider: string;
  link: string;
  onSearchTitle?: () => void;
  externalServiceLabel?: string;
  onOpenExternal?: () => void;
  onShareTitle?: () => void;
  onChangeLinkedSource?: () => void;
  onUnlinkSource?: () => void;
}) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [picker, setPicker] = useState(false);
  const metadata = useMetadataOverrideStore(
    state => state.overrides[metadataOverrideKey(provider, link)],
  );
  const [episodeMetadata, setEpisodeMetadata] = useState(false);
  useEffect(() => {
    if (visible) setEpisodeMetadata(metadata?.useEpisodeMetadata === true);
  }, [visible, metadata?.useEpisodeMetadata]);
  useEffect(() => {
    if (!visible) setPicker(false);
  }, [visible]);
  const close = () => {
    setPicker(false);
    onClose();
  };
  return (
    <Modal
      visible={visible}
      transparent={!picker}
      animationType="fade"
      onRequestClose={() => (picker ? setPicker(false) : close())}>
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
            options={
              <MetadataEpisodeSwitch
                value={episodeMetadata}
                onChange={enabled => {
                  setEpisodeMetadata(enabled);
                  if (metadata)
                    useMetadataOverrideStore
                      .getState()
                      .setMetadata(provider, link, {
                        ...metadata,
                        useEpisodeMetadata: enabled,
                      });
                }}
              />
            }
            title={{
              id: link,
              rootUri: '',
              folderUri: '',
              name: info.title,
              useMetadataTitles: true,
              episodes: [
                {
                  uri: '',
                  name: '',
                  folder: '',
                  episode: info.type === 'series' ? 1 : undefined,
                },
              ],
              metadata:
                metadata ||
                (info.imdbId
                  ? {
                      imdbId: info.imdbId,
                      title: info.title,
                      type: info.type === 'movie' ? 'movie' : 'series',
                    }
                  : undefined),
            }}
            onBack={() => setPicker(false)}
            onChoose={value => {
              useMetadataOverrideStore
                .getState()
                .setMetadata(provider, link, {
                  ...value,
                  ...(episodeMetadata ? {useEpisodeMetadata: true} : {}),
                });
              close();
            }}
          />
        </KeyboardAvoidingView>
      ) : (
        <View style={{flex: 1}}>
          <Pressable
            accessibilityLabel="Dismiss more options"
            focusable={false}
            onPress={close}
            style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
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
              width:
                metadata || onChangeLinkedSource || onUnlinkSource || onOpenExternal
                  ? 232
                  : 192,
              paddingVertical: 8,
              borderRadius: 16,
              backgroundColor: colors.surfaceContainerHigh,
              elevation: 8,
              shadowColor: '#000',
              shadowOpacity: 0.2,
              shadowRadius: 12,
              shadowOffset: {width: 0, height: 4},
            }}>
            {onSearchTitle && (
              <MenuActionRow
                icon="magnify"
                label="Search"
                accessibilityLabel="Search title"
                preferredFocus={isTV}
                textColor={colors.onSurface}
                onPress={() => {
                  close();
                  onSearchTitle();
                }}
              />
            )}
            <MenuActionRow
              icon="pencil-outline"
              label="Edit metadata"
              preferredFocus={isTV && !onSearchTitle}
              textColor={colors.onSurface}
              onPress={() => setPicker(true)}
            />
            {metadata && (
              <MenuActionRow
                icon="restore"
                label="Use provider metadata"
                textColor={colors.onSurface}
                onPress={() => {
                  useMetadataOverrideStore
                    .getState()
                    .setMetadata(provider, link);
                  close();
                }}
              />
            )}
            {onOpenExternal && externalServiceLabel && (
              <MenuActionRow
                icon="web"
                label={`Open on ${externalServiceLabel}`}
                textColor={colors.onSurface}
                onPress={() => {
                  close();
                  onOpenExternal();
                }}
              />
            )}
            {onShareTitle && (
              <MenuActionRow
                icon="share-variant"
                label="Share title"
                textColor={colors.onSurface}
                onPress={() => {
                  close();
                  onShareTitle();
                }}
              />
            )}
            {onChangeLinkedSource && (
              <MenuActionRow
                icon="swap-horizontal"
                label="Change linked source"
                textColor={colors.onSurface}
                onPress={() => {
                  close();
                  onChangeLinkedSource();
                }}
              />
            )}
            {onUnlinkSource && (
              <MenuActionRow
                icon="link-variant-off"
                label="Unlink source"
                danger
                textColor={colors.error}
                onPress={() => {
                  close();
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
