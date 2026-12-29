export enum SettingsKeys {
  // UI preferences
  PRIMARY_COLOR = 'primaryColor',
  IS_CUSTOM_THEME = 'isCustomTheme',
  THEME_MODE = 'themeMode',
  THEME_BACKGROUND = 'themeBackground',
  AMBIENT_FLUID_MODE = 'ambientFluidMode',
  AMBIENT_FLUID_INFO_ONLY = 'ambientFluidInfoOnly',
  SHOW_TAB_BAR_LABELS = 'showTabBarLabels',
  GLASS_TAB_BAR = 'glassTabBar',
  HIDE_GLASS_TAB_BAR_IN_SUBPAGES = 'hideGlassTabBarInSubpages',
  HIDE_DOWNLOADS_TAB = 'hideDownloadsTab',
  NAVIGATION_TAB_ORDER = 'navigationTabOrder',
  HIDDEN_NAVIGATION_TABS = 'hiddenNavigationTabs',
  SHOW_CONTINUE_WATCHING = 'showContinueWatching',
  SHOW_HERO_LIBRARY_BUTTON = 'showHeroLibraryButton',
  HIDE_ADULT_PROVIDERS = 'hideAdultProviders',
  HIDE_ADULT_FROM_CONTINUE_WATCHING = 'hideAdultFromContinueWatching',
  HOLD_PREVIEW_ENABLED = 'holdPreviewEnabled',
  HOLD_PREVIEW_ONLY_WHILE_HOLDING = 'holdPreviewOnlyWhileHolding',
  CUSTOM_COLOR = 'customColor',
  ACCENT_SOURCE = 'accentSource',
  LAUNCHER_ICON = 'launcherIcon',
  DYNAMIC_INFO_ACCENT = 'dynamicInfoAccent',
  DISCORD_PRESENCE = 'discordPresence',
  DISCORD_PRESENCE_DETAILS = 'discordPresenceDetails',
  // Feedback settings
  HAPTIC_FEEDBACK = 'hapticFeedback',
  NOTIFICATIONS_ENABLED = 'notificationsEnabled',

  // Update settings
  AUTO_CHECK_UPDATE = 'autoCheckUpdate',
  AUTO_DOWNLOAD = 'autoDownload',
  UPDATE_CHANNEL = 'updateChannel',
  INTERNAL_CHANNEL_UNLOCKED = 'internalChannelUnlocked',
  OTA_UPDATES_ENABLED = 'otaUpdatesEnabled',
  OTA_DISMISSED_ID = 'otaDismissedId',
  SETTINGS_SEARCH_HISTORY = 'settingsSearchHistory',
  AUTO_UPDATE_PROVIDERS = 'autoUpdateProviders',
  VERIFICATION_WINDOWS = 'verificationWindows',

  // Player settings
  OPEN_VIDEOS_FROM_OTHER_APPS = 'openVideosFromOtherApps',
  EXTERNAL_PLAYER_FALLBACK = 'externalPlayerFallback',
  SHOW_MEDIA_CONTROLS = 'showMediaControls',
  SHOW_HAMBURGER_MENU = 'showHamburgerMenu',
  HIDE_SEEK_BUTTONS = 'hideSeekButtons',
  SHOW_PLAYER_EPISODE_SIDEBAR = 'showPlayerEpisodeSidebar',
  AUTO_PLAY_NEXT_EPISODE = 'autoPlayNextEpisode',
  SHOW_SLEEP_TIMER = 'showSleepTimer',
  SHOW_TIME_REMAINING = 'showTimeRemaining',
  AMBIENT_VIDEO = 'ambientVideo',
  AMBIENT_INTENSITY = 'ambientIntensity',
  WATCHED_PERCENT = 'watchedPercent',
  AMBIENT_SPREAD = 'ambientSpread',
  AMBIENT_RESPONSE = 'ambientResponseMs',
  ENABLE_2X_GESTURE = 'enable2xGesture',
  ENABLE_SWIPE_GESTURE = 'enableSwipeGesture',
  ENABLE_HORIZONTAL_SWIPE_SEEK = 'enableHorizontalSwipeSeek',
  HORIZONTAL_SWIPE_SEEK_SECONDS = 'horizontalSwipeSeekSeconds',
  ENABLE_VOLUME_BOOST = 'enableVolumeBoost',
  FORWARD_BUFFER_MB = 'forwardBufferMB',
  BACK_BUFFER_MB = 'backBufferMB',
  SEEK_INTERVAL = 'seekInterval',
  PLAYBACK_SPEED = 'playbackSpeed',
  DEFAULT_RESIZE_MODE = 'defaultResizeMode',
  PLAYER_CONTROL_LAYOUT = 'playerControlLayout',
  SHOW_PLAYER_ROTATE = 'showPlayerRotate',
  PLAYER_AUTO_ROTATE = 'playerAutoRotate',
  PLAYER_MANUAL_ORIENTATION = 'playerManualOrientation',
  PLAYER_CONTROL_STYLE = 'playerControlStyle',
  HIDDEN_PLAYER_CONTROLS = 'hiddenPlayerControls',

  // Quality settings
  EXCLUDED_QUALITIES = 'excludedQualities',

  // Provider list order picked in the provider drawer
  PROVIDER_ORDER = 'providerOrder',

  // Download settings
  DOWNLOAD_LOCATION = 'downloadLocation',
  DOWNLOAD_CONCURRENCY = 'downloadConcurrency',
  AUTO_DOWNLOAD_SERVER_FALLBACK = 'autoDownloadServerFallback',
  DOWNLOAD_CONNECTIONS = 'downloadConnections',
  PARALLEL_STREAMING = 'parallelStreaming',

  // Subtitle settings
  SUBTITLE_FONT_SIZE = 'subtitleFontSize',
  SUBTITLE_OPACITY = 'subtitleOpacity',
  SUBTITLE_TEXT_OPACITY = 'subtitleTextOpacity',
  SUBTITLE_BOTTOM_PADDING = 'subtitleBottomPadding',
  SUBTITLE_TEXT_COLOR = 'subtitleTextColor',
  SUBTITLE_FONT_FAMILY = 'subtitleFontFamily',
  SUBTITLE_EDGE_TYPE = 'subtitleEdgeType',
  SUBTITLE_EDGE_COLOR = 'subtitleEdgeColor',
  SUBTITLE_OUTLINE_WIDTH = 'subtitleOutlineWidth',

  LIST_VIEW_TYPE = 'viewType',

  // Telemetry (privacy)
  TELEMETRY_OPT_IN = 'telemetryOptIn',

  // Metadata services
  TMDB_API_KEY = 'tmdbApiKey',
  TMDB_API_KEY_REVISION = 'tmdbApiKeyRevision',

  // DNS over HTTPS
  DOH_ENABLED = 'dohEnabled',
  DOH_PROVIDER = 'dohProvider',
  DOH_CUSTOM_URL = 'dohCustomUrl',
  WEBVIEW_PROXY_ENABLED = 'webViewProxyEnabled',
  EXTERNAL_PLAYER_PROXY_ENABLED = 'externalPlayerProxyEnabled',

  // Cloudflare WARP
  WARP_ENABLED = 'warpEnabled',

  // ByeDPI Anti-DPI
  BYEDPI_ENABLED = 'byedpiEnabled',
  BYEDPI_CMD_ARGS = 'byedpiCmdArgs',

  // Webview
  SKIP_IN_APP_WEBVIEW = 'skipInAppWebview',

  // Remote Playback
  ALWAYS_CAST_MODE = 'alwaysCastMode',
  ASK_LOCAL_FILE_FIRST = 'askLocalFileFirst',
  TORRENT_ENABLED = 'torrentEnabled',
  PLAY_STORE_P2P_ENABLED = 'playStoreP2pEnabled',
  TORRENT_SEEDING_ENABLED = 'torrentSeedingEnabled',
  TORRENT_FULL_DOWNLOAD = 'torrentFullDownload',
  TORRENT_ROUTE_VIA_WARP = 'torrentRouteViaWarp',
  TORRENT_WARP_KILL_SWITCH = 'torrentWarpKillSwitch',

  // Android Auto & CarPlay
  CAR_AUDIO_CONTINUE_WHILE_DRIVING = 'carAudioContinueWhileDriving',

  // VegaSync
  SYNC_ENABLED = 'syncEnabled',
}
