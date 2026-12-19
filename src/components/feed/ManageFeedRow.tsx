import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {memo, useCallback, useRef, useState} from 'react';
import {type LayoutChangeEvent, View, findNodeHandle} from 'react-native';
import type {NativeGesture} from 'react-native-gesture-handler';
import Animated, {type SharedValue} from 'react-native-reanimated';
import {feedCatalogSourceLabel, type FeedCatalog} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import {DragHandle, useReorderableDragHandle} from '../ui/ReorderableDragRow';
import AppText from '../ui/Text';
import {FeedServiceBadge} from './FeedServiceBadge';

interface ManageFeedRowProps {
  catalog: FeedCatalog;
  index: number;
  count: number;
  rowHeight: SharedValue<number>;
  dragFrom: SharedValue<number>;
  dragY: SharedValue<number>;
  scrollGesture?: NativeGesture;
  onDrop: (from: number, to: number) => void;
  onDragChange: (dragging: boolean) => void;
  onMoveUp: (index: number) => void;
  onMoveDown: (index: number) => void;
  onOpenMenu: (catalog: FeedCatalog) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}

const ManageFeedRow = memo(
  ({
    catalog,
    index,
    count,
    rowHeight,
    dragFrom,
    dragY,
    scrollGesture,
    onDrop,
    onDragChange,
    onMoveUp,
    onMoveDown,
    onOpenMenu,
    onLayout,
  }: ManageFeedRowProps) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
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

    const subtitleParts = [feedCatalogSourceLabel(catalog)];
    if (catalog.hidden) subtitleParts.push('Hidden');

    const moveUpRef = useRef<View | null>(null);
    const moveDownRef = useRef<View | null>(null);
    const actionsRef = useRef<View | null>(null);
    const [moveUpHandle, setMoveUpHandle] = useState<number | null>(null);
    const [moveDownHandle, setMoveDownHandle] = useState<number | null>(null);
    const [actionsHandle, setActionsHandle] = useState<number | null>(null);

    const setMoveUpRef = useCallback((node: View | null) => {
      moveUpRef.current = node;
      if (!isTV) return;
      const h = node ? findNodeHandle(node) : null;
      setMoveUpHandle(prev => (prev === h ? prev : h));
    }, []);
    const setMoveDownRef = useCallback((node: View | null) => {
      moveDownRef.current = node;
      if (!isTV) return;
      const h = node ? findNodeHandle(node) : null;
      setMoveDownHandle(prev => (prev === h ? prev : h));
    }, []);
    const setActionsRef = useCallback((node: View | null) => {
      actionsRef.current = node;
      if (!isTV) return;
      const h = node ? findNodeHandle(node) : null;
      setActionsHandle(prev => (prev === h ? prev : h));
    }, []);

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
            opacity: catalog.hidden ? 0.58 : 1,
            paddingHorizontal: 10,
            paddingVertical: 8,
          }}>
          {!isTV ? (
            <DragHandle pan={pan} accessibilityLabel={`Reorder ${catalog.name}`} />
          ) : null}

          <FeedServiceBadge service={catalog.service} catalog={catalog} size={20} />

          <View style={{flex: 1}}>
            <AppText
              role="bodyLarge"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              {catalog.name}
            </AppText>
            <AppText
              role="bodySmall"
              numberOfLines={1}
              style={{color: colors.onSurfaceVariant}}>
              {subtitleParts.join(' · ')}
            </AppText>
          </View>

          {isTV ? (
            <View style={{flexDirection: 'row', gap: 4}}>
              <TVFocusable
                ref={setMoveUpRef}
                onLayout={() => {
                  const h = moveUpRef.current
                    ? findNodeHandle(moveUpRef.current)
                    : null;
                  setMoveUpHandle(prev => (prev === h ? prev : h));
                }}
                nextFocusLeft={moveUpHandle ?? undefined}
                accessibilityRole="button"
                accessibilityLabel={`Move ${catalog.name} up`}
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
                  const h = moveDownRef.current
                    ? findNodeHandle(moveDownRef.current)
                    : null;
                  setMoveDownHandle(prev => (prev === h ? prev : h));
                }}
                nextFocusLeft={
                  index === 0 ? (moveDownHandle ?? undefined) : undefined
                }
                accessibilityRole="button"
                accessibilityLabel={`Move ${catalog.name} down`}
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

          <TVFocusable
            ref={setActionsRef}
            onLayout={() => {
              if (!isTV) return;
              const h = actionsRef.current
                ? findNodeHandle(actionsRef.current)
                : null;
              setActionsHandle(prev => (prev === h ? prev : h));
            }}
            nextFocusRight={actionsHandle ?? undefined}
            accessibilityRole="button"
            accessibilityLabel={`${catalog.name} actions`}
            onPress={() => onOpenMenu(catalog)}
            registerScreenFocus={false}
            borderRadius={18}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              height: 36,
              justifyContent: 'center',
              width: 36,
            }}>
            <MaterialCommunityIcons
              name="dots-vertical"
              size={20}
              color={colors.onSurfaceVariant}
            />
          </TVFocusable>
        </View>
      </Animated.View>
    );
  },
);

export default ManageFeedRow;
