import React, {useEffect, useMemo, useRef} from 'react';
import {Animated, Easing, StyleSheet, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';

type AnimatedHourglassProps = {
  sandColor?: string;
  size?: number;
  frameColor?: string;
};

const HALF_CYCLE_DURATION = 2600;
const STREAM_DURATION = 340;
const VIEWBOX_SIZE = 104;
const CHAMBER_HEIGHT = 29;
const STREAM_PERIOD = 9;

const TOP_CHAMBER_PATH = 'M30 22h44c-1 11-12 19-20 27h-4c-8-8-19-16-20-27Z';
const BOTTOM_CHAMBER_PATH = 'M50 55h4c8 8 19 16 20 27H30c1-11 12-19 20-27Z';
const STREAM_DOT_OFFSETS = [-9, -4.5, 0, 4.5, 9, 13.5];

export default function AnimatedHourglass({
  sandColor = '#ffffff',
  size = 104,
  frameColor = '#ffffff',
}: AnimatedHourglassProps) {
  const activeSandColor = sandColor || '#ffffff';
  const scale = size / VIEWBOX_SIZE;
  const chamberHeight = CHAMBER_HEIGHT * scale;
  const topChamberTop = 21 * scale;
  const bottomChamberTop = 54 * scale;
  const streamTop = 48.5 * scale;
  const streamHeight = 15 * scale;
  const streamPeriod = STREAM_PERIOD * scale;
  const grainSize = 3.4 * scale;
  const streamWidth = 2.2 * scale;
  const streamDotHeight = 3.2 * scale;

  const cycle = useRef(new Animated.Value(0)).current;
  const streamOffset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    cycle.setValue(0);
    streamOffset.setValue(0);

    // An hourglass is symmetric: one half-cycle ends at 180deg with top empty
    // and bottom full, which is visually identical to 0deg with top full and
    // bottom empty when the loop wraps.
    const cycleAnimation = Animated.loop(
      Animated.timing(cycle, {
        toValue: 1,
        duration: HALF_CYCLE_DURATION,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    const streamAnimation = Animated.loop(
      Animated.timing(streamOffset, {
        toValue: streamPeriod,
        duration: STREAM_DURATION,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );

    cycleAnimation.start();
    streamAnimation.start();

    return () => {
      cycleAnimation.stop();
      streamAnimation.stop();
    };
  }, [cycle, streamOffset, streamPeriod]);

  const animations = useMemo(() => {
    const rotate = cycle.interpolate({
      inputRange: [0, 0.72, 0.92, 1],
      outputRange: ['0deg', '0deg', '180deg', '180deg'],
    });
    const topShift = cycle.interpolate({
      inputRange: [0, 0.04, 0.68, 1],
      outputRange: [0, 0, chamberHeight, chamberHeight],
    });
    const bottomShift = cycle.interpolate({
      inputRange: [0, 0.04, 0.68, 1],
      outputRange: [chamberHeight, chamberHeight, 0, 0],
    });
    const topCounterShift = cycle.interpolate({
      inputRange: [0, 0.04, 0.68, 1],
      outputRange: [0, 0, -chamberHeight, -chamberHeight],
    });
    const bottomCounterShift = cycle.interpolate({
      inputRange: [0, 0.04, 0.68, 1],
      outputRange: [-chamberHeight, -chamberHeight, 0, 0],
    });
    const streamOpacity = cycle.interpolate({
      inputRange: [0, 0.04, 0.08, 0.64, 0.68, 1],
      outputRange: [0, 0, 1, 1, 0, 0],
    });

    return {
      rotateStyle: {transform: [{rotate}]},
      topWindowStyle: {transform: [{translateY: topShift}]},
      topContentStyle: {transform: [{translateY: topCounterShift}]},
      bottomWindowStyle: {transform: [{translateY: bottomShift}]},
      bottomContentStyle: {transform: [{translateY: bottomCounterShift}]},
      streamContainerStyle: {opacity: streamOpacity},
      streamTranslateStyle: {transform: [{translateY: streamOffset}]},
    };
  }, [chamberHeight, cycle, streamOffset]);

  return (
    <View style={{width: size, height: size}} pointerEvents="none">
      <Animated.View style={[StyleSheet.absoluteFill, animations.rotateStyle]}>
        <View
          style={[
            styles.chamberClip,
            {top: topChamberTop, height: chamberHeight, width: size},
          ]}>
          <Animated.View
            style={[
              styles.chamberWindow,
              {height: chamberHeight, width: size},
              animations.topWindowStyle,
            ]}>
            <Animated.View
              style={[
                styles.chamberContent,
                {top: -topChamberTop, width: size, height: size},
                animations.topContentStyle,
              ]}>
              <Svg width={size} height={size} viewBox="0 0 104 104" fill="none">
                <Path d={TOP_CHAMBER_PATH} fill={activeSandColor} />
              </Svg>
            </Animated.View>
          </Animated.View>
        </View>

        <View
          style={[
            styles.chamberClip,
            {top: bottomChamberTop, height: chamberHeight, width: size},
          ]}>
          <Animated.View
            style={[
              styles.chamberWindow,
              {height: chamberHeight, width: size},
              animations.bottomWindowStyle,
            ]}>
            <Animated.View
              style={[
                styles.chamberContent,
                {top: -bottomChamberTop, width: size, height: size},
                animations.bottomContentStyle,
              ]}>
              <Svg width={size} height={size} viewBox="0 0 104 104" fill="none">
                <Path d={BOTTOM_CHAMBER_PATH} fill={activeSandColor} />
              </Svg>
            </Animated.View>
          </Animated.View>
        </View>

        <Svg
          style={StyleSheet.absoluteFill}
          width={size}
          height={size}
          viewBox="0 0 104 104"
          fill="none">
          <Path
            d="M22 17h60M22 87h60"
            stroke={frameColor}
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M27 21c0 14 12 21 20 29l2 2-2 2c-8 8-20 15-20 29M77 21c0 14-12 21-20 29l-2 2 2 2c8 8 20 15 20 29"
            stroke={frameColor}
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      </Animated.View>

      <Animated.View
        style={[
          styles.streamClip,
          {
            top: streamTop,
            left: (size - grainSize) / 2,
            width: grainSize,
            height: streamHeight,
          },
          animations.streamContainerStyle,
        ]}>
        <Animated.View style={[StyleSheet.absoluteFill, animations.streamTranslateStyle]}>
          {STREAM_DOT_OFFSETS.map(offset => (
            <View
              key={offset}
              style={{
                position: 'absolute',
                top: offset * scale,
                left: (grainSize - streamWidth) / 2,
                width: streamWidth,
                height: streamDotHeight,
                borderRadius: streamWidth / 2,
                backgroundColor: activeSandColor,
              }}
            />
          ))}
        </Animated.View>
        <View
          style={{
            position: 'absolute',
            top: 3.5 * scale - grainSize / 2,
            left: 0,
            width: grainSize,
            height: grainSize,
            borderRadius: grainSize / 2,
            backgroundColor: activeSandColor,
          }}
        />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  chamberClip: {
    position: 'absolute',
    left: 0,
    overflow: 'hidden',
  },
  chamberWindow: {
    position: 'absolute',
    top: 0,
    left: 0,
    overflow: 'hidden',
  },
  chamberContent: {
    position: 'absolute',
    left: 0,
  },
  streamClip: {
    position: 'absolute',
    overflow: 'hidden',
  },
});
