import React, {useEffect, useRef} from 'react';
import {Animated, I18nManager, StyleSheet, View} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';
import {ChromeNative} from './ChromeNative';

// The parent row owns touch, TV focus, haptics and the single accessible switch.
export default function BitChordSwitch({value}: {value: boolean}) {
  const light = isLightHex(useM3Colors().background);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.target}>
      {ChromeNative ? (
        <ChromeNative kind="switch" checked={value} light={light} style={styles.target} />
      ) : (
        <PortableSwitch value={value} light={light} />
      )}
    </View>
  );
}

// Mirror IosSwitch.kt on platforms without the Android Compose module.
function PortableSwitch({value, light}: {value: boolean; light: boolean}) {
  const position = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    const animation = Animated.spring(position, {
      toValue: value ? 1 : 0,
      stiffness: 700,
      damping: 2 * 0.78 * Math.sqrt(700),
      mass: 1,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [position, value]);
  const backgroundColor = position.interpolate({
    inputRange: [0, 1],
    outputRange: light ? ['#8e8e9338', '#34c759'] : ['#8e8e935c', '#30d158'],
    extrapolate: 'clamp',
  });
  const translateX = Animated.multiply(position, I18nManager.isRTL ? -20 : 20);
  return (
    <Animated.View style={[styles.track, {backgroundColor}]}>
      <Animated.View style={[styles.thumb, {transform: [{translateX}]}]} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  target: {width: 64, height: 48, justifyContent: 'center', flexShrink: 0},
  track: {width: 64, height: 28, padding: 2, borderRadius: 14},
  thumb: {
    width: 40, height: 24, borderRadius: 12, backgroundColor: '#fff',
    shadowOpacity: 0.2, shadowRadius: 2, shadowOffset: {width: 0, height: 1},
  },
});
