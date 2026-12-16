import React from 'react';
import {StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {hexToRgba, type ResolvedAmbientBackdrop} from './ambientPalette';

// Keep the upper band uniform so scrolling Hero / Info headers fade into the
// exact same backdrop color at every scroll offset without a horizontal seam.
const FLAT_TOP_END = 0.52;

export const AmbientBackdrop = React.memo(function AmbientBackdrop({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
}) {
  const isLight = backdrop.scheme === 'light';
  const [topColor, midColor, bottomColor] = backdrop.linearFallback;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
      <LinearGradient
        colors={[topColor, topColor, midColor, bottomColor]}
        locations={[0, FLAT_TOP_END, 0.78, 1]}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={[
          'rgba(0,0,0,0)',
          hexToRgba(backdrop.secondaryGlow, isLight ? 0.14 : 0.2),
          hexToRgba(backdrop.tertiaryGlow, isLight ? 0.12 : 0.18),
        ]}
        locations={[FLAT_TOP_END, 0.8, 1]}
        start={{x: 0.85, y: 0}}
        end={{x: 0.15, y: 1}}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
});

export const AmbientHeroScrim = React.memo(function AmbientHeroScrim({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
  heroHeight?: number;
  viewportHeight?: number;
}) {
  const isLight = backdrop.scheme === 'light';
  const edgeColor = backdrop.linearFallback[0];

  return (
    <LinearGradient
      pointerEvents="none"
      colors={[
        isLight ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.22)',
        'rgba(0,0,0,0)',
        hexToRgba(edgeColor, isLight ? 0.45 : 0.56),
        hexToRgba(edgeColor, isLight ? 0.86 : 0.9),
        edgeColor,
        edgeColor,
      ]}
      locations={[0, 0.28, 0.62, 0.82, 0.92, 1]}
      style={StyleSheet.absoluteFill}
    />
  );
});

// Scrolling opaque sheet backdrop placed directly below a pinned hero header.
// Holds topColor flat across the seam to match AmbientHeroScrim's solid bottom
// band with no Mach-band crease, then transitions over one viewport into
// baseColor and fades the secondary glow to 0 before baseColor.
export const AmbientSheetBackdrop = React.memo(function AmbientSheetBackdrop({
  backdrop,
  gradientHeight,
}: {
  backdrop: ResolvedAmbientBackdrop;
  gradientHeight: number;
}) {
  const isLight = backdrop.scheme === 'light';
  const [topColor, midColor, bottomColor] = backdrop.linearFallback;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
      <View style={{height: gradientHeight, width: '100%'}}>
        <LinearGradient
          colors={[topColor, topColor, midColor, bottomColor]}
          locations={[0, 0.06, 0.52, 1]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[
            'rgba(0,0,0,0)',
            hexToRgba(backdrop.secondaryGlow, isLight ? 0.14 : 0.22),
            hexToRgba(backdrop.tertiaryGlow, isLight ? 0.08 : 0.14),
            'rgba(0,0,0,0)',
          ]}
          locations={[0.06, 0.44, 0.78, 1]}
          start={{x: 0.85, y: 0}}
          end={{x: 0.15, y: 1}}
          style={StyleSheet.absoluteFill}
        />
      </View>
    </View>
  );
});
