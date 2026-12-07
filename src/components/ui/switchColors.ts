import type {MaterialColors} from '../../theme/colors';
import {isLightHex} from '../../theme/seeds';

export function getSwitchColors(colors: MaterialColors, value: boolean) {
  const primaryIsLight = isLightHex(colors.primary);
  return {
    thumbColor: value
      ? primaryIsLight
        ? colors.primary
        : colors.onPrimary
      : colors.outline,
    trackColor: {
      false: colors.surfaceContainerHighest,
      true: primaryIsLight ? colors.primaryContainer : colors.primary,
    },
  };
}
