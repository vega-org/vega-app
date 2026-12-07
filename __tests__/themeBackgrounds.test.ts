import {describe, expect, it} from '@jest/globals';
import {
  isValidBackgroundPresetId,
  resolveThemeBackground,
  THEME_BACKGROUND_PRESETS,
} from '../src/theme/backgrounds';
import {buildDetailPalette} from '../src/theme/detailPalette';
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
    for (const label of ['Theme mode', 'Background style']) {
      expect(
        searchSettings(label, {isTV: false, isPlayStore: true, isIOS: true}),
      ).toContainEqual(expect.objectContaining({label, route: 'Appearance'}));
      expect(
        searchSettings(label, {isTV: true, isPlayStore: false, isIOS: false}),
      ).toContainEqual(expect.objectContaining({label, route: 'Appearance'}));
    }
  });
});
