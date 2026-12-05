import React, {useCallback, useEffect, useRef, useState} from 'react';
import {LayoutChangeEvent, StyleSheet, View} from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

interface FluidCollapsibleProps {
  expanded: boolean;
  children: React.ReactNode;
  duration?: number;
}

/**
 * Smoothly expands and collapses dynamic-height content (such as download
 * connection and part details) without relying on LayoutAnimation inside lists.
 */
const FluidCollapsible = ({
  expanded,
  children,
  duration = 260,
}: FluidCollapsibleProps) => {
  const reduceMotion = Boolean(useReducedMotion());
  const [mounted, setMounted] = useState(expanded);
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;

  const progress = useSharedValue(expanded ? 1 : 0);
  const contentHeight = useSharedValue(0);

  const handleCloseComplete = useCallback(() => {
    if (!expandedRef.current) {
      setMounted(false);
    }
  }, []);

  useEffect(() => {
    if (expanded) {
      setMounted(true);
    }
  }, [expanded]);

  useEffect(() => {
    if (!mounted) {
      return;
    }
    if (reduceMotion) {
      progress.value = expanded ? 1 : 0;
      if (!expanded) {
        setMounted(false);
      }
      return;
    }
    if (expanded && measuredHeight <= 0) {
      // Wait for initial onLayout measurement so expansion animates from 0 cleanly.
      return;
    }
    progress.value = withTiming(
      expanded ? 1 : 0,
      {
        duration: expanded ? duration : Math.round(duration * 0.82),
        easing: expanded
          ? Easing.out(Easing.cubic)
          : Easing.inOut(Easing.cubic),
      },
      finished => {
        'worklet';
        if (finished && !expanded) {
          runOnJS(handleCloseComplete)();
        }
      },
    );
  }, [
    duration,
    expanded,
    handleCloseComplete,
    measuredHeight,
    mounted,
    progress,
    reduceMotion,
  ]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = Math.ceil(event.nativeEvent.layout.height);
      if (nextHeight <= 0) {
        return;
      }
      if (nextHeight !== measuredHeight) {
        setMeasuredHeight(nextHeight);
      }
      if (contentHeight.value === 0 || reduceMotion) {
        contentHeight.value = nextHeight;
      } else {
        contentHeight.value = withTiming(nextHeight, {
          duration: 180,
          easing: Easing.out(Easing.cubic),
        });
      }
    },
    [contentHeight, measuredHeight, reduceMotion],
  );

  const containerStyle = useAnimatedStyle(() => {
    const p = progress.value;
    const h = contentHeight.value > 0 ? contentHeight.value * p : 0;
    return {
      height: h,
      opacity: p,
      transform: [{translateY: (1 - p) * -6}],
    };
  });

  if (!mounted) {
    return null;
  }

  return (
    <Animated.View
      pointerEvents={expanded ? 'auto' : 'none'}
      accessibilityElementsHidden={!expanded}
      importantForAccessibility={expanded ? 'yes' : 'no-hide-descendants'}
      style={[styles.clip, containerStyle]}>
      <View onLayout={handleLayout} style={styles.measurer}>
        {children}
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  clip: {
    overflow: 'hidden',
    width: '100%',
  },
  measurer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
});

export default FluidCollapsible;
