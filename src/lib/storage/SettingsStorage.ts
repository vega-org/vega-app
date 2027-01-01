import {Platform} from 'react-native';
import {isPlayStoreBuild} from '../appBuildConfig';
import {normalizePlayerControlStyle, PlayerControlStyle} from '../player/controlStyle';
import {mainStorage} from './StorageService';
import {SettingsKeys} from './settingsKeys';
import {normalizePlayerControlLayout, PlayerControlLayout, PlayerControlId, PLAYER_CONTROL_IDS} from '../player/controlLayout';
import {
  normalizeHiddenNavigationTabs,
  normalizeNavigationTabOrder,
  type HideableNavigationTabId,
  type NavigationTabId,
} from '../navigation/navigationTabs';
import {
  DownloadLocationConfig,
  getDownloadLocationDisplayValue,
  parseDownloadLocation,
  serializeDownloadLocation,
} from '../downloadLocation';
import {
  type AmbientFluidMode,
  type BackgroundPresetId,
  type BaseBackgroundPresetId,
  isAmbientBackground,
  isValidAmbientFluidMode,
  isValidBackgroundPresetId,
  normalizeBaseBackgroundStyle,
  resolveLegacyAmbientFluidMode,
} from '../../theme/backgrounds';

export {SettingsKeys};

/**
 * Storage keys for settings
 */
export type VerificationWindowPolicy = 'ask' | 'allow' | 'block';
export type UpdateChannel = 'stable' | 'beta' | 'internal';
export type ThemeMode = 'system' | 'dark' | 'light';

/**
 * Settings storage manager
 */
/**
 * Buffer size choices in MB. Size, not time: a minute of a 50 GB remux is far
 * bigger than a minute of a small encode. The patched native load control
 * enforces both caps (and never exceeds 35% of the app heap).
 */
export const BUFFER_LIMITS = {
  forwardMin: 16,
  forwardMax: 256,
  backMax: 128,
  step: 16,
} as const;
/** Connections one download may open; servers that refuse extra ones lower it. */
export const MIN_DOWNLOAD_CONNECTIONS = 1;
export const MAX_DOWNLOAD_CONNECTIONS = 16;
const DEFAULT_DOWNLOAD_CONNECTIONS = 4;

const isValidConnectionCount = (value: number | undefined): value is number =>
  Number.isInteger(value) &&
  (value as number) >= MIN_DOWNLOAD_CONNECTIONS &&
  (value as number) <= MAX_DOWNLOAD_CONNECTIONS;

/** Seek steps in seconds, from 5 to 90 in increments of 5. */
export const SEEK_INTERVAL_OPTIONS = [
  5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90,
] as const;
const DEFAULT_SEEK_INTERVAL = 10;

/** Seconds sought across one full-width horizontal swipe gesture. */
export const HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE = {
  min: 30,
  max: 900,
  step: 15,
  default: 120,
} as const;

const clampHorizontalSwipeSeekSeconds = (value: number | undefined): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE.default;
  }
  const {min, max, step} = HORIZONTAL_SWIPE_SEEK_SECONDS_RANGE;
  const snapped = Math.round(value / step) * step;
  return Math.max(min, Math.min(max, snapped));
};

const isValidSeekInterval = (value: number | undefined): value is number =>
  (SEEK_INTERVAL_OPTIONS as readonly number[]).includes(value as number);
/** Speeds offered by the player speed picker. */
export const PLAYBACK_SPEEDS = [
  0.25, 0.5, 0.75, 1.0, 1.25, 1.35, 1.5, 1.75, 2,
] as const;
export const PLAYBACK_SPEED_MIN = 0.25;
export const PLAYBACK_SPEED_MAX = 2;
export const PLAYBACK_SPEED_STEP = 0.05;
const DEFAULT_PLAYBACK_SPEED = 1.0;

/** Video fit modes in the order the player button cycles through them. */
export const PLAYER_RESIZE_MODES = [
  {mode: 'none', label: 'Fit'},
  {mode: 'cover', label: 'Cover'},
  {mode: 'stretch', label: 'Stretch'},
  {mode: 'contain', label: 'Contain'},
] as const;
export type PlayerResizeMode = (typeof PLAYER_RESIZE_MODES)[number]['mode'];
const DEFAULT_RESIZE_MODE: PlayerResizeMode = 'none';

const isPlayerResizeMode = (value: unknown): value is PlayerResizeMode =>
  PLAYER_RESIZE_MODES.some(option => option.mode === value);

const isAllowedPlaybackSpeed = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isFinite(value) &&
  value >= PLAYBACK_SPEED_MIN && value <= PLAYBACK_SPEED_MAX &&
  Math.abs(value / PLAYBACK_SPEED_STEP - Math.round(value / PLAYBACK_SPEED_STEP)) < 1e-6;

const DEFAULT_FORWARD_BUFFER_MB = 64;
const DEFAULT_BACK_BUFFER_MB = 0;

/** Rounds to the slider step and clamps; falls back for missing values. */
const clampBufferMB = (
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const stepped = Math.round(value / BUFFER_LIMITS.step) * BUFFER_LIMITS.step;
  return Math.min(Math.max(stepped, min), max);
};

export class SettingsStorage {
  getVerificationWindowPolicy(): VerificationWindowPolicy {
    const value = mainStorage.getString(SettingsKeys.VERIFICATION_WINDOWS);
    return value === 'allow' || value === 'block' ? value : 'ask';
  }

  setVerificationWindowPolicy(value: VerificationWindowPolicy): void {
    mainStorage.setString(SettingsKeys.VERIFICATION_WINDOWS, value);
  }

  isOpenVideosFromOtherAppsEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.OPEN_VIDEOS_FROM_OTHER_APPS, true);
  }

  setOpenVideosFromOtherAppsEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.OPEN_VIDEOS_FROM_OTHER_APPS, enabled);
  }

  isAlwaysCastMode(): boolean {
    return mainStorage.getBool(SettingsKeys.ALWAYS_CAST_MODE);
  }

  setAlwaysCastMode(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ALWAYS_CAST_MODE, enabled);
  }

  /**
   * Opt-in (off by default): when on, tapping a movie/episode first offers to
   * play a file from this device, and only loads online streams if the user
   * declines.
   */
  isAskLocalFileFirst(): boolean {
    return mainStorage.getBool(SettingsKeys.ASK_LOCAL_FILE_FIRST, false);
  }

  setAskLocalFileFirst(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ASK_LOCAL_FILE_FIRST, enabled);
  }

  /** Off: a torrent downloads only about a minute ahead of playback. */
  isTorrentFullDownload(): boolean {
    return isPlayStoreBuild() || mainStorage.getBool(SettingsKeys.TORRENT_FULL_DOWNLOAD, true);
  }

  setTorrentFullDownload(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.TORRENT_FULL_DOWNLOAD, enabled);
  }

  // The Play Store preference is local. Its presence records playback consent
  // even after the user turns P2P off. Backups contain only the GitHub setting.
  hasPlayStoreP2pConsent(): boolean {
    return mainStorage.hasKey(SettingsKeys.PLAY_STORE_P2P_ENABLED);
  }

  isTorrentEnabled(): boolean {
    if (Platform.OS === 'ios') {
      return false;
    }
    const key = isPlayStoreBuild()
      ? SettingsKeys.PLAY_STORE_P2P_ENABLED
      : SettingsKeys.TORRENT_ENABLED;
    return mainStorage.getBool(key, false);
  }

  setTorrentEnabled(enabled: boolean): void {
    if (isPlayStoreBuild()) {
      if (enabled || this.hasPlayStoreP2pConsent()) {
        mainStorage.setBool(SettingsKeys.PLAY_STORE_P2P_ENABLED, enabled);
      }
      return;
    }
    mainStorage.setBool(SettingsKeys.TORRENT_ENABLED, enabled);
  }

  isTorrentSeedingEnabled(): boolean {
    return isPlayStoreBuild() || mainStorage.getBool(SettingsKeys.TORRENT_SEEDING_ENABLED, true);
  }

  setTorrentSeedingEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.TORRENT_SEEDING_ENABLED, enabled);
  }

  isSyncEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.SYNC_ENABLED, true);
  }

  setSyncEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.SYNC_ENABLED, enabled);
  }

  // Theme settings
  getPrimaryColor(): string {
    return mainStorage.getString(SettingsKeys.PRIMARY_COLOR) || '#FFFFFF';
  }

  setPrimaryColor(color: string): void {
    mainStorage.setString(SettingsKeys.PRIMARY_COLOR, color);
  }

  getThemeMode(): ThemeMode {
    const mode = mainStorage.getString(SettingsKeys.THEME_MODE);
    return mode === 'system' || mode === 'light' || mode === 'dark'
      ? mode
      : 'dark';
  }

  setThemeMode(mode: ThemeMode): void {
    mainStorage.setString(SettingsKeys.THEME_MODE, mode);
  }

  getBackgroundStyle(): BaseBackgroundPresetId {
    const value = mainStorage.getString(SettingsKeys.THEME_BACKGROUND);
    return isValidBackgroundPresetId(value)
      ? normalizeBaseBackgroundStyle(value)
      : 'default';
  }

  setBackgroundStyle(style: BackgroundPresetId): void {
    if (isAmbientBackground(style)) {
      this.setAmbientFluidMode('all');
      return;
    }
    const storedStyle = mainStorage.getString(SettingsKeys.THEME_BACKGROUND);
    const storedMode = mainStorage.getString(SettingsKeys.AMBIENT_FLUID_MODE);
    if (
      isAmbientBackground(storedStyle) &&
      !isValidAmbientFluidMode(storedMode)
    ) {
      this.setAmbientFluidMode(this.getAmbientFluidMode());
    }
    mainStorage.setString(SettingsKeys.THEME_BACKGROUND, style);
  }

  getAmbientFluidMode(): AmbientFluidMode {
    const mode = mainStorage.getString(SettingsKeys.AMBIENT_FLUID_MODE);
    if (isValidAmbientFluidMode(mode)) {
      return mode;
    }
    return resolveLegacyAmbientFluidMode(
      mainStorage.getString(SettingsKeys.THEME_BACKGROUND),
      mainStorage.getBool(SettingsKeys.AMBIENT_FLUID_INFO_ONLY, false),
    );
  }

  setAmbientFluidMode(mode: AmbientFluidMode): void {
    mainStorage.setString(SettingsKeys.AMBIENT_FLUID_MODE, mode);
    mainStorage.setBool(SettingsKeys.AMBIENT_FLUID_INFO_ONLY, mode === 'info');
  }

  isCustomTheme(): boolean {
    return mainStorage.getBool(SettingsKeys.IS_CUSTOM_THEME);
  }

  setCustomTheme(isCustom: boolean): void {
    mainStorage.setBool(SettingsKeys.IS_CUSTOM_THEME, isCustom);
  }

  getCustomColor(): string {
    return mainStorage.getString(SettingsKeys.CUSTOM_COLOR) || '#FFFFFF';
  }

  setCustomColor(color: string): void {
    mainStorage.setString(SettingsKeys.CUSTOM_COLOR, color);
  }

  /**
   * Accent source for the Material 3 palette. `wallpaper` follows Material You
   * (Android 12+), `custom` derives the palette from the stored seed color.
   */
  getAccentSource(): 'wallpaper' | 'custom' {
    return mainStorage.getString(SettingsKeys.ACCENT_SOURCE) === 'wallpaper'
      ? 'wallpaper'
      : 'custom';
  }

  setAccentSource(source: 'wallpaper' | 'custom'): void {
    mainStorage.setString(SettingsKeys.ACCENT_SOURCE, source);
  }

  /** Discord Rich Presence. Off by default. */
  isDiscordPresenceEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.DISCORD_PRESENCE, false);
  }

  setDiscordPresenceEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.DISCORD_PRESENCE, enabled);
  }

  /** Show title, episode, poster, and progress on Discord when enabled. */
  isDiscordPresenceDetailsEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.DISCORD_PRESENCE_DETAILS, true);
  }

  setDiscordPresenceDetailsEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.DISCORD_PRESENCE_DETAILS, enabled);
  }

  isDynamicInfoAccentEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.DYNAMIC_INFO_ACCENT, true);
  }

  setDynamicInfoAccentEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.DYNAMIC_INFO_ACCENT, enabled);
  }

  getLauncherIcon(): 'white' | 'tomato' | 'gray' | 'blue' | 'lavender' {
    const icon = mainStorage.getString(SettingsKeys.LAUNCHER_ICON);
    return icon === 'white' ||
      icon === 'gray' ||
      icon === 'blue' ||
      icon === 'lavender'
      ? icon
      : 'white';
  }

  setLauncherIcon(
    icon: 'white' | 'tomato' | 'gray' | 'blue' | 'lavender',
  ): void {
    mainStorage.setString(SettingsKeys.LAUNCHER_ICON, icon);
  }

  // UI preferences
  showTabBarLabels(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_TAB_BAR_LABELS, false);
  }

  setShowTabBarLabels(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_TAB_BAR_LABELS, show);
  }

  isGlassTabBarEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.GLASS_TAB_BAR, true);
  }

  setGlassTabBarEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.GLASS_TAB_BAR, enabled);
  }

  hideGlassTabBarInSubpages(): boolean {
    return mainStorage.getBool(
      SettingsKeys.HIDE_GLASS_TAB_BAR_IN_SUBPAGES,
      true,
    );
  }

  setHideGlassTabBarInSubpages(hide: boolean): void {
    mainStorage.setBool(SettingsKeys.HIDE_GLASS_TAB_BAR_IN_SUBPAGES, hide);
  }

  getNavigationTabOrder(): NavigationTabId[] {
    return normalizeNavigationTabOrder(
      mainStorage.getArray<string>(SettingsKeys.NAVIGATION_TAB_ORDER),
    );
  }

  setNavigationTabOrder(order: readonly NavigationTabId[]): void {
    mainStorage.setArray(
      SettingsKeys.NAVIGATION_TAB_ORDER,
      normalizeNavigationTabOrder(order),
    );
  }

  getHiddenNavigationTabs(): HideableNavigationTabId[] {
    const stored = mainStorage.getArray<string>(
      SettingsKeys.HIDDEN_NAVIGATION_TABS,
    );
    if (Array.isArray(stored)) {
      return normalizeHiddenNavigationTabs(stored);
    }
    return mainStorage.getBool(SettingsKeys.HIDE_DOWNLOADS_TAB, false)
      ? ['DownloadsStack']
      : [];
  }

  setHiddenNavigationTabs(tabs: readonly HideableNavigationTabId[]): void {
    const normalized = normalizeHiddenNavigationTabs(tabs);
    mainStorage.setArray(SettingsKeys.HIDDEN_NAVIGATION_TABS, normalized);
    mainStorage.setBool(
      SettingsKeys.HIDE_DOWNLOADS_TAB,
      normalized.includes('DownloadsStack'),
    );
  }

  hideDownloadsTab(): boolean {
    return this.getHiddenNavigationTabs().includes('DownloadsStack');
  }

  setHideDownloadsTab(hide: boolean): void {
    const current = this.getHiddenNavigationTabs();
    const next = hide
      ? [...current, 'DownloadsStack' as const]
      : current.filter(tab => tab !== 'DownloadsStack');
    this.setHiddenNavigationTabs(next);
  }

  /** Continue watching row on Home. Playback positions are saved either way. */
  showContinueWatching(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_CONTINUE_WATCHING, true);
  }

  setShowContinueWatching(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_CONTINUE_WATCHING, show);
  }

  showHeroLibraryButton(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_HERO_LIBRARY_BUTTON, false);
  }

  hideAdultProviders(): boolean {
    return mainStorage.getBool(SettingsKeys.HIDE_ADULT_PROVIDERS, false);
  }

  setHideAdultProviders(hide: boolean): void {
    mainStorage.setBool(SettingsKeys.HIDE_ADULT_PROVIDERS, hide);
  }

  hideAdultFromContinueWatching(): boolean {
    return mainStorage.getBool(
      SettingsKeys.HIDE_ADULT_FROM_CONTINUE_WATCHING,
      true,
    );
  }

  setHideAdultFromContinueWatching(hide: boolean): void {
    mainStorage.setBool(SettingsKeys.HIDE_ADULT_FROM_CONTINUE_WATCHING, hide);
  }

  setShowHeroLibraryButton(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_HERO_LIBRARY_BUTTON, show);
  }

  isHoldPreviewEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.HOLD_PREVIEW_ENABLED, true);
  }

  setHoldPreviewEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.HOLD_PREVIEW_ENABLED, enabled);
  }

  isHoldPreviewOnlyWhileHolding(): boolean {
    return mainStorage.getBool(
      SettingsKeys.HOLD_PREVIEW_ONLY_WHILE_HOLDING,
      false,
    );
  }

  setHoldPreviewOnlyWhileHolding(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.HOLD_PREVIEW_ONLY_WHILE_HOLDING, enabled);
  }

  isHapticFeedbackEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.HAPTIC_FEEDBACK, true);
  }
  setHapticFeedbackEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.HAPTIC_FEEDBACK, enabled);
  }

  isNotificationsEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.NOTIFICATIONS_ENABLED, true);
  }

  setNotificationsEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.NOTIFICATIONS_ENABLED, enabled);
  }

  getSettingsSearchHistory(): string[] {
    return mainStorage.getArray<string>(SettingsKeys.SETTINGS_SEARCH_HISTORY) ?? [];
  }

  setSettingsSearchHistory(history: string[]): void {
    mainStorage.setArray(SettingsKeys.SETTINGS_SEARCH_HISTORY, history);
  }

  // Update settings
  getUpdateChannel(): UpdateChannel {
    const channel = mainStorage.getString(SettingsKeys.UPDATE_CHANNEL);
    if (channel === 'beta' || channel === 'internal') {
      return channel;
    }
    return 'stable';
  }

  setUpdateChannel(channel: UpdateChannel): void {
    mainStorage.setString(SettingsKeys.UPDATE_CHANNEL, channel);
  }

  isInternalChannelUnlocked(): boolean {
    return mainStorage.getBool(SettingsKeys.INTERNAL_CHANNEL_UNLOCKED, false);
  }

  setInternalChannelUnlocked(unlocked: boolean): void {
    mainStorage.setBool(SettingsKeys.INTERNAL_CHANNEL_UNLOCKED, unlocked);
  }

  isAutoCheckUpdateEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AUTO_CHECK_UPDATE, true);
  }

  isProviderAutoUpdateEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AUTO_UPDATE_PROVIDERS, true);
  }

  setProviderAutoUpdateEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AUTO_UPDATE_PROVIDERS, enabled);
  }

  setAutoCheckUpdateEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AUTO_CHECK_UPDATE, enabled);
  }

  isAutoDownloadEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AUTO_DOWNLOAD, true);
  }

  setAutoDownloadEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AUTO_DOWNLOAD, enabled);
  }

  isOtaUpdatesEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.OTA_UPDATES_ENABLED, true);
  }

  setOtaUpdatesEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.OTA_UPDATES_ENABLED, enabled);
  }

  getOtaDismissedId(): string | undefined {
    return mainStorage.getString(SettingsKeys.OTA_DISMISSED_ID) || undefined;
  }

  setOtaDismissedId(id: string | undefined): void {
    mainStorage.setString(SettingsKeys.OTA_DISMISSED_ID, id ?? '');
  }

  // Player settings
  showMediaControls(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_MEDIA_CONTROLS, true);
  }

  setShowMediaControls(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_MEDIA_CONTROLS, show);
  }

  showHamburgerMenu(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_HAMBURGER_MENU, true);
  }

  setShowHamburgerMenu(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_HAMBURGER_MENU, show);
  }

  hideSeekButtons(): boolean {
    return mainStorage.getBool(SettingsKeys.HIDE_SEEK_BUTTONS, false);
  }

  setHideSeekButtons(hide: boolean): void {
    mainStorage.setBool(SettingsKeys.HIDE_SEEK_BUTTONS, hide);
  }

  showPlayerEpisodeSidebar(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_PLAYER_EPISODE_SIDEBAR, true);
  }

  setShowPlayerEpisodeSidebar(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_PLAYER_EPISODE_SIDEBAR, show);
  }

  isAutoPlayNextEpisodeEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AUTO_PLAY_NEXT_EPISODE, true);
  }

  setAutoPlayNextEpisode(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AUTO_PLAY_NEXT_EPISODE, enabled);
  }

  isCarAudioContinueWhileDrivingEnabled(): boolean {
    return mainStorage.getBool(
      SettingsKeys.CAR_AUDIO_CONTINUE_WHILE_DRIVING,
      true,
    );
  }

  setCarAudioContinueWhileDriving(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.CAR_AUDIO_CONTINUE_WHILE_DRIVING, enabled);
  }

  isAmbientVideoEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AMBIENT_VIDEO, false);
  }

  setAmbientVideoEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AMBIENT_VIDEO, enabled);
  }

  /** Percent of an episode after which it counts as watched (50-95). */
  getWatchedPercent(): number {
    const value = mainStorage.getNumber(SettingsKeys.WATCHED_PERCENT);
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(50, Math.min(95, Math.round(value))) : 85;
  }

  setWatchedPercent(value: number): void {
    if (Number.isFinite(value)) mainStorage.setNumber(SettingsKeys.WATCHED_PERCENT, Math.max(50, Math.min(95, Math.round(value))));
  }

  getAmbientIntensity(): number {
    const value = mainStorage.getNumber(SettingsKeys.AMBIENT_INTENSITY);
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0.35;
  }

  setAmbientIntensity(value: number): void {
    if (Number.isFinite(value)) mainStorage.setNumber(SettingsKeys.AMBIENT_INTENSITY, Math.max(0, Math.min(1, value)));
  }

  getAmbientSpread(): number {
    const value = mainStorage.getNumber(SettingsKeys.AMBIENT_SPREAD);
    return typeof value === 'number' && Number.isFinite(value) ? Math.max(0.1, Math.min(3, value)) : 1;
  }

  setAmbientSpread(value: number): void {
    if (Number.isFinite(value)) mainStorage.setNumber(SettingsKeys.AMBIENT_SPREAD, Math.max(0.1, Math.min(3, value)));
  }

  getAmbientResponseMs(): number {
    const value = mainStorage.getNumber(SettingsKeys.AMBIENT_RESPONSE);
    return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.max(16, Math.min(1000, value))) : 220;
  }

  setAmbientResponseMs(value: number): void {
    if (Number.isFinite(value)) mainStorage.setNumber(SettingsKeys.AMBIENT_RESPONSE, Math.round(Math.max(16, Math.min(1000, value))));
  }

  showSleepTimer(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_SLEEP_TIMER, true);
  }

  setShowSleepTimer(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_SLEEP_TIMER, show);
  }

  isShowTimeRemaining(): boolean {
    return mainStorage.getBool(SettingsKeys.SHOW_TIME_REMAINING, false);
  }

  setShowTimeRemaining(show: boolean): void {
    mainStorage.setBool(SettingsKeys.SHOW_TIME_REMAINING, show);
  }

  isEnable2xGestureEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.ENABLE_2X_GESTURE, false);
  }

  setEnable2xGesture(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ENABLE_2X_GESTURE, enabled);
  }

  isSwipeGestureEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.ENABLE_SWIPE_GESTURE, true);
  }

  setSwipeGestureEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ENABLE_SWIPE_GESTURE, enabled);
  }

  isHorizontalSwipeSeekEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.ENABLE_HORIZONTAL_SWIPE_SEEK, false);
  }

  setHorizontalSwipeSeekEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ENABLE_HORIZONTAL_SWIPE_SEEK, enabled);
  }

  getHorizontalSwipeSeekSeconds(): number {
    return clampHorizontalSwipeSeekSeconds(
      mainStorage.getNumber(SettingsKeys.HORIZONTAL_SWIPE_SEEK_SECONDS),
    );
  }

  setHorizontalSwipeSeekSeconds(seconds: number): void {
    mainStorage.setNumber(
      SettingsKeys.HORIZONTAL_SWIPE_SEEK_SECONDS,
      clampHorizontalSwipeSeekSeconds(seconds),
    );
  }

  isVolumeBoostEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.ENABLE_VOLUME_BOOST, true);
  }

  setVolumeBoostEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.ENABLE_VOLUME_BOOST, enabled);
  }

  getSeekInterval(): number {
    const value = mainStorage.getNumber(SettingsKeys.SEEK_INTERVAL);
    return isValidSeekInterval(value) ? value : DEFAULT_SEEK_INTERVAL;
  }

  setSeekInterval(seconds: number): void {
    if (isValidSeekInterval(seconds)) {
      mainStorage.setNumber(SettingsKeys.SEEK_INTERVAL, seconds);
    }
  }

  // Quality settings
  getExcludedQualities(): string[] {
    return mainStorage.getArray<string>(SettingsKeys.EXCLUDED_QUALITIES) || [];
  }

  setExcludedQualities(qualities: string[]): void {
    mainStorage.setArray(SettingsKeys.EXCLUDED_QUALITIES, qualities);
  }

  /** Installed provider keys in the user's order (see providerOrderKey). */
  getProviderOrder(): string[] {
    return mainStorage.getArray<string>(SettingsKeys.PROVIDER_ORDER) || [];
  }

  setProviderOrder(keys: string[]): void {
    mainStorage.setArray(SettingsKeys.PROVIDER_ORDER, keys);
  }

  getDownloadLocationConfig(): DownloadLocationConfig | null {
    return parseDownloadLocation(
      mainStorage.getString(SettingsKeys.DOWNLOAD_LOCATION),
    );
  }

  getDownloadLocation(): string {
    return getDownloadLocationDisplayValue(this.getDownloadLocationConfig());
  }

  setDownloadLocation(location: DownloadLocationConfig): void {
    mainStorage.setString(
      SettingsKeys.DOWNLOAD_LOCATION,
      serializeDownloadLocation(location),
    );
  }

  resetDownloadLocation(): void {
    mainStorage.delete(SettingsKeys.DOWNLOAD_LOCATION);
  }

  getForwardBufferMB(): number {
    return clampBufferMB(
      mainStorage.getNumber(SettingsKeys.FORWARD_BUFFER_MB),
      BUFFER_LIMITS.forwardMin,
      BUFFER_LIMITS.forwardMax,
      DEFAULT_FORWARD_BUFFER_MB,
    );
  }

  setForwardBufferMB(mb: number): void {
    mainStorage.setNumber(
      SettingsKeys.FORWARD_BUFFER_MB,
      clampBufferMB(
        mb,
        BUFFER_LIMITS.forwardMin,
        BUFFER_LIMITS.forwardMax,
        DEFAULT_FORWARD_BUFFER_MB,
      ),
    );
  }

  getBackBufferMB(): number {
    return clampBufferMB(
      mainStorage.getNumber(SettingsKeys.BACK_BUFFER_MB),
      0,
      BUFFER_LIMITS.backMax,
      DEFAULT_BACK_BUFFER_MB,
    );
  }

  setBackBufferMB(mb: number): void {
    mainStorage.setNumber(
      SettingsKeys.BACK_BUFFER_MB,
      clampBufferMB(mb, 0, BUFFER_LIMITS.backMax, DEFAULT_BACK_BUFFER_MB),
    );
  }

  private showSpeeds(): [string, number][] {
    try {
      const values = JSON.parse(mainStorage.getString('show-speeds') || '[]');
      if (!Array.isArray(values)) return [];
      return values.filter((entry): entry is [string, number] =>
        Array.isArray(entry) && typeof entry[0] === 'string' && isAllowedPlaybackSpeed(entry[1]),
      );
    } catch {
      return [];
    }
  }

  getPlaybackSpeed(showKey?: string): number {
    const saved = showKey ? this.showSpeeds().find(([key]) => key === showKey)?.[1] : undefined;
    if (isAllowedPlaybackSpeed(saved)) return saved;
    const value = mainStorage.getNumber(SettingsKeys.PLAYBACK_SPEED);
    return isAllowedPlaybackSpeed(value) ? value : DEFAULT_PLAYBACK_SPEED;
  }

  getPlayerControlStyle(): PlayerControlStyle {
    try {
      return normalizePlayerControlStyle(JSON.parse(mainStorage.getString(SettingsKeys.PLAYER_CONTROL_STYLE) || 'null'));
    } catch {
      return normalizePlayerControlStyle(null);
    }
  }

  setPlayerControlStyle(style: PlayerControlStyle): void {
    mainStorage.setString(SettingsKeys.PLAYER_CONTROL_STYLE, JSON.stringify(normalizePlayerControlStyle(style)));
  }

  getPlayerControlLayout(): PlayerControlLayout {
    try {
      return normalizePlayerControlLayout(JSON.parse(mainStorage.getString(SettingsKeys.PLAYER_CONTROL_LAYOUT) || 'null'));
    } catch {
      return normalizePlayerControlLayout(null);
    }
  }

  getPlayerManualOrientation(): 'portrait_up' | 'landscape' {
    return mainStorage.getString(SettingsKeys.PLAYER_MANUAL_ORIENTATION) === 'portrait_up'
      ? 'portrait_up'
      : 'landscape';
  }

  setPlayerManualOrientation(orientation: 'portrait_up' | 'landscape'): void {
    mainStorage.setString(SettingsKeys.PLAYER_MANUAL_ORIENTATION, orientation);
  }

  isPlayerAutoRotateEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.PLAYER_AUTO_ROTATE, false);
  }

  setPlayerAutoRotateEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.PLAYER_AUTO_ROTATE, enabled);
  }

  getHiddenPlayerControls(): PlayerControlId[] {
    const saved = mainStorage.getArray<string>(SettingsKeys.HIDDEN_PLAYER_CONTROLS) || [];
    const hidden = new Set<PlayerControlId>((Array.isArray(saved) ? saved : []).filter(id =>
      PLAYER_CONTROL_IDS.includes(id as PlayerControlId) && id !== 'sleep' && id !== 'episodes' && id !== 'rotate',
    ) as PlayerControlId[]);
    // Preserve the legacy visibility keys used by existing backups and Arrange.
    if (!this.showSleepTimer()) hidden.add('sleep');
    if (!this.showPlayerEpisodeSidebar()) hidden.add('episodes');
    if (!mainStorage.getBool(SettingsKeys.SHOW_PLAYER_ROTATE, false)) hidden.add('rotate');
    return [...hidden];
  }

  setHiddenPlayerControls(hidden: PlayerControlId[]): void {
    const ids = new Set(hidden.filter(id => PLAYER_CONTROL_IDS.includes(id)));
    this.setShowSleepTimer(!ids.has('sleep'));
    this.setShowPlayerEpisodeSidebar(!ids.has('episodes'));
    mainStorage.setBool(SettingsKeys.SHOW_PLAYER_ROTATE, !ids.has('rotate'));
    mainStorage.setArray(SettingsKeys.HIDDEN_PLAYER_CONTROLS, [...ids].filter(id =>
      id !== 'sleep' && id !== 'episodes' && id !== 'rotate',
    ));
  }

  setPlayerControlLayout(layout: PlayerControlLayout): void {
    mainStorage.setString(SettingsKeys.PLAYER_CONTROL_LAYOUT, JSON.stringify(normalizePlayerControlLayout(layout)));
  }

  setPlaybackSpeed(speed: number, showKey?: string): void {
    if (isAllowedPlaybackSpeed(speed)) {
      if (showKey) {
        const other = this.showSpeeds().filter(([key]) => key !== showKey);
        mainStorage.setString('show-speeds', JSON.stringify([[showKey, speed], ...other].slice(0, 500)));
        return;
      }
      mainStorage.setNumber(SettingsKeys.PLAYBACK_SPEED, speed);
    }
  }

  getDefaultResizeMode(): PlayerResizeMode {
    const value = mainStorage.getString(SettingsKeys.DEFAULT_RESIZE_MODE);
    return isPlayerResizeMode(value) ? value : DEFAULT_RESIZE_MODE;
  }

  setDefaultResizeMode(mode: PlayerResizeMode): void {
    if (isPlayerResizeMode(mode)) {
      mainStorage.setString(SettingsKeys.DEFAULT_RESIZE_MODE, mode);
    }
  }

  getDownloadConcurrency(): number {
    const value = mainStorage.getNumber(SettingsKeys.DOWNLOAD_CONCURRENCY);
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.min(Math.max(Math.round(value), 1), 5)
      : 2;
  }

  isAutoDownloadServerFallbackEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.AUTO_DOWNLOAD_SERVER_FALLBACK, true);
  }

  setAutoDownloadServerFallbackEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.AUTO_DOWNLOAD_SERVER_FALLBACK, enabled);
  }

  setDownloadConcurrency(value: number): void {
    mainStorage.setNumber(
      SettingsKeys.DOWNLOAD_CONCURRENCY,
      Math.min(Math.max(Math.round(value), 1), 5),
    );
  }

  getDownloadConnections(): number {
    const value = mainStorage.getNumber(SettingsKeys.DOWNLOAD_CONNECTIONS);
    return isValidConnectionCount(value) ? value : DEFAULT_DOWNLOAD_CONNECTIONS;
  }

  setDownloadConnections(value: number): void {
    if (isValidConnectionCount(value)) {
      mainStorage.setNumber(SettingsKeys.DOWNLOAD_CONNECTIONS, value);
    }
  }

  getParallelStreaming(): boolean {
    return mainStorage.getBool(SettingsKeys.PARALLEL_STREAMING, false);
  }

  setParallelStreaming(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.PARALLEL_STREAMING, enabled);
  }

  // Subtitle settings
  getSubtitleFontSize(): number {
    return mainStorage.getNumber(SettingsKeys.SUBTITLE_FONT_SIZE) ?? 16;
  }

  setSubtitleFontSize(size: number): void {
    mainStorage.setNumber(SettingsKeys.SUBTITLE_FONT_SIZE, size);
  }

  getSubtitleOpacity(): number {
    const opacityStr = mainStorage.getString(SettingsKeys.SUBTITLE_OPACITY);
    return opacityStr !== undefined && opacityStr !== ''
      ? parseFloat(opacityStr)
      : 1;
  }

  setSubtitleOpacity(opacity: number): void {
    mainStorage.setString(SettingsKeys.SUBTITLE_OPACITY, opacity.toString());
  }

  getSubtitleTextOpacity(): number {
    const value = mainStorage.getNumber(SettingsKeys.SUBTITLE_TEXT_OPACITY);
    return typeof value === 'number' && Number.isFinite(value)
      ? Math.min(Math.max(value, 0.2), 1)
      : 1;
  }

  setSubtitleTextOpacity(opacity: number): void {
    mainStorage.setNumber(
      SettingsKeys.SUBTITLE_TEXT_OPACITY,
      Math.min(Math.max(opacity, 0.2), 1),
    );
  }

  getSubtitleBottomPadding(): number {
    return mainStorage.getNumber(SettingsKeys.SUBTITLE_BOTTOM_PADDING) ?? 10;
  }

  setSubtitleBottomPadding(padding: number): void {
    mainStorage.setNumber(SettingsKeys.SUBTITLE_BOTTOM_PADDING, padding);
  }

  getSubtitleTextColor(): string {
    return mainStorage.getString(SettingsKeys.SUBTITLE_TEXT_COLOR) || '#FFFFFF';
  }

  setSubtitleTextColor(color: string): void {
    mainStorage.setString(SettingsKeys.SUBTITLE_TEXT_COLOR, color);
  }

  getSubtitleFontFamily(): string {
    return (
      mainStorage.getString(SettingsKeys.SUBTITLE_FONT_FAMILY) || 'default'
    );
  }

  setSubtitleFontFamily(font: string): void {
    mainStorage.setString(SettingsKeys.SUBTITLE_FONT_FAMILY, font);
  }

  getSubtitleEdgeType():
    | 'outline'
    | 'dropShadow'
    | 'raised'
    | 'depressed'
    | 'none' {
    const val = mainStorage.getString(SettingsKeys.SUBTITLE_EDGE_TYPE);
    if (
      val === 'dropShadow' ||
      val === 'raised' ||
      val === 'depressed' ||
      val === 'none'
    ) {
      return val;
    }
    return 'outline';
  }

  setSubtitleEdgeType(
    edgeType: 'outline' | 'dropShadow' | 'raised' | 'depressed' | 'none',
  ): void {
    mainStorage.setString(SettingsKeys.SUBTITLE_EDGE_TYPE, edgeType);
  }

  getSubtitleEdgeColor(): string {
    return mainStorage.getString(SettingsKeys.SUBTITLE_EDGE_COLOR) || '#000000';
  }

  setSubtitleEdgeColor(color: string): void {
    mainStorage.setString(SettingsKeys.SUBTITLE_EDGE_COLOR, color);
  }

  getSubtitleOutlineWidth(): number {
    return mainStorage.getNumber(SettingsKeys.SUBTITLE_OUTLINE_WIDTH) ?? 2;
  }

  setSubtitleOutlineWidth(width: number): void {
    mainStorage.setNumber(SettingsKeys.SUBTITLE_OUTLINE_WIDTH, width);
  }

  getListViewType(): number {
    return parseInt(
      mainStorage.getString(SettingsKeys.LIST_VIEW_TYPE) || '1',
      10,
    );
  }

  setListViewType(type: number): void {
    mainStorage.setString(SettingsKeys.LIST_VIEW_TYPE, type.toString());
  }

  // Telemetry / Privacy
  isTelemetryOptIn(): boolean {
    return mainStorage.getBool(SettingsKeys.TELEMETRY_OPT_IN, true);
  }

  setTelemetryOptIn(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.TELEMETRY_OPT_IN, enabled);
  }

  getTmdbApiKey(): string {
    return mainStorage.getString(SettingsKeys.TMDB_API_KEY)?.trim() || '';
  }

  setTmdbApiKey(apiKey: string): void {
    const normalizedKey = apiKey.trim();
    if (normalizedKey) {
      mainStorage.setString(SettingsKeys.TMDB_API_KEY, normalizedKey);
    } else {
      mainStorage.delete(SettingsKeys.TMDB_API_KEY);
    }
    mainStorage.setNumber(
      SettingsKeys.TMDB_API_KEY_REVISION,
      this.getTmdbApiKeyRevision() + 1,
    );
  }

  getTmdbApiKeyRevision(): number {
    return mainStorage.getNumber(SettingsKeys.TMDB_API_KEY_REVISION) || 0;
  }

  // Generic get/set methods for settings not covered by specific methods
  getBool(key: string, defaultValue = false): boolean {
    return mainStorage.getBool(key, defaultValue);
  }

  setBool(key: string, value: boolean): void {
    mainStorage.setBool(key, value);
  }
  // DNS over HTTPS
  isDohEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.DOH_ENABLED, true);
  }

  setDohEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.DOH_ENABLED, enabled);
  }

  getDohProvider(): string {
    return mainStorage.getString(SettingsKeys.DOH_PROVIDER) || 'cloudflare';
  }

  setDohProvider(provider: string): void {
    mainStorage.setString(SettingsKeys.DOH_PROVIDER, provider);
  }

  getDohCustomUrl(): string {
    return mainStorage.getString(SettingsKeys.DOH_CUSTOM_URL) || '';
  }

  setDohCustomUrl(url: string): void {
    mainStorage.setString(SettingsKeys.DOH_CUSTOM_URL, url);
  }

  isWebViewProxyEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.WEBVIEW_PROXY_ENABLED, true);
  }

  setWebViewProxyEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.WEBVIEW_PROXY_ENABLED, enabled);
  }

  isExternalPlayerProxyEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.EXTERNAL_PLAYER_PROXY_ENABLED, true);
  }

  setExternalPlayerProxyEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.EXTERNAL_PLAYER_PROXY_ENABLED, enabled);
  }

  // Cloudflare WARP
  isWarpEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.WARP_ENABLED, false);
  }

  setWarpEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.WARP_ENABLED, enabled);
  }

  isTorrentRouteViaWarp(): boolean {
    if (Platform.OS === 'ios') {
      return false;
    }
    return isPlayStoreBuild() || mainStorage.getBool(SettingsKeys.TORRENT_ROUTE_VIA_WARP, true);
  }

  setTorrentRouteViaWarp(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.TORRENT_ROUTE_VIA_WARP, enabled);
  }

  isTorrentWarpKillSwitchEnabled(): boolean {
    if (Platform.OS === 'ios') {
      return false;
    }
    return !isPlayStoreBuild() && mainStorage.getBool(SettingsKeys.TORRENT_WARP_KILL_SWITCH, false);
  }

  setTorrentWarpKillSwitchEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.TORRENT_WARP_KILL_SWITCH, enabled);
  }

  // ByeDPI Anti-DPI
  isByeDpiEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.BYEDPI_ENABLED, true);
  }

  setByeDpiEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.BYEDPI_ENABLED, enabled);
  }

  getByeDpiCmdArgs(): string {
    return mainStorage.getString(SettingsKeys.BYEDPI_CMD_ARGS) || '';
  }

  setByeDpiCmdArgs(args: string): void {
    mainStorage.setString(SettingsKeys.BYEDPI_CMD_ARGS, args);
  }

  // Webview
  isSkipInAppWebview(): boolean {
    return mainStorage.getBool(SettingsKeys.SKIP_IN_APP_WEBVIEW, false);
  }

  setSkipInAppWebview(skip: boolean): void {
    mainStorage.setBool(SettingsKeys.SKIP_IN_APP_WEBVIEW, skip);
  }

  isExternalPlayerFallbackEnabled(): boolean {
    return mainStorage.getBool(SettingsKeys.EXTERNAL_PLAYER_FALLBACK, false);
  }

  setExternalPlayerFallbackEnabled(enabled: boolean): void {
    mainStorage.setBool(SettingsKeys.EXTERNAL_PLAYER_FALLBACK, enabled);
  }
}

// Export a singleton instance
export const settingsStorage = new SettingsStorage();
