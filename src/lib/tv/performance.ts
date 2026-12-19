import {getTotalRamMB} from '../deviceMemoryInfo';
import {isAndroidTV} from './constants';

// Read once, outside the card render path. The OS reserves part of physical
// RAM, so a 2 GB box normally reports slightly less than 2048 MiB.
export const isLowMemoryTV = isAndroidTV && getTotalRamMB() <= 2048;

// Let Android move directly to the focused child on constrained TVs.
// Leaving this unset elsewhere preserves the platform's scrolling policy.
export const tvScrollAnimationEnabled = isLowMemoryTV ? false : undefined;
