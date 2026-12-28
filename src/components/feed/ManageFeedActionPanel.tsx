import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {UIManager, View, findNodeHandle} from 'react-native';
import type {FeedCatalog} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import TVTextField from '../tv/TVTextField';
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

const ActionPanelRow = ({
  icon,
  label,
  onPress,
  danger = false,
  preferredFocus = false,
  trapDown = false,
}: {
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
  onPress: () => void;
  danger?: boolean;
  preferredFocus?: boolean;
  trapDown?: boolean;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const rowRef = useRef<View | null>(null);
  const [rowHandle, setRowHandle] = useState<number | null>(null);
  const setRowNodeRef = useCallback((node: View | null) => {
    rowRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setRowHandle(prev => (prev === h ? prev : h));
  }, []);

  useEffect(() => {
    if (!isTV || !preferredFocus) return;
    const timer = setTimeout(() => {
      const handle = rowRef.current ? findNodeHandle(rowRef.current) : null;
      if (handle) {
        UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [preferredFocus]);

  return (
    <TVFocusable
      ref={setRowNodeRef}
      onLayout={() => {
        if (!isTV) return;
        const h = rowRef.current ? findNodeHandle(rowRef.current) : null;
        setRowHandle(prev => (prev === h ? prev : h));
      }}
      hasTVPreferredFocus={isTV && preferredFocus}
      nextFocusLeft={rowHandle ?? undefined}
      nextFocusRight={rowHandle ?? undefined}
      nextFocusDown={trapDown ? (rowHandle ?? undefined) : undefined}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={14}
      focusScale={1}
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
};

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
  const cancelRef = useRef<View | null>(null);
  const saveRef = useRef<View | null>(null);
  const [inputHandle, setInputHandle] = useState<number | null>(null);
  const [cancelHandle, setCancelHandle] = useState<number | null>(null);
  const [saveHandle, setSaveHandle] = useState<number | null>(null);
  const focusedRenameIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!renameTarget) {
      focusedRenameIdRef.current = null;
      return;
    }
    if (!isTV || !inputHandle || focusedRenameIdRef.current === renameTarget.id) {
      return;
    }
    focusedRenameIdRef.current = renameTarget.id;
    const timer = setTimeout(() => {
      UIManager.dispatchViewManagerCommand(inputHandle, 'requestTVFocus', []);
    }, 60);
    return () => clearTimeout(timer);
  }, [renameTarget, inputHandle]);

  const setCancelNodeRef = useCallback((node: View | null) => {
    cancelRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setCancelHandle(prev => (prev === h ? prev : h));
  }, []);
  const setSaveNodeRef = useCallback((node: View | null) => {
    saveRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setSaveHandle(prev => (prev === h ? prev : h));
  }, []);

  if (renameTarget) {
    return (
      <View style={{gap: 14}}>
        <TVTextField
          accessibilityLabel="New catalog name"
          autoFocus={!isTV}
          focusBorderColor={focusBorderColor}
          nextFocusLeft={inputHandle ?? undefined}
          nextFocusRight={inputHandle ?? undefined}
          onNodeHandle={setInputHandle}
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
            ref={setCancelNodeRef}
            onLayout={() => {
              if (!isTV) return;
              const h = cancelRef.current ? findNodeHandle(cancelRef.current) : null;
              setCancelHandle(prev => (prev === h ? prev : h));
            }}
            nextFocusLeft={cancelHandle ?? undefined}
            nextFocusDown={cancelHandle ?? undefined}
            nextFocusRight={saveHandle ?? undefined}
            accessibilityRole="button"
            accessibilityLabel="Cancel rename"
            onPress={onCancelRename}
            registerScreenFocus={false}
            borderRadius={14}
            focusScale={1}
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
            ref={setSaveNodeRef}
            onLayout={() => {
              if (!isTV) return;
              const h = saveRef.current ? findNodeHandle(saveRef.current) : null;
              setSaveHandle(prev => (prev === h ? prev : h));
            }}
            nextFocusRight={saveHandle ?? undefined}
            nextFocusDown={saveHandle ?? undefined}
            nextFocusLeft={cancelHandle ?? undefined}
            accessibilityRole="button"
            accessibilityLabel="Confirm rename"
            onPress={onConfirmRename}
            registerScreenFocus={false}
            borderRadius={14}
            focusScale={1}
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

  return (
    <View key={menuTarget.id} style={{gap: 8}}>
      <ActionPanelRow
        icon="form-textbox"
        label="Rename"
        preferredFocus
        onPress={() => onStartRename(menuTarget)}
      />
      {menuTarget.source.kind !== 'library-continue-watching' && (
        <>
          <ActionPanelRow
            icon="tune"
            label="Edit filters"
            onPress={() => onEditFilters(menuTarget)}
          />
          <ActionPanelRow
            icon="content-copy"
            label="Duplicate"
            onPress={() => onDuplicate(menuTarget.id)}
          />
        </>
      )}
      <ActionPanelRow
        icon={menuTarget.hidden ? 'eye-outline' : 'eye-off-outline'}
        label={menuTarget.hidden ? 'Show in Feed' : 'Hide from Feed'}
        onPress={() => onToggleHidden(menuTarget.id)}
      />
      {menuIndex > 0 ? (
        <ActionPanelRow
          icon="arrow-up"
          label="Move up"
          onPress={() => onMoveUp(menuIndex)}
        />
      ) : null}
      {menuIndex >= 0 && menuIndex < totalCount - 1 ? (
        <ActionPanelRow
          icon="arrow-down"
          label="Move down"
          onPress={() => onMoveDown(menuIndex)}
        />
      ) : null}
      <ActionPanelRow
        icon="trash-can-outline"
        label="Remove from Feed"
        onPress={() => onRemove(menuTarget.id)}
        danger
        trapDown
      />
    </View>
  );
};

export default ManageFeedActionPanel;
