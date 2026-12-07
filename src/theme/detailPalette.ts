import type {MaterialColors} from './colors';
import {isLightHex, mixHex} from './seeds';

/** Palette the Info page derives from a poster accent; shared with the remote player. */
export const buildDetailPalette = (
  colors: MaterialColors,
  imageAccent: string,
): MaterialColors => {
  const isLight = isLightHex(colors.background);

  if (isLight) {
    const richAccent = mixHex(imageAccent, '#111111', 0.42);
    const tintedLight = (base: string, amount: number) =>
      mixHex(base, imageAccent, amount);
    return {
      ...colors,
      primary: richAccent,
      onPrimary: '#FFFFFF',
      primaryContainer: mixHex(imageAccent, '#FFFFFF', 0.78),
      onPrimaryContainer: '#171717',
      secondary: mixHex(imageAccent, '#222222', 0.48),
      onSecondary: '#FFFFFF',
      secondaryContainer: mixHex(imageAccent, '#FFFFFF', 0.82),
      onSecondaryContainer: '#171717',
      tertiary: mixHex(imageAccent, '#222222', 0.45),
      onTertiary: '#FFFFFF',
      tertiaryContainer: mixHex(imageAccent, '#FFFFFF', 0.84),
      onTertiaryContainer: '#171717',
      surfaceTint: richAccent,
      background: mixHex(imageAccent, '#FFFFFF', 0.94),
      onBackground: '#171717',
      surface: tintedLight('#F7F7F9', 0.05),
      onSurface: '#171717',
      onSurfaceVariant: '#524E4D',
      inverseSurface: '#2B2928',
      inverseOnSurface: '#F5F0EF',
      surfaceDim: tintedLight('#E8E8EC', 0.06),
      surfaceContainerLowest: '#FFFFFF',
      surfaceContainerLow: tintedLight('#F3F3F6', 0.06),
      surfaceContainer: tintedLight('#ECECF0', 0.08),
      surfaceContainerHigh: tintedLight('#E4E4E9', 0.1),
      surfaceContainerHighest: tintedLight('#DCDCE2', 0.12),
      surfaceBright: '#FFFFFF',
      surfaceVariant: tintedLight('#E6E6EB', 0.1),
      outline: mixHex(imageAccent, '#666666', 0.55),
      outlineVariant: tintedLight('#C8C6CC', 0.16),
    };
  }

  const paleAccent = mixHex(imageAccent, '#FFFFFF', 0.72);
  const darkContent = '#171717' as const;
  const tintedSurface = (base: string, amount: number) =>
    mixHex(base, imageAccent, amount);
  return {
    ...colors,
    primary: paleAccent,
    onPrimary: darkContent,
    primaryContainer: paleAccent,
    onPrimaryContainer: darkContent,
    secondary: mixHex(imageAccent, '#FFFFFF', 0.66),
    onSecondary: darkContent,
    secondaryContainer: mixHex(imageAccent, '#FFFFFF', 0.78),
    onSecondaryContainer: darkContent,
    tertiary: mixHex(imageAccent, '#FFFFFF', 0.62),
    onTertiary: darkContent,
    tertiaryContainer: mixHex(imageAccent, '#FFFFFF', 0.8),
    onTertiaryContainer: darkContent,
    surfaceTint: paleAccent,
    background: mixHex(imageAccent, '#000000', 0.96),
    onBackground: '#F5F0EF',
    surface: tintedSurface('#171717', 0.08),
    onSurface: '#F5F0EF',
    onSurfaceVariant: '#D4CBC9',
    inverseSurface: '#F1DEDA',
    inverseOnSurface: '#382E2C',
    surfaceDim: tintedSurface('#141414', 0.06),
    surfaceContainerLowest: tintedSurface('#101010', 0.05),
    surfaceContainerLow: tintedSurface('#1B1B1B', 0.1),
    surfaceContainer: tintedSurface('#222222', 0.12),
    surfaceContainerHigh: tintedSurface('#2A2A2A', 0.14),
    surfaceContainerHighest: tintedSurface('#343434', 0.16),
    surfaceBright: tintedSurface('#3D3D3D', 0.18),
    surfaceVariant: tintedSurface('#303030', 0.14),
    outline: mixHex(imageAccent, '#FFFFFF', 0.48),
    outlineVariant: tintedSurface('#5A5A5A', 0.18),
  };
};
