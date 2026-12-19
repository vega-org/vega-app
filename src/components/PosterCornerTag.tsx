import React from 'react';
import {Platform, View} from 'react-native';
import {BlurView} from 'expo-blur';
import {isTV} from '../lib/tv/constants';
import AppText from './ui/Text';

const REFERENCE_POSTER_WIDTH = 115;

export type CornerTagMetrics = {
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  paddingHorizontal: number;
  paddingVertical: number;
  inset: number;
  borderRadius: number;
  maxWidth: number;
};

/** Scale corner tag typography and spacing proportionally to the poster width. */
export const getCornerTagMetrics = (
  posterWidth: number,
  posterBorderRadius: number,
): CornerTagMetrics => {
  const safeWidth = Math.max(48, posterWidth);
  const scale = Math.min(1.1, Math.max(0.62, safeWidth / REFERENCE_POSTER_WIDTH));
  const roundHalf = (value: number) => Math.round(value * 2) / 2;
  const inset = Math.max(3, Math.round(6 * scale));
  const fontSize = Math.max(6.5, roundHalf(10 * scale));

  return {
    fontSize,
    lineHeight: Math.ceil(fontSize * 1.25),
    letterSpacing: Math.max(0.2, Number((0.6 * scale).toFixed(2))),
    paddingHorizontal: Math.max(3.5, roundHalf(7 * scale)),
    paddingVertical: Math.max(1, roundHalf(2.5 * scale)),
    inset,
    borderRadius: Math.min(Math.max(3, Math.round(7 * scale)), posterBorderRadius),
    maxWidth: Math.max(24, safeWidth - inset * 2),
  };
};

export const PosterCornerTag = React.memo(function PosterCornerTag({
  tag,
  posterWidth,
  posterBorderRadius = 10,
  zIndex = 5,
}: {
  tag: string;
  posterWidth: number;
  posterBorderRadius?: number;
  zIndex?: number;
}) {
  const trimmed = tag.trim();
  if (!trimmed) {
    return null;
  }

  const metrics = getCornerTagMetrics(posterWidth, posterBorderRadius);
  const label = (
    <AppText
      role="labelSmallEmphasized"
      numberOfLines={1}
      ellipsizeMode="tail"
      style={{
        color: /^(multi-?lingual|hindi|english|tamil|telugu|malayalam|kannada|marathi|bengali)$/i.test(trimmed) ? '#34D9FC' : '#FFFFFF',
        fontWeight: '800',
        fontSize: metrics.fontSize,
        lineHeight: metrics.lineHeight,
        letterSpacing: metrics.letterSpacing,
        ...(isTV
          ? null
          : {
              textShadowColor: 'rgba(0, 0, 0, 0.85)',
              textShadowOffset: {width: 0, height: 1},
              textShadowRadius: 3,
            }),
      }}>
      {trimmed.toUpperCase()}
    </AppText>
  );

  if (Platform.OS === 'android') {
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: metrics.inset,
          right: metrics.inset,
          maxWidth: metrics.maxWidth,
          borderRadius: metrics.borderRadius,
          overflow: 'hidden',
          zIndex,
          backgroundColor: 'rgba(0, 0, 0, 0.72)',
          paddingHorizontal: metrics.paddingHorizontal,
          paddingVertical: metrics.paddingVertical,
        }}>
        {label}
      </View>
    );
  }

  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        top: metrics.inset,
        right: metrics.inset,
        maxWidth: metrics.maxWidth,
        borderRadius: metrics.borderRadius,
        overflow: 'hidden',
        zIndex,
        elevation: 4,
        backgroundColor: 'rgba(0, 0, 0, 0.55)',
        shadowColor: '#000',
        shadowOffset: {width: 0, height: 2},
        shadowOpacity: 0.35,
        shadowRadius: 4,
      }}>
      <BlurView
        intensity={45}
        tint="systemMaterialDark"
        style={{
          backgroundColor: 'rgba(0, 0, 0, 0.2)',
          paddingHorizontal: metrics.paddingHorizontal,
          paddingVertical: metrics.paddingVertical,
        }}>
        {label}
      </BlurView>
    </View>
  );
});
