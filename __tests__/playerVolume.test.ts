import {getPlayerVolumeLevels, getVolumeIndicatorColor, getVolumeIndicatorFill, MAX_PLAYER_VOLUME} from '../src/lib/playerVolume';

describe('local player volume boost', () => {
  it('fills normal volume by 100% and overlays only the extra gain', () => {
    expect(getVolumeIndicatorFill(0.5, 4)).toEqual({normal: 0.5, boost: 0});
    expect(getVolumeIndicatorFill(1, 4)).toEqual({normal: 1, boost: 0});
    expect(getVolumeIndicatorFill(2.5, 4)).toEqual({normal: 1, boost: 0.5});
    expect(getVolumeIndicatorFill(4, 4)).toEqual({normal: 1, boost: 1});
    expect(getVolumeIndicatorFill(1, 1)).toEqual({normal: 1, boost: 0});
  });

  it('changes the indicator at the displayed boost thresholds', () => {
    expect(getVolumeIndicatorColor(1)).toBe('white');
    expect(getVolumeIndicatorColor(1.01)).toBe('#FFD54F');
    expect(getVolumeIndicatorColor(1.99)).toBe('#FFD54F');
    expect(getVolumeIndicatorColor(2)).toBe('#FF983D');
    expect(getVolumeIndicatorColor(2.99)).toBe('#FF983D');
    expect(getVolumeIndicatorColor(3)).toBe('#FF6B6B');
    expect(getVolumeIndicatorColor(MAX_PLAYER_VOLUME)).toBe('#FF6B6B');
  });

  it('uses system volume below 100% without attenuating twice', () => {
    expect(getPlayerVolumeLevels(0.45, MAX_PLAYER_VOLUME)).toEqual({level: 0.45, system: 0.45, boost: 1});
    expect(getPlayerVolumeLevels(0, MAX_PLAYER_VOLUME)).toEqual({level: 0, system: 0, boost: 1});
  });

  it('keeps system volume at 100% while amplifying up to 400%', () => {
    expect(getPlayerVolumeLevels(1.5, MAX_PLAYER_VOLUME)).toEqual({level: 1.5, system: 1, boost: 1.5});
    expect(getPlayerVolumeLevels(3, MAX_PLAYER_VOLUME)).toEqual({level: 3, system: 1, boost: 3});
    expect(getPlayerVolumeLevels(5, MAX_PLAYER_VOLUME)).toEqual({level: 4, system: 1, boost: 4});
  });

  it('caps both controls at 100% when boosting is disabled or unsupported', () => {
    expect(getPlayerVolumeLevels(1.8, 1)).toEqual({level: 1, system: 1, boost: 1});
  });

  it('handles invalid input and rounds gesture noise to percentage steps', () => {
    expect(getPlayerVolumeLevels(NaN, 2)).toEqual({level: 0, system: 0, boost: 1});
    expect(getPlayerVolumeLevels(-1, 2)).toEqual({level: 0, system: 0, boost: 1});
    expect(getPlayerVolumeLevels(1.23456, 2).level).toBe(1.23);
  });
});
