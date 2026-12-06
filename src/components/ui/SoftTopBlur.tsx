import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

const PEAK_INTENSITY = 28;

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

/**
 * Renders an iOS top status-bar blur paired with a strictly monotonic
 * fade-out scrim so there is no dark band or hard horizontal blur edge.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 36,
  intensity = PEAK_INTENSITY,
}: SoftTopBlurProps) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const tint = isLight
    ? 'systemChromeMaterialLight'
    : 'systemChromeMaterialDark';
  const baseHeight = Math.max(0, solidHeight);
  const fadeHeight = Math.max(0, featherHeight);
  const totalHeight = baseHeight + fadeHeight;
  const fallbackRgb = isLight ? '246, 246, 248' : '0, 0, 0';

  if (totalHeight <= 0) {
    return null;
  }

  // Keep BlurView strictly in the upper status-bar/header zone and fade
  // monotonically from top to bottom with zero dark-band spike.
  const blurHeight = baseHeight > 0 ? Math.max(0, Math.round(baseHeight * 0.55)) : 0;

  return (
    <View
      pointerEvents="none"
      style={{height: totalHeight, width: '100%', overflow: 'hidden'}}>
      {blurHeight > 0 && (
        <BlurView
          tint={tint}
          intensity={intensity}
          style={{height: blurHeight, width: '100%'}}
        />
      )}
      <LinearGradient
        pointerEvents="none"
        colors={[
          hexToRgba(colors.background, isLight ? 0.78 : 0.72, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.54 : 0.48, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.24 : 0.2, fallbackRgb),
          hexToRgba(colors.background, 0, fallbackRgb),
        ]}
        locations={[0, 0.35, 0.7, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default SoftTopBlur;
