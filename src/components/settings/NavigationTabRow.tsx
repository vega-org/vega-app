import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {memo, useCallback, useRef, useState} from 'react';
import {type LayoutChangeEvent, View, findNodeHandle} from 'react-native';
import type {NativeGesture} from 'react-native-gesture-handler';
import Animated, {type SharedValue} from 'react-native-reanimated';
import {
  NAVIGATION_TAB_META,
  type NavigationTabId,
} from '../../lib/navigation/navigationTabs';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import {DragHandle, useReorderableDragHandle} from '../ui/ReorderableDragRow';
import AppText from '../ui/Text';

export interface NavigationTabRowProps {
  tabId: NavigationTabId;
  index: number;
  count: number;
  hidden: boolean;
  rowHeight: SharedValue<number>;
  dragFrom: SharedValue<number>;
  dragY: SharedValue<number>;
  scrollGesture: NativeGesture;
  onDrop: (from: number, to: number) => void;
  onDragChange: (dragging: boolean) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onToggleHidden: (tabId: NavigationTabId) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}

const NavigationTabRow = memo(
  ({
    tabId,
    index,
    count,
    hidden,
    rowHeight,
    dragFrom,
    dragY,
    scrollGesture,
    onDrop,
    onDragChange,
    onMoveUp,
    onMoveDown,
    onToggleHidden,
    onLayout,
  }: NavigationTabRowProps) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
    const meta = NAVIGATION_TAB_META[tabId];
    const moveUpRef = useRef<View | null>(null);
    const moveDownRef = useRef<View | null>(null);
    const toggleRef = useRef<View | null>(null);
    const [moveUpHandle, setMoveUpHandle] = useState<number | null>(null);
    const [moveDownHandle, setMoveDownHandle] = useState<number | null>(null);
    const [toggleHandle, setToggleHandle] = useState<number | null>(null);

    const bindHandle = useCallback(
      (
        targetRef: React.MutableRefObject<View | null>,
        setter: React.Dispatch<React.SetStateAction<number | null>>,
      ) =>
        (node: View | null) => {
          targetRef.current = node;
          if (!isTV) return;
          const handle = node ? findNodeHandle(node) : null;
          setter(prev => (prev === handle ? prev : handle));
        },
      [],
    );
    const setMoveUpRef = useCallback(
      (node: View | null) => bindHandle(moveUpRef, setMoveUpHandle)(node),
      [bindHandle],
    );
    const setMoveDownRef = useCallback(
      (node: View | null) => bindHandle(moveDownRef, setMoveDownHandle)(node),
      [bindHandle],
    );
    const setToggleRef = useCallback(
      (node: View | null) => bindHandle(toggleRef, setToggleHandle)(node),
      [bindHandle],
    );
    const {pan, animatedRowStyle} = useReorderableDragHandle({
      index,
      count,
      rowHeight,
      dragFrom,
      dragY,
      scrollGesture,
      onDrop,
      onDragChange,
    });

    const subtitle = !meta.canHide
      ? 'Always shown'
      : hidden
        ? 'Hidden · Moved to Settings'
        : 'Shown in navigation bar';

    return (
      <Animated.View onLayout={onLayout} style={animatedRowStyle}>
        <View
          style={{
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHighest,
            borderRadius: 16,
            flexDirection: 'row',
            gap: 10,
            marginBottom: 8,
            minHeight: 58,
            opacity: hidden ? 0.62 : 1,
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}>
          {!isTV ? (
            <DragHandle pan={pan} accessibilityLabel={`Reorder ${meta.label}`} />
          ) : null}

          <MaterialCommunityIcons
            name={meta.icon}
            size={22}
            color={hidden ? colors.onSurfaceVariant : colors.primary}
          />

          <View style={{flex: 1}}>
            <AppText
              role="bodyLarge"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              {meta.label}
            </AppText>
            <AppText
              role="bodySmall"
              numberOfLines={1}
              style={{color: colors.onSurfaceVariant}}>
              {subtitle}
            </AppText>
          </View>

          {isTV ? (
            <View style={{flexDirection: 'row', gap: 4}}>
              <TVFocusable
                ref={setMoveUpRef}
                onLayout={() => {
                  const handle = moveUpRef.current
                    ? findNodeHandle(moveUpRef.current)
                    : null;
                  setMoveUpHandle(prev => (prev === handle ? prev : handle));
                }}
                nextFocusLeft={moveUpHandle ?? undefined}
                nextFocusRight={
                  !meta.canHide && index === count - 1
                    ? (moveUpHandle ?? undefined)
                    : undefined
                }
                accessibilityRole="button"
                accessibilityLabel={`Move ${meta.label} up`}
                disabled={index === 0}
                onPress={() => onMoveUp(index)}
                registerScreenFocus={false}
                borderRadius={14}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  height: 34,
                  justifyContent: 'center',
                  opacity: index === 0 ? 0.35 : 1,
                  width: 34,
                }}>
                <MaterialCommunityIcons
                  name="chevron-up"
                  size={20}
                  color={colors.onSurface}
                />
              </TVFocusable>
              <TVFocusable
                ref={setMoveDownRef}
                onLayout={() => {
                  const handle = moveDownRef.current
                    ? findNodeHandle(moveDownRef.current)
                    : null;
                  setMoveDownHandle(prev => (prev === handle ? prev : handle));
                }}
                nextFocusLeft={
                  index === 0 ? (moveDownHandle ?? undefined) : undefined
                }
                nextFocusRight={
                  !meta.canHide ? (moveDownHandle ?? undefined) : undefined
                }
                accessibilityRole="button"
                accessibilityLabel={`Move ${meta.label} down`}
                disabled={index === count - 1}
                onPress={() => onMoveDown(index)}
                registerScreenFocus={false}
                borderRadius={14}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  height: 34,
                  justifyContent: 'center',
                  opacity: index === count - 1 ? 0.35 : 1,
                  width: 34,
                }}>
                <MaterialCommunityIcons
                  name="chevron-down"
                  size={20}
                  color={colors.onSurface}
                />
              </TVFocusable>
            </View>
          ) : null}

          {!meta.canHide ? (
            <View
              accessibilityLabel="Settings tab cannot be hidden"
              style={{
                alignItems: 'center',
                height: 36,
                justifyContent: 'center',
                opacity: 0.7,
                width: 36,
              }}>
              <MaterialCommunityIcons
                name="lock-outline"
                size={20}
                color={colors.onSurfaceVariant}
              />
            </View>
          ) : (
            <TVFocusable
              ref={setToggleRef}
              onLayout={() => {
                const handle = toggleRef.current
                  ? findNodeHandle(toggleRef.current)
                  : null;
                setToggleHandle(prev => (prev === handle ? prev : handle));
              }}
              nextFocusRight={toggleHandle ?? undefined}
              accessibilityRole="switch"
              accessibilityLabel={
                hidden ? `Show ${meta.label} tab` : `Hide ${meta.label} tab`
              }
              accessibilityState={{checked: !hidden}}
              onPress={() => onToggleHidden(tabId)}
              registerScreenFocus={false}
              borderRadius={18}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: hidden
                  ? colors.surfaceContainerHigh
                  : colors.secondaryContainer,
                borderRadius: 18,
                height: 36,
                justifyContent: 'center',
                width: 36,
              }}>
              <MaterialCommunityIcons
                name={hidden ? 'eye-off-outline' : 'eye-outline'}
                size={20}
                color={
                  hidden ? colors.onSurfaceVariant : colors.onSecondaryContainer
                }
              />
            </TVFocusable>
          )}
        </View>
      </Animated.View>
    );
  },
);

export default NavigationTabRow;
