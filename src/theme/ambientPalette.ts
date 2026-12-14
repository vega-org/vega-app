import type {MaterialColors} from './colors';
import type {ThemeScheme} from './backgrounds';
import {
  isLightHex,
  mixHex,
  normalizeHex,
  readableOnColor,
  type HexColor,
} from './seeds';

export const DEFAULT_AMBIENT_GLOW_SEED: HexColor = '#D9A75A';
export const DEFAULT_AMBIENT_FLUID_SECONDARY: HexColor = '#3B646C';

export type AmbientArtworkColors = {
  primary: HexColor;
  secondary: HexColor;
  muted?: HexColor;
};

export type ResolvedAmbientBackdrop = {
  kind: 'ambient-glow' | 'ambient-fluid';
  scheme: ThemeScheme;
  baseColor: HexColor;
  primaryGlow: HexColor;
  secondaryGlow: HexColor;
  tertiaryGlow: HexColor;
  linearFallback: readonly [HexColor, HexColor, HexColor];
  glassSurface: string;
  glassSurfaceBottom: string;
  glassBorder: string;
  glassSelection: string;
  glassSelectionBorder: string;
  ctaFill: HexColor;
  ctaBorder: string;
  ctaText: HexColor;
};

export const hexToRgba = (hex: string, alpha: number): string => {
  const normalized = normalizeHex(hex);
  if (!normalized) {
    return `rgba(0, 0, 0, ${alpha})`;
  }
  const r = Number.parseInt(normalized.slice(1, 3), 16) || 0;
  const g = Number.parseInt(normalized.slice(3, 5), 16) || 0;
  const b = Number.parseInt(normalized.slice(5, 7), 16) || 0;
  const clampedAlpha = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${clampedAlpha})`;
};

const rgbToHsl = (hex: HexColor): [number, number, number] => {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) {
    return [0, 0, l];
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case r:
      h = (g - b) / d + (g < b ? 6 : 0);
      break;
    case g:
      h = (b - r) / d + 2;
      break;
    default:
      h = (r - g) / d + 4;
      break;
  }
  return [h * 60, s, l];
};

const hslToHex = (h: number, s: number, l: number): HexColor => {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.min(1, Math.max(0, s));
  const lit = Math.min(1, Math.max(0, l));
  const c = (1 - Math.abs(2 * lit - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lit - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;

  if (hue < 60) {
    r1 = c;
    g1 = x;
  } else if (hue < 120) {
    r1 = x;
    g1 = c;
  } else if (hue < 180) {
    g1 = c;
    b1 = x;
  } else if (hue < 240) {
    g1 = x;
    b1 = c;
  } else if (hue < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  const toHex = (value: number) =>
    Math.round(Math.min(255, Math.max(0, (value + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r1)}${toHex(g1)}${toHex(b1)}`.toUpperCase() as HexColor;
};

export const getHexSaturation = (hex: HexColor): number => rgbToHsl(hex)[1];

export const getHexHue = (hex: HexColor): number => rgbToHsl(hex)[0];

export const hueDistance = (a: number, b: number): number => {
  const diff = Math.abs(((a % 360) + 360) % 360 - (((b % 360) + 360) % 360));
  return diff > 180 ? 360 - diff : diff;
};

export const deriveComplementaryTone = (hex: HexColor): HexColor => {
  const [h, s, l] = rgbToHsl(hex);
  const shiftedHue = (h + 32) % 360;
  const clampedSat = Math.min(0.42, Math.max(0.18, s * 0.9 || 0.24));
  const clampedLit = Math.min(0.42, Math.max(0.24, l * 0.78 || 0.32));
  return hslToHex(shiftedHue, clampedSat, clampedLit);
};

export const resolveAmbientSeed = (seed?: string): HexColor => {
  const normalized = normalizeHex(seed);
  if (!normalized || getHexSaturation(normalized) < 0.08) {
    return DEFAULT_AMBIENT_GLOW_SEED;
  }
  return normalized;
};

export const resolveAmbientBackdrop = (
  id: 'ambient-glow' | 'ambient-fluid',
  scheme: ThemeScheme,
  accentSeed?: string,
  artwork?: AmbientArtworkColors | null,
): ResolvedAmbientBackdrop => {
  const fallbackSeed = resolveAmbientSeed(accentSeed);
  const isLight = scheme === 'light';

  if (id === 'ambient-glow') {
    if (isLight) {
      const baseColor: HexColor = '#F8F7F4';
      const primaryGlow = mixHex(fallbackSeed, '#FFCC70', 0.16);
      const secondaryGlow = mixHex(fallbackSeed, '#FFF1D6', 0.45);
      const tertiaryGlow = mixHex(fallbackSeed, '#F8F7F4', 0.65);
      const ctaFill = mixHex(fallbackSeed, '#181410', 0.42);
      return {
        kind: 'ambient-glow',
        scheme,
        baseColor,
        primaryGlow,
        secondaryGlow,
        tertiaryGlow,
        linearFallback: [
          mixHex(primaryGlow, '#FFFFFF', 0.72),
          mixHex(primaryGlow, '#FFFFFF', 0.88),
          baseColor,
        ],
        glassSurface: hexToRgba(mixHex('#FFFFFF', fallbackSeed, 0.08), 0.84),
        glassSurfaceBottom: hexToRgba(mixHex('#F4F2ED', fallbackSeed, 0.1), 0.82),
        glassBorder: 'rgba(20, 20, 24, 0.12)',
        glassSelection: hexToRgba(ctaFill, 0.14),
        glassSelectionBorder: hexToRgba(ctaFill, 0.24),
        ctaFill,
        ctaBorder: hexToRgba(ctaFill, 0.3),
        ctaText: '#FFFFFF',
      };
    }

    const baseColor: HexColor = '#000000';
    const primaryGlow = mixHex(fallbackSeed, '#FFCC70', 0.12);
    const secondaryGlow = mixHex(fallbackSeed, '#2A1F0D', 0.42);
    const tertiaryGlow = mixHex(fallbackSeed, '#000000', 0.65);
    const ctaFill = mixHex(fallbackSeed, '#FFFFFF', 0.74);
    return {
      kind: 'ambient-glow',
      scheme,
      baseColor,
      primaryGlow,
      secondaryGlow,
      tertiaryGlow,
      linearFallback: [
        mixHex(fallbackSeed, '#000000', 0.78),
        mixHex(fallbackSeed, '#000000', 0.92),
        baseColor,
      ],
      glassSurface: hexToRgba(mixHex('#201D18', fallbackSeed, 0.16), 0.74),
      glassSurfaceBottom: hexToRgba(mixHex('#11100E', fallbackSeed, 0.12), 0.78),
      glassBorder: hexToRgba(ctaFill, 0.16),
      glassSelection: hexToRgba(fallbackSeed, 0.24),
      glassSelectionBorder: hexToRgba(ctaFill, 0.26),
      ctaFill,
      ctaBorder: hexToRgba(ctaFill, 0.35),
      ctaText: '#17100F',
    };
  }

  const primary =
    (artwork?.primary ? normalizeHex(artwork.primary) : null) ?? fallbackSeed;
  const secondary =
    (artwork?.secondary ? normalizeHex(artwork.secondary) : null) ??
    (artwork?.primary
      ? deriveComplementaryTone(primary)
      : DEFAULT_AMBIENT_FLUID_SECONDARY);
  const muted =
    (artwork?.muted ? normalizeHex(artwork.muted) : null) ??
    mixHex(secondary, '#080A0D', 0.55);

  if (isLight) {
    const baseColor: HexColor = '#F4F5F7';
    const ctaFill = mixHex(primary, '#141418', 0.28);
    return {
      kind: 'ambient-fluid',
      scheme,
      baseColor,
      primaryGlow: primary,
      secondaryGlow: secondary,
      tertiaryGlow: mixHex(primary, secondary, 0.45),
      linearFallback: [
        mixHex(primary, '#FFFFFF', 0.74),
        mixHex(secondary, '#FFFFFF', 0.8),
        baseColor,
      ],
      glassSurface: hexToRgba(mixHex('#FFFFFF', secondary, 0.12), 0.78),
      glassSurfaceBottom: hexToRgba(mixHex('#F2F4F7', primary, 0.1), 0.76),
      glassBorder: 'rgba(20, 20, 24, 0.14)',
      glassSelection: hexToRgba(primary, 0.18),
      glassSelectionBorder: hexToRgba(primary, 0.28),
      ctaFill,
      ctaBorder: hexToRgba(ctaFill, 0.28),
      ctaText: '#FFFFFF',
    };
  }

  const baseColor = mixHex(muted, '#080B0E', 0.78);
  const ctaFill = mixHex(primary, '#FFFFFF', 0.1);
  return {
    kind: 'ambient-fluid',
    scheme,
    baseColor,
    primaryGlow: primary,
    secondaryGlow: secondary,
    tertiaryGlow: mixHex(primary, secondary, 0.45),
    linearFallback: [
      mixHex(primary, '#0B0E11', 0.64),
      mixHex(secondary, '#0B0E11', 0.72),
      baseColor,
    ],
    glassSurface: hexToRgba(mixHex('#262B30', secondary, 0.28), 0.58),
    glassSurfaceBottom: hexToRgba(mixHex('#181B1F', primary, 0.22), 0.64),
    glassBorder: 'rgba(255, 255, 255, 0.18)',
    glassSelection: hexToRgba(primary, 0.38),
    glassSelectionBorder: hexToRgba('#FFFFFF', 0.26),
    ctaFill,
    ctaBorder: hexToRgba('#FFFFFF', 0.34),
    ctaText: readableOnColor(ctaFill),
  };
};

export const createAmbientSurfaceRoles = (
  backdrop: ResolvedAmbientBackdrop,
): Partial<MaterialColors> => {
  const isLight = backdrop.scheme === 'light' || isLightHex(backdrop.baseColor);

  if (isLight) {
    const surfaceContainerLow = mixHex('#FFFFFF', backdrop.primaryGlow, 0.05);
    const surfaceContainer = mixHex('#FFFFFF', backdrop.secondaryGlow, 0.08);
    const surfaceContainerHigh = mixHex('#FFFFFF', backdrop.primaryGlow, 0.11);
    const surfaceContainerHighest = mixHex(
      '#FFFFFF',
      backdrop.secondaryGlow,
      0.15,
    );
    return {
      background: backdrop.baseColor,
      surface: '#FFFFFF',
      surfaceDim: mixHex(backdrop.baseColor, '#000000', 0.04),
      surfaceContainerLowest: '#FFFFFF',
      surfaceContainerLow,
      surfaceContainer,
      surfaceContainerHigh,
      surfaceContainerHighest,
      surfaceBright: '#FFFFFF',
      surfaceVariant: surfaceContainerHigh,
      onBackground: '#141418',
      onSurface: '#141418',
      onSurfaceVariant: '#52505A',
      outline: '#7B7985',
      outlineVariant: mixHex('#D8D6DC', backdrop.primaryGlow, 0.18),
    };
  }

  if (backdrop.kind === 'ambient-glow') {
    const tint = backdrop.primaryGlow;
    const surface = mixHex('#141210', tint, 0.08);
    const surfaceContainerLow = mixHex('#181512', tint, 0.09);
    const surfaceContainer = mixHex('#1F1C18', tint, 0.11);
    const surfaceContainerHigh = mixHex('#28241F', tint, 0.13);
    const surfaceContainerHighest = mixHex('#332E28', tint, 0.15);
    const secondaryContainer = mixHex('#26221C', tint, 0.18);
    return {
      primary: backdrop.ctaFill,
      onPrimary: '#17100F',
      primaryContainer: backdrop.ctaFill,
      onPrimaryContainer: '#17100F',
      secondaryContainer,
      onSecondaryContainer: mixHex(tint, '#FFFFFF', 0.82),
      surfaceTint: backdrop.ctaFill,
      background: backdrop.baseColor,
      surface,
      surfaceDim: '#000000',
      surfaceContainerLowest: '#000000',
      surfaceContainerLow,
      surfaceContainer,
      surfaceContainerHigh,
      surfaceContainerHighest,
      surfaceBright: surfaceContainerHighest,
      surfaceVariant: surfaceContainerHigh,
      onBackground: '#F4F1EC',
      onSurface: '#F4F1EC',
      onSurfaceVariant: '#CEC6BC',
      outline: '#978F85',
      outlineVariant: mixHex('#3E3830', tint, 0.18),
    };
  }

  // ambient-fluid dark mode
  const primary = mixHex(backdrop.primaryGlow, '#FFFFFF', 0.28);
  const surface = mixHex('#14171B', backdrop.secondaryGlow, 0.1);
  const surfaceContainerLow = mixHex('#181B1F', backdrop.secondaryGlow, 0.12);
  const surfaceContainer = mixHex('#202429', backdrop.secondaryGlow, 0.14);
  const surfaceContainerHigh = mixHex('#282D33', backdrop.primaryGlow, 0.14);
  const surfaceContainerHighest = mixHex('#31373E', backdrop.primaryGlow, 0.16);
  const secondaryContainer = mixHex(backdrop.secondaryGlow, '#000000', 0.55);

  return {
    primary,
    onPrimary: readableOnColor(primary),
    primaryContainer: mixHex(backdrop.primaryGlow, '#000000', 0.45),
    onPrimaryContainer: mixHex(backdrop.primaryGlow, '#FFFFFF', 0.85),
    secondaryContainer,
    onSecondaryContainer: mixHex(backdrop.secondaryGlow, '#FFFFFF', 0.84),
    surfaceTint: primary,
    background: backdrop.baseColor,
    surface,
    surfaceDim: mixHex(backdrop.baseColor, '#000000', 0.2),
    surfaceContainerLowest: mixHex(backdrop.baseColor, '#000000', 0.32),
    surfaceContainerLow,
    surfaceContainer,
    surfaceContainerHigh,
    surfaceContainerHighest,
    surfaceBright: surfaceContainerHighest,
    surfaceVariant: surfaceContainerHigh,
    onBackground: '#F3F4F6',
    onSurface: '#F3F4F6',
    onSurfaceVariant: '#CACFD6',
    outline: '#8F96A0',
    outlineVariant: mixHex('#495058', backdrop.primaryGlow, 0.22),
  };
};
