export interface StoreMeta {
  schemaVersion: number;
  installationId: string;
  dbGeneration: string;
  hlcPhysicalMs: number;
  hlcLogical: number;
}

export interface PageResult<T> {
  items: T[];
  hasMore: boolean;
}

export interface HistoryCursor {
  lastPlayedMs: number;
  entryKey: string;
}

export interface HistoryPageOptions {
  after?: HistoryCursor;
  limit?: number;
  includeHidden?: boolean;
  includeProgressOnly?: boolean;
}

export interface HistoryInput {
  entryKey: string;
  titleKey: string;
  playableKey: string;
  provider: string;
  link: string;
  title: string;
  poster?: string | null;
  background?: string | null;
  episodeTitle?: string | null;
  seasonTitle?: string | null;
  episodeJson?: string | null;
  mediaType?: string | null;
  isSeries: boolean;
  playbackRate?: number | null;
  lastPlayedMs: number;
  visible: boolean;
  progressOnly: boolean;
  versionHlc?: string | null;
}

export interface HistoryRecord {
  entryKey: string;
  titleKey: string;
  playableKey: string;
  provider: string;
  link: string;
  title: string;
  poster: string | null;
  background: string | null;
  episodeTitle: string | null;
  seasonTitle: string | null;
  episodeJson: string | null;
  mediaType: string | null;
  isSeries: boolean;
  playbackRate: number | null;
  lastPlayedMs: number;
  visible: boolean;
  progressOnly: boolean;
  versionHlc: string;
  positionMs: number | null;
  durationMs: number | null;
  completed: boolean | null;
}

export type ContinueWatchingRecord = HistoryRecord;

export interface ProgressInput {
  playableKey: string;
  titleKey: string;
  provider?: string | null;
  positionMs: number;
  durationMs?: number | null;
  completed: boolean;
  sessionId?: string | null;
  sessionStartedHlc?: string | null;
  lastPlayedMs: number;
  versionHlc?: string | null;
}

export interface ProgressRecord {
  playableKey: string;
  titleKey: string;
  provider: string | null;
  positionMs: number;
  durationMs: number | null;
  completed: boolean;
  sessionId: string | null;
  sessionStartedHlc: string | null;
  lastPlayedMs: number;
  versionHlc: string;
}

export interface WatchlistCursor {
  updatedAtMs: number;
  link: string;
}

export interface WatchlistInput {
  link: string;
  title: string;
  poster: string;
  provider: string;
  externalItemJson?: string | null;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface WatchlistRecord {
  link: string;
  title: string;
  poster: string;
  provider: string;
  externalItemJson: string | null;
  updatedAtMs: number;
  versionHlc: string;
  collectionIds: string[];
}

export interface CollectionInput {
  id: string;
  name: string;
  icon: string;
  color?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface CollectionRecord {
  id: string;
  name: string;
  icon: string;
  color: string | null;
  createdAtMs: number;
  updatedAtMs: number;
  versionHlc: string;
}

export interface MembershipInput {
  watchlistLink: string;
  collectionId: string;
  versionHlc?: string | null;
}

export interface AssetInput {
  mediaKey: string;
  assetId: string;
  title: string;
  showName?: string | null;
  episodeName?: string | null;
  seasonTitle?: string | null;
  mediaType: string;
  isSubtitle: boolean;
  imdbId?: string | null;
  poster?: string | null;
  background?: string | null;
  synopsis?: string | null;
  provider?: string | null;
  infoUrl?: string | null;
  sourceLink?: string | null;
  suggestedFileName?: string | null;
  digestSha256?: string | null;
  totalBytes: number;
  variant?: string | null;
  subtitleParentKey?: string | null;
  skipJson?: string | null;
  completedAtMs: number;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface AssetRecord {
  mediaKey: string;
  assetId: string;
  title: string;
  showName: string | null;
  episodeName: string | null;
  seasonTitle: string | null;
  mediaType: string;
  isSubtitle: boolean;
  imdbId: string | null;
  poster: string | null;
  background: string | null;
  synopsis: string | null;
  provider: string | null;
  infoUrl: string | null;
  sourceLink: string | null;
  suggestedFileName: string | null;
  digestSha256: string | null;
  totalBytes: number;
  variant: string | null;
  subtitleParentKey: string | null;
  skipJson: string | null;
  completedAtMs: number;
  updatedAtMs: number;
  versionHlc: string;
}

export interface LocalFileInput {
  mediaKey: string;
  localUri: string;
  displayFileName?: string | null;
  availability: string;
  suppressedAutoDownload: boolean;
  verifiedAtMs?: number | null;
  updatedAtMs: number;
}

export interface LocalFileRecord {
  mediaKey: string;
  localUri: string;
  displayFileName: string | null;
  availability: string;
  suppressedAutoDownload: boolean;
  verifiedAtMs: number | null;
  updatedAtMs: number;
}

export interface AssetWithLocalFile {
  asset: AssetRecord;
  localFile: LocalFileRecord | null;
}

export interface DeletionInput {
  entityKind: string;
  entityKey: string;
  deletedAtMs: number;
  versionHlc: string;
  extraJson?: string | null;
}

export interface ClearMarkerInput {
  scope: string;
  clearedAtMs: number;
  versionHlc: string;
}

export interface SyncChange {
  seq?: number | null;
  opId: string;
  category: string;
  entityKind: string;
  entityKey: string;
  opType: string;
  versionHlc: string;
  payloadJson: string;
  createdAtMs: number;
}

export interface ChangePage {
  changes: SyncChange[];
  nextCursor: number;
  hasMore: boolean;
  baselineRequired?: boolean;
  latestSeq?: number;
}

export interface SnapshotPage {
  category: string;
  dbGeneration: string;
  watermarkSeq: number;
  items: SyncChange[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface RejectedOp {
  opId: string;
  reason: string;
  retryable?: boolean;
}

export interface RejectedOpRecord {
  peerDeviceId: string;
  category: string;
  opId: string;
  entityKind: string;
  entityKey: string;
  reason: string;
  retryable: boolean;
  rejectedAtMs: number;
}

export interface DirtyCategoryRevision {
  category: string;
  viewRevision: number;
  hydratedRevision: number;
}

export interface LocalLocatorInput {
  portableKey: string;
  kind: string;
  provider?: string;
  localValue: string;
  updatedAtMs: number;
}

export interface LocalLocatorRecord {
  portableKey: string;
  kind: string;
  provider: string;
  localValue: string;
  updatedAtMs: number;
}

export interface TitleInput {
  titleKey: string;
  mediaType?: string | null;
  provider?: string | null;
  link?: string | null;
  externalIdsJson?: string | null;
  displayTitle: string;
  poster?: string | null;
  background?: string | null;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface TitleAliasInput {
  aliasKey: string;
  titleKey: string;
  provider?: string | null;
  createdAtMs: number;
}

export interface EpisodeInput {
  episodeKey: string;
  titleKey: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  seasonTitle?: string | null;
  episodeTitle?: string | null;
  providerEpisodeId?: string | null;
  edition?: string | null;
  versionHlc?: string | null;
}

export interface ClearMarkerRecord {
  scope: string;
  clearedAtMs: number;
  versionHlc: string;
}

export interface ApplyBatchResult {
  applied: number;
  skippedDuplicate: number;
  skippedStale: number;
  rejected: RejectedOp[];
}

export interface LibraryCounts {
  historyTotal: number;
  historyVisible: number;
  historyProgressOnly: number;
  progress: number;
  watchlist: number;
  collections: number;
  memberships: number;
  assets: number;
  localFiles: number;
  deletions: number;
  clearMarkers: number;
  changes: number;
  unrecognized: number;
  feedCatalogs?: number;
  providerSources?: number;
  providerStates?: number;
}

export interface MigrationStateRecord {
  migrationId: string;
  sourceKind: string;
  status: string;
  checkpointJson: string;
  inventoryJson: string | null;
  validationJson: string | null;
  sourceFingerprint?: string | null;
  schemaVersion?: number | null;
  baselineJson?: string | null;
  updatedAtMs: number;
  completedAtMs: number | null;
}

export interface UnrecognizedRecordInput {
  recordKind: string;
  reason: string;
  rawJson: string;
}

export interface MigrationBatchPayload {
  clearMarkers: ClearMarkerInput[];
  deletions: DeletionInput[];
  titles?: TitleInput[];
  titleAliases?: TitleAliasInput[];
  episodes?: EpisodeInput[];
  collections: CollectionInput[];
  watchlist: WatchlistInput[];
  memberships: MembershipInput[];
  history: HistoryInput[];
  progress: ProgressInput[];
  assets: AssetInput[];
  localFiles: LocalFileInput[];
  localLocators?: LocalLocatorInput[];
  unrecognized: UnrecognizedRecordInput[];
}

export interface V1MigrationInventory {
  localHistory: number;
  manifestHistory: number;
  standaloneProgress: number;
  progressOnlyMarkers: number;
  watchlist: number;
  collections: number;
  memberships: number;
  completedDownloads: number;
  tombstones: number;
  hasProgressClear: boolean;
  excludedLocalItems: number;
  duplicateCollapses: number;
  unrecognized: number;
}

export interface V1MigrationBatch {
  stageIndex: number;
  batchIndex: number;
  stage: string;
  payload: MigrationBatchPayload;
}

export interface V1MigrationExpectedCounts {
  historyTotal: number;
  historyVisible: number;
  historyProgressOnly: number;
  progress: number;
  watchlist: number;
  collections: number;
  memberships: number;
  assets: number;
  localFiles: number;
}

export interface V1MigrationPlan {
  migrationId: string;
  sourceKind: string;
  inventory: V1MigrationInventory;
  expectedMinCounts: V1MigrationExpectedCounts;
  batches: V1MigrationBatch[];
}

export interface V1MigrationValidation {
  passed: boolean;
  mismatches: string[];
  counts: LibraryCounts;
  expectedMinCounts: V1MigrationExpectedCounts;
}

export interface V1MigrationReport {
  migrationId: string;
  status: 'completed' | 'failed';
  resumedFromBatch: number;
  committedBatches: number;
  totalBatches: number;
  inventory: V1MigrationInventory;
  validation: V1MigrationValidation;
}

export interface DeviceInput {
  deviceId: string;
  displayName: string;
  publicIdentity?: string | null;
  pairingState: string;
  allowedCategories: string[];
  lastContactMs?: number | null;
  lastSyncMs?: number | null;
  assetShareMode?: 'selected' | 'all' | string;
  createdAtMs: number;
}

export interface DeviceRecord {
  deviceId: string;
  displayName: string;
  publicIdentity: string | null;
  pairingState: string;
  allowedCategories: string[];
  lastContactMs: number | null;
  lastSyncMs?: number | null;
  assetShareMode?: 'selected' | 'all' | string;
  createdAtMs: number;
}

export interface PeerStateRecord {
  peerDeviceId: string;
  category: string;
  dbGeneration: string | null;
  receiveCursor: number;
  ackedSendCursor: number;
  updatedAtMs: number;
}

export interface FeedCatalogInput {
  id: string;
  name: string;
  service: string;
  sourceJson: string;
  filtersJson?: string | null;
  hidden?: boolean;
  sortOrder?: number;
  createdAtMs: number;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface FeedCatalogRecord {
  id: string;
  name: string;
  service: string;
  sourceJson: string;
  filtersJson: string | null;
  hidden: boolean;
  sortOrder: number;
  createdAtMs: number;
  updatedAtMs: number;
  versionHlc: string;
}

export interface FeedSettingsInput {
  showHero: boolean;
  showSearch: boolean;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface FeedSettingsRecord {
  scope: string;
  showHero: boolean;
  showSearch: boolean;
  updatedAtMs: number;
  versionHlc: string;
}

export interface ProviderSourceInput {
  author: string;
  url: string;
  manifestUrl?: string | null;
  name?: string | null;
  isDefault?: boolean;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface ProviderSourceRecord {
  author: string;
  url: string;
  manifestUrl: string | null;
  name: string | null;
  isDefault: boolean;
  updatedAtMs: number;
  versionHlc: string;
}

export interface ProviderStateInput {
  sourceAuthor: string;
  providerValue: string;
  installed: boolean;
  disabled?: boolean;
  updatedAtMs: number;
  versionHlc?: string | null;
}

export interface ProviderStateRecord {
  providerKey: string;
  sourceAuthor: string;
  providerValue: string;
  installed: boolean;
  disabled: boolean;
  updatedAtMs: number;
  versionHlc: string;
}

export type TransferDirection = 'download' | 'upload';

export interface TransferInput {
  transferId: string;
  peerDeviceId: string;
  mediaKey: string;
  digestSha256?: string | null;
  direction: TransferDirection;
  destinationUri?: string | null;
  tempUri?: string | null;
  totalBytes: number;
  verifiedBytes: number;
  state: string;
  pauseReason?: string | null;
  attempts: number;
  initiationMode?: 'manual' | 'automatic';
  userIntent?: 'active' | 'user_paused' | 'user_cancelled';
  sourceFingerprint?: string | null;
  receiptJson?: string | null;
  downloadRoot?: string | null;
  updatedAtMs: number;
}

export interface TransferRecord {
  transferId: string;
  peerDeviceId: string;
  mediaKey: string;
  digestSha256: string | null;
  direction: TransferDirection;
  destinationUri: string | null;
  tempUri: string | null;
  totalBytes: number;
  verifiedBytes: number;
  state: string;
  pauseReason: string | null;
  attempts: number;
  initiationMode?: 'manual' | 'automatic';
  userIntent?: 'active' | 'user_paused' | 'user_cancelled';
  sourceFingerprint?: string | null;
  receiptJson?: string | null;
  downloadRoot?: string | null;
  updatedAtMs: number;
}

export interface VerifiedRangeInput {
  transferId: string;
  startByte: number;
  endByte: number;
  chunkSha256?: string | null;
  verifiedAtMs: number;
}

export interface VerifiedRangeRecord {
  transferId: string;
  startByte: number;
  endByte: number;
  chunkSha256: string | null;
  verifiedAtMs: number;
}

export interface NetworkUsageInput {
  periodKey: string;
  interfaceKind: string;
  category: string;
  direction: string;
  bytes: number;
  updatedAtMs: number;
}

export interface NetworkUsageRecord {
  periodKey: string;
  interfaceKind: string;
  category: string;
  direction: string;
  bytes: number;
  updatedAtMs: number;
}

export type BackupRows = Record<string, Record<string, string | number | null>[]>;

export interface SyncLibraryRepository {
  getMeta(): Promise<StoreMeta>;
  getLibraryCounts(): Promise<LibraryCounts>;
  getMigrationState(migrationId: string): Promise<MigrationStateRecord | null>;

  upsertHistory(input: HistoryInput): Promise<string>;
  upsertHistoryAndProgress?(
    history: HistoryInput,
    progress?: ProgressInput | null,
    locators?: LocalLocatorInput[],
    title?: TitleInput | null,
    episode?: EpisodeInput | null,
  ): Promise<string>;
  deleteHistory(entryKey: string): Promise<string>;
  hideHistoryFromContinueWatching(entryKey: string): Promise<string | null>;
  hideTitleFromContinueWatching?(titleKey: string): Promise<number>;
  upsertProgress(input: ProgressInput): Promise<string>;
  clearProgress(): Promise<string>;
  upsertWatchlist(input: WatchlistInput): Promise<string>;
  deleteWatchlist(link: string): Promise<string>;
  upsertCollection(input: CollectionInput): Promise<string>;
  deleteCollection(id: string): Promise<string>;
  addMembership(watchlistLink: string, collectionId: string): Promise<string>;
  removeMembership(watchlistLink: string, collectionId: string): Promise<string>;
  upsertAsset(input: AssetInput): Promise<string>;
  upsertAssetAndLocalFile?(
    asset: AssetInput,
    localFile?: LocalFileInput | null,
    locators?: LocalLocatorInput[],
  ): Promise<string>;
  deleteAsset(mediaKey: string): Promise<string>;
  upsertLocalFile(input: LocalFileInput): Promise<void>;
  removeLocalFile(mediaKey: string): Promise<void>;

  upsertFeedCatalog(input: FeedCatalogInput): Promise<string>;
  deleteFeedCatalog(id: string): Promise<string>;
  upsertFeedSettings(input: FeedSettingsInput): Promise<string>;
  readFeedCatalogs(): Promise<FeedCatalogRecord[]>;
  readFeedSettings(): Promise<FeedSettingsRecord | null>;

  upsertProviderSource(input: ProviderSourceInput): Promise<string>;
  deleteProviderSource(author: string): Promise<string>;
  upsertProviderState(input: ProviderStateInput): Promise<string>;
  readProviderSources(): Promise<ProviderSourceRecord[]>;
  readProviderStates(): Promise<ProviderStateRecord[]>;

  readHistoryPage(options?: HistoryPageOptions): Promise<PageResult<HistoryRecord>>;
  readContinueWatching(limit: number): Promise<ContinueWatchingRecord[]>;
  readWatchlistPage(
    after?: WatchlistCursor,
    limit?: number,
    collectionId?: string,
  ): Promise<PageResult<WatchlistRecord>>;
  readCollections(): Promise<CollectionRecord[]>;
  readProgressForKeys(playableKeys: string[]): Promise<ProgressRecord[]>;
  readProgressUpdatedSince?(sinceMs: number): Promise<ProgressRecord[]>;
  readProgressPage(afterKey?: string, limit?: number): Promise<PageResult<ProgressRecord>>;
  readAssetsPage(afterKey?: string, limit?: number): Promise<PageResult<AssetWithLocalFile>>;
  readClearMarkers?(): Promise<ClearMarkerRecord[]>;
  listRejectedOps?(peerDeviceId?: string): Promise<RejectedOpRecord[]>;
  clearRejectedOps?(peerDeviceId?: string): Promise<void>;
  readDirtyHydrationCategories?(): Promise<DirtyCategoryRevision[]>;
  markCategoryHydrated?(category: string, revision: number): Promise<void>;
  countPendingChanges?(peerDeviceId?: string): Promise<number>;
  upsertLocalLocators?(locators: LocalLocatorInput[]): Promise<void>;
  getLocalLocators?(portableKeys: string[]): Promise<Record<string, string>>;
  touchDeviceSync?(deviceId: string): Promise<void>;
  getMetaValue?(key: string): Promise<string | null>;
  setMetaValue?(key: string, value: string): Promise<void>;

  readChangesSince(
    category: string,
    afterSeq: number,
    limit?: number,
    maxBytes?: number,
  ): Promise<ChangePage>;
  readChangesSinceForPeer?(
    peerDeviceId: string,
    category: string,
    afterSeq: number,
    limit?: number,
    maxBytes?: number,
  ): Promise<ChangePage>;
  readSnapshotPage(
    category: string,
    afterKey?: string,
    limit?: number,
    maxBytes?: number,
  ): Promise<SnapshotPage>;
  applyRemoteChanges(
    peerDeviceId: string,
    category: string,
    changes: SyncChange[],
    nextCursor?: number,
    maxDriftMs?: number,
  ): Promise<ApplyBatchResult>;
  updatePeerAck(peerDeviceId: string, category: string, ackedSeq: number): Promise<void>;
  compactChanges(category: string): Promise<number>;

  upsertDevice(input: DeviceInput): Promise<void>;
  getDevice(deviceId: string): Promise<DeviceRecord | null>;
  listDevices(): Promise<DeviceRecord[]>;
  removeDevice(deviceId: string): Promise<void>;
  touchDeviceContact(deviceId: string): Promise<void>;
  getPeerState(peerDeviceId: string, category: string): Promise<PeerStateRecord | null>;
  receiveSnapshot(
    peerDeviceId: string, category: string, generation: string,
    fetchPage: (cursor?: string) => Promise<SnapshotPage>,
    checkAccess: () => void,
  ): Promise<ApplyBatchResult & {watermarkSeq: number}>;
  hasPushedSnapshot(peerDeviceId: string, category: string, generation: string): Promise<boolean>;
  finishSnapshotPush(peerDeviceId: string, category: string, generation: string, seq: number): Promise<void>;
  setPeerReceiveState(
    peerDeviceId: string,
    category: string,
    dbGeneration: string | null,
    receiveCursor: number,
  ): Promise<void>;

  commitMigrationBatch(
    migrationId: string,
    sourceKind: string,
    checkpointJson: string,
    inventoryJson: string | null,
    batch: MigrationBatchPayload,
    meta?: {sourceFingerprint?: string; schemaVersion?: number; baselineJson?: string | null},
  ): Promise<void>;
  finalizeMigration(
    migrationId: string,
    validationJson: string,
    status: 'completed' | 'failed',
  ): Promise<void>;
  exportBackupRows(tables: string[]): Promise<BackupRows>;
  resetForBackupRestore(rows?: BackupRows, rotate?: boolean, replace?: string[]): Promise<StoreMeta>;
  eraseAllData(): Promise<StoreMeta>;

  getAssetWithLocalFile?(mediaKey: string): Promise<AssetWithLocalFile | null>;
  getLocalFile?(mediaKey: string): Promise<LocalFileRecord | null>;
  listAvailableLocalAssets?(): Promise<AssetWithLocalFile[]>;
  listSubtitlesForAsset?(parentMediaKey: string): Promise<AssetWithLocalFile[]>;
  findLocalFileByDigest?(digestSha256: string): Promise<AssetWithLocalFile | null>;
  updateAssetLocalDigest?(
    mediaKey: string,
    digestSha256: string,
    totalBytes: number,
    verifiedAtMs: number,
  ): Promise<void>;
  upsertTransfer?(input: TransferInput): Promise<TransferRecord>;
  getTransfer?(transferId: string): Promise<TransferRecord | null>;
  findActiveTransfer?(
    peerDeviceId: string,
    mediaKey: string,
    direction: TransferDirection,
  ): Promise<TransferRecord | null>;
  listTransfers?(peerDeviceId?: string, states?: string[]): Promise<TransferRecord[]>;
  deleteTransfer?(transferId: string): Promise<void>;
  cancelTransfersForPeer?(
    peerDeviceId: string,
    pauseReason?: string | null,
  ): Promise<TransferRecord[]>;
  recordVerifiedRange?(input: VerifiedRangeInput): Promise<number>;
  listVerifiedRanges?(transferId: string): Promise<VerifiedRangeRecord[]>;
  clearVerifiedRanges?(transferId: string): Promise<void>;
  addNetworkUsage?(input: NetworkUsageInput): Promise<NetworkUsageRecord>;
  listNetworkUsage?(periodKey?: string): Promise<NetworkUsageRecord[]>;
}
