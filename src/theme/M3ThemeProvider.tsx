import React, {useCallback, useMemo} from 'react';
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
  isAmbientBackground,
  resolveThemeBackground,
} from './backgrounds';
import {
  createAmbientSurfaceRoles,
  resolveAmbientBackdrop,
} from './ambientPalette';
import {AmbientBackdrop} from './AmbientBackdrop';
import {M3HostThemeContext, M3PaletteContext} from './M3PaletteContext';
import {
  AmbientBackdropContext,
  ThemeBackdropContext,
} from './ThemeBackdropContext';
import useAmbientArtworkStore from '../lib/zustand/ambientArtworkStore';
import useThemeStore from '../lib/zustand/themeStore';

export const FIXED_THEME_PRIMARY = '#E4E4E4';

export const M3ThemeProvider = ({children}: {children: React.ReactNode}) => {
  const primary = useThemeStore(state => state.primary);
  const source = useThemeStore(state => state.source);
  const mode = useThemeStore(state => state.mode);
  const backgroundStyle = useThemeStore(state => state.backgroundStyle);
  const artworkPalette = useAmbientArtworkStore(state =>
    backgroundStyle === 'ambient-fluid' ? state.artworkPalette : null,
  );
  const systemColorScheme = useColorScheme();

  const resolvedScheme: 'dark' | 'light' =
    mode === 'system'
      ? systemColorScheme === 'light'
        ? 'light'
        : 'dark'
      : mode;

  const resolvedBackground = useMemo(
    () => resolveThemeBackground(backgroundStyle, resolvedScheme),
    [backgroundStyle, resolvedScheme],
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

  const palette = useMemo<MaterialColors>(() => {
    const basePalette =
      source === 'custom' &&
      (resolvedScheme === 'light' || primary.toUpperCase() === DEFAULT_SEED)
        ? {
            ...generatedPalette,
            ...createCoherentAccentRoles(primary || DEFAULT_SEED, resolvedScheme),
          }
        : generatedPalette;

    if (ambientBackdrop) {
      return {
        ...basePalette,
        ...createAmbientSurfaceRoles(ambientBackdrop),
      };
    }

    const minimalSurfaces = createMinimalSurfaceRoles(
      resolvedScheme,
      resolvedBackground.baseColor,
    );
    return {
      ...basePalette,
      ...minimalSurfaces,
    };
  }, [
    ambientBackdrop,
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

  const gradientColors = resolvedBackground.gradientColors;
  const renderBackdrop = useCallback(() => {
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
  }, [ambientBackdrop, gradientColors]);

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
        <AmbientBackdropContext.Provider value={ambientBackdrop}>
          <ThemeBackdropContext.Provider value={renderBackdrop}>
            <View style={[{flex: 1}, style]}>{children}</View>
          </ThemeBackdropContext.Provider>
        </AmbientBackdropContext.Provider>
      </M3PaletteContext.Provider>
    </M3HostThemeContext.Provider>
  );
};

export {useM3Colors, useM3HostTheme} from './M3PaletteContext';
