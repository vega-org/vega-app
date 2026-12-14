import {scheduleWhenIdle} from './performance/idleWork';
import {cache, getColors} from 'react-native-image-colors';
import {
  deriveComplementaryTone,
  getHexHue,
  hueDistance,
  type AmbientArtworkColors,
} from '../theme/ambientPalette';
import {mixHex, normalizeHex, type HexColor} from '../theme/seeds';
import {cacheStorage} from './storage/StorageService';

const IMAGE_COLOR_FALLBACK = '#FFFFFF';
const accentCache = new Map<string, Promise<string>>();
const inFlightExtractions = new Map<string, Promise<string | undefined>>();
const extractionCancels = new Set<() => void>();
let cacheGeneration = 0;

export const clearImageAccentCache = (): void => {
  cacheGeneration++;
  extractionCancels.forEach(cancel => cancel());
  extractionCancels.clear();
  accentCache.clear();
  inFlightExtractions.clear();
};

export const getCachedImageAccent = (cacheKey: string): string | undefined => {
  if (!cacheKey) return undefined;
  return cacheStorage.getString(`accent:${cacheKey}`);
};

export const getCachedAmbientPalette = (
  cacheKey: string,
): AmbientArtworkColors | undefined => {
  if (!cacheKey) return undefined;
  const raw = cacheStorage.getString(`ambient-palette:${cacheKey}`);
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw) as Partial<AmbientArtworkColors>;
    const primary = normalizeHex(parsed.primary);
    const secondary = normalizeHex(parsed.secondary);
    if (!primary || !secondary) return undefined;
    const muted = normalizeHex(parsed.muted);
    return muted ? {primary, secondary, muted} : {primary, secondary};
  } catch {
    return undefined;
  }
};

export const scoreHexColor = (hex?: string): number => {
  if (!hex || typeof hex !== 'string') return -1;
  const clean = hex.trim();
  if (!clean.startsWith('#') || clean.length < 7) return -1;
  if (clean.toUpperCase() === IMAGE_COLOR_FALLBACK.toUpperCase()) return -1;

  const red = parseInt(clean.slice(1, 3), 16);
  const green = parseInt(clean.slice(3, 5), 16);
  const blue = parseInt(clean.slice(5, 7), 16);
  if (isNaN(red) || isNaN(green) || isNaN(blue)) return -1;

  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const saturation = max ? (max - min) / max : 0;
  const brightness = max / 255;

  // Filter out dark muddy colors, near-white washed out colors, or gray/monochrome
  if (brightness < 0.14 || brightness > 0.96 || saturation < 0.12) {
    return -1;
  }

  // Exact desktop weighting: high saturation + target brightness ~0.62
  return 1 + saturation * 5 + (1 - Math.abs(brightness - 0.62)) * 3;
};

export const selectImageAccent = (
  imageColors: Awaited<ReturnType<typeof getColors>>,
): string | undefined => {
  let rawCandidates: (string | undefined)[] = [];

  if (imageColors.platform === 'android') {
    rawCandidates = [
      imageColors.vibrant,
      imageColors.dominant,
      imageColors.darkVibrant,
      imageColors.lightVibrant,
      imageColors.muted,
      imageColors.darkMuted,
      imageColors.lightMuted,
      imageColors.average,
    ];
  } else if (imageColors.platform === 'ios') {
    rawCandidates = [
      imageColors.primary,
      imageColors.secondary,
      imageColors.detail,
      imageColors.background,
    ];
  } else {
    rawCandidates = [
      (imageColors as any).vibrant,
      (imageColors as any).dominant,
      (imageColors as any).darkVibrant,
      (imageColors as any).lightVibrant,
      (imageColors as any).muted,
    ];
  }

  const validCandidates = rawCandidates.filter(
    (c): c is string =>
      typeof c === 'string' &&
      c.toUpperCase() !== IMAGE_COLOR_FALLBACK.toUpperCase(),
  );

  if (validCandidates.length === 0) return undefined;

  const scored = validCandidates
    .map(hex => ({hex, score: scoreHexColor(hex)}))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return scored[0].hex;
  }

  return validCandidates[0];
};

const isUsableAmbientSecondary = (hex: HexColor, primaryHue: number): boolean => {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const saturation = max ? (max - min) / max : 0;
  const brightness = max / 255;
  if (brightness < 0.1 || brightness > 0.94 || saturation < 0.08) {
    return false;
  }
  return hueDistance(getHexHue(hex), primaryHue) >= 25;
};

export const selectAmbientPalette = (
  imageColors: Awaited<ReturnType<typeof getColors>>,
): AmbientArtworkColors | undefined => {
  const rawPrimary = selectImageAccent(imageColors);
  const primary = normalizeHex(rawPrimary);
  if (!primary) return undefined;

  let secondaryPool: (string | undefined)[] = [];
  let mutedPool: (string | undefined)[] = [];

  if (imageColors.platform === 'android') {
    secondaryPool = [
      imageColors.darkMuted,
      imageColors.muted,
      imageColors.darkVibrant,
      imageColors.lightMuted,
      imageColors.dominant,
      imageColors.average,
      imageColors.vibrant,
      imageColors.lightVibrant,
    ];
    mutedPool = [imageColors.darkMuted, imageColors.darkVibrant, imageColors.muted];
  } else if (imageColors.platform === 'ios') {
    secondaryPool = [
      imageColors.secondary,
      imageColors.background,
      imageColors.detail,
      imageColors.primary,
    ];
    mutedPool = [imageColors.background, imageColors.detail];
  } else {
    secondaryPool = [
      (imageColors as any).darkMuted,
      (imageColors as any).muted,
      (imageColors as any).darkVibrant,
      (imageColors as any).secondary,
      (imageColors as any).background,
      (imageColors as any).lightMuted,
      (imageColors as any).dominant,
      (imageColors as any).average,
    ];
    mutedPool = [
      (imageColors as any).darkMuted,
      (imageColors as any).darkVibrant,
      (imageColors as any).muted,
    ];
  }

  const primaryHue = getHexHue(primary);
  let secondary: HexColor | undefined;
  for (const candidate of secondaryPool) {
    const normalized = normalizeHex(candidate);
    if (
      normalized &&
      normalized !== primary &&
      isUsableAmbientSecondary(normalized, primaryHue)
    ) {
      secondary = normalized;
      break;
    }
  }
  const resolvedSecondary = secondary ?? deriveComplementaryTone(primary);

  let muted: HexColor | undefined;
  for (const candidate of mutedPool) {
    const normalized = normalizeHex(candidate);
    if (normalized && normalized !== '#FFFFFF') {
      muted = normalized;
      break;
    }
  }

  return {
    primary,
    secondary: resolvedSecondary,
    muted: muted ?? mixHex(resolvedSecondary, '#000000', 0.55),
  };
};

export const extractImageAccent = async (
  imageUri: string,
  cacheKey: string,
  options?: {cacheOnly?: boolean},
): Promise<string | undefined> => {
  if (!imageUri) return undefined;

  // 1. Instant check from persistent MMKV cache
  const cachedAccent = getCachedImageAccent(cacheKey) || getCachedImageAccent(`image:${imageUri}`);
  if (cachedAccent) {
    return cachedAccent;
  }

  // 2. Deduplicate in-flight extractions for identical cacheKey
  const jobKey = options?.cacheOnly ? `cached-only:${cacheKey}` : cacheKey;
  const inFlight = inFlightExtractions.get(jobKey);
  if (inFlight) {
    return inFlight;
  }

  if (inFlightExtractions.size >= 128) return undefined;
  const generation = cacheGeneration;
  let cancelExtraction: () => void;
  const extractionPromise = new Promise<string | undefined>(resolve => {
    let resolved = false;
    const finish = (value: string | undefined) => {
      if (resolved) return;
      resolved = true;
      resolve(value);
    };
    // The UI can use its fallback after 3.5s, but the serialized native job
    // remains occupied until extraction actually ends. A timeout isn't cancel.
    const timeout = setTimeout(() => finish(undefined), 3500);
    const runExtraction = async (signal: AbortSignal) => {
      try {
        if (generation !== cacheGeneration || signal.aborted) return;
        const imageColors = await getColors(imageUri, {
          cache: false,
          fallback: IMAGE_COLOR_FALLBACK,
          key: cacheKey,
          pixelSpacing: 8,
          ...(options?.cacheOnly && {cacheOnly: true}),
        });
        if (generation !== cacheGeneration || signal.aborted) return;
        const accent = selectImageAccent(imageColors);
        if (accent) {
          cacheStorage.setString('accent:' + cacheKey, accent);
          cacheStorage.setString(`accent:image:${imageUri}`, accent);
          const ambientPalette = selectAmbientPalette(imageColors);
          if (ambientPalette) {
            const serialized = JSON.stringify(ambientPalette);
            cacheStorage.setString('ambient-palette:' + cacheKey, serialized);
            cacheStorage.setString(`ambient-palette:image:${imageUri}`, serialized);
          }
        } else {
          cache.removeItem(cacheKey);
        }
        finish(accent);
      } catch {
        cache.removeItem(cacheKey);
      } finally {
        clearTimeout(timeout);
        finish(undefined);
        extractionCancels.delete(cancelExtraction);
        if (inFlightExtractions.get(jobKey) === extractionPromise)
          inFlightExtractions.delete(jobKey);
      }
    };
    const cacheController = new AbortController();
    let cancelJob: () => void;
    if (options?.cacheOnly) {
      runExtraction(cacheController.signal);
      cancelJob = () => cacheController.abort();
    } else cancelJob = scheduleWhenIdle(runExtraction);
    cancelExtraction = () => {
      clearTimeout(timeout);
      cancelJob();
      finish(undefined);
    };
    extractionCancels.add(cancelExtraction);
  });
  inFlightExtractions.set(jobKey, extractionPromise);
  return extractionPromise;
};

export const extractImageAmbientPalette = async (
  imageUri: string,
  cacheKey: string,
  options?: {cacheOnly?: boolean},
): Promise<AmbientArtworkColors | undefined> => {
  if (!imageUri) return undefined;

  const cached =
    getCachedAmbientPalette(cacheKey) ||
    getCachedAmbientPalette(`image:${imageUri}`);
  if (cached) {
    return cached;
  }

  const extractedAccent = await extractImageAccent(imageUri, cacheKey, options);
  const extractedPalette =
    getCachedAmbientPalette(cacheKey) ||
    getCachedAmbientPalette(`image:${imageUri}`);
  if (extractedPalette) {
    return extractedPalette;
  }

  const primary = normalizeHex(extractedAccent);
  if (!primary) return undefined;

  const synthesized: AmbientArtworkColors = {
    primary,
    secondary: deriveComplementaryTone(primary),
    muted: mixHex(primary, '#000000', 0.65),
  };
  const serialized = JSON.stringify(synthesized);
  cacheStorage.setString(`ambient-palette:${cacheKey}`, serialized);
  cacheStorage.setString(`ambient-palette:image:${imageUri}`, serialized);
  return synthesized;
};

export const getImageAccent = (
  imageUri: string | undefined,
  fallback: string,
): Promise<string> => {
  if (!imageUri) {
    return Promise.resolve(fallback);
  }

  const cached = accentCache.get(imageUri);
  if (cached) {
    return cached;
  }

  const cacheKey = `shared-image-accent-v3:${imageUri}`;
  const accent = extractImageAccent(imageUri, cacheKey).then(extractedColor => {
    if (!extractedColor && accentCache.get(imageUri) === accent)
      accentCache.delete(imageUri);
    return extractedColor ? mixHex(extractedColor, '#FFFFFF', 0.35) : fallback;
  });

  accentCache.set(imageUri, accent);
  if (accentCache.size > 128)
    accentCache.delete(accentCache.keys().next().value!);
  return accent;
};
