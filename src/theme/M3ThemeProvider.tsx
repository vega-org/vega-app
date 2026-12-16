import React, {useContext, useMemo} from 'react';
import {StyleSheet, useColorScheme, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {vars} from 'nativewind';
import {getMaterialColors} from '../platform/materialColors';
import {M3_COLOR_ROLES, roleToCssVar, type MaterialColors} from './colors';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
} from './seeds';
import {
  type BackgroundPresetId,
  isAmbientBackground,
  resolveAmbientFluidMode,
  resolveAppBackgroundStyle,
  resolveThemeBackground,
  type ThemeScheme,
} from './backgrounds';
import {resolveAmbientBackdrop} from './ambientPalette';
import {AmbientBackdrop} from './AmbientBackdrop';
import {M3HostThemeContext, M3PaletteContext} from './M3PaletteContext';
import {
  AmbientBackdropContext,
  type ThemeBackdropComponent,
  ThemeBackdropContext,
  ThemeBackdropDataContext,
} from './ThemeBackdropContext';
import useAmbientArtworkStore from '../lib/zustand/ambientArtworkStore';
import useThemeStore from '../lib/zustand/themeStore';

export const FIXED_THEME_PRIMARY = '#E4E4E4';

const StableThemeBackdrop: ThemeBackdropComponent = React.memo(
  function StableThemeBackdrop() {
    const {ambientBackdrop, gradientColors} = useContext(
      ThemeBackdropDataContext,
    );
    if (ambientBackdrop) {
      return <AmbientBackdrop backdrop={ambientBackdrop} />;
    }
    if (!gradientColors) {
      return null;
    }
    return (
      <LinearGradient
        pointerEvents="none"
        colors={[...gradientColors]}
        locations={[0, 0.45, 1]}
        style={StyleSheet.absoluteFill}
      />
    );
  },
);

const AmbientBackdropProvider = React.memo(function AmbientBackdropProvider({
  backgroundStyle,
  resolvedScheme,
  effectiveAccentSeed,
  gradientColors,
  children,
}: {
  backgroundStyle: BackgroundPresetId;
  resolvedScheme: ThemeScheme;
  effectiveAccentSeed: string;
  gradientColors: readonly [string, string, string] | null;
  children: React.ReactNode;
}) {
  const artworkPalette = useAmbientArtworkStore(state =>
    backgroundStyle === 'ambient-fluid' ? state.artworkPalette : null,
  );

  const ambientBackdrop = useMemo(
    () =>
      isAmbientBackground(backgroundStyle)
        ? resolveAmbientBackdrop(
            backgroundStyle,
            resolvedScheme,
            effectiveAccentSeed,
            artworkPalette,
          )
        : null,
    [artworkPalette, backgroundStyle, effectiveAccentSeed, resolvedScheme],
  );

  const backdropData = useMemo(
    () => ({ambientBackdrop, gradientColors}),
    [ambientBackdrop, gradientColors],
  );

  return (
    <AmbientBackdropContext.Provider value={ambientBackdrop}>
      <ThemeBackdropDataContext.Provider value={backdropData}>
        <ThemeBackdropContext.Provider value={StableThemeBackdrop}>
          {children}
        </ThemeBackdropContext.Provider>
      </ThemeBackdropDataContext.Provider>
    </AmbientBackdropContext.Provider>
  );
});

export const M3ThemeProvider = ({children}: {children: React.ReactNode}) => {
  const primary = useThemeStore(state => state.primary);
  const source = useThemeStore(state => state.source);
  const mode = useThemeStore(state => state.mode);
  const backgroundStyle =
    useThemeStore(state => state.backgroundStyle) ?? 'default';
  const rawAmbientFluidMode = useThemeStore(state => state.ambientFluidMode);
  const ambientFluidMode = resolveAmbientFluidMode(
    rawAmbientFluidMode,
    backgroundStyle,
  );
  const effectiveBackgroundStyle = resolveAppBackgroundStyle(
    backgroundStyle,
    ambientFluidMode,
  );
  const systemColorScheme = useColorScheme();

  const resolvedScheme: 'dark' | 'light' =
    mode === 'system'
      ? systemColorScheme === 'light'
        ? 'light'
        : 'dark'
      : mode;

  const resolvedBackground = useMemo(
    () => resolveThemeBackground(effectiveBackgroundStyle, resolvedScheme),
    [effectiveBackgroundStyle, resolvedScheme],
  );

  const generatedPalette = useMemo(
    () =>
      getMaterialColors({
        scheme: resolvedScheme,
        ...(source === 'custom' ? {seedColor: primary} : {}),
      }),
    [primary, resolvedScheme, source],
  );

  const effectiveAccentSeed =
    source === 'custom' ? primary : generatedPalette.primary;

  const palette = useMemo<MaterialColors>(() => {
    const basePalette =
      source === 'custom' &&
      (resolvedScheme === 'light' || primary.toUpperCase() === DEFAULT_SEED)
        ? {
            ...generatedPalette,
            ...createCoherentAccentRoles(primary || DEFAULT_SEED, resolvedScheme),
          }
        : generatedPalette;

    const minimalSurfaces = createMinimalSurfaceRoles(
      resolvedScheme,
      resolvedBackground.baseColor,
    );
    return {
      ...basePalette,
      ...minimalSurfaces,
    };
  }, [
    generatedPalette,
    primary,
    resolvedBackground.baseColor,
    resolvedScheme,
    source,
  ]);

  const hostTheme = useMemo(
    () => ({
      colorScheme: resolvedScheme,
      ...(source === 'custom' ? {seedColor: primary} : {}),
    }),
    [primary, resolvedScheme, source],
  );

  const style = useMemo(() => {
    const entries = M3_COLOR_ROLES.map(role => [
      roleToCssVar(role),
      palette[role],
    ]);
    return vars(Object.fromEntries(entries));
  }, [palette]);

  return (
    <M3HostThemeContext.Provider value={hostTheme}>
      <M3PaletteContext.Provider value={palette}>
        <View style={[{flex: 1}, style]}>
          <AmbientBackdropProvider
            backgroundStyle={effectiveBackgroundStyle}
            resolvedScheme={resolvedScheme}
            effectiveAccentSeed={effectiveAccentSeed}
            gradientColors={resolvedBackground.gradientColors}>
            {children}
          </AmbientBackdropProvider>
        </View>
      </M3PaletteContext.Provider>
    </M3HostThemeContext.Provider>
  );
};

export {useM3Colors, useM3HostTheme} from './M3PaletteContext';
