export const MIN_EXTRA_DIM_BRIGHTNESS = -0.75;

export const getBrightnessIndicatorColor = (level: number) => {
  const percent = Math.round(level * 100);
  if (percent <= -50) return '#42A5F5';
  if (percent < 0) return '#64B5F6';
  return 'white';
};

/** Hardware brightness stays >= 0; negative levels dim via a translucent overlay. */
export const getPlayerBrightnessLevels = (value: number, minimum: number) => {
  const min = Math.min(0, Math.max(MIN_EXTRA_DIM_BRIGHTNESS, minimum));
  const level =
    Math.round(
      Math.max(min, Math.min(1, Number.isFinite(value) ? value : 0)) * 100,
    ) / 100;
  return {
    level,
    system: Math.max(0, level),
    dimOpacity: Math.max(0, -level),
  };
};
