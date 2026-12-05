import type {ThemeScheme} from './backgrounds';

export type SeedOption = {
  name: string;
  color: string;
};

export const DEFAULT_SEED = '#FFFFFF';
export const LEGACY_TERTIARY_BACKGROUND = '#171717';

type HexColor = `#${string}`;

export const mixHex = (
  color: string,
  target: string,
  amount: number,
): HexColor => {
  const parse = (value: string) =>
    [1, 3, 5].map(index => parseInt(value.slice(index, index + 2), 16));
  const sourceRgb = parse(color);
  const targetRgb = parse(target);
  const mixed = sourceRgb.map((channel, index) =>
    Math.round(channel + (targetRgb[index] - channel) * amount),
  );
  return `#${mixed.map(channel => channel.toString(16).padStart(2, '0')).join('')}`.toUpperCase() as HexColor;
};

export const readableOnColor = (color: string): HexColor => {
  const [red, green, blue] = [1, 3, 5].map(index =>
    parseInt(color.slice(index, index + 2), 16),
  );
  const luminance = (red * 299 + green * 587 + blue * 114) / 1000;
  return luminance > 150 ? '#17100F' : '#FFFFFF';
};

export const isLightHex = (color?: string): boolean => {
  if (!color || !color.startsWith('#') || color.length < 7) {
    return false;
  }
  const [red, green, blue] = [1, 3, 5].map(index =>
    parseInt(color.slice(index, index + 2), 16),
  );
  if (![red, green, blue].every(Number.isFinite)) {
    return false;
  }
  return (red * 299 + green * 587 + blue * 114) / 1000 > 150;
};

export const createCoherentAccentRoles = (
  seed: string,
  scheme: ThemeScheme = 'dark',
) => {
  if (scheme === 'light') {
    const raw = seed.toUpperCase() as HexColor;
    const isMonochrome = raw === DEFAULT_SEED;
    const primary = isMonochrome
      ? ('#18181B' as HexColor)
      : mixHex(raw, '#000000', 0.16);
    const primaryContainer = isMonochrome
      ? ('#E4E4E7' as HexColor)
      : mixHex(raw, '#FFFFFF', 0.84);
    const secondary = isMonochrome
      ? ('#52525B' as HexColor)
      : mixHex(raw, '#000000', 0.28);
    const secondaryContainer = isMonochrome
      ? ('#E4E4E7' as HexColor)
      : mixHex(raw, '#FFFFFF', 0.86);
    const onSecondaryContainer = isMonochrome
      ? ('#18181B' as HexColor)
      : mixHex(raw, '#000000', 0.65);

    return {
      primary,
      onPrimary: readableOnColor(primary),
      primaryContainer,
      onPrimaryContainer: isMonochrome
        ? ('#18181B' as HexColor)
        : mixHex(raw, '#000000', 0.72),
      inversePrimary: isMonochrome
        ? ('#F4F4F5' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.55),
      secondary,
      onSecondary: readableOnColor(secondary),
      secondaryContainer,
      onSecondaryContainer,
      tertiary: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.34),
      onTertiary: '#FFFFFF' as HexColor,
      tertiaryContainer: isMonochrome
        ? ('#EBEBEF' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.82),
      onTertiaryContainer: isMonochrome
        ? ('#18181B' as HexColor)
        : mixHex(raw, '#000000', 0.68),
      surfaceTint: primary,
      primaryFixed: primaryContainer,
      primaryFixedDim: isMonochrome
        ? ('#D4D4D8' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.65),
      onPrimaryFixed: '#18181B' as HexColor,
      onPrimaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      secondaryFixed: secondaryContainer,
      secondaryFixedDim: isMonochrome
        ? ('#D4D4D8' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.65),
      onSecondaryFixed: '#18181B' as HexColor,
      onSecondaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      tertiaryFixed: primaryContainer,
      tertiaryFixedDim: isMonochrome
        ? ('#D4D4D8' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.65),
      onTertiaryFixed: '#18181B' as HexColor,
      onTertiaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      background: '#F6F6F8' as HexColor,
      surface: '#FFFFFF' as HexColor,
      surfaceDim: '#ECECF0' as HexColor,
      surfaceContainerLowest: '#FFFFFF' as HexColor,
      surfaceContainerLow: '#FFFFFF' as HexColor,
      surfaceContainer: '#EFEFF3' as HexColor,
      surfaceContainerHigh: '#E7E7EC' as HexColor,
      surfaceContainerHighest: '#DEDEE5' as HexColor,
      surfaceBright: '#FFFFFF' as HexColor,
      surfaceVariant: '#EAEAEF' as HexColor,
      onBackground: '#141418' as HexColor,
      onSurface: '#141418' as HexColor,
      onSurfaceVariant: '#5E5E6A' as HexColor,
      outline: '#8A8A96' as HexColor,
      outlineVariant: '#E2E2E8' as HexColor,
    } as const;
  }

  const primary = seed.toUpperCase() as HexColor;
  const primaryContainer = mixHex(primary, '#000000', 0.48);
  const fixed = mixHex(primary, '#FFFFFF', 0.76);
  const fixedDim = mixHex(primary, '#FFFFFF', 0.48);

  return {
    primary,
    onPrimary: readableOnColor(primary),
    primaryContainer,
    onPrimaryContainer: mixHex(primary, '#FFFFFF', 0.82),
    inversePrimary: mixHex(primary, '#000000', 0.25),
    secondary: mixHex(primary, '#FFFFFF', 0.24),
    onSecondary: readableOnColor(mixHex(primary, '#FFFFFF', 0.24)),
    secondaryContainer: mixHex(primary, '#000000', 0.58),
    onSecondaryContainer: mixHex(primary, '#FFFFFF', 0.84),
    tertiary: mixHex(primary, '#FFFFFF', 0.4),
    onTertiary: readableOnColor(mixHex(primary, '#FFFFFF', 0.4)),
    tertiaryContainer: mixHex(primary, '#000000', 0.66),
    onTertiaryContainer: mixHex(primary, '#FFFFFF', 0.86),
    surfaceTint: primary,
    primaryFixed: fixed,
    primaryFixedDim: fixedDim,
    onPrimaryFixed: '#17100F' as HexColor,
    onPrimaryFixedVariant: mixHex(primary, '#000000', 0.55),
    secondaryFixed: fixed,
    secondaryFixedDim: fixedDim,
    onSecondaryFixed: '#17100F' as HexColor,
    onSecondaryFixedVariant: mixHex(primary, '#000000', 0.55),
    tertiaryFixed: fixed,
    tertiaryFixedDim: fixedDim,
    onTertiaryFixed: '#17100F' as HexColor,
    onTertiaryFixedVariant: mixHex(primary, '#000000', 0.55),
    background: mixHex(primary, '#000000', 0.94),
    surface: mixHex(primary, '#000000', 0.94),
    surfaceDim: mixHex(primary, '#000000', 0.94),
    surfaceContainerLowest: mixHex(primary, '#000000', 0.97),
    surfaceContainerLow: mixHex(primary, '#000000', 0.9),
    surfaceContainer: mixHex(primary, '#000000', 0.86),
    surfaceContainerHigh: mixHex(primary, '#000000', 0.81),
    surfaceContainerHighest: mixHex(primary, '#000000', 0.75),
    surfaceBright: mixHex(primary, '#000000', 0.7),
    surfaceVariant: mixHex(primary, '#000000', 0.72),
    onBackground: '#F5F0EF' as HexColor,
    onSurface: '#F5F0EF' as HexColor,
    onSurfaceVariant: '#D4CBC9' as HexColor,
    outline: '#9E9290' as HexColor,
    outlineVariant: '#514846' as HexColor,
  } as const;
};

export const createMinimalSurfaceRoles = (
  scheme: ThemeScheme,
  baseBackground: string,
) => {
  if (scheme === 'light') {
    const surfaceContainer = mixHex(baseBackground, '#000000', 0.045);
    const surfaceContainerHigh = mixHex(baseBackground, '#000000', 0.075);
    const surfaceContainerHighest = mixHex(baseBackground, '#000000', 0.11);
    const outlineVariant = mixHex(baseBackground, '#000000', 0.12);
    return {
      surface: '#FFFFFF' as HexColor,
      surfaceDim: mixHex(baseBackground, '#000000', 0.05),
      surfaceContainerLowest: '#FFFFFF' as HexColor,
      surfaceContainerLow: '#FFFFFF' as HexColor,
      surfaceContainer,
      surfaceContainerHigh,
      surfaceContainerHighest,
      surfaceBright: '#FFFFFF' as HexColor,
      surfaceVariant: surfaceContainerHigh,
      background: baseBackground,
      onBackground: '#141418' as HexColor,
      onSurface: '#141418' as HexColor,
      onSurfaceVariant: '#5E5E6A' as HexColor,
      outline: '#8A8A96' as HexColor,
      outlineVariant,
      inverseSurface: '#1C1C22' as HexColor,
      inverseOnSurface: '#F5F5F7' as HexColor,
      error: '#C62828' as HexColor,
      onError: '#FFFFFF' as HexColor,
      errorContainer: '#FDE8E8' as HexColor,
      onErrorContainer: '#7F1D1D' as HexColor,
    } as const;
  }

  const isPureBlack = baseBackground.toUpperCase() === '#000000';
  const surfaceContainerLow = isPureBlack
    ? (LEGACY_TERTIARY_BACKGROUND as HexColor)
    : mixHex(baseBackground, '#FFFFFF', 0.065);
  const surfaceContainer = isPureBlack
    ? (LEGACY_TERTIARY_BACKGROUND as HexColor)
    : mixHex(baseBackground, '#FFFFFF', 0.095);
  const surfaceContainerHigh = isPureBlack
    ? ('#212124' as HexColor)
    : mixHex(baseBackground, '#FFFFFF', 0.13);
  const surfaceContainerHighest = isPureBlack
    ? ('#2A2A2E' as HexColor)
    : mixHex(baseBackground, '#FFFFFF', 0.17);
  const outlineVariant = isPureBlack
    ? ('#3A3A3F' as HexColor)
    : mixHex(baseBackground, '#FFFFFF', 0.16);

  return {
    surface: surfaceContainerLow,
    surfaceDim: baseBackground,
    surfaceContainerLowest: baseBackground,
    surfaceContainerLow,
    surfaceContainer,
    surfaceContainerHigh,
    surfaceContainerHighest,
    surfaceBright: surfaceContainerHighest,
    surfaceVariant: surfaceContainerHigh,
    background: baseBackground,
    onBackground: '#F2F2F4' as HexColor,
    onSurface: '#F2F2F4' as HexColor,
    onSurfaceVariant: '#B4B4BE' as HexColor,
    outline: '#84848F' as HexColor,
    outlineVariant,
    inverseSurface: '#F1DEDA' as HexColor,
    inverseOnSurface: '#382E2C' as HexColor,
    error: '#FFB4AB' as HexColor,
    onError: '#690005' as HexColor,
    errorContainer: '#93000A' as HexColor,
    onErrorContainer: '#FFDAD6' as HexColor,
  } as const;
};

export const LEGACY_NEUTRAL_SURFACE_ROLES = {
  surface: LEGACY_TERTIARY_BACKGROUND,
  surfaceDim: LEGACY_TERTIARY_BACKGROUND,
  surfaceContainerLowest: LEGACY_TERTIARY_BACKGROUND,
  surfaceContainerLow: LEGACY_TERTIARY_BACKGROUND,
  surfaceContainer: LEGACY_TERTIARY_BACKGROUND,
  surfaceContainerHigh: LEGACY_TERTIARY_BACKGROUND,
  surfaceContainerHighest: LEGACY_TERTIARY_BACKGROUND,
  surfaceBright: LEGACY_TERTIARY_BACKGROUND,
  surfaceVariant: LEGACY_TERTIARY_BACKGROUND,
  onSurface: '#F5F0EF',
  onSurfaceVariant: '#D4CBC9',
  outline: '#938A88',
  outlineVariant: '#494240',
} as const;

/**
 * Curated seed colors. Each one is fed through `SchemeTonalSpot` to generate a
 * full Material 3 palette, so every option yields usable contrast in both modes.
 */
export const M3_SEEDS: SeedOption[] = [
  {name: 'White', color: DEFAULT_SEED},
  {name: 'Tomato', color: '#FF6347'},
  {name: 'Gray', color: '#9E9E9E'},
  {name: 'Blue', color: '#2196F3'},
  {name: 'Lavender', color: '#B2A4D4'},
];

export const isCuratedSeed = (color: string): boolean =>
  M3_SEEDS.some(seed => seed.color.toLowerCase() === color.toLowerCase());
