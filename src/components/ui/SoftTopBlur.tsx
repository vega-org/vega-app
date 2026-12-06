import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

const hexToRgba = (hex: string, alpha: number, fallbackRgb: string): string => {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(${fallbackRgb}, ${alpha})`;
};

type SoftTopBlurProps = {
  solidHeight: number;
  featherHeight?: number;
  intensity?: number;
  separator?: boolean;
};

/**
 * Renders an iOS 27-style native frosted top bar with a hairline bottom
 * separator, adapting its blur tint, background veil, and divider to both
 * light/dark modes and the active theme palette.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 12,
  intensity = 62,
  separator = true,
}: SoftTopBlurProps) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const tint = isLight ? 'light' : 'dark';
  const baseHeight = Math.max(0, solidHeight);
  const barExtension = featherHeight > 0 ? Math.min(featherHeight, 12) : 0;
  const totalHeight = baseHeight + barExtension;
  const fallbackRgb = isLight ? '246, 246, 248' : '0, 0, 0';

  if (totalHeight <= 0) {
    return null;
  }

  const veilColor = hexToRgba(
    colors.background,
    isLight ? 0.62 : 0.64,
    fallbackRgb,
  );
  const separatorColor = isLight
    ? 'rgba(60, 60, 67, 0.22)'
    : 'rgba(255, 255, 255, 0.16)';

  return (
    <View
      pointerEvents="none"
      style={{height: totalHeight, width: '100%', overflow: 'hidden'}}>
      <BlurView
        tint={tint}
        intensity={intensity}
        style={StyleSheet.absoluteFill}
      />
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, {backgroundColor: veilColor}]}
      />
      {separator && (
        <View
          pointerEvents="none"
          style={[styles.separator, {backgroundColor: separatorColor}]}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  separator: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: StyleSheet.hairlineWidth,
  },
});

export default SoftTopBlur;
