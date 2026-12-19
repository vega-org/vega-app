import {NativeModules} from 'react-native';
import {getHeapLimitMB, getTotalRamMB} from './deviceMemoryInfo';
import {BUFFER_LIMITS} from './storage';

// Both must match the react-native-video patch (RNVLoadControl).
// Share of the app's Java heap the buffers may use.
const BUFFER_HEAP_SHARE = 0.35;
// Share of total device RAM the buffers may use: 1/32 gives 64 MB on a 2 GB
// TV box and about 230 MB on an 8 GB phone.
const BUFFER_RAM_DIVISOR = 32;

export {getHeapLimitMB, getTotalRamMB};

/**
 * Largest forward + back buffer total the player will use on this device,
 * bounded by both the heap and total RAM, rounded down to the slider step.
 */
export const getSafeBufferTotalMB = (): number => {
  const step = BUFFER_LIMITS.step;
  const limitMB = Math.min(
    getHeapLimitMB() * BUFFER_HEAP_SHARE,
    getTotalRamMB() / BUFFER_RAM_DIVISOR,
    BUFFER_LIMITS.forwardMax + BUFFER_LIMITS.backMax,
  );
  const total = Math.floor(limitMB / step) * step;
  // Leave room for both sliders to have a range.
  return Math.max(total, BUFFER_LIMITS.forwardMin + 2 * step);
};

/** Trim Fresco bitmap/encoded memory caches around heavy playback transitions. */
export const trimImageMemoryCache = (clearAll = false): void => {
  try {
    NativeModules.VegaDeviceMemory?.trimImageMemoryCache?.(clearAll);
  } catch {}
};
