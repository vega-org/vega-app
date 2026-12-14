import React from 'react';
import {StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {mixHex, type HexColor} from './seeds';
import {hexToRgba, type ResolvedAmbientBackdrop} from './ambientPalette';

const STOP_MID = 0.48;

const sampleLinearFallback = (
  colors: readonly [HexColor, HexColor, HexColor],
  fraction: number,
): HexColor => {
  const t = Math.max(0, Math.min(1, fraction));
  if (t <= STOP_MID) {
    return mixHex(colors[0], colors[1], t / STOP_MID);
  }
  return mixHex(colors[1], colors[2], (t - STOP_MID) / (1 - STOP_MID));
};

export const AmbientBackdrop = React.memo(function AmbientBackdrop({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
}) {
  const isLight = backdrop.scheme === 'light';

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
      <LinearGradient
        colors={[...backdrop.linearFallback]}
        locations={[0, STOP_MID, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={[
          'rgba(0,0,0,0)',
          hexToRgba(backdrop.secondaryGlow, isLight ? 0.14 : 0.2),
          hexToRgba(backdrop.tertiaryGlow, isLight ? 0.12 : 0.18),
        ]}
        locations={[0.46, 0.76, 1]}
        start={{x: 0.85, y: 0}}
        end={{x: 0.15, y: 1}}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

export const AmbientHeroScrim = React.memo(function AmbientHeroScrim({
  backdrop,
  heroHeight,
  viewportHeight,
}: {
  backdrop: ResolvedAmbientBackdrop;
  heroHeight?: number;
  viewportHeight?: number;
}) {
  const isLight = backdrop.scheme === 'light';
  const fraction =
    heroHeight && viewportHeight && viewportHeight > 0
      ? heroHeight / viewportHeight
      : STOP_MID;
  const edgeColor = sampleLinearFallback(backdrop.linearFallback, fraction);

  return (
    <LinearGradient
      pointerEvents="none"
      colors={[
        isLight ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.22)',
        'rgba(0,0,0,0)',
        hexToRgba(edgeColor, isLight ? 0.45 : 0.56),
        hexToRgba(edgeColor, isLight ? 0.88 : 0.92),
        edgeColor,
      ]}
      locations={[0, 0.3, 0.68, 0.9, 1]}
      style={StyleSheet.absoluteFill}
    />
  );
});
