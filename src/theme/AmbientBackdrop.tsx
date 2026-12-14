import React, {useId} from 'react';
import {StyleSheet, View} from 'react-native';
import Svg, {
  Defs,
  LinearGradient as SvgLinearGradient,
  RadialGradient,
  Rect,
  Stop,
} from 'react-native-svg';
import type {ResolvedAmbientBackdrop} from './ambientPalette';

export const AmbientBackdrop = React.memo(function AmbientBackdrop({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
}) {
  const rawId = useId();
  const idPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const isLight = backdrop.scheme === 'light';

  if (backdrop.kind === 'ambient-glow') {
    const primaryId = `${idPrefix}_glow_primary`;
    const secondaryId = `${idPrefix}_glow_secondary`;
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
        <Svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none">
          <Defs>
            <RadialGradient
              id={primaryId}
              cx="22"
              cy="8"
              rx="82"
              ry="46"
              gradientUnits="userSpaceOnUse">
              <Stop
                offset="0"
                stopColor={backdrop.primaryGlow}
                stopOpacity={isLight ? 0.26 : 0.44}
              />
              <Stop
                offset="0.4"
                stopColor={backdrop.primaryGlow}
                stopOpacity={isLight ? 0.11 : 0.22}
              />
              <Stop
                offset="0.72"
                stopColor={backdrop.secondaryGlow}
                stopOpacity={isLight ? 0.04 : 0.06}
              />
              <Stop
                offset="1"
                stopColor={backdrop.baseColor}
                stopOpacity={0}
              />
            </RadialGradient>
            <RadialGradient
              id={secondaryId}
              cx="84"
              cy="16"
              rx="54"
              ry="30"
              gradientUnits="userSpaceOnUse">
              <Stop
                offset="0"
                stopColor={backdrop.secondaryGlow}
                stopOpacity={isLight ? 0.14 : 0.18}
              />
              <Stop
                offset="0.55"
                stopColor={backdrop.secondaryGlow}
                stopOpacity={isLight ? 0.04 : 0.05}
              />
              <Stop
                offset="1"
                stopColor={backdrop.baseColor}
                stopOpacity={0}
              />
            </RadialGradient>
          </Defs>
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${primaryId})`} />
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${secondaryId})`} />
        </Svg>
      </View>
    );
  }

  const blobPrimaryId = `${idPrefix}_fluid_primary`;
  const blobSecondaryId = `${idPrefix}_fluid_secondary`;
  const blobTertiaryId = `${idPrefix}_fluid_tertiary`;
  const scrimId = `${idPrefix}_fluid_scrim`;

  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, {backgroundColor: backdrop.baseColor}]}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none">
        <Defs>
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
            <SvgLinearGradient id={scrimId} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#000000" stopOpacity={0.08} />
              <Stop offset="0.45" stopColor="#000000" stopOpacity={0} />
              <Stop offset="1" stopColor="#000000" stopOpacity={0.28} />
            </SvgLinearGradient>
          ) : null}
        </Defs>
        <Rect
          x="0"
          y="0"
          width="100"
          height="100"
          fill={`url(#${blobPrimaryId})`}
        />
        <Rect
          x="0"
          y="0"
          width="100"
          height="100"
          fill={`url(#${blobSecondaryId})`}
        />
        <Rect
          x="0"
          y="0"
          width="100"
          height="100"
          fill={`url(#${blobTertiaryId})`}
        />
        {!isLight ? (
          <Rect x="0" y="0" width="100" height="100" fill={`url(#${scrimId})`} />
        ) : null}
      </Svg>
    </View>
  );
});

export const AmbientHeroScrim = React.memo(function AmbientHeroScrim({
  backdrop,
}: {
  backdrop: ResolvedAmbientBackdrop;
}) {
  const rawId = useId();
  const idPrefix = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const isLight = backdrop.scheme === 'light';
  const scrimId = `${idPrefix}_hero_scrim`;
  const leftWashId = `${idPrefix}_hero_left`;
  const rightWashId = `${idPrefix}_hero_right`;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg
        width="100%"
        height="100%"
        viewBox="0 0 100 100"
        preserveAspectRatio="none">
        <Defs>
          <SvgLinearGradient id={scrimId} x1="0" y1="0" x2="0" y2="1">
            <Stop
              offset="0"
              stopColor={isLight ? '#000000' : '#000000'}
              stopOpacity={isLight ? 0.18 : 0.2}
            />
            <Stop offset="0.32" stopColor="#000000" stopOpacity={0} />
            <Stop
              offset="0.72"
              stopColor={isLight ? backdrop.baseColor : '#000000'}
              stopOpacity={0.62}
            />
            <Stop
              offset="1"
              stopColor={backdrop.baseColor}
              stopOpacity={1}
            />
          </SvgLinearGradient>
          {backdrop.kind === 'ambient-fluid' ? (
            <>
              <RadialGradient
                id={leftWashId}
                cx="14"
                cy="98"
                rx="62"
                ry="42"
                gradientUnits="userSpaceOnUse">
                <Stop
                  offset="0"
                  stopColor={backdrop.secondaryGlow}
                  stopOpacity={isLight ? 0.28 : 0.48}
                />
                <Stop
                  offset="0.6"
                  stopColor={backdrop.secondaryGlow}
                  stopOpacity={isLight ? 0.1 : 0.18}
                />
                <Stop
                  offset="1"
                  stopColor={backdrop.secondaryGlow}
                  stopOpacity={0}
                />
              </RadialGradient>
              <RadialGradient
                id={rightWashId}
                cx="86"
                cy="92"
                rx="64"
                ry="44"
                gradientUnits="userSpaceOnUse">
                <Stop
                  offset="0"
                  stopColor={backdrop.primaryGlow}
                  stopOpacity={isLight ? 0.3 : 0.52}
                />
                <Stop
                  offset="0.6"
                  stopColor={backdrop.primaryGlow}
                  stopOpacity={isLight ? 0.12 : 0.2}
                />
                <Stop
                  offset="1"
                  stopColor={backdrop.primaryGlow}
                  stopOpacity={0}
                />
              </RadialGradient>
            </>
          ) : null}
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${scrimId})`} />
        {backdrop.kind === 'ambient-fluid' ? (
          <>
            <Rect
              x="0"
              y="0"
              width="100"
              height="100"
              fill={`url(#${leftWashId})`}
            />
            <Rect
              x="0"
              y="0"
              width="100"
              height="100"
              fill={`url(#${rightWashId})`}
            />
          </>
        ) : null}
      </Svg>
    </View>
  );
});
