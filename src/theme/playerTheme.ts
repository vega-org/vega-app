import {useMemo} from 'react';
import {vars} from 'nativewind';
import {getMaterialColors} from '../platform/materialColors';
import useThemeStore, {type AccentSource} from '../lib/zustand/themeStore';
import {M3_COLOR_ROLES, roleToCssVar, type MaterialColors} from './colors';
import type {M3HostTheme} from './M3PaletteContext';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
  ensureDarkSurfaceAccent,
  normalizeHex,
  readableOnColor,
} from './seeds';

export {ensureDarkSurfaceAccent};

/** Derives a forced-dark Material 3 palette and native host theme for local video playback. */
export const buildPlayerDarkTheme = ({
  source,
  seed,
}: {
  source: AccentSource;
  seed?: string;
}): {palette: MaterialColors; hostTheme: M3HostTheme} => {
  const resolvedSeed = normalizeHex(seed) || DEFAULT_SEED;
  const generatedPalette = getMaterialColors({
    scheme: 'dark',
    ...(source === 'custom' ? {seedColor: resolvedSeed} : {}),
  });
  const minimalSurfaces = createMinimalSurfaceRoles('dark', '#000000');
  const basePalette: MaterialColors =
    source === 'custom' && resolvedSeed.toUpperCase() === DEFAULT_SEED
      ? {
          ...generatedPalette,
          ...createCoherentAccentRoles(DEFAULT_SEED, 'dark'),
          ...minimalSurfaces,
        }
      : {
          ...generatedPalette,
          ...minimalSurfaces,
        };
  const safePrimary = ensureDarkSurfaceAccent(basePalette.primary);
  const palette: MaterialColors = {
    ...basePalette,
    primary: safePrimary,
    onPrimary: readableOnColor(safePrimary),
    surfaceTint: safePrimary,
  };
  const hostTheme: M3HostTheme = {
    colorScheme: 'dark',
    ...(source === 'custom' ? {seedColor: resolvedSeed} : {}),
  };
  return {palette, hostTheme};
};

export const usePlayerDarkTheme = () => {
  const source = useThemeStore(state => state.source);
  const primary = useThemeStore(state => state.primary);

  const {palette, hostTheme} = useMemo(
    () => buildPlayerDarkTheme({source, seed: primary}),
    [source, primary],
  );

  const varsStyle = useMemo(() => {
    const entries = M3_COLOR_ROLES.map(role => [
      roleToCssVar(role),
      palette[role],
    ]);
    return vars(Object.fromEntries(entries));
  }, [palette]);

  return {palette, hostTheme, varsStyle};
};
