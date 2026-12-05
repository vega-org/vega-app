import {fallbackPalette} from '../theme/M3PaletteContext';
import {createCoherentAccentRoles, DEFAULT_SEED} from '../theme/seeds';
export const isDynamicColorAvailable = false;
export const getMaterialColors = ({
  scheme,
  seedColor,
}: {
  scheme: string;
  seedColor?: string;
}) => {
  const resolvedScheme = scheme === 'light' ? 'light' : 'dark';
  return {
    ...fallbackPalette,
    ...createCoherentAccentRoles(seedColor || DEFAULT_SEED, resolvedScheme),
  };
};
