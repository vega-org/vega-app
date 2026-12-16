import {describe, expect, it, jest} from '@jest/globals';

jest.mock('react-native-image-colors', () => ({
  cache: {removeItem: jest.fn()},
  getColors: jest.fn(),
}));

jest.mock('../src/lib/storage/StorageService', () => ({
  cacheStorage: {
    getString: () => undefined,
    setString: jest.fn(),
  },
}));

import {
  isAmbientBackground,
  isInfoAmbientFluidEnabled,
  isValidAmbientFluidMode,
  isValidBackgroundPresetId,
  normalizeBaseBackgroundStyle,
  resolveAmbientFluidMode,
  resolveAppBackgroundStyle,
  resolveLegacyAmbientFluidMode,
  resolveThemeBackground,
  THEME_BACKGROUND_PRESETS,
} from '../src/theme/backgrounds';
import {
  createAmbientSurfaceRoles,
  DEFAULT_AMBIENT_FLUID_SECONDARY,
  DEFAULT_AMBIENT_FLUID_SEED,
  getHexHue,
  hueDistance,
  resolveAmbientBackdrop,
} from '../src/theme/ambientPalette';
import {buildDetailPalette} from '../src/theme/detailPalette';
import {selectAmbientPalette} from '../src/lib/imageAccent';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
  isLightHex,
} from '../src/theme/seeds';
import {searchSettings} from '../src/screens/settings/settingsSearch';

describe('theme backgrounds and minimal surface tokens', () => {
  it('resolves every color and gradient preset for both dark and light modes', () => {
    for (const preset of THEME_BACKGROUND_PRESETS) {
      expect(isValidBackgroundPresetId(preset.id)).toBe(true);

      const dark = resolveThemeBackground(preset.id, 'dark');
      const light = resolveThemeBackground(preset.id, 'light');

      expect(isLightHex(dark.baseColor)).toBe(false);
      expect(isLightHex(light.baseColor)).toBe(true);

      if (preset.kind === 'color') {
        expect(dark.gradientColors).toBeNull();
        expect(light.gradientColors).toBeNull();
      } else {
        expect(dark.gradientColors).toHaveLength(3);
        expect(light.gradientColors).toHaveLength(3);
      }
    }

    expect(isValidBackgroundPresetId('nonexistent')).toBe(false);
    expect(resolveThemeBackground('nonexistent' as any, 'light').preset.id).toBe(
      'default',
    );
  });

  it('derives contrast-safe accent and surface roles in light and dark schemes', () => {
    const lightMono = createCoherentAccentRoles(DEFAULT_SEED, 'light');
    expect(isLightHex(lightMono.primary)).toBe(false);
    expect(lightMono.onPrimary).toBe('#FFFFFF');
    expect(lightMono.onBackground).toBe('#141418');

    const lightBlue = createCoherentAccentRoles('#2196F3', 'light');
    expect(lightBlue.onPrimary).toBe('#FFFFFF');
    expect(isLightHex(lightBlue.primaryContainer)).toBe(true);

    const lightSurface = createMinimalSurfaceRoles('light', '#F6F6F8');
    expect(lightSurface.background).toBe('#F6F6F8');
    expect(lightSurface.surface).toBe('#FFFFFF');
    expect(lightSurface.onBackground).toBe('#141418');

    const pureBlackSurface = createMinimalSurfaceRoles('dark', '#000000');
    expect(pureBlackSurface.background).toBe('#000000');
    expect(pureBlackSurface.onBackground).toBe('#F2F2F4');

    const tintedDarkSurface = createMinimalSurfaceRoles('dark', '#0D0F13');
    expect(tintedDarkSurface.background).toBe('#0D0F13');
    expect(tintedDarkSurface.surface).not.toBe('#0D0F13');
  });

  it('derives light Info detail surfaces in light mode and dark surfaces in dark mode', () => {
    const lightRoles = createCoherentAccentRoles('#2196F3', 'light');
    const lightDetail = buildDetailPalette(lightRoles as any, '#2196F3');

    expect(isLightHex(lightDetail.background)).toBe(true);
    expect(lightDetail.onBackground).toBe('#171717');
    expect(lightDetail.onSurface).toBe('#171717');

    const darkRoles = createCoherentAccentRoles('#2196F3', 'dark');
    const darkDetail = buildDetailPalette(darkRoles as any, '#2196F3');

    expect(isLightHex(darkDetail.background)).toBe(false);
    expect(darkDetail.onBackground).toBe('#F5F0EF');
    expect(darkDetail.onSurface).toBe('#F5F0EF');
  });

  it('exposes Theme mode and Background style in settings search across platforms', () => {
    for (const label of [
      'Theme mode',
      'Background style',
      'Ambient Fluid',
    ]) {
      expect(
        searchSettings(label, {isTV: false, isPlayStore: true, isIOS: true}),
      ).toContainEqual(expect.objectContaining({label, route: 'Appearance'}));
      expect(
        searchSettings(label, {isTV: true, isPlayStore: false, isIOS: false}),
      ).toContainEqual(expect.objectContaining({label, route: 'Appearance'}));
    }
    expect(
      searchSettings('ambient', {isTV: false, isPlayStore: true, isIOS: true}),
    ).toContainEqual(
      expect.objectContaining({label: 'Background style', route: 'Appearance'}),
    );
  });

  it('recognizes Ambient Fluid preset and resolves palettes cleanly', () => {
    expect(isAmbientBackground('ambient-fluid')).toBe(true);
    expect(isAmbientBackground('ambient-glow')).toBe(false);
    expect(isAmbientBackground('default')).toBe(false);
    expect(isAmbientBackground('dusk')).toBe(false);
    expect(isAmbientBackground(undefined)).toBe(false);

    expect(isValidAmbientFluidMode('off')).toBe(true);
    expect(isValidAmbientFluidMode('info')).toBe(true);
    expect(isValidAmbientFluidMode('all')).toBe(true);
    expect(isValidAmbientFluidMode('invalid')).toBe(false);

    expect(normalizeBaseBackgroundStyle('default')).toBe('default');
    expect(normalizeBaseBackgroundStyle('slate')).toBe('slate');
    expect(normalizeBaseBackgroundStyle('ambient-fluid')).toBe('default');

    expect(resolveLegacyAmbientFluidMode('default', false)).toBe('off');
    expect(resolveLegacyAmbientFluidMode('slate', true)).toBe('info');
    expect(resolveLegacyAmbientFluidMode('ambient-fluid', false)).toBe('all');
    expect(resolveLegacyAmbientFluidMode('ambient-fluid', true)).toBe('info');

    expect(resolveAmbientFluidMode('off', 'ambient-fluid')).toBe('off');
    expect(resolveAmbientFluidMode('info', 'slate')).toBe('info');
    expect(resolveAmbientFluidMode('all', 'default')).toBe('all');
    expect(resolveAmbientFluidMode(undefined, 'ambient-fluid')).toBe('all');
    expect(resolveAmbientFluidMode(undefined, 'slate')).toBe('off');

    expect(resolveAppBackgroundStyle('default', 'off')).toBe('default');
    expect(resolveAppBackgroundStyle('default', 'info')).toBe('default');
    expect(resolveAppBackgroundStyle('slate', 'info')).toBe('slate');
    expect(resolveAppBackgroundStyle('slate', 'all')).toBe('ambient-fluid');
    expect(resolveAppBackgroundStyle('ambient-fluid', 'off')).toBe('default');
    expect(resolveAppBackgroundStyle('ambient-fluid', 'info')).toBe('default');
    expect(resolveAppBackgroundStyle('ambient-fluid', 'all')).toBe(
      'ambient-fluid',
    );

    expect(isInfoAmbientFluidEnabled('off')).toBe(false);
    expect(isInfoAmbientFluidEnabled('info')).toBe(true);
    expect(isInfoAmbientFluidEnabled('all')).toBe(true);

    // Ambient Fluid uses artwork primary + secondary (or defaults without artwork)
    const fluidDefault = resolveAmbientBackdrop('ambient-fluid', 'dark', DEFAULT_SEED);
    expect(fluidDefault.primaryGlow).toBe(DEFAULT_AMBIENT_FLUID_SEED);
    expect(fluidDefault.secondaryGlow).toBe(DEFAULT_AMBIENT_FLUID_SECONDARY);

    const fluidArtwork = resolveAmbientBackdrop('ambient-fluid', 'dark', DEFAULT_SEED, {
      primary: '#E07A3D',
      secondary: '#2E6F78',
      muted: '#1A2428',
    });
    expect(fluidArtwork.primaryGlow).toBe('#E07A3D');
    expect(fluidArtwork.secondaryGlow).toBe('#2E6F78');
    expect(isLightHex(fluidArtwork.baseColor)).toBe(false);

    const fluidArtworkRoles = createAmbientSurfaceRoles(fluidArtwork);
    expect(isLightHex(fluidArtworkRoles.onBackground)).toBe(true);
    expect(isLightHex(fluidArtworkRoles.onSurface)).toBe(true);
    expect(fluidArtworkRoles.onPrimary).toBeTruthy();

    const fluidSingleArtwork = resolveAmbientBackdrop('ambient-fluid', 'light', DEFAULT_SEED, {
      primary: '#E07A3D',
      secondary: '#2E6F78',
    });
    expect(isLightHex(fluidSingleArtwork.baseColor)).toBe(true);
    expect(fluidSingleArtwork.ctaText).toBe('#FFFFFF');
    const fluidLightRoles = createAmbientSurfaceRoles(fluidSingleArtwork);
    expect(isLightHex(fluidLightRoles.onBackground)).toBe(false);
  });

  it('extracts two distinct artwork tones and synthesizes complementary partner when hues collide', () => {
    const dual = selectAmbientPalette({
      platform: 'android',
      vibrant: '#D97B34',
      darkMuted: '#2B5B63',
      muted: '#4A5255',
      darkVibrant: '#6E3E26',
      lightVibrant: '#F3B47C',
      lightMuted: '#B2C4C7',
      dominant: '#3B281E',
      average: '#524944',
    } as any);
    expect(dual).toBeDefined();
    expect(dual?.primary).toBe('#D97B34');
    expect(dual?.secondary).toBe('#2B5B63');
    expect(
      hueDistance(getHexHue(dual!.primary), getHexHue(dual!.secondary)),
    ).toBeGreaterThanOrEqual(25);

    // Same-hue monochrome candidates synthesize an analogous secondary tone
    const mono = selectAmbientPalette({
      platform: 'android',
      vibrant: '#D97B34',
      darkMuted: '#613C24',
      muted: '#7D5135',
      darkVibrant: '#6E442A',
      lightVibrant: '#E5B28D',
      lightMuted: '#C59A78',
      dominant: '#754D32',
      average: '#6E4A33',
    } as any);
    expect(mono).toBeDefined();
    expect(mono?.primary).toBe('#D97B34');
    expect(
      hueDistance(getHexHue(mono!.primary), getHexHue(mono!.secondary)),
    ).toBeGreaterThanOrEqual(25);
  });
});
