import {NativeModules} from 'react-native';

// Used when the native module is missing: a low-end phone.
const FALLBACK_HEAP_LIMIT_MB = 192;
const FALLBACK_TOTAL_RAM_MB = 2048;

const readNative = (name: 'heapLimitMB' | 'totalRamMB', fallback: number) => {
  const module = NativeModules.VegaDeviceMemory;
  const getter = name === 'heapLimitMB' ? 'getHeapLimitMB' : 'getTotalRamMB';
  let value: unknown;
  try {
    // Bridgeless interop exposes module constants through getConstants();
    // the sync method covers builds where constants are not forwarded.
    value =
      module?.[name] ?? module?.getConstants?.()?.[name] ?? module?.[getter]?.();
  } catch {}
  return typeof value === 'number' && value > 0 ? value : fallback;
};

/** The app's Java heap limit in MB (includes largeHeap). */
export const getHeapLimitMB = () =>
  readNative('heapLimitMB', FALLBACK_HEAP_LIMIT_MB);

/** Total device RAM in MB. */
export const getTotalRamMB = () =>
  readNative('totalRamMB', FALLBACK_TOTAL_RAM_MB);
