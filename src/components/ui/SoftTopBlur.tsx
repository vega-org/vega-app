import React from 'react';
import {StyleSheet, View} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

const PEAK_INTENSITY = 32;
const FEATHER_FACTORS = [0.76, 0.54, 0.36, 0.21, 0.1, 0.03] as const;

const DARK_SCRIM = [
  'rgba(0, 0, 0, 0.24)',
  'rgba(0, 0, 0, 0.12)',
  'rgba(0, 0, 0, 0.03)',
  'rgba(0, 0, 0, 0)',
] as const;

const LIGHT_SCRIM = [
  'rgba(246, 246, 248, 0.34)',
  'rgba(246, 246, 248, 0.16)',
  'rgba(246, 246, 248, 0.04)',
  'rgba(246, 246, 248, 0)',
] as const;

type SoftTopBlurProps = {
  solidHeight: number;
  featherHeight?: number;
  intensity?: number;
};

/**
 * Renders a light iOS top blur that tapers smoothly into clear content with no hard separator.
 */
const SoftTopBlur = ({
  solidHeight,
  featherHeight = 28,
  intensity = PEAK_INTENSITY,
}: SoftTopBlurProps) => {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const tint = isLight
    ? 'systemUltraThinMaterialLight'
    : 'systemUltraThinMaterialDark';
  const baseHeight = Math.max(0, solidHeight);
  const fadeHeight = Math.max(0, featherHeight);

  return (
    <View
      pointerEvents="none"
      style={{height: baseHeight + fadeHeight, width: '100%'}}>
      {baseHeight > 0 && (
        <BlurView
          tint={tint}
          intensity={intensity}
          style={{height: baseHeight, width: '100%'}}
        />
      )}
      {fadeHeight > 0 && (
        <View style={{height: fadeHeight, width: '100%'}}>
          {FEATHER_FACTORS.map((factor, index) => (
            <BlurView
              key={index}
              tint={tint}
              intensity={Math.max(1, Math.round(intensity * factor))}
              style={{flex: 1, width: '100%'}}
            />
          ))}
        </View>
      )}
      <LinearGradient
        pointerEvents="none"
        colors={[...(isLight ? LIGHT_SCRIM : DARK_SCRIM)]}
        locations={[0, 0.42, 0.76, 1]}
        style={StyleSheet.absoluteFill}
      />
    </View>
  );
};

export default SoftTopBlur;
