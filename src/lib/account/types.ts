export const API_VERSION = 1;
export const SYNC_SCHEMA_VERSION = 1;

export const SYNC_CATEGORIES = [
  'settings',
  'history',
  'progress',
  'library',
  'imports',
  'sources',
  'providers',
  'feed',
  'follows',
  'status',
  'ratings',
  'lists',
  'notes',
] as const;

export type SyncCategory = (typeof SYNC_CATEGORIES)[number];

export const RECORD_KINDS_BY_CATEGORY = {
  settings: ['preference'],
  history: ['viewing', 'segment', 'mark'],
  progress: ['checkpoint', 'resume'],
  library: ['item', 'collection', 'membership', 'order'],
  imports: ['external_list'],
  sources: ['source_ref'],
  providers: ['provider_ref'],
  feed: ['catalog', 'display', 'order'],
  follows: ['follow'],
  status: ['status'],
  ratings: ['rating', 'review'],
  lists: ['list', 'list_item', 'order'],
  notes: ['note'],
} as const satisfies Record<SyncCategory, readonly string[]>;

export const ANIMATED_DICEBEAR_STYLE_IDS = [
  'critters',
  'cats',
  'dogs',
  'planets',
  'voxel-bot',
  'moods',
  'thumbs',
  'shapes',
] as const;

export type AnimatedDiceBearStyleId = (typeof ANIMATED_DICEBEAR_STYLE_IDS)[number];

export const STATIC_DICEBEAR_STYLE_IDS = [
  'bottts-neutral',
  'fun-emoji',
  'dylan',
  'lorelei-neutral',
  'micah',
  'pixel-art',
] as const;

export const DICEBEAR_STYLE_IDS = [
  ...ANIMATED_DICEBEAR_STYLE_IDS,
  ...STATIC_DICEBEAR_STYLE_IDS,
] as const;

export type DiceBearStyleId = (typeof DICEBEAR_STYLE_IDS)[number];
export const DEFAULT_DICEBEAR_STYLE: DiceBearStyleId = 'thumbs';

export const LEGACY_PRESET_ICON_IDS = [
  'vega-orbit',
  'vega-nova',
  'vega-eclipse',
  'vega-prism',
  'vega-comet',
  'vega-nebula',
  'vega-aurora',
  'vega-pulse',
  'vega-quasar',
  'vega-zenith',
  'vega-horizon',
  'vega-starlight',
] as const;

export type LegacyPresetIconId = (typeof LEGACY_PRESET_ICON_IDS)[number];

export const PRESET_ICON_IDS = [
  'thumbs:orbit',
  'critters:nova',
  'cats:luna',
  'dogs:buddy',
  'planets:vega',
  'voxel-bot:spark',
  'moods:sunny',
  'shapes:prism',
  'bottts-neutral:nova',
  'fun-emoji:sunny',
  'dylan:echo',
  'micah:atlas',
] as const;

export type PresetIconId = (typeof PRESET_ICON_IDS)[number];
export const DEFAULT_PRESET_ICON_ID: PresetIconId = 'thumbs:orbit';

export const PORTABLE_SETTING_KEYS = [
  'theme',
  'accentColor',
  'autoplayNext',
  'subtitleLanguage',
  'subtitleSize',
  'audioLanguage',
  'watchedThresholdPercent',
  'defaultQuality',
  'skipIntroAuto',
  'hapticsEnabled',
  'isCustomTheme',
  'showContinueWatching',
  'hideAdultProviders',
  'hideAdultFromContinueWatching',
  'infoPageDynamicTheme',
  'subtitleTextColor',
  'subtitleFontFamily',
  'subtitleBottomPadding',
  'showTabBarLabels',
  'ambientVideo',
] as const;

export type PortableSettingKey = (typeof PORTABLE_SETTING_KEYS)[number];

export type PlatformKind = 'android' | 'ios' | 'desktop' | 'tv' | 'web';
export type MediaKind = 'movie' | 'series';
export type AliasNamespace = 'imdb' | 'tmdb' | 'anilist' | 'mal' | 'provider';
export type AliasOrigin = 'manual' | 'verified' | 'provider';
export type ProfileIconType = 'preset' | 'url' | 'gravatar';

export interface ProfileIconSelection {
  iconType: ProfileIconType;
  iconValue: string | null;
}

export interface ProfileIconDisplay {
  iconType: ProfileIconType;
  presetId: string | null;
  url: string | null;
  gravatarUrl: string | null;
  fallbackPresetId: string;
}

export interface ServerHealth {
  ok: boolean;
  serverId: string;
  apiVersion: number;
  timeMs: number;
}

export interface ServerMeta {
  serverId: string;
  apiVersion: number;
  minClientVersion: string;
  webOrigin?: string;
  features: {
    multiProfile: boolean;
    sealedSync: boolean;
    googleOAuth: boolean;
    appleOAuth: boolean;
    qrLogin: boolean;
    liveSync: boolean;
  };
  categories: SyncCategory[];
  presetIconIds: string[];
}

export interface AccountSummary {
  id: string;
  username: string;
  primaryProfileId: string;
  state: string;
  createdAt: number;
}

export interface ProfileSummary {
  id: string;
  displayName: string;
  icon: ProfileIconDisplay;
  restricted: boolean;
  revision: number;
  createdAt: number;
}

export interface DeviceInfo {
  id: string;
  name: string;
  platform: PlatformKind;
  createdAt?: number;
  lastSeenAt?: number;
  revokedAt?: number | null;
  current?: boolean;
}

export interface SessionInfo {
  id: string;
  deviceId: string;
  deviceName?: string;
  platform?: PlatformKind;
  createdAt: number;
  expiresAt: number;
  revokedAt?: number | null;
  current?: boolean;
}

export interface IdentityInfo {
  issuer: string;
  method: string;
  verifiedEmail: string | null;
  linkedAt: number;
}

export interface AccountQuotas {
  maxBytes: number;
  maxHistory: number;
  maxCollections: number;
  maxDevices: number;
}

export interface AccountUsage {
  bytes: number;
  history: number;
  collections: number;
  devices: number;
}

export interface MeResponse {
  account: AccountSummary;
  verifiedEmail: string | null;
  twoFactorEnabled: boolean;
  primaryProfile: ProfileSummary;
  identities: IdentityInfo[];
  quotas: AccountQuotas;
  usage: AccountUsage;
}

export interface StoredAccountSession {
  serverUrl: string;
  serverId: string;
  webOrigin: string;
  accountId: string;
  username: string;
  primaryProfileId: string;
  deviceId: string;
  deviceName: string;
  platform: Exclude<PlatformKind, 'web'>;
  accessToken: string;
  accessTokenExpiresAtMs: number;
  refreshToken: string;
  refreshTokenExpiresAtMs: number;
}

export interface SavedAccountSummary {
  scopeKey: string;
  serverUrl: string;
  serverId: string;
  accountId: string;
  username: string;
  primaryProfileId: string;
  deviceId: string;
  deviceName: string;
}

export interface AuthSessionResponse {
  accessToken: string;
  accessTokenExpiresAtMs: number;
  refreshToken: string;
  refreshTokenExpiresAtMs: number;
  device: {
    id: string;
    name: string;
    platform: PlatformKind;
  };
  account: AccountSummary | null;
  primaryProfile: ProfileSummary | null;
}

export interface RefreshTokenResponse {
  accessToken: string;
  accessTokenExpiresAtMs: number;
  refreshToken: string;
  refreshTokenExpiresAtMs: number;
  deviceId: string;
  sessionId: string;
}

export interface DeviceGrantStartResponse {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

export interface MediaItemInput {
  id: string;
  kind: MediaKind;
  title: string;
  releaseYear?: number | null;
  edition?: string | null;
}

export interface MediaAliasInput {
  namespace: AliasNamespace;
  sourceRef?: string;
  providerRef?: string;
  externalId: string;
  editionKey?: string;
  origin?: AliasOrigin;
}

export interface EpisodeInput {
  id: string;
  seriesId: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  label?: string | null;
}

export interface MediaBundle {
  titles: MediaItemInput[];
  aliases: Array<MediaAliasInput & {titleId: string}>;
  episodes: EpisodeInput[];
}

export interface SyncOperation {
  opId: string;
  category: SyncCategory;
  generation: number;
  cursor: number;
  kind: string;
  recordId: string;
  baseRevision: number;
  schemaVersion?: 1;
  titleId?: string | null;
  episodeId?: string | null;
  payload?: Record<string, unknown> | null;
  sealedBase64?: string | null;
  deleted?: boolean;
}

export interface SyncRecord {
  kind: string;
  recordId: string;
  revision: number;
  schemaVersion: number;
  titleId: string | null;
  episodeId: string | null;
  payload: Record<string, unknown> | null;
  sealedBase64?: string | null;
  deleted: boolean;
  updatedAt: number;
}

export interface SyncCategorySummary {
  category: SyncCategory;
  initialized: boolean;
  generation: number;
  head: number;
  cursorFloor: number;
  encoding: 'json' | 'sealed';
  recordCount: number;
  device: {
    enabled: boolean;
    generation: number;
    cursor: number;
    lastSuccessAt: number | null;
  };
}

export interface SyncSummaryResponse {
  profileId: string;
  categories: SyncCategorySummary[];
  quotas: AccountQuotas;
  usage: AccountUsage;
}

export interface SyncPullResponse {
  initialized: boolean;
  category: SyncCategory;
  generation: number;
  head: number;
  cursorFloor: number;
  encoding: 'json' | 'sealed';
  nextCursor: number;
  hasMore: boolean;
  records: SyncRecord[];
  media: MediaBundle;
}

export type PushOutcomeStatus =
  | 'accepted'
  | 'op_id_conflict'
  | 'stale_generation'
  | 'cursor_expired'
  | 'conflict'
  | 'category_disabled'
  | 'device_revoked'
  | 'account_inactive';

export interface SyncPushOutcome {
  opId: string;
  category: SyncCategory;
  kind: string;
  recordId: string;
  status: PushOutcomeStatus;
  generation?: number;
  revision?: number;
  replayed?: boolean;
  current?: {
    revision: number;
    deleted: boolean;
    titleId: string | null;
    episodeId: string | null;
    payload: Record<string, unknown> | null;
    updatedAt: number;
  } | null;
}

export interface SyncPushResponse {
  results: SyncPushOutcome[];
}

export interface PendingSourceRef {
  recordId: string;
  sourceId: string;
  author: string;
  displayName: string;
  manifestUrl: string;
  revision: number;
  alreadyConfigured: boolean;
}

export interface PendingProviderRef {
  recordId: string;
  sourceRef: string;
  providerValue: string;
  displayName?: string;
  versionHint?: string;
  enabled: boolean;
  revision: number;
  alreadyInstalled: boolean;
}

export interface SyncConflict {
  id: string;
  category: SyncCategory;
  kind: string;
  recordId: string;
  titleId: string | null;
  episodeId?: string | null;
  localPayload: Record<string, unknown> | null;
  localDeleted: boolean;
  remotePayload: Record<string, unknown> | null;
  remoteDeleted: boolean;
  remoteRevision: number;
  createdAt: number;
}

export interface SyncDiagnosticEntry {
  id: string;
  atMs: number;
  category?: SyncCategory;
  level: 'info' | 'warn' | 'error';
  code: string;
  message: string;
}

export interface HandoffCheckpoint {
  titleId: string;
  episodeId?: string | null;
  positionMs: number;
  durationMs: number;
  deviceName: string;
  updatedAtMs: number;
  viewingId?: string;
}

export type FeedDependencyStatus =
  | 'ready'
  | 'provider_missing'
  | 'provider_disabled'
  | 'account_disconnected'
  | 'account_mismatch'
  | 'list_missing'
  | 'collection_missing'
  | 'unsupported_version';

export interface ResolvedFeedCatalog<T = unknown> {
  catalog: T;
  position: number;
  status: FeedDependencyStatus;
  recoveryAction:
    | 'install_provider'
    | 'enable_provider'
    | 'connect_account'
    | 'rebind_account'
    | 'enable_library_or_relink'
    | 'import_or_relink_list'
    | 'enable_lists_or_relink'
    | 'update_vega'
    | null;
}
