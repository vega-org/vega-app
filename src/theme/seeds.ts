import type {ThemeScheme} from './backgrounds';

export type SeedOption = {
  name: string;
  color: string;
};

export const DEFAULT_SEED = '#FFFFFF';
export const LEGACY_TERTIARY_BACKGROUND = '#171717';

export type HexColor = `#${string}`;

export type CoherentAccentRoles = {
  primary: HexColor;
  onPrimary: HexColor;
  primaryContainer: HexColor;
  onPrimaryContainer: HexColor;
  inversePrimary: HexColor;
  secondary: HexColor;
  onSecondary: HexColor;
  secondaryContainer: HexColor;
  onSecondaryContainer: HexColor;
  tertiary: HexColor;
  onTertiary: HexColor;
  tertiaryContainer: HexColor;
  onTertiaryContainer: HexColor;
  surfaceTint: HexColor;
  primaryFixed: HexColor;
  primaryFixedDim: HexColor;
  onPrimaryFixed: HexColor;
  onPrimaryFixedVariant: HexColor;
  secondaryFixed: HexColor;
  secondaryFixedDim: HexColor;
  onSecondaryFixed: HexColor;
  onSecondaryFixedVariant: HexColor;
  tertiaryFixed: HexColor;
  tertiaryFixedDim: HexColor;
  onTertiaryFixed: HexColor;
  onTertiaryFixedVariant: HexColor;
  background: HexColor;
  surface: HexColor;
  surfaceDim: HexColor;
  surfaceContainerLowest: HexColor;
  surfaceContainerLow: HexColor;
  surfaceContainer: HexColor;
  surfaceContainerHigh: HexColor;
  surfaceContainerHighest: HexColor;
  surfaceBright: HexColor;
  surfaceVariant: HexColor;
  onBackground: HexColor;
  onSurface: HexColor;
  onSurfaceVariant: HexColor;
  outline: HexColor;
  outlineVariant: HexColor;
};

export type MinimalSurfaceRoles = {
  surface: HexColor;
  surfaceDim: HexColor;
  surfaceContainerLowest: HexColor;
  surfaceContainerLow: HexColor;
  surfaceContainer: HexColor;
  surfaceContainerHigh: HexColor;
  surfaceContainerHighest: HexColor;
  surfaceBright: HexColor;
  surfaceVariant: HexColor;
  background: HexColor;
  onBackground: HexColor;
  onSurface: HexColor;
  onSurfaceVariant: HexColor;
  outline: HexColor;
  outlineVariant: HexColor;
  inverseSurface: HexColor;
  inverseOnSurface: HexColor;
  error: HexColor;
  onError: HexColor;
  errorContainer: HexColor;
  onErrorContainer: HexColor;
};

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

export const normalizeHex = (color?: string): HexColor | null => {
  if (!color || typeof color !== 'string') {
    return null;
  }
  const trimmed = color.trim();
  if (/^#[0-9A-Fa-f]{6}$/.test(trimmed)) {
    return trimmed.toUpperCase() as HexColor;
  }
  if (/^#[0-9A-Fa-f]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed.toUpperCase();
    return `#${r}${r}${g}${g}${b}${b}` as HexColor;
  }
  return null;
};

export const getHexLuminance = (hex: HexColor): number => {
  const [red, green, blue] = [1, 3, 5].map(index =>
    parseInt(hex.slice(index, index + 2), 16),
  );
  return (red * 299 + green * 587 + blue * 114) / 1000;
};

export const readableOnColor = (color: string): HexColor => {
  const normalized = normalizeHex(color);
  if (!normalized) {
    return '#FFFFFF';
  }
  return getHexLuminance(normalized) > 150 ? '#17100F' : '#FFFFFF';
};

export const isLightHex = (color?: string): boolean => {
  const normalized = normalizeHex(color);
  if (!normalized) {
    return false;
  }
  return getHexLuminance(normalized) > 150;
};

/** Ensures an accent hex has readable contrast against dark cinema surfaces. */
export const ensureDarkSurfaceAccent = (color?: string): HexColor => {
  const normalized = normalizeHex(color);
  if (!normalized) {
    return '#FFFFFF';
  }
  const luminance = getHexLuminance(normalized);
  if (luminance < 110) {
    return mixHex(normalized, '#FFFFFF', luminance < 50 ? 0.85 : 0.55);
  }
  return normalized;
};

export const createCoherentAccentRoles = (
  seed: string,
  scheme: ThemeScheme = 'dark',
): CoherentAccentRoles => {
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
      onTertiary: '#FFFFFF',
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
      onPrimaryFixed: '#18181B',
      onPrimaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      secondaryFixed: secondaryContainer,
      secondaryFixedDim: isMonochrome
        ? ('#D4D4D8' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.65),
      onSecondaryFixed: '#18181B',
      onSecondaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      tertiaryFixed: primaryContainer,
      tertiaryFixedDim: isMonochrome
        ? ('#D4D4D8' as HexColor)
        : mixHex(raw, '#FFFFFF', 0.65),
      onTertiaryFixed: '#18181B',
      onTertiaryFixedVariant: isMonochrome
        ? ('#3F3F46' as HexColor)
        : mixHex(raw, '#000000', 0.55),
      background: '#F6F6F8',
      surface: '#FFFFFF',
      surfaceDim: '#ECECF0',
      surfaceContainerLowest: '#FFFFFF',
      surfaceContainerLow: '#FFFFFF',
      surfaceContainer: '#EFEFF3',
      surfaceContainerHigh: '#E7E7EC',
      surfaceContainerHighest: '#DEDEE5',
      surfaceBright: '#FFFFFF',
      surfaceVariant: '#EAEAEF',
      onBackground: '#141418',
      onSurface: '#141418',
      onSurfaceVariant: '#5E5E6A',
      outline: '#8A8A96',
      outlineVariant: '#E2E2E8',
    };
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
    onPrimaryFixed: '#17100F',
    onPrimaryFixedVariant: mixHex(primary, '#000000', 0.55),
    secondaryFixed: fixed,
    secondaryFixedDim: fixedDim,
    onSecondaryFixed: '#17100F',
    onSecondaryFixedVariant: mixHex(primary, '#000000', 0.55),
    tertiaryFixed: fixed,
    tertiaryFixedDim: fixedDim,
    onTertiaryFixed: '#17100F',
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
    onBackground: '#F5F0EF',
    onSurface: '#F5F0EF',
    onSurfaceVariant: '#D4CBC9',
    outline: '#9E9290',
    outlineVariant: '#514846',
  };
};

export const createMinimalSurfaceRoles = (
  scheme: ThemeScheme,
  baseBackground: HexColor,
): MinimalSurfaceRoles => {
  if (scheme === 'light') {
    const surfaceContainer = mixHex(baseBackground, '#000000', 0.045);
    const surfaceContainerHigh = mixHex(baseBackground, '#000000', 0.075);
    const surfaceContainerHighest = mixHex(baseBackground, '#000000', 0.11);
    const outlineVariant = mixHex(baseBackground, '#000000', 0.12);
    return {
      surface: '#FFFFFF',
      surfaceDim: mixHex(baseBackground, '#000000', 0.05),
      surfaceContainerLowest: '#FFFFFF',
      surfaceContainerLow: '#FFFFFF',
      surfaceContainer,
      surfaceContainerHigh,
      surfaceContainerHighest,
      surfaceBright: '#FFFFFF',
      surfaceVariant: surfaceContainerHigh,
      background: baseBackground,
      onBackground: '#141418',
      onSurface: '#141418',
      onSurfaceVariant: '#5E5E6A',
      outline: '#8A8A96',
      outlineVariant,
      inverseSurface: '#1C1C22',
      inverseOnSurface: '#F5F5F7',
      error: '#C62828',
      onError: '#FFFFFF',
      errorContainer: '#FDE8E8',
      onErrorContainer: '#7F1D1D',
    };
  }

  const isPureBlack = baseBackground.toUpperCase() === '#000000';
  const surfaceContainerLow: HexColor = isPureBlack
    ? LEGACY_TERTIARY_BACKGROUND
    : mixHex(baseBackground, '#FFFFFF', 0.065);
  const surfaceContainer: HexColor = isPureBlack
    ? LEGACY_TERTIARY_BACKGROUND
    : mixHex(baseBackground, '#FFFFFF', 0.095);
  const surfaceContainerHigh: HexColor = isPureBlack
    ? '#212124'
    : mixHex(baseBackground, '#FFFFFF', 0.13);
  const surfaceContainerHighest: HexColor = isPureBlack
    ? '#2A2A2E'
    : mixHex(baseBackground, '#FFFFFF', 0.17);
  const outlineVariant: HexColor = isPureBlack
    ? '#3A3A3F'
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
    onBackground: '#F2F2F4',
    onSurface: '#F2F2F4',
    onSurfaceVariant: '#B4B4BE',
    outline: '#84848F',
    outlineVariant,
    inverseSurface: '#F1DEDA',
    inverseOnSurface: '#382E2C',
    error: '#FFB4AB',
    onError: '#690005',
    errorContainer: '#93000A',
    onErrorContainer: '#FFDAD6',
  };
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
