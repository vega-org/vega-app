import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {
  type LayoutChangeEvent,
  Modal,
  Pressable,
  ScrollView,
  UIManager,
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
import type {FeedCatalog} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import useFeedStore from '../../lib/zustand/feedStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import ManageFeedActionPanel from './ManageFeedActionPanel';
import ManageFeedRow from './ManageFeedRow';

interface ManageFeedModalProps {
  visible: boolean;
  onOpenAddCatalog: () => void;
  onEditCatalog: (catalog: FeedCatalog) => void;
  onClose: () => void;
}

const ManageFeedModal = ({
  visible,
  onOpenAddCatalog,
  onEditCatalog,
  onClose,
}: ManageFeedModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();

  const catalogs = useFeedStore(state => state.catalogs);
  const showHero = useFeedStore(state => state.showHero);
  const showSearch = useFeedStore(state => state.showSearch);
  const setShowHero = useFeedStore(state => state.setShowHero);
  const setShowSearch = useFeedStore(state => state.setShowSearch);
  const renameCatalog = useFeedStore(state => state.renameCatalog);
  const duplicateCatalog = useFeedStore(state => state.duplicateCatalog);
  const toggleCatalogHidden = useFeedStore(state => state.toggleCatalogHidden);
  const removeCatalog = useFeedStore(state => state.removeCatalog);
  const reorderCatalogs = useFeedStore(state => state.reorderCatalogs);
  const moveCatalog = useFeedStore(state => state.moveCatalog);
  const restoreDefaults = useFeedStore(state => state.restoreDefaults);

  const [order, setOrder] = useState(catalogs);
  const [dragging, setDragging] = useState(false);
  const [menuTarget, setMenuTarget] = useState<FeedCatalog>();
  const [renameTarget, setRenameTarget] = useState<FeedCatalog>();
  const [renameValue, setRenameValue] = useState('');

  const rowHeight = useSharedValue(66);
  const dragFrom = useSharedValue(-1);
  const dragY = useSharedValue(0);

  const closeRef = useRef<View | null>(null);
  const showHeroRef = useRef<View | null>(null);
  const showSearchRef = useRef<View | null>(null);
  const addRef = useRef<View | null>(null);
  const restoreRef = useRef<View | null>(null);
  const [closeHandle, setCloseHandle] = useState<number | null>(null);
  const [showHeroHandle, setShowHeroHandle] = useState<number | null>(null);
  const [showSearchHandle, setShowSearchHandle] = useState<number | null>(null);
  const [addHandle, setAddHandle] = useState<number | null>(null);
  const [restoreHandle, setRestoreHandle] = useState<number | null>(null);

  const bindHandle = useCallback(
    (
      targetRef: React.MutableRefObject<View | null>,
      setter: React.Dispatch<React.SetStateAction<number | null>>,
    ) =>
      (node: View | null) => {
        targetRef.current = node;
        if (!isTV) return;
        const h = node ? findNodeHandle(node) : null;
        setter(prev => (prev === h ? prev : h));
      },
    [],
  );
  const setCloseRef = useMemo(() => bindHandle(closeRef, setCloseHandle), [bindHandle]);
  const setShowHeroRef = useMemo(() => bindHandle(showHeroRef, setShowHeroHandle), [bindHandle]);
  const setShowSearchRef = useMemo(() => bindHandle(showSearchRef, setShowSearchHandle), [bindHandle]);
  const setAddRef = useMemo(() => bindHandle(addRef, setAddHandle), [bindHandle]);
  const setRestoreRef = useMemo(() => bindHandle(restoreRef, setRestoreHandle), [bindHandle]);

  useLayoutEffect(() => {
    if (!dragging) {
      setOrder(catalogs);
    }
  }, [catalogs, dragging]);

  useLayoutEffect(() => {
    dragFrom.set(-1);
    dragY.set(0);
  }, [order, dragFrom, dragY]);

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
      reorderCatalogs(next.map(item => item.id));
    },
    [order, dragFrom, dragY, reorderCatalogs],
  );

  const scrollGesture = useMemo(
    () =>
      Gesture.Native()
        .disallowInterruption(false)
        .shouldCancelWhenOutside(false),
    [],
  );

  const handleMoveUp = useCallback(
    (idx: number) => moveCatalog(idx, idx - 1),
    [moveCatalog],
  );

  const handleMoveDown = useCallback(
    (idx: number) => moveCatalog(idx, idx + 1),
    [moveCatalog],
  );

  const onRowLayout = useCallback(
    (event: LayoutChangeEvent) => {
      rowHeight.set(event.nativeEvent.layout.height);
    },
    [rowHeight],
  );

  const dialogWidth = Math.min(screenWidth - 28, isTV ? 580 : 440);
  const menuIndex = menuTarget
    ? order.findIndex(item => item.id === menuTarget.id)
    : -1;

  const subPanelOpen = Boolean(renameTarget || menuTarget);
  const wasSubPanelOpenRef = useRef(false);
  useEffect(() => {
    if (!isTV) return;
    if (!visible) {
      wasSubPanelOpenRef.current = false;
      return;
    }
    if (wasSubPanelOpenRef.current && !subPanelOpen) {
      wasSubPanelOpenRef.current = false;
      const timer = setTimeout(() => {
        const handle = showHeroRef.current
          ? findNodeHandle(showHeroRef.current)
          : null;
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 60);
      return () => clearTimeout(timer);
    }
    wasSubPanelOpenRef.current = subPanelOpen;
  }, [visible, subPanelOpen]);

  const confirmRestoreDefaults = () => {
    showAppDialog({
      title: 'Restore default catalogs?',
      message: 'This adds back any removed TMDB default catalogs and shows hidden defaults. Your custom catalogs stay untouched.',
      actions: [
        {label: 'Cancel'},
        {
          label: 'Restore defaults',
          variant: 'primary',
          onPress: () => restoreDefaults(),
        },
      ],
    });
  };

  const handleBackOrClose = () => {
    if (renameTarget) setRenameTarget(undefined);
    else if (menuTarget) setMenuTarget(undefined);
    else onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={handleBackOrClose}>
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
              marginBottom: 14,
            }}>
            <AppText
              role="titleLargeEmphasized"
              style={{color: colors.onSurface, flex: 1}}>
              {renameTarget
                ? 'Rename catalog'
                : menuTarget
                  ? menuTarget.name
                  : 'Manage catalogs'}
            </AppText>
            <TVFocusable
              ref={setCloseRef}
              onLayout={() => {
                if (!isTV) return;
                const h = closeRef.current ? findNodeHandle(closeRef.current) : null;
                setCloseHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusUp={closeHandle ?? undefined}
              nextFocusLeft={closeHandle ?? undefined}
              nextFocusRight={closeHandle ?? undefined}
              accessibilityRole="button"
              accessibilityLabel="Close manage catalogs"
              onPress={handleBackOrClose}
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
              <MaterialCommunityIcons name="close" size={20} color={colors.onSurface} />
            </TVFocusable>
          </View>

          {renameTarget || menuTarget ? (
            <ManageFeedActionPanel
              menuTarget={menuTarget}
              menuIndex={menuIndex}
              totalCount={order.length}
              renameTarget={renameTarget}
              renameValue={renameValue}
              onChangeRenameValue={setRenameValue}
              onCancelRename={() => setRenameTarget(undefined)}
              onConfirmRename={() => {
                if (renameTarget && renameValue.trim()) {
                  renameCatalog(renameTarget.id, renameValue);
                }
                setRenameTarget(undefined);
              }}
              onStartRename={catalog => {
                setRenameTarget(catalog);
                setRenameValue(catalog.name);
                setMenuTarget(undefined);
              }}
              onEditFilters={catalog => {
                setMenuTarget(undefined);
                onClose();
                onEditCatalog(catalog);
              }}
              onDuplicate={id => {
                duplicateCatalog(id);
                setMenuTarget(undefined);
              }}
              onToggleHidden={id => {
                toggleCatalogHidden(id);
                setMenuTarget(undefined);
              }}
              onMoveUp={idx => {
                moveCatalog(idx, idx - 1);
                setMenuTarget(undefined);
              }}
              onMoveDown={idx => {
                moveCatalog(idx, idx + 1);
                setMenuTarget(undefined);
              }}
              onRemove={id => {
                removeCatalog(id);
                setMenuTarget(undefined);
              }}
            />
          ) : (
            <>
              <View
                style={{
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 18,
                  marginBottom: 12,
                  paddingHorizontal: 6,
                  paddingVertical: 6,
                }}>
                <TVFocusable
                  ref={setShowHeroRef}
                  onLayout={() => {
                    if (!isTV) return;
                    const h = showHeroRef.current ? findNodeHandle(showHeroRef.current) : null;
                    setShowHeroHandle(prev => (prev === h ? prev : h));
                  }}
                  hasTVPreferredFocus={isTV}
                  nextFocusLeft={showHeroHandle ?? undefined}
                  nextFocusRight={showHeroHandle ?? undefined}
                  accessibilityRole="switch"
                  accessibilityLabel="Show hero"
                  accessibilityState={{checked: showHero}}
                  onPress={() => setShowHero(!showHero)}
                  registerScreenFocus={false}
                  borderRadius={12}
                  focusScale={1}
                  focusBorderColor={focusBorderColor}
                  style={{
                    alignItems: 'center',
                    flexDirection: 'row',
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                  }}>
                  <View style={{flex: 1}}>
                    <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                      Show hero
                    </AppText>
                    <AppText role="bodySmall" numberOfLines={1} style={{color: colors.onSurfaceVariant}}>
                      Featured banner from metadata API
                    </AppText>
                  </View>
                  <MaterialCommunityIcons
                    name={showHero ? 'toggle-switch' : 'toggle-switch-off-outline'}
                    size={34}
                    color={showHero ? colors.primary : colors.onSurfaceVariant}
                  />
                </TVFocusable>
                <View
                  style={{
                    height: 1,
                    backgroundColor: colors.outlineVariant,
                    marginHorizontal: 8,
                    marginVertical: 2,
                    opacity: 0.45,
                  }}
                />
                <TVFocusable
                  ref={setShowSearchRef}
                  onLayout={() => {
                    if (!isTV) return;
                    const h = showSearchRef.current ? findNodeHandle(showSearchRef.current) : null;
                    setShowSearchHandle(prev => (prev === h ? prev : h));
                  }}
                  nextFocusLeft={showSearchHandle ?? undefined}
                  nextFocusRight={showSearchHandle ?? undefined}
                  accessibilityRole="switch"
                  accessibilityLabel="Show search"
                  accessibilityState={{checked: showSearch}}
                  onPress={() => setShowSearch(!showSearch)}
                  registerScreenFocus={false}
                  borderRadius={12}
                  focusScale={1}
                  focusBorderColor={focusBorderColor}
                  style={{
                    alignItems: 'center',
                    flexDirection: 'row',
                    gap: 10,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                  }}>
                  <View style={{flex: 1}}>
                    <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                      Show search
                    </AppText>
                    <AppText role="bodySmall" numberOfLines={1} style={{color: colors.onSurfaceVariant}}>
                      Search TMDB from Feed
                    </AppText>
                  </View>
                  <MaterialCommunityIcons
                    name={showSearch ? 'toggle-switch' : 'toggle-switch-off-outline'}
                    size={34}
                    color={showSearch ? colors.primary : colors.onSurfaceVariant}
                  />
                </TVFocusable>
              </View>

              <GestureDetector gesture={scrollGesture}>
                <ScrollView
                  focusable={false}
                  accessible={false}
                  scrollEnabled={!dragging}
                  showsVerticalScrollIndicator={false}
                  style={{maxHeight: screenHeight * 0.42}}>
                  {order.length === 0 ? (
                    <View style={{alignItems: 'center', paddingVertical: 28, gap: 6}}>
                      <AppText role="titleMedium" style={{color: colors.onSurface}}>
                        No catalogs in Feed
                      </AppText>
                      <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                        Add a catalog or restore TMDB defaults below.
                      </AppText>
                    </View>
                  ) : (
                    order.map((catalog, index) => (
                      <ManageFeedRow
                        key={catalog.id}
                        catalog={catalog}
                        index={index}
                        count={order.length}
                        rowHeight={rowHeight}
                        dragFrom={dragFrom}
                        dragY={dragY}
                        scrollGesture={scrollGesture}
                        onDrop={handleDrop}
                        onDragChange={setDragging}
                        onMoveUp={handleMoveUp}
                        onMoveDown={handleMoveDown}
                        onOpenMenu={setMenuTarget}
                        onLayout={index === 0 ? onRowLayout : undefined}
                      />
                    ))
                  )}
                </ScrollView>
              </GestureDetector>

              <View style={{gap: 8, marginTop: 14}}>
                <TVFocusable
                  ref={setAddRef}
                  onLayout={() => {
                    if (!isTV) return;
                    const h = addRef.current ? findNodeHandle(addRef.current) : null;
                    setAddHandle(prev => (prev === h ? prev : h));
                  }}
                  nextFocusLeft={addHandle ?? undefined}
                  nextFocusRight={addHandle ?? undefined}
                  accessibilityRole="button"
                  accessibilityLabel="Add catalog"
                  onPress={() => {
                    onClose();
                    onOpenAddCatalog();
                  }}
                  registerScreenFocus={false}
                  borderRadius={16}
                  focusScale={1}
                  focusBorderColor={focusBorderColor}
                  style={{
                    alignItems: 'center',
                    backgroundColor: colors.primaryContainer,
                    borderRadius: 16,
                    flexDirection: 'row',
                    gap: 8,
                    justifyContent: 'center',
                    paddingVertical: 12,
                  }}>
                  <MaterialCommunityIcons
                    name="plus"
                    size={20}
                    color={colors.onPrimaryContainer}
                  />
                  <AppText
                    role="labelLargeEmphasized"
                    style={{color: colors.onPrimaryContainer}}>
                    Add catalog
                  </AppText>
                </TVFocusable>

                <TVFocusable
                  ref={setRestoreRef}
                  onLayout={() => {
                    if (!isTV) return;
                    const h = restoreRef.current ? findNodeHandle(restoreRef.current) : null;
                    setRestoreHandle(prev => (prev === h ? prev : h));
                  }}
                  nextFocusDown={restoreHandle ?? undefined}
                  nextFocusLeft={restoreHandle ?? undefined}
                  nextFocusRight={restoreHandle ?? undefined}
                  accessibilityRole="button"
                  accessibilityLabel="Restore defaults"
                  onPress={confirmRestoreDefaults}
                  registerScreenFocus={false}
                  borderRadius={16}
                  focusScale={1}
                  focusBorderColor={focusBorderColor}
                  style={{
                    alignItems: 'center',
                    backgroundColor: colors.surfaceContainerHighest,
                    borderRadius: 16,
                    justifyContent: 'center',
                    paddingVertical: 11,
                  }}>
                  <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                    Restore defaults
                  </AppText>
                </TVFocusable>
              </View>
            </>
          )}
        </TVFocusGuide>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
};

export default ManageFeedModal;
