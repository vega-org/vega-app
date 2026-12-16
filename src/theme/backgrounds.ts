import type {HexColor} from './seeds';

export type ThemeScheme = 'dark' | 'light';

export type BackgroundPresetId =
  | 'default'
  | 'slate'
  | 'warm'
  | 'midnight'
  | 'dusk'
  | 'sage'
  | 'ember'
  | 'velvet'
  | 'ambient-fluid';

export type BaseBackgroundPresetId = Exclude<
  BackgroundPresetId,
  'ambient-fluid'
>;

export type AmbientFluidMode = 'off' | 'info' | 'all';

export type BackgroundPreset = {
  id: BackgroundPresetId;
  label: string;
  kind: 'color' | 'gradient' | 'ambient';
  dark: {
    base: HexColor;
    gradient?: readonly [HexColor, HexColor, HexColor];
  };
  light: {
    base: HexColor;
    gradient?: readonly [HexColor, HexColor, HexColor];
  };
};

export const THEME_BACKGROUND_PRESETS: BackgroundPreset[] = [
  {
    id: 'default',
    label: 'Default',
    kind: 'color',
    dark: {base: '#000000'},
    light: {base: '#F6F6F8'},
  },
  {
    id: 'slate',
    label: 'Slate',
    kind: 'color',
    dark: {base: '#0D0F13'},
    light: {base: '#EFF2F6'},
  },
  {
    id: 'warm',
    label: 'Stone',
    kind: 'color',
    dark: {base: '#12100E'},
    light: {base: '#F6F2EC'},
  },
  {
    id: 'midnight',
    label: 'Ink',
    kind: 'color',
    dark: {base: '#090E17'},
    light: {base: '#ECF1F9'},
  },
  {
    id: 'dusk',
    label: 'Soft Dusk',
    kind: 'gradient',
    dark: {
      base: '#07080B',
      gradient: ['#171B2C', '#0C0E16', '#07080B'],
    },
    light: {
      base: '#F6F6F8',
      gradient: ['#E7EBF7', '#F1F3F9', '#F6F6F8'],
    },
  },
  {
    id: 'sage',
    label: 'Sage Mist',
    kind: 'gradient',
    dark: {
      base: '#060807',
      gradient: ['#0F1D19', '#09110F', '#060807'],
    },
    light: {
      base: '#F5F7F6',
      gradient: ['#E5F0EC', '#EFF5F2', '#F5F7F6'],
    },
  },
  {
    id: 'ember',
    label: 'Warm Dusk',
    kind: 'gradient',
    dark: {
      base: '#080707',
      gradient: ['#211613', '#120D0C', '#080707'],
    },
    light: {
      base: '#F7F5F4',
      gradient: ['#F6EBE5', '#F8F2EE', '#F7F5F4'],
    },
  },
  {
    id: 'velvet',
    label: 'Velvet',
    kind: 'gradient',
    dark: {
      base: '#070609',
      gradient: ['#1D1424', '#100C15', '#070609'],
    },
    light: {
      base: '#F7F5F9',
      gradient: ['#EFEAF6', '#F4F1F8', '#F7F5F9'],
    },
  },
  {
    id: 'ambient-fluid',
    label: 'Ambient Fluid',
    kind: 'ambient',
    dark: {
      base: '#0B0E11',
      gradient: ['#2E2119', '#192226', '#0B0E11'],
    },
    light: {
      base: '#F4F5F7',
      gradient: ['#EFE4D8', '#E2ECEE', '#F4F5F7'],
    },
  },
];

export const isAmbientBackground = (
  value: unknown,
): value is 'ambient-fluid' => value === 'ambient-fluid';

export const isValidAmbientFluidMode = (
  value: unknown,
): value is AmbientFluidMode =>
  value === 'off' || value === 'info' || value === 'all';

export const normalizeBaseBackgroundStyle = (
  backgroundStyle: BackgroundPresetId,
): BaseBackgroundPresetId =>
  isAmbientBackground(backgroundStyle) ? 'default' : backgroundStyle;

export const resolveLegacyAmbientFluidMode = (
  backgroundStyle: unknown,
  ambientFluidInfoOnly: unknown,
): AmbientFluidMode => {
  if (ambientFluidInfoOnly === true) {
    return 'info';
  }
  if (isAmbientBackground(backgroundStyle)) {
    return 'all';
  }
  return 'off';
};

export const resolveAmbientFluidMode = (
  ambientFluidMode: AmbientFluidMode | undefined,
  backgroundStyle: BackgroundPresetId | undefined,
): AmbientFluidMode =>
  isValidAmbientFluidMode(ambientFluidMode)
    ? ambientFluidMode
    : isAmbientBackground(backgroundStyle)
      ? 'all'
      : 'off';

export const resolveAppBackgroundStyle = (
  backgroundStyle: BackgroundPresetId,
  ambientFluidMode: AmbientFluidMode,
): BackgroundPresetId =>
  ambientFluidMode === 'all'
    ? 'ambient-fluid'
    : normalizeBaseBackgroundStyle(backgroundStyle);

export const isInfoAmbientFluidEnabled = (
  ambientFluidMode: AmbientFluidMode,
): boolean => ambientFluidMode === 'info' || ambientFluidMode === 'all';

export const isValidBackgroundPresetId = (
  value: unknown,
): value is BackgroundPresetId =>
  typeof value === 'string' &&
  THEME_BACKGROUND_PRESETS.some(preset => preset.id === value);

export const resolveThemeBackground = (
  id: BackgroundPresetId,
  scheme: ThemeScheme,
): {
  preset: BackgroundPreset;
  baseColor: HexColor;
  gradientColors: readonly [HexColor, HexColor, HexColor] | null;
} => {
  const preset =
    THEME_BACKGROUND_PRESETS.find(item => item.id === id) ??
    THEME_BACKGROUND_PRESETS[0];
  const variant = scheme === 'light' ? preset.light : preset.dark;
  return {
    preset,
    baseColor: variant.base,
    gradientColors: variant.gradient ?? null,
  };
};
