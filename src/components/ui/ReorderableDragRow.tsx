import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useMemo} from 'react';
import {View} from 'react-native';
import {
  Gesture,
  GestureDetector,
  type NativeGesture,
  type PanGesture,
} from 'react-native-gesture-handler';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  withTiming,
} from 'react-native-reanimated';
import {settingsStorage} from '../../lib/storage';
import {useM3Colors} from '../../theme/M3PaletteContext';

const SETTLE_MS = 120;

const computeTargetIndex = (
  from: number,
  offsetY: number,
  height: number,
  count: number,
) => {
  'worklet';
  const safeHeight = height > 0 ? height : 1;
  const to = Math.round(from + offsetY / safeHeight);
  return Math.max(0, Math.min(count - 1, to));
};

const triggerDragHaptic = () => {
  if (settingsStorage?.isHapticFeedbackEnabled?.()) {
    ReactNativeHapticFeedback.trigger('effectHeavyClick', {
      enableVibrateFallback: true,
      ignoreAndroidSystemSettings: false,
    });
  }
};

export interface UseReorderableDragHandleParams {
  index: number;
  count: number;
  rowHeight: SharedValue<number>;
  dragFrom: SharedValue<number>;
  dragY: SharedValue<number>;
  scrollGesture?: NativeGesture;
  onDrop: (from: number, to: number) => void;
  onDragChange: (dragging: boolean) => void;
}

export function useReorderableDragHandle({
  index,
  count,
  rowHeight,
  dragFrom,
  dragY,
  scrollGesture,
  onDrop,
  onDragChange,
}: UseReorderableDragHandleParams) {
  const pan = useMemo(() => {
    const gesture = Gesture.Pan()
      .minDistance(2)
      .shouldCancelWhenOutside(false)
      .hitSlop(8);

    if (scrollGesture) {
      gesture.blocksExternalGesture(scrollGesture);
    }

    return gesture
      .onBegin(() => {
        runOnJS(onDragChange)(true);
      })
      .onStart(() => {
        dragFrom.set(index);
        dragY.set(0);
        runOnJS(triggerDragHaptic)();
      })
      .onUpdate(event => {
        const height = rowHeight.get();
        const minY = -index * height;
        const maxY = (count - 1 - index) * height;
        dragY.set(Math.max(minY, Math.min(maxY, event.translationY)));
      })
      .onEnd(() => {
        const from = dragFrom.get();
        if (from < 0) {
          dragY.set(0);
          runOnJS(onDrop)(-1, -1);
          return;
        }
        const height = rowHeight.get();
        const to = computeTargetIndex(from, dragY.get(), height, count);
        dragY.set(
          withTiming(
            (to - from) * height,
            {duration: SETTLE_MS},
            finished => {
              if (finished) {
                runOnJS(onDrop)(from, to);
              } else {
                dragFrom.set(-1);
                dragY.set(0);
                runOnJS(onDragChange)(false);
              }
            },
          ),
        );
      })
      .onFinalize((_event, success) => {
        if (!success) {
          if (dragFrom.get() === index) {
            dragFrom.set(-1);
            dragY.set(0);
          }
          runOnJS(onDragChange)(false);
        }
      });
  }, [count, dragFrom, dragY, index, onDragChange, onDrop, rowHeight, scrollGesture]);

  const animatedRowStyle = useAnimatedStyle(() => {
    const from = dragFrom.get();
    if (from < 0) {
      return {transform: [{translateY: 0}, {scale: 1}], zIndex: 0, elevation: 0};
    }
    if (from === index) {
      return {
        transform: [{translateY: dragY.get()}, {scale: 1.02}],
        zIndex: 10,
        elevation: 6,
      };
    }
    const height = rowHeight.get();
    const to = computeTargetIndex(from, dragY.get(), height, count);
    let shift = 0;
    if (from < to && index > from && index <= to) shift = -height;
    if (from > to && index < from && index >= to) shift = height;
    return {
      transform: [
        {translateY: withTiming(shift, {duration: SETTLE_MS})},
        {scale: 1},
      ],
      zIndex: 0,
      elevation: 0,
    };
  });

  return {pan, animatedRowStyle};
}

export function DragHandle({
  pan,
  accessibilityLabel,
}: {
  pan: PanGesture;
  accessibilityLabel: string;
}) {
  const colors = useM3Colors();
  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        accessibilityLabel={accessibilityLabel}
        style={{
          alignItems: 'center',
          height: 42,
          justifyContent: 'center',
          width: 36,
        }}>
        <MaterialCommunityIcons
          name="drag"
          size={20}
          color={colors.onSurfaceVariant}
        />
      </View>
    </GestureDetector>
  );
}
