import {fallbackPalette} from '../theme/M3PaletteContext';
import type {MaterialColors} from '../theme/colors';
import {createCoherentAccentRoles, DEFAULT_SEED} from '../theme/seeds';

export const isDynamicColorAvailable = false;

export const getMaterialColors = ({
  scheme,
  seedColor,
}: {
  scheme: string;
  seedColor?: string;
}): MaterialColors => {
  const resolvedScheme = scheme === 'light' ? 'light' : 'dark';
  return {
    ...fallbackPalette,
    ...createCoherentAccentRoles(seedColor || DEFAULT_SEED, resolvedScheme),
  };
};
