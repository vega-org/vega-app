import React, {useCallback, useMemo, useRef, useState} from 'react';
import {Animated, PanResponder, Pressable, View} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';

export function useFeedPages(width: number, enabled: boolean) {
  const [calendar, setCalendar] = useState(false);
  const [visited, setVisited] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const nested = useRef(false);
  const protectRow = useCallback(() => {
    nested.current = true;
    return false;
  }, []);
  const select = useCallback(
    (next: boolean) => {
      if (next) setVisited(true);
      setCalendar(next);
      Animated.timing(progress, {
        toValue: next ? 1 : 0,
        duration: 210,
        useNativeDriver: true,
      }).start();
    },
    [progress],
  );
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => {
          nested.current = false;
          return false;
        },
        onMoveShouldSetPanResponderCapture: (
          _,
          {dx, dy, numberActiveTouches},
        ) =>
          enabled &&
          !nested.current &&
          numberActiveTouches === 1 &&
          (calendar ? dx : -dx) > 12 &&
          Math.abs(dx) > Math.abs(dy) * 1.6,
        onPanResponderGrant: () => {
          progress.stopAnimation();
          setVisited(true);
        },
        onPanResponderMove: (_, {dx}) =>
          progress.setValue(
            Math.max(0, Math.min(1, Number(calendar) - dx / width)),
          ),
        onPanResponderRelease: (_, {dx, vx}) => {
          const sign = calendar ? 1 : -1;
          select(
            sign * dx > width * 0.22 || (sign * dx > 24 && sign * vx > 0.45)
              ? !calendar
              : calendar,
          );
        },
        onPanResponderTerminate: () => select(calendar),
      }),
    [calendar, enabled, progress, select, width],
  );
  return {
    calendar,
    visited,
    progress,
    select,
    protectRow,
    handlers: responder.panHandlers,
  };
}

export function FeedTabs({pages}: {pages: ReturnType<typeof useFeedPages>}) {
  const c = useM3Colors();
  const [tabWidth, setTabWidth] = useState(92);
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
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          width: '50%',
          alignItems: 'center',
          transform: [
            {
              translateX: pages.progress.interpolate({
                inputRange: [0, 1],
                outputRange: [0, tabWidth],
              }),
            },
          ],
        }}>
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
