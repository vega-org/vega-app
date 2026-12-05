import React, {useCallback, useContext} from 'react';
import {
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  StyleSheet,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import {SafeAreaInsetsContext} from 'react-native-safe-area-context';
import {isTV} from '../../lib/tv';
import SoftTopBlur from './SoftTopBlur';

export interface SettingsTopBlurState {
  topInset: number;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  blurElement: React.ReactNode;
}

const BLUR_FADE_DISTANCE = 36;

export function useSettingsTopBlur(
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void,
): SettingsTopBlurState {
  const insets = useContext(SafeAreaInsetsContext);
  const topInset = isTV ? 0 : (insets?.top ?? 0);
  const underlap = useSharedValue(0);
  const blurStyle = useAnimatedStyle(() => ({
    opacity: underlap.value,
  }));

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const offsetY = event.nativeEvent?.contentOffset?.y ?? 0;
      underlap.value = Math.max(0, Math.min(offsetY / BLUR_FADE_DISTANCE, 1));
      onScroll?.(event);
    },
    [onScroll, underlap],
  );

  if (topInset <= 0) {
    return {
      topInset: 0,
      onScroll,
      blurElement: null,
    };
  }

  const blurElement = (
    <Animated.View
      pointerEvents="none"
      style={[styles.overlay, blurStyle]}>
      <SoftTopBlur solidHeight={topInset} featherHeight={28} />
    </Animated.View>
  );

  return {
    topInset,
    onScroll: handleScroll,
    blurElement,
  };
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 10,
  },
});
