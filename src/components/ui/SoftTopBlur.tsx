import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

const PEAK_INTENSITY = 18;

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
 * Renders a single iOS top blur beneath a continuous multi-stop scrim that
 * reaches near-solid opacity right at the BlurView boundary so there is no
 * visible horizontal blur cutoff across bright artwork.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 36,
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

  // Keep BlurView inside the upper header zone and bring the scrim to ~0.97
  // opacity right at blurHeight so the UIVisualEffectView edge never shows.
  const blurHeight = baseHeight > 0 ? Math.max(0, Math.round(baseHeight * 0.72)) : 0;
  const edgeRatio =
    blurHeight > 0
      ? Math.min(0.7, Math.max(0.15, blurHeight / totalHeight))
      : 0.25;
  const stop2 = Number((edgeRatio * 0.62).toFixed(3));
  const stop3 = Number(edgeRatio.toFixed(3));
  const stop4 = Number((edgeRatio + (1 - edgeRatio) * 0.34).toFixed(3));
  const stop5 = Number((edgeRatio + (1 - edgeRatio) * 0.7).toFixed(3));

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
          hexToRgba(colors.background, isLight ? 0.8 : 0.7, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.92 : 0.88, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.98 : 0.97, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.72 : 0.68, fallbackRgb),
          hexToRgba(colors.background, isLight ? 0.28 : 0.24, fallbackRgb),
          hexToRgba(colors.background, 0, fallbackRgb),
        ]}
        locations={[0, stop2, stop3, stop4, stop5, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default SoftTopBlur;
