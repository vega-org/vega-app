export const MAX_PLAYER_VOLUME = 4;

export const getVolumeIndicatorFill = (level: number, maximum: number) => ({
  normal: Math.max(0, Math.min(1, level)),
  boost: maximum > 1 ? Math.max(0, Math.min(1, (level - 1) / (maximum - 1))) : 0,
});

export const getVolumeIndicatorColor = (level: number) => {
  const percent = Math.round(level * 100);
  if (percent >= 300) return '#FF6B6B';
  if (percent >= 200) return '#FF983D';
  if (percent > 100) return '#FFD54F';
  return 'white';
};

/** System volume stays capped at 100%; only the local player gets extra gain. */
export const getPlayerVolumeLevels = (value: number, maximum: number) => {
  const level =
    Math.round(
      Math.max(0, Math.min(maximum, Number.isFinite(value) ? value : 0)) * 100,
    ) / 100;
  return {level, system: Math.min(1, level), boost: Math.max(1, level)};
};
