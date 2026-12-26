import {Avatar, Style, type StyleDefinition, type StyleOptions} from '@dicebear/core/lite';
import {
  ANIMATED_DICEBEAR_STYLE_IDS,
  DEFAULT_DICEBEAR_STYLE,
  DICEBEAR_STYLE_IDS,
  PRESET_ICON_IDS,
  type AnimatedDiceBearStyleId,
  type DiceBearStyleId,
  type LegacyPresetIconId,
  type PresetIconId,
} from './types';

export const DICEBEAR_SEED_MAX_LENGTH = 48;
export const DICEBEAR_SEED_REGEX = /^[a-zA-Z0-9._ -]{1,48}$/;

export interface DiceBearStyleOption {
  id: DiceBearStyleId;
  label: string;
  animated: boolean;
}

export const ANIMATED_DICEBEAR_STYLE_OPTIONS: ReadonlyArray<DiceBearStyleOption> = [
  {id: 'critters', label: 'Critters', animated: true},
  {id: 'cats', label: 'Cats', animated: true},
  {id: 'dogs', label: 'Dogs', animated: true},
  {id: 'planets', label: 'Planets', animated: true},
  {id: 'voxel-bot', label: 'Voxel Bot', animated: true},
  {id: 'moods', label: 'Moods', animated: true},
  {id: 'thumbs', label: 'Thumbs', animated: true},
  {id: 'shapes', label: 'Shapes', animated: true},
];

export const STATIC_DICEBEAR_STYLE_OPTIONS: ReadonlyArray<DiceBearStyleOption> = [
  {id: 'bottts-neutral', label: 'Bottts', animated: false},
  {id: 'fun-emoji', label: 'Emoji', animated: false},
  {id: 'dylan', label: 'Dylan', animated: false},
  {id: 'lorelei-neutral', label: 'Lorelei', animated: false},
  {id: 'micah', label: 'Micah', animated: false},
  {id: 'pixel-art', label: 'Pixel Art', animated: false},
];

export const DICEBEAR_STYLE_OPTIONS: ReadonlyArray<DiceBearStyleOption> = [
  ...ANIMATED_DICEBEAR_STYLE_OPTIONS,
  ...STATIC_DICEBEAR_STYLE_OPTIONS,
];

export interface PresetIconDefinition {
  id: PresetIconId;
  style: DiceBearStyleId;
  seed: string;
  label: string;
}

export const PRESET_ICONS: readonly PresetIconDefinition[] = [
  {id: 'thumbs:orbit', style: 'thumbs', seed: 'orbit', label: 'Orbit'},
  {id: 'critters:nova', style: 'critters', seed: 'nova', label: 'Nova'},
  {id: 'cats:luna', style: 'cats', seed: 'luna', label: 'Luna'},
  {id: 'dogs:buddy', style: 'dogs', seed: 'buddy', label: 'Buddy'},
  {id: 'planets:vega', style: 'planets', seed: 'vega', label: 'Vega'},
  {id: 'voxel-bot:spark', style: 'voxel-bot', seed: 'spark', label: 'Spark'},
  {id: 'moods:sunny', style: 'moods', seed: 'sunny', label: 'Sunny'},
  {id: 'shapes:prism', style: 'shapes', seed: 'prism', label: 'Prism'},
  {id: 'bottts-neutral:nova', style: 'bottts-neutral', seed: 'nova', label: 'Bottts'},
  {id: 'fun-emoji:sunny', style: 'fun-emoji', seed: 'sunny', label: 'Emoji'},
  {id: 'dylan:echo', style: 'dylan', seed: 'echo', label: 'Echo'},
  {id: 'micah:atlas', style: 'micah', seed: 'atlas', label: 'Atlas'},
];

export const LEGACY_PRESET_TO_DICEBEAR: Record<LegacyPresetIconId, `${DiceBearStyleId}:${string}`> = {
  'vega-orbit': 'thumbs:orbit',
  'vega-nova': 'bottts-neutral:nova',
  'vega-eclipse': 'fun-emoji:sunny',
  'vega-prism': 'shapes:prism',
  'vega-comet': 'thumbs:comet',
  'vega-nebula': 'lorelei-neutral:luna',
  'vega-aurora': 'dylan:echo',
  'vega-pulse': 'bottts-neutral:spark',
  'vega-quasar': 'micah:atlas',
  'vega-zenith': 'dylan:kairo',
  'vega-horizon': 'pixel-art:pixel',
  'vega-starlight': 'micah:zephyr',
};

const PASTEL_BG_STYLES = new Set<DiceBearStyleId>(['lorelei-neutral', 'micah', 'pixel-art']);
const SOFT_PASTEL_BACKGROUNDS = ['#b6e3f4', '#c0aede', '#d1d4f9', '#ffd5dc', '#ffdfbf', '#e2f0cb'];
const SVG_CACHE_LIMIT = 128;
const svgCache = new Map<string, string>();

const styleInstanceCache = new Map<DiceBearStyleId, Style<unknown>>();

function loadStyleDefinition(style: DiceBearStyleId): StyleDefinition {
  switch (style) {
    case 'critters':
      return require('@dicebear/styles/critters.json') as StyleDefinition;
    case 'cats':
      return require('@dicebear/styles/cats.json') as StyleDefinition;
    case 'dogs':
      return require('@dicebear/styles/dogs.json') as StyleDefinition;
    case 'planets':
      return require('@dicebear/styles/planets.json') as StyleDefinition;
    case 'voxel-bot':
      return require('@dicebear/styles/voxel-bot.json') as StyleDefinition;
    case 'moods':
      return require('@dicebear/styles/moods.json') as StyleDefinition;
    case 'thumbs':
      return require('@dicebear/styles/thumbs.json') as StyleDefinition;
    case 'shapes':
      return require('@dicebear/styles/shapes.json') as StyleDefinition;
    case 'bottts-neutral':
      return require('@dicebear/styles/bottts-neutral.json') as StyleDefinition;
    case 'fun-emoji':
      return require('@dicebear/styles/fun-emoji.json') as StyleDefinition;
    case 'dylan':
      return require('@dicebear/styles/dylan.json') as StyleDefinition;
    case 'lorelei-neutral':
      return require('@dicebear/styles/lorelei-neutral.json') as StyleDefinition;
    case 'micah':
      return require('@dicebear/styles/micah.json') as StyleDefinition;
    case 'pixel-art':
      return require('@dicebear/styles/pixel-art.json') as StyleDefinition;
  }
}

function getStyleInstance(style: DiceBearStyleId): Style<unknown> {
  const cached = styleInstanceCache.get(style);
  if (cached) {
    return cached;
  }
  const instance = new Style(loadStyleDefinition(style));
  styleInstanceCache.set(style, instance);
  return instance;
}

const MAX_AVATAR_URL_LENGTH = 2048;

export function isAnimatedDiceBearStyle(value: string): value is AnimatedDiceBearStyleId {
  return (ANIMATED_DICEBEAR_STYLE_IDS as readonly string[]).includes(value);
}

export function isDiceBearStyleId(value: string): value is DiceBearStyleId {
  return (DICEBEAR_STYLE_IDS as readonly string[]).includes(value);
}

export function sanitizeDiceBearSeed(raw: string): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9._ -]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, DICEBEAR_SEED_MAX_LENGTH)
    .trim();
  return cleaned || 'orbit';
}

export function makeDiceBearPresetId(style: DiceBearStyleId, seed: string): string {
  return `${style}:${sanitizeDiceBearSeed(seed)}`;
}

export function parseDiceBearPresetId(
  value?: string | null,
): {style: DiceBearStyleId; seed: string} {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed) {
    return {style: DEFAULT_DICEBEAR_STYLE, seed: 'orbit'};
  }
  const mapped = (LEGACY_PRESET_TO_DICEBEAR as Record<string, string | undefined>)[trimmed];
  const canonical = mapped ?? trimmed;
  const sep = canonical.indexOf(':');
  if (sep > 0) {
    const style = canonical.slice(0, sep);
    const seed = canonical.slice(sep + 1);
    if (isDiceBearStyleId(style)) {
      return {style, seed: sanitizeDiceBearSeed(seed)};
    }
  }
  return {style: DEFAULT_DICEBEAR_STYLE, seed: 'orbit'};
}

export function isPresetIconId(value: string): value is PresetIconId {
  return (PRESET_ICON_IDS as readonly string[]).includes(value);
}

export function isValidPresetIconValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 80) {
    return false;
  }
  if (Object.prototype.hasOwnProperty.call(LEGACY_PRESET_TO_DICEBEAR, trimmed)) {
    return true;
  }
  const sep = trimmed.indexOf(':');
  if (sep <= 0) {
    return false;
  }
  const style = trimmed.slice(0, sep);
  const seed = trimmed.slice(sep + 1).trim();
  if (!isDiceBearStyleId(style) || seed.includes(':')) {
    return false;
  }
  return DICEBEAR_SEED_REGEX.test(seed);
}

export function generateRandomDiceBearSeed(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

export function getDiceBearSvg(
  presetId?: string | null,
  opts?: {animated?: boolean; respectReducedMotion?: boolean},
): string {
  const {style, seed} = parseDiceBearPresetId(presetId);
  const anim = Boolean(opts?.animated && isAnimatedDiceBearStyle(style));
  const rm = opts?.respectReducedMotion ?? true;
  const cacheKey = `${style}:${seed}:${anim ? 1 : 0}:${rm ? 1 : 0}`;
  const cached = svgCache.get(cacheKey);
  if (cached) {
    return cached;
  }
  const options: StyleOptions<unknown> = {
    seed,
    ...(PASTEL_BG_STYLES.has(style) ? {backgroundColor: SOFT_PASTEL_BACKGROUNDS} : {}),
    ...(anim ? {animation: true, animationRespectReducedMotion: rm} : {}),
  };
  const svg = new Avatar(getStyleInstance(style), options).toString();
  if (svgCache.size >= SVG_CACHE_LIMIT) {
    const oldestKey = svgCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgCache.delete(oldestKey);
    }
  }
  svgCache.set(cacheKey, svg);
  return svg;
}

export function buildAnimatedAvatarHtml(svg: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;overflow:hidden}div{width:100%;height:100%;border-radius:50%;overflow:hidden;line-height:0}svg{width:100%;height:100%;display:block}</style></head><body><div>${svg}</div></body></html>`;
}

function isPrivateOrLoopbackIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || !parts.every(p => /^\d{1,3}$/.test(p))) {
    return false;
  }
  const nums = parts.map(Number);
  if (nums.some(n => n > 255)) return true;
  const [a, b] = nums;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isDisallowedIpv6(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (!clean.includes(':')) return false;
  if (clean === '::' || clean === '::1') return true;
  if (clean.startsWith('fc') || clean.startsWith('fd')) return true;
  if (/^fe[89ab]/i.test(clean)) return true;
  if (clean.startsWith('::ffff:') || clean.startsWith('0:0:0:0:0:ffff:')) return true;
  if (clean.startsWith('ff')) return true;
  return false;
}

export function validatePublicHttpsUrl(
  raw: string,
  maxLength = MAX_AVATAR_URL_LENGTH,
): {ok: true; url: string} | {ok: false; reason: string} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {ok: false, reason: 'URL cannot be empty'};
  }
  if (trimmed.length > maxLength) {
    return {ok: false, reason: `URL exceeds ${maxLength} characters`};
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {ok: false, reason: 'Enter a valid HTTPS URL'};
  }
  if (parsed.protocol !== 'https:') {
    return {ok: false, reason: 'URL must use https://'};
  }
  if (parsed.username || parsed.password) {
    return {ok: false, reason: 'URL must not contain embedded credentials'};
  }
  const lower = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !lower ||
    lower === 'localhost' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    isDisallowedIpv6(lower) ||
    isPrivateOrLoopbackIpv4(lower)
  ) {
    return {ok: false, reason: 'URL host must be a public address'};
  }
  return {ok: true, url: parsed.toString()};
}

export function validatePublicAvatarUrl(
  raw: string,
): {ok: true; url: string} | {ok: false; reason: string} {
  return validatePublicHttpsUrl(raw, MAX_AVATAR_URL_LENGTH);
}

export async function computeGravatarUrl(verifiedEmail: string): Promise<string> {
  const Crypto = require('expo-crypto') as typeof import('expo-crypto');
  const normalized = verifiedEmail.trim().toLowerCase();
  const digest = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    normalized,
  );
  return `https://gravatar.com/avatar/${digest.toLowerCase()}?s=256&d=404`;
}
