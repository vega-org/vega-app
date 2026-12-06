import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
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
};

// Progressive blur steps (height fraction + gentle incremental intensity)
// anchored at top: 0 to emulate iOS 26.5's smooth variable top blur without
// dark material slabs or visible horizontal bands.
const PROGRESSIVE_LAYERS = [
  {fraction: 0.88, weight: 0.09},
  {fraction: 0.74, weight: 0.11},
  {fraction: 0.6, weight: 0.14},
  {fraction: 0.46, weight: 0.18},
  {fraction: 0.32, weight: 0.22},
  {fraction: 0.18, weight: 0.26},
] as const;

/**
 * Renders an iOS 26.5-style progressive top blur with a strictly monotonic
 * background veil so scrolled content softens smoothly into the top bar.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 40,
  intensity = 34,
}: SoftTopBlurProps) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const tint = isLight ? 'light' : 'dark';
  const baseHeight = Math.max(0, solidHeight);
  const fadeHeight = Math.max(0, featherHeight);
  const totalHeight = baseHeight + fadeHeight;
  const fallbackRgb = isLight ? '246, 246, 248' : '0, 0, 0';

  if (totalHeight <= 0) {
    return null;
  }

  return (
    <View
      pointerEvents="none"
      style={{height: totalHeight, width: '100%', overflow: 'hidden'}}>
      {PROGRESSIVE_LAYERS.map((layer, index) => (
        <BlurView
          key={index}
          tint={tint}
          intensity={Math.max(2, Math.round(intensity * layer.weight))}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: Math.round(totalHeight * layer.fraction),
          }}
        />
      ))}
      <LinearGradient
        pointerEvents="none"
        colors={[
          hexToRgba(colors.background, isLight ? 0.84 : 0.8, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.56 : 0.52, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.24 : 0.22, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.07 : 0.06, fallbackRgb),
          hexToRgba(colors.background, 0, fallbackRgb),
        ]}
        locations={[0, 0.28, 0.56, 0.82, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default SoftTopBlur;
