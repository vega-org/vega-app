import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  type LayoutChangeEvent,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import {useSharedValue} from 'react-native-reanimated';
import {
  isDefaultNavigationTabsConfig,
  isNavigationTabHidden,
  type NavigationTabId,
} from '../../lib/navigation/navigationTabs';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useNavigationPreferencesStore from '../../lib/zustand/navigationPreferencesStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import NavigationTabRow from './NavigationTabRow';

interface NavigationTabsModalProps {
  visible: boolean;
  onClose: () => void;
}

const NavigationTabsModal = ({visible, onClose}: NavigationTabsModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();

  const navigationTabOrder = useNavigationPreferencesStore(
    state => state.navigationTabOrder,
  );
  const hiddenNavigationTabs = useNavigationPreferencesStore(
    state => state.hiddenNavigationTabs,
  );
  const setNavigationTabOrder = useNavigationPreferencesStore(
    state => state.setNavigationTabOrder,
  );
  const toggleNavigationTabHidden = useNavigationPreferencesStore(
    state => state.toggleNavigationTabHidden,
  );
  const resetNavigationTabs = useNavigationPreferencesStore(
    state => state.resetNavigationTabs,
  );

  const [order, setOrder] = useState<NavigationTabId[]>(navigationTabOrder);
  const [dragging, setDragging] = useState(false);
  const closeRef = useRef<View | null>(null);
  const resetRef = useRef<View | null>(null);
  const [closeHandle, setCloseHandle] = useState<number | null>(null);
  const [resetHandle, setResetHandle] = useState<number | null>(null);
  const setCloseNodeRef = useCallback((node: View | null) => {
    closeRef.current = node;
    if (!isTV) return;
    const handle = node ? findNodeHandle(node) : null;
    setCloseHandle(prev => (prev === handle ? prev : handle));
  }, []);
  const setResetNodeRef = useCallback((node: View | null) => {
    resetRef.current = node;
    if (!isTV) return;
    const handle = node ? findNodeHandle(node) : null;
    setResetHandle(prev => (prev === handle ? prev : handle));
  }, []);

  const rowHeight = useSharedValue(66);
  const dragFrom = useSharedValue(-1);
  const dragY = useSharedValue(0);

  useLayoutEffect(() => {
    if (!visible) {
      setDragging(false);
    }
  }, [visible]);

  useLayoutEffect(() => {
    if (!dragging) {
      setOrder(navigationTabOrder);
    }
  }, [navigationTabOrder, dragging]);

  useLayoutEffect(() => {
    dragFrom.set(-1);
    dragY.set(0);
  }, [order, dragFrom, dragY]);

  const scrollGesture = useMemo(
    () =>
      Gesture.Native()
        .disallowInterruption(false)
        .shouldCancelWhenOutside(false),
    [],
  );

  const handleDrop = useCallback(
    (from: number, to: number) => {
      setDragging(false);
      if (from < 0 || from === to || to < 0 || to >= order.length) {
        dragFrom.set(-1);
        dragY.set(0);
        return;
      }
      const next = [...order];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      setOrder(next);
      setNavigationTabOrder(next);
    },
    [order, dragFrom, dragY, setNavigationTabOrder],
  );

  const moveTab = useCallback(
    (from: number, to: number) => {
      if (from < 0 || to < 0 || to >= order.length || from === to) {
        return;
      }
      const next = [...order];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      setOrder(next);
      setNavigationTabOrder(next);
    },
    [order, setNavigationTabOrder],
  );

  const handleMoveUp = useCallback(
    (idx: number) => moveTab(idx, idx - 1),
    [moveTab],
  );

  const handleMoveDown = useCallback(
    (idx: number) => moveTab(idx, idx + 1),
    [moveTab],
  );

  const onRowLayout = useCallback(
    (event: LayoutChangeEvent) => {
      rowHeight.set(event.nativeEvent.layout.height);
    },
    [rowHeight],
  );

  const dialogWidth = Math.min(screenWidth - 28, isTV ? 560 : 440);
  const isDefault = isDefaultNavigationTabsConfig(order, hiddenNavigationTabs);

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}>
      <GestureHandlerRootView style={{flex: 1}}>
        <View
          style={{
            alignItems: 'center',
            backgroundColor: 'rgba(0, 0, 0, 0.66)',
            flex: 1,
            justifyContent: 'center',
            paddingHorizontal: 14,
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
              borderRadius: 28,
              borderWidth: isTV ? 1 : 0,
              maxHeight: screenHeight * 0.86,
              padding: 20,
              width: dialogWidth,
            }}>
            <View
              style={{
                alignItems: 'center',
                flexDirection: 'row',
                gap: 10,
                marginBottom: 6,
              }}>
              <AppText
                role="titleLargeEmphasized"
                style={{color: colors.onSurface, flex: 1}}>
                Navigation tabs
              </AppText>
              <TVFocusable
                ref={setCloseNodeRef}
                onLayout={() => {
                  if (!isTV) return;
                  const handle = closeRef.current
                    ? findNodeHandle(closeRef.current)
                    : null;
                  setCloseHandle(prev => (prev === handle ? prev : handle));
                }}
                nextFocusUp={closeHandle ?? undefined}
                nextFocusLeft={closeHandle ?? undefined}
                nextFocusRight={closeHandle ?? undefined}
                accessibilityRole="button"
                accessibilityLabel="Close navigation tabs"
                onPress={onClose}
                registerScreenFocus={false}
                borderRadius={18}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 18,
                  height: 36,
                  justifyContent: 'center',
                  width: 36,
                }}>
                <MaterialCommunityIcons
                  name="close"
                  size={20}
                  color={colors.onSurface}
                />
              </TVFocusable>
            </View>

            <AppText
              role="bodySmall"
              style={{color: colors.onSurfaceVariant, marginBottom: 12}}>
              {isTV
                ? 'Use arrows to reorder. Hidden tabs move to Settings.'
                : 'Drag handles to reorder. Hidden tabs move to Settings.'}
            </AppText>

            <GestureDetector gesture={scrollGesture}>
              <ScrollView
                scrollEnabled={!dragging}
                showsVerticalScrollIndicator={false}
                style={{maxHeight: screenHeight * 0.54}}>
                {order.map((tabId, index) => (
                  <NavigationTabRow
                    key={tabId}
                    tabId={tabId}
                    index={index}
                    count={order.length}
                    hidden={isNavigationTabHidden(tabId, hiddenNavigationTabs)}
                    rowHeight={rowHeight}
                    dragFrom={dragFrom}
                    dragY={dragY}
                    scrollGesture={scrollGesture}
                    onDrop={handleDrop}
                    onDragChange={setDragging}
                    onMoveUp={handleMoveUp}
                    onMoveDown={handleMoveDown}
                    onToggleHidden={toggleNavigationTabHidden}
                    onLayout={index === 0 ? onRowLayout : undefined}
                  />
                ))}
              </ScrollView>
            </GestureDetector>

            <View style={{marginTop: 14}}>
              <TVFocusable
                ref={setResetNodeRef}
                onLayout={() => {
                  if (!isTV) return;
                  const handle = resetRef.current
                    ? findNodeHandle(resetRef.current)
                    : null;
                  setResetHandle(prev => (prev === handle ? prev : handle));
                }}
                nextFocusDown={resetHandle ?? undefined}
                nextFocusLeft={resetHandle ?? undefined}
                nextFocusRight={resetHandle ?? undefined}
                accessibilityRole="button"
                accessibilityLabel="Reset to default"
                disabled={isDefault}
                onPress={resetNavigationTabs}
                registerScreenFocus={false}
                borderRadius={16}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 16,
                  justifyContent: 'center',
                  opacity: isDefault ? 0.45 : 1,
                  paddingVertical: 11,
                }}>
                <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                  Reset to default
                </AppText>
              </TVFocusable>
            </View>
          </TVFocusGuide>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
};

export default NavigationTabsModal;
