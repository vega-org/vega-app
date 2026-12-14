import React, {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {
  Defs,
  G,
  LinearGradient as SvgLinearGradient,
  Mask,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import type {ResolvedAmbientBackdrop} from './ambientPalette';

const renderBackdropDefs = (
  backdrop: ResolvedAmbientBackdrop,
  idPrefix: string,
) => {
  const isLight = backdrop.scheme === 'light';
  const blobPrimaryId = `${idPrefix}_fluid_primary`;
  const blobSecondaryId = `${idPrefix}_fluid_secondary`;
  const blobTertiaryId = `${idPrefix}_fluid_tertiary`;
  const scrimId = `${idPrefix}_fluid_scrim`;

  return (
    <>
      <RadialGradient
        id={blobPrimaryId}
        cx="84"
        cy="38"
        rx="72"
        ry="46"
        gradientUnits="userSpaceOnUse">
        <Stop
          offset="0"
          stopColor={backdrop.primaryGlow}
          stopOpacity={isLight ? 0.32 : 0.56}
        />
        <Stop
          offset="0.45"
          stopColor={backdrop.primaryGlow}
          stopOpacity={isLight ? 0.14 : 0.28}
        />
        <Stop
          offset="0.78"
          stopColor={backdrop.primaryGlow}
          stopOpacity={isLight ? 0.04 : 0.08}
        />
        <Stop offset="1" stopColor={backdrop.baseColor} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient
        id={blobSecondaryId}
        cx="14"
        cy="56"
        rx="68"
        ry="44"
        gradientUnits="userSpaceOnUse">
        <Stop
          offset="0"
          stopColor={backdrop.secondaryGlow}
          stopOpacity={isLight ? 0.28 : 0.5}
        />
        <Stop
          offset="0.45"
          stopColor={backdrop.secondaryGlow}
          stopOpacity={isLight ? 0.12 : 0.24}
        />
        <Stop
          offset="0.78"
          stopColor={backdrop.secondaryGlow}
          stopOpacity={isLight ? 0.03 : 0.06}
        />
        <Stop offset="1" stopColor={backdrop.baseColor} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient
        id={blobTertiaryId}
        cx="58"
        cy="88"
        rx="72"
        ry="36"
        gradientUnits="userSpaceOnUse">
        <Stop
          offset="0"
          stopColor={backdrop.tertiaryGlow}
          stopOpacity={isLight ? 0.22 : 0.38}
        />
        <Stop
          offset="0.55"
          stopColor={backdrop.tertiaryGlow}
          stopOpacity={isLight ? 0.08 : 0.14}
        />
        <Stop offset="1" stopColor={backdrop.baseColor} stopOpacity={0} />
      </RadialGradient>
      {!isLight ? (
        <SvgLinearGradient
          id={scrimId}
          x1="0"
          y1="0"
          x2="0"
          y2="100"
          gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor="#000000" stopOpacity={0.08} />
          <Stop offset="0.45" stopColor="#000000" stopOpacity={0} />
          <Stop offset="1" stopColor="#000000" stopOpacity={0.28} />
        </SvgLinearGradient>
      ) : null}
    </>
  );
};

const renderBackdropLayers = (
  backdrop: ResolvedAmbientBackdrop,
  idPrefix: string,
  height = 100,
) => {
  const isLight = backdrop.scheme === 'light';
  const blobPrimaryId = `${idPrefix}_fluid_primary`;
  const blobSecondaryId = `${idPrefix}_fluid_secondary`;
  const blobTertiaryId = `${idPrefix}_fluid_tertiary`;
  const scrimId = `${idPrefix}_fluid_scrim`;

  return (
    <>
      <Rect x="0" y="0" width="100" height={height} fill={`url(#${blobPrimaryId})`} />
      <Rect x="0" y="0" width="100" height={height} fill={`url(#${blobSecondaryId})`} />
      <Rect x="0" y="0" width="100" height={height} fill={`url(#${blobTertiaryId})`} />
      {!isLight ? (
        <Rect x="0" y="0" width="100" height={height} fill={`url(#${scrimId})`} />
      ) : null}
    </>
  );
};

export const AmbientBackdrop = React.memo(function AmbientBackdrop({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
}) {
  const rawId = useId();
  const idPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none">
        <Defs>{renderBackdropDefs(backdrop, idPrefix)}</Defs>
        {renderBackdropLayers(backdrop, idPrefix, 100)}
      </Svg>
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
  const rawId = useId();
  const idPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const isLight = backdrop.scheme === 'light';
  const topScrimId = `${idPrefix}_hero_top`;
  const fadeMaskGradId = `${idPrefix}_hero_mask_grad`;
  const fadeMaskId = `${idPrefix}_hero_mask`;

  const sliceHeight =
    heroHeight && viewportHeight && viewportHeight > 0
      ? Math.max(10, Math.min(100, (heroHeight / viewportHeight) * 100))
      : 48;

  return (
    <View
      pointerEvents="none"
      style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: -2}}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 100 ${sliceHeight}`}
        preserveAspectRatio="none">
        <Defs>
          <SvgLinearGradient
            id={topScrimId}
            x1="0"
            y1="0"
            x2="0"
            y2={sliceHeight}
            gradientUnits="userSpaceOnUse">
            <Stop
              offset="0"
              stopColor="#000000"
              stopOpacity={isLight ? 0.18 : 0.22}
            />
            <Stop offset="0.32" stopColor="#000000" stopOpacity={0} />
          </SvgLinearGradient>
          <SvgLinearGradient
            id={fadeMaskGradId}
            x1="0"
            y1="0"
            x2="0"
            y2={sliceHeight}
            gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.4" stopColor="#FFFFFF" stopOpacity={0} />
            <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={0.62} />
            <Stop offset="0.88" stopColor="#FFFFFF" stopOpacity={0.95} />
            <Stop offset="0.95" stopColor="#FFFFFF" stopOpacity={1} />
            <Stop offset="1" stopColor="#FFFFFF" stopOpacity={1} />
          </SvgLinearGradient>
          <Mask
            id={fadeMaskId}
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="100"
            height={sliceHeight + 2}>
            <Rect
              x="0"
              y="0"
              width="100"
              height={sliceHeight + 2}
              fill={`url(#${fadeMaskGradId})`}
            />
          </Mask>
          {renderBackdropDefs(backdrop, idPrefix)}
        </Defs>
        <Rect
          x="0"
          y="0"
          width="100"
          height={sliceHeight}
          fill={`url(#${topScrimId})`}
        />
        <G mask={`url(#${fadeMaskId})`}>
          <Rect
            x="0"
            y="0"
            width="100"
            height={sliceHeight + 2}
            fill={backdrop.baseColor}
          />
          {renderBackdropLayers(backdrop, idPrefix, sliceHeight + 2)}
        </G>
      </Svg>
    </View>
  );
});
