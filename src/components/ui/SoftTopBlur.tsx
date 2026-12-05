import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

const PEAK_INTENSITY = 26;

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
 * Renders a single iOS top blur beneath a continuous multi-stop scrim so
 * scrolled content softens cleanly without stepped horizontal blur bands.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 32,
  intensity = PEAK_INTENSITY,
}: SoftTopBlurProps) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const tint = isLight
    ? 'systemUltraThinMaterialLight'
    : 'systemUltraThinMaterialDark';
  const baseHeight = Math.max(0, solidHeight);
  const fadeHeight = Math.max(0, featherHeight);
  const totalHeight = baseHeight + fadeHeight;
  const fallbackRgb = isLight ? '246, 246, 248' : '0, 0, 0';

  if (totalHeight <= 0) {
    return null;
  }

  // Keep the single BlurView slightly inside the upper fade zone and bridge
  // across its bottom edge with a high-opacity matching stop before tapering
  // smoothly to transparent.
  const blurHeight =
    baseHeight > 0 ? Math.max(baseHeight * 0.85, baseHeight - 2) : 0;
  const edgeRatio = Math.min(0.82, Math.max(0.15, blurHeight / totalHeight));
  const stop2 = Number((edgeRatio * 0.6).toFixed(3));
  const stop3 = Number(edgeRatio.toFixed(3));
  const stop4 = Number((edgeRatio + (1 - edgeRatio) * 0.34).toFixed(3));
  const stop5 = Number((edgeRatio + (1 - edgeRatio) * 0.68).toFixed(3));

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
          hexToRgba(colors.background, isLight ? 0.86 : 0.72, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.9 : 0.8, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.82 : 0.74, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.42 : 0.38, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.14 : 0.12, fallbackRgb),
          hexToRgba(colors.background, 0, fallbackRgb),
        ]}
        locations={[0, stop2, stop3, stop4, stop5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default SoftTopBlur;
