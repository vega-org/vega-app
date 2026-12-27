import {
  getBrightnessIndicatorColor,
  getPlayerBrightnessLevels,
  MIN_EXTRA_DIM_BRIGHTNESS,
} from '../src/lib/playerBrightness';

describe('playerBrightness', () => {
  it('clamps hardware brightness to 0..1 when extra dimming is disabled', () => {
    expect(getPlayerBrightnessLevels(0.5, 0)).toEqual({
      level: 0.5,
      system: 0.5,
      dimOpacity: 0,
    });
    expect(getPlayerBrightnessLevels(-0.3, 0)).toEqual({
      level: 0,
      system: 0,
      dimOpacity: 0,
    });
    expect(getPlayerBrightnessLevels(1.5, 0)).toEqual({
      level: 1,
      system: 1,
      dimOpacity: 0,
    });
  });

  it('keeps hardware brightness at 0 and maps negative levels to dim opacity when enabled', () => {
    expect(
      getPlayerBrightnessLevels(-0.35, MIN_EXTRA_DIM_BRIGHTNESS),
    ).toEqual({
      level: -0.35,
      system: 0,
      dimOpacity: 0.35,
    });
    expect(
      getPlayerBrightnessLevels(-1.2, MIN_EXTRA_DIM_BRIGHTNESS),
    ).toEqual({
      level: MIN_EXTRA_DIM_BRIGHTNESS,
      system: 0,
      dimOpacity: -MIN_EXTRA_DIM_BRIGHTNESS,
    });
  });

  it('uses white for normal brightness and bluish shades for negative extra dimming', () => {
    expect(getBrightnessIndicatorColor(0.5)).toBe('white');
    expect(getBrightnessIndicatorColor(0)).toBe('white');
    expect(getBrightnessIndicatorColor(-0.01)).toBe('#64B5F6');
    expect(getBrightnessIndicatorColor(-0.49)).toBe('#64B5F6');
    expect(getBrightnessIndicatorColor(-0.5)).toBe('#42A5F5');
    expect(getBrightnessIndicatorColor(-0.75)).toBe('#42A5F5');
  });
});
