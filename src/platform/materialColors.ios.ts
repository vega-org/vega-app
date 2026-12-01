import {fallbackPalette} from '../theme/M3PaletteContext';
import {createCoherentAccentRoles, DEFAULT_SEED} from '../theme/seeds';
export const isDynamicColorAvailable = false;
export const getMaterialColors = ({seedColor}: {scheme: string; seedColor?: string}) => ({...fallbackPalette, ...createCoherentAccentRoles(seedColor || DEFAULT_SEED)});
