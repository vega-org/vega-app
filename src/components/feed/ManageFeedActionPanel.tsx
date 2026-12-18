import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {TextInput, View} from 'react-native';
import type {FeedCatalog} from '../../lib/feed/feedTypes';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';

interface ManageFeedActionPanelProps {
  menuTarget?: FeedCatalog;
  menuIndex: number;
  totalCount: number;
  renameTarget?: FeedCatalog;
  renameValue: string;
  onChangeRenameValue: (text: string) => void;
  onCancelRename: () => void;
  onConfirmRename: () => void;
  onStartRename: (catalog: FeedCatalog) => void;
  onEditFilters: (catalog: FeedCatalog) => void;
  onDuplicate: (id: string) => void;
  onToggleHidden: (id: string) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onRemove: (id: string) => void;
}

const ManageFeedActionPanel = ({
  menuTarget,
  menuIndex,
  totalCount,
  renameTarget,
  renameValue,
  onChangeRenameValue,
  onCancelRename,
  onConfirmRename,
  onStartRename,
  onEditFilters,
  onDuplicate,
  onToggleHidden,
  onMoveUp,
  onMoveDown,
  onRemove,
}: ManageFeedActionPanelProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();

  if (renameTarget) {
    return (
      <View style={{gap: 14}}>
        <TextInput
          accessibilityLabel="New catalog name"
          autoFocus
          placeholder="Catalog name"
          placeholderTextColor={colors.onSurfaceVariant}
          value={renameValue}
          onChangeText={onChangeRenameValue}
          style={{
            backgroundColor: colors.surfaceContainerHighest,
            borderColor: colors.outlineVariant,
            borderRadius: 14,
            borderWidth: 1,
            color: colors.onSurface,
            fontSize: 15,
            paddingHorizontal: 14,
            paddingVertical: 10,
          }}
        />
        <View style={{flexDirection: 'row', gap: 10, justifyContent: 'flex-end'}}>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Cancel rename"
            onPress={onCancelRename}
            registerScreenFocus={false}
            borderRadius={14}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 14,
              paddingHorizontal: 16,
              paddingVertical: 10,
            }}>
            <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
              Cancel
            </AppText>
          </TVFocusable>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Confirm rename"
            onPress={onConfirmRename}
            registerScreenFocus={false}
            borderRadius={14}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.primary,
              borderRadius: 14,
              paddingHorizontal: 18,
              paddingVertical: 10,
            }}>
            <AppText role="labelLargeEmphasized" style={{color: colors.onPrimary}}>
              Save
            </AppText>
          </TVFocusable>
        </View>
      </View>
    );
  }

  if (!menuTarget) return null;

  const renderActionRow = (
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'],
    label: string,
    onPress: () => void,
    danger = false,
  ) => (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={14}
      focusScale={1.02}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: danger
          ? colors.errorContainer
          : colors.surfaceContainerHighest,
        borderRadius: 14,
        flexDirection: 'row',
        gap: 12,
        minHeight: 48,
        paddingHorizontal: 14,
      }}>
      <MaterialCommunityIcons
        name={icon}
        size={20}
        color={danger ? colors.onErrorContainer : colors.onSurface}
      />
      <AppText
        role="bodyLarge"
        style={{
          color: danger ? colors.onErrorContainer : colors.onSurface,
          flex: 1,
        }}>
        {label}
      </AppText>
    </TVFocusable>
  );

  return (
    <View style={{gap: 8}}>
      {renderActionRow('form-textbox', 'Rename', () => onStartRename(menuTarget))}
      {renderActionRow('tune', 'Edit filters', () => onEditFilters(menuTarget))}
      {renderActionRow('content-copy', 'Duplicate', () => onDuplicate(menuTarget.id))}
      {renderActionRow(
        menuTarget.hidden ? 'eye-outline' : 'eye-off-outline',
        menuTarget.hidden ? 'Show in Feed' : 'Hide from Feed',
        () => onToggleHidden(menuTarget.id),
      )}
      {menuIndex > 0
        ? renderActionRow('arrow-up', 'Move up', () => onMoveUp(menuIndex))
        : null}
      {menuIndex >= 0 && menuIndex < totalCount - 1
        ? renderActionRow('arrow-down', 'Move down', () => onMoveDown(menuIndex))
        : null}
      {renderActionRow(
        'trash-can-outline',
        'Remove from Feed',
        () => onRemove(menuTarget.id),
        true,
      )}
    </View>
  );
};

export default ManageFeedActionPanel;
