import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useRef, useState} from 'react';
import {
  Linking,
  Modal,
  Pressable,
  Share,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {
  externalServiceLabel,
  type ExternalItemAttachment,
  type ExternalListItem,
} from '../../lib/library/externalListTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';

interface ExternalTitleMenuModalProps {
  visible: boolean;
  item?: ExternalListItem;
  attachment?: ExternalItemAttachment;
  providerLabel?: string;
  onChangeSource: () => void;
  onOpenTitle: () => void;
  onSaveToLibrary: () => void;
  onRemoveAttachment: () => void;
  onClose: () => void;
}

const ExternalMenuButton = ({
  icon,
  label,
  onPress,
  danger = false,
  preferredFocus = false,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  danger?: boolean;
  preferredFocus?: boolean;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const btnRef = useRef<View | null>(null);
  const [btnHandle, setBtnHandle] = useState<number | null>(null);
  const setBtnNodeRef = useCallback((node: View | null) => {
    btnRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setBtnHandle(prev => (prev === h ? prev : h));
  }, []);

  return (
    <TVFocusable
      ref={setBtnNodeRef}
      onLayout={() => {
        if (!isTV) return;
        const h = btnRef.current ? findNodeHandle(btnRef.current) : null;
        setBtnHandle(prev => (prev === h ? prev : h));
      }}
      nextFocusLeft={btnHandle ?? undefined}
      nextFocusRight={btnHandle ?? undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      hasTVPreferredFocus={isTV && preferredFocus}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1.02}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: danger
          ? colors.errorContainer
          : colors.surfaceContainerHighest,
        borderRadius: 16,
        flexDirection: 'row',
        gap: 12,
        minHeight: 50,
        paddingHorizontal: 14,
      }}>
      <MaterialCommunityIcons
        name={icon}
        size={20}
        color={danger ? colors.onErrorContainer : colors.onSurface}
      />
      <AppText
        role="bodyLarge"
        numberOfLines={1}
        style={{
          color: danger ? colors.onErrorContainer : colors.onSurface,
          flex: 1,
        }}>
        {label}
      </AppText>
    </TVFocusable>
  );
};

const ExternalTitleMenuModal = ({
  visible,
  item,
  attachment,
  providerLabel,
  onChangeSource,
  onOpenTitle,
  onSaveToLibrary,
  onRemoveAttachment,
  onClose,
}: ExternalTitleMenuModalProps) => {
  const colors = useM3Colors();
  const {width: screenWidth} = useWindowDimensions();

  if (!item) return null;

  const dialogWidth = Math.min(screenWidth - 36, isTV ? 480 : 380);
  const MenuButton = ExternalMenuButton;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.62)',
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: 18,
        }}>
        <Pressable
          focusable={false}
          accessible={false}
          importantForAccessibility="no"
          style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}}
          onPress={onClose}
        />
        <TVFocusGuide
          autoFocus
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: colors.outlineVariant,
            borderRadius: 26,
            borderWidth: isTV ? 1 : 0,
            gap: 8,
            padding: 20,
            width: dialogWidth,
          }}>
          <View style={{marginBottom: 4}}>
            <AppText
              role="titleMediumEmphasized"
              numberOfLines={2}
              style={{color: colors.onSurface}}>
              {item.title}
            </AppText>
            <AppText
              role="bodySmall"
              numberOfLines={1}
              style={{
                color: attachment ? colors.primary : colors.onSurfaceVariant,
                marginTop: 2,
              }}>
              {attachment
                ? `Linked to ${providerLabel || attachment.provider}`
                : 'No linked source'}
            </AppText>
          </View>

          <MenuButton
            icon={attachment ? 'swap-horizontal' : 'link-variant-plus'}
            label={attachment ? 'Change linked source' : 'Import'}
            preferredFocus
            onPress={() => {
              onClose();
              onChangeSource();
            }}
          />

          {attachment ? (
            <>
              <MenuButton
                icon="open-in-new"
                label="Open title"
                onPress={() => {
                  onClose();
                  onOpenTitle();
                }}
              />
              <MenuButton
                icon="bookmark-plus-outline"
                label="Save to Vega Library"
                onPress={() => {
                  onClose();
                  onSaveToLibrary();
                }}
              />
            </>
          ) : null}

          {item.url ? (
            <MenuButton
              icon="web"
              label={`Open on ${externalServiceLabel(item.service)}`}
              onPress={() => {
                onClose();
                Linking.openURL(item.url!).catch(() => {});
              }}
            />
          ) : null}

          <MenuButton
            icon="share-variant"
            label="Share title"
            onPress={() => {
              onClose();
              const message = item.url ? `${item.title}\n${item.url}` : item.title;
              Share.share({
                title: item.title,
                message,
                ...(item.url ? {url: item.url} : {}),
              }).catch(() => {});
            }}
          />

          {attachment ? (
            <MenuButton
              icon="link-variant-off"
              label="Remove linked source"
              danger
              onPress={() => {
                onClose();
                onRemoveAttachment();
              }}
            />
          ) : null}
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default ExternalTitleMenuModal;
