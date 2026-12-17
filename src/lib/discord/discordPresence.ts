import {NativeModules, Platform} from 'react-native';
import {parseEpisodeName} from '../localContent/model';
import {isAdultProvider} from '../providers/adultProvider';
import {settingsStorage} from '../storage';

type NativePresence = {
  setActivity(data: Record<string, string | number | null>): Promise<boolean>;
  clearActivity(): Promise<boolean>;
};

const native: NativePresence | undefined =
  Platform.OS === 'android' ? NativeModules.VegaDiscordPresence : undefined;

/** Vega's official Discord application icon served from Discord's public CDN. */
export const DISCORD_LARGE_IMAGE =
  'https://cdn.discordapp.com/app-icons/1583006561654022216/4c017bf292adf95ef593352622d5b655.png?size=512';

export const DISCORD_BUTTON_LABEL = 'Get Vega';
export const DISCORD_BUTTON_URL = 'https://vega-app.in';

/** True when this build includes the Discord Social SDK. */
export const isDiscordPresenceSupported = (): boolean => Boolean(native);

export type DiscordPresencePayload = {
  details: string;
  state: string | null;
  largeImage: string;
  largeText: string | null;
  smallImage: string | null;
  smallText: string | null;
  buttonLabel: string | null;
  buttonUrl: string | null;
  startSeconds: number | null;
  endSeconds: number | null;
};

export type WatchingPresence = {
  providerValue?: string;
  title?: string;
  seasonTitle?: string;
  episodeTitle?: string;
  posterUrl?: string;
  mediaType?: string;
  isLive?: boolean;
  paused?: boolean;
  /** Seconds. */
  positionSeconds?: number;
  durationSeconds?: number;
  playbackRate?: number;
};

const MAX_DISCORD_TEXT = 128;
const MAX_DISCORD_IMAGE = 300;
const BARE_LEADING_NUMBER_PATTERN = /^\s*(\d{1,4})(?:\s*$|[ .:_-](?!\d))/;
const SEASON_PATTERN = /(?:^|[^a-z0-9])(?:season[ ._-]*|s)(\d{1,3})(?!\d)/i;
const SEASON_ONLY_PATTERN = /^\s*(\d{1,3})\s*$/;
const EPISODE_PREFIX_PATTERN =
  /^(?:(?:season[ ._-]*\d{1,3}[ ._-]+)?(?:s\d{1,3}[ ._-]*e\d{1,4}|\d{1,3}x\d{1,4}|(?:episode|ep\.?|e)[ ._-]*\d{1,4})|\d{1,4})(?:\s*[.\s·•:\-–—]+\s*|\s+|$)/i;

let playerActive = false;
let lastStaticKey = '';
let lastEndSeconds: number | null = null;

/** Clamps text to Discord's 2..128 character bounds (or null if empty). */
export function normalizeDiscordText(value?: string | null): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  const bounded =
    trimmed.length > MAX_DISCORD_TEXT
      ? `${trimmed.slice(0, MAX_DISCORD_TEXT - 1).trimEnd()}…`
      : trimmed;
  return bounded.length === 1 ? `${bounded}\u200b` : bounded;
}

/** Uses the HTTPS title poster when valid, not a placeholder, and within 300 chars. */
export function resolvePosterImage(posterUrl?: string | null): string {
  const trimmed = posterUrl?.trim();
  if (
    trimmed &&
    /^https:\/\//i.test(trimmed) &&
    !/^https:\/\/placehold\.jp\//i.test(trimmed) &&
    trimmed.length <= MAX_DISCORD_IMAGE
  ) {
    return trimmed;
  }
  return DISCORD_LARGE_IMAGE;
}

/**
 * Extracts a clean episode name and compact S#E# code for Discord's 2nd and 3rd lines
 * (matching Crunchyroll-style "Mastermind" + "S3E115" under "Black Clover").
 */
export function parseWatchingEpisode(
  episodeTitle?: string,
  seasonTitle?: string,
  mediaType?: string,
): {state: string | null; largeText: string | null} {
  if (mediaType === 'movie') {
    return {state: 'Movie', largeText: null};
  }
  const rawEpisode = episodeTitle?.trim() || '';
  const rawSeason = seasonTitle?.trim() || '';
  const parsed = parseEpisodeName(rawEpisode, rawSeason);

  let season = parsed.season;
  if (season === undefined && rawSeason) {
    const seasonMatch =
      rawSeason.match(SEASON_PATTERN) || rawSeason.match(SEASON_ONLY_PATTERN);
    if (seasonMatch) season = Number(seasonMatch[1]);
  }
  if (season === undefined && rawEpisode) {
    const episodeSeasonMatch = rawEpisode.match(SEASON_PATTERN);
    if (episodeSeasonMatch) season = Number(episodeSeasonMatch[1]);
  }

  let episode = parsed.episode;
  if (episode === undefined && rawEpisode) {
    const bareMatch = rawEpisode.match(BARE_LEADING_NUMBER_PATTERN);
    if (bareMatch) episode = Number(bareMatch[1]);
  }

  const episodeCode =
    season !== undefined && episode !== undefined
      ? `S${season}E${episode}`
      : episode !== undefined
        ? `Episode ${episode}`
        : season !== undefined
          ? `Season ${season}`
          : null;

  const cleanName = rawEpisode
    ? rawEpisode.replace(EPISODE_PREFIX_PATTERN, '').trim()
    : '';

  if (cleanName && episodeCode) {
    return {state: cleanName, largeText: episodeCode};
  }
  if (cleanName) {
    return {state: cleanName, largeText: null};
  }
  if (episodeCode) {
    return {state: episodeCode, largeText: null};
  }
  return {state: rawEpisode || null, largeText: null};
}

export function buildExploringPayload(): DiscordPresencePayload {
  return {
    details: 'Exploring',
    state: null,
    largeImage: DISCORD_LARGE_IMAGE,
    largeText: null,
    smallImage: null,
    smallText: null,
    buttonLabel: DISCORD_BUTTON_LABEL,
    buttonUrl: DISCORD_BUTTON_URL,
    startSeconds: null,
    endSeconds: null,
  };
}

export function buildWatchingPayload(
  input: WatchingPresence,
  showDetails: boolean,
  nowSeconds = Math.floor(Date.now() / 1000),
): DiscordPresencePayload {
  if (!showDetails) {
    return {
      details: 'Watching',
      state: null,
      largeImage: DISCORD_LARGE_IMAGE,
      largeText: null,
      smallImage: null,
      smallText: null,
      buttonLabel: DISCORD_BUTTON_LABEL,
      buttonUrl: DISCORD_BUTTON_URL,
      startSeconds: null,
      endSeconds: null,
    };
  }

  const parsed = parseWatchingEpisode(
    input.episodeTitle,
    input.seasonTitle,
    input.mediaType,
  );
  const rawState = input.paused
    ? parsed.state
      ? `Paused · ${parsed.state}`
      : 'Paused'
    : parsed.state;

  const largeImage = resolvePosterImage(input.posterUrl);
  const hasPoster = largeImage !== DISCORD_LARGE_IMAGE;

  const payload: DiscordPresencePayload = {
    details: normalizeDiscordText(input.title) ?? 'Watching Vega',
    state: normalizeDiscordText(rawState),
    largeImage,
    largeText: normalizeDiscordText(parsed.largeText),
    smallImage: hasPoster ? DISCORD_LARGE_IMAGE : null,
    smallText: hasPoster ? 'Vega' : null,
    buttonLabel: DISCORD_BUTTON_LABEL,
    buttonUrl: DISCORD_BUTTON_URL,
    startSeconds: null,
    endSeconds: null,
  };

  if (input.paused) {
    return payload;
  }

  if (input.isLive) {
    payload.startSeconds = nowSeconds;
    return payload;
  }

  const duration = input.durationSeconds ?? 0;
  const position = input.positionSeconds ?? 0;
  const rate =
    input.playbackRate && input.playbackRate > 0 ? input.playbackRate : 1;
  if (duration > 0 && position >= 0 && position < duration) {
    payload.startSeconds = Math.floor(nowSeconds - position / rate);
    payload.endSeconds = Math.floor(nowSeconds + (duration - position) / rate);
  }
  return payload;
}

async function publishPayload(payload: DiscordPresencePayload): Promise<void> {
  if (!native) return;
  const staticKey = JSON.stringify([
    payload.details,
    payload.state,
    payload.largeImage,
    payload.largeText,
    payload.smallImage,
    payload.smallText,
    payload.buttonLabel,
    payload.buttonUrl,
    payload.startSeconds !== null,
    payload.endSeconds !== null,
  ]);
  const endSeconds =
    typeof payload.endSeconds === 'number' ? payload.endSeconds : null;
  if (
    staticKey === lastStaticKey &&
    (endSeconds === null ||
      (lastEndSeconds !== null && Math.abs(endSeconds - lastEndSeconds) <= 3))
  ) {
    return;
  }
  lastStaticKey = staticKey;
  lastEndSeconds = endSeconds;
  try {
    const ok = await native.setActivity(payload);
    if (!ok) {
      lastStaticKey = '';
      lastEndSeconds = null;
    }
  } catch {
    lastStaticKey = '';
    lastEndSeconds = null;
  }
}

export async function clearDiscordPresence(): Promise<void> {
  if (!native || !lastStaticKey) return;
  lastStaticKey = '';
  lastEndSeconds = null;
  try {
    await native.clearActivity();
  } catch {}
}

export const clearWatchingPresence = clearDiscordPresence;

export async function setExploringPresence(): Promise<void> {
  if (!native || playerActive) return;
  if (!settingsStorage.isDiscordPresenceEnabled()) {
    await clearDiscordPresence();
    return;
  }
  await publishPayload(buildExploringPayload());
}

/**
 * Publishes what the user is watching. NSFW providers are never sent: Vega
 * clears any status instead, not even generic "Watching" or "Exploring".
 */
export async function setWatchingPresence(input: WatchingPresence): Promise<void> {
  playerActive = true;
  if (!native) return;
  if (
    !settingsStorage.isDiscordPresenceEnabled() ||
    isAdultProvider(input.providerValue)
  ) {
    await clearDiscordPresence();
    return;
  }
  const payload = buildWatchingPayload(
    input,
    settingsStorage.isDiscordPresenceDetailsEnabled(),
  );
  await publishPayload(payload);
}

/**
 * Leaves player presence cleanly: restores Exploring while browsing in the
 * foreground if enabled, or clears when backgrounding or disabled.
 */
export async function leavePlayerPresence(appActive = true): Promise<void> {
  playerActive = false;
  if (!native) return;
  if (appActive && settingsStorage.isDiscordPresenceEnabled()) {
    await setExploringPresence();
    return;
  }
  await clearDiscordPresence();
}

export function __resetDiscordPresenceForTests(): void {
  playerActive = false;
  lastStaticKey = '';
  lastEndSeconds = null;
}
