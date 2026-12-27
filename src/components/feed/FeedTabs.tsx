import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {Pressable, View} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {scheduleDeferredRender} from '../../lib/performance/idleWork';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';

const transition = {duration: 210};

export function useFeedPages(width: number, enabled: boolean) {
  const [calendar, setCalendar] = useState(false);
  const [settled, setSettled] = useState(false);
  const progress = useSharedValue(0);
  const destination = useSharedValue(0);
  const start = useSharedValue(0);
  const pageStyle = useAnimatedStyle(() => ({
    transform: [{translateX: -width * progress.get()}],
  }));

  const settle = useCallback(
    (next: boolean) => {
      'worklet';
      destination.set(next ? 1 : 0);
      progress.set(
        withTiming(next ? 1 : 0, transition, finished => {
          if (finished) runOnJS(setSettled)(next);
        }),
      );
    },
    [destination, progress],
  );

  const select = useCallback(
    (next: boolean) => {
      setCalendar(next);
      if (!isTV) settle(next);
    },
    [settle],
  );

  const gesture = useMemo(() => {
    if (isTV) return undefined;
    return Gesture.Pan()
      .enabled(enabled && width > 0)
      .maxPointers(1)
      .activeOffsetX([-12, 12])
      .failOffsetY([-10, 10])
      .onStart(() => {
        cancelAnimation(progress);
        start.set(progress.get());
      })
      .onUpdate(event => {
        progress.set(
          Math.max(0, Math.min(1, start.get() - event.translationX / width)),
        );
      })
      .onEnd((event, success) => {
        const wasCalendar = destination.get() === 1;
        const sign = wasCalendar ? 1 : -1;
        const distance = event.translationX * sign;
        const change =
          success &&
          (distance > width * 0.22 ||
            (distance > 24 && event.velocityX * sign > 450));
        const next = change ? !wasCalendar : wasCalendar;
        settle(next);
        if (change) runOnJS(setCalendar)(next);
      });
  }, [enabled, width, destination, progress, start, settle]);

  return {
    calendar,
    active: calendar && (isTV || settled),
    select,
    gesture,
    progress,
    pageStyle,
  };
}

export function FeedPager({
  pages,
  width,
  children,
}: {
  pages: ReturnType<typeof useFeedPages>;
  width: number;
  children: React.ReactNode;
}) {
  const content = (
    <Animated.View
      style={[
        {flex: 1, flexDirection: 'row', width: width * 2},
        pages.pageStyle,
      ]}>
      {children}
    </Animated.View>
  );
  return pages.gesture ? (
    <GestureDetector gesture={pages.gesture}>{content}</GestureDetector>
  ) : (
    content
  );
}

// Prepare the offscreen layout during idle time without starting schedule requests.
export function CalendarPage({
  visible,
  children,
}: {
  visible: boolean;
  children: React.ReactNode;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return;
    if (visible) setReady(true);
    else return scheduleDeferredRender(() => setReady(true));
  }, [ready, visible]);
  return visible || ready ? children : null;
}

export function FeedTabs({pages}: {pages: ReturnType<typeof useFeedPages>}) {
  const c = useM3Colors();
  const [tabWidth, setTabWidth] = useState(92);
  const {progress} = pages;
  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{translateX: progress.get() * tabWidth}],
  }));
  return (
    <View
      onLayout={e => setTabWidth(e.nativeEvent.layout.width / 2)}
      style={{flexDirection: 'row', width: 184, maxWidth: '100%'}}>
      {['Feed', 'Calendar'].map((label, index) => {
        const selected = pages.calendar === Boolean(index);
        return (
          <Pressable
            key={label}
            accessibilityRole="tab"
            accessibilityState={{selected}}
            onPress={() => pages.select(Boolean(index))}
            style={{
              flex: 1,
              alignItems: 'center',
              justifyContent: 'center',
              height: 46,
            }}>
            <AppText
              role="titleMedium"
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{color: selected ? c.primary : c.onSurfaceVariant}}>
              {label}
            </AppText>
          </Pressable>
        );
      })}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            bottom: 0,
            left: 0,
            width: '50%',
            alignItems: 'center',
          },
          indicatorStyle,
        ]}>
        <View
          style={{
            height: 3,
            width: 36,
            borderRadius: 2,
            backgroundColor: c.primary,
          }}
        />
      </Animated.View>
    </View>
  );
}
