import {resumeCard} from './resumeCard';
import {mainStorage} from '../storage/StorageService';
import {extensionManager} from '../services/ExtensionManager';
import {sourceTokenStorage} from '../storage/sourceTokenStorage';
import {extensionStorage} from '../storage/extensionStorage';
import useContentStore from '../zustand/contentStore';
import useContinueWatchingStore from '../zustand/continueWatchingStore';
import useExternalListStore from '../zustand/externalListStore';
import useFeedStore from '../zustand/feedStore';
import useFollowedShowsStore from '../zustand/followedShowsStore';
import useWatchListStore from '../zustand/watchListStore';
import {
  ackSyncCursor,
  AccountApiError,
  createLiveSyncTicket,
  getMe,
  getSyncSummary,
  logoutSession,
  pullSyncDelta,
  pullSyncSnapshot,
  pushSyncOperations,
  requireAccountBackend,
  setSessionRevokedHandler,
  updateSyncSelection,
} from './apiClient';
import {
  applyRemoteCategoryRecords,
  buildExportOpsForCategory,
  countLocalItemsByCategory,
  isKnownSyncCategory,
  isLocalImport,
} from './categoryAdapters';
import {accountBackendEnabled} from './config';
import {notifyFolderSyncRebase, isApplyingCloudSync} from './folderSyncBridge';
import {guestCounts, loadProfileData} from './profileData';
import {validatePublicHttpsUrl} from './iconPresets';
import {
  buildMediaBundleForIds,
  copyGuestMediaIntoScope,
  findTitleIdByProviderLink,
  findProviderLinkForTitle,
  ingestRemoteMediaBundle,
  promoteTitleToSeries,
  resolveSourceRefForProvider,
  setMediaRegistryScope,
} from './mediaRegistry';
import usePersonalTrackingStore, {
  copyGuestPersonalDataIntoScope,
  setPersonalChangeListener,
  type PersonalChangeEvent,
} from './personalTrackingStore';
import {
  getAccountSession,
  getActiveAccountKey,
  getActiveAccountSession,
  listSavedAccounts,
  profileNamespaceKey,
  removeAccountSession,
  setActiveAccountKey,
  updateAccountSessionMeta,
} from './secureStore';
import useSyncStateStore, {createCategoryMap, makeRecordRevKey} from './syncStateStore';
import {
  SYNC_CATEGORIES,
  type HandoffCheckpoint,
  type SyncCategory,
  type SyncSummaryResponse,
} from './types';

const PUSH_BATCH_SIZE = 50;
const PULL_PAGE_LIMIT = 100;
const DEBOUNCE_PUSH_MS = 2000;
const FALLBACK_POLL_MS = 60_000;
const PROFILE_REFRESH_INTERVAL_MS = 5 * 60_000;

let bootstrapped = false;
let syncFlight: Promise<void> | null = null;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let liveSocket: WebSocket | null = null;
let pollTimer: ReturnType<typeof setInterval> | undefined;
let backoffMs = 2000;
let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
let sessionEpoch = 0;
let connectionEpoch = 0;
let pendingCategories = new Set<SyncCategory>();
let selectionDirty = true;
let lastProfileRefreshAt = 0;

function invalidateSessionWork(): void {
  sessionEpoch++;
  syncFlight = null;
  pendingCategories = new Set();
  clearTimers();
  stopLiveConnection();
  lastExportedFingerprints.clear();
  selectionDirty = true;
  lastProfileRefreshAt = 0;
}

function canSync(epoch: number, category: SyncCategory): boolean {
  const state = useSyncStateStore.getState();
  return epoch === sessionEpoch && state.signedIn && state.onboardingComplete &&
    !state.paused && state.enabledCategories[category];
}
const lastExportedFingerprints = new Map<string, string>();
const DIFF_EXPORT_CATEGORIES: readonly SyncCategory[] = ['settings', 'sources', 'providers'];

function enqueueChangedOpsForCategory(category: SyncCategory, baseline = false): void {
  const s = useSyncStateStore.getState();
  const ops = buildExportOpsForCategory(category);
  for (const op of ops) {
    const fpKey = `${category}:${op.kind}:${op.recordId}`;
    const fp = JSON.stringify({payload: op.payload, deleted: op.deleted});
    if (lastExportedFingerprints.get(fpKey) === fp) continue;
    lastExportedFingerprints.set(fpKey, fp);
    if (!baseline) s.enqueueOp(op);
  }
}

function buildWsUrl(serverUrl: string, profileId: string, categories: SyncCategory[]): string {
  const base = serverUrl
    .replace(/^https:/i, 'wss:')
    .replace(/^http:/i, 'ws:')
    .replace(/\/+$/, '');
  const qs = categories.length ? `?categories=${encodeURIComponent(categories.join(','))}` : '';
  return `${base}/v1/profiles/${encodeURIComponent(profileId)}/sync/live${qs}`;
}

function handlePersonalEvent(event: PersonalChangeEvent): void {
  const state = useSyncStateStore.getState();
  if (!state.signedIn || !state.onboardingComplete || !state.enabledCategories[event.category]) {
    return;
  }
  state.enqueueOp({
    category: event.category,
    kind: event.kind,
    recordId: event.recordId,
    baseRevision: state.getRecordRevision(event.category, event.kind, event.recordId),
    titleId: 'titleId' in event ? event.titleId : null,
    episodeId: 'episodeId' in event ? (event.episodeId ?? null) : null,
    payload: event.payload,
    deleted: event.deleted,
  });
  scheduleDebouncedSync();
}

function scheduleDebouncedSync(): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = undefined;
    void accountSyncEngine.syncNow({reason: 'debounced'});
  }, DEBOUNCE_PUSH_MS);
}

function clearTimers(): void {
  if (pushTimer) {
    clearTimeout(pushTimer);
    pushTimer = undefined;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = undefined;
  }
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
  }
}

function stopLiveConnection(): void {
  connectionEpoch++;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = undefined;
  if (liveSocket) {
    try {
      liveSocket.close(1000, 'client_disconnect');
    } catch {
      // ignore close error
    }
    liveSocket = null;
  }
  useSyncStateStore.getState().setRuntimeSlice({liveConnected: false});
}

function ensureFallbackPolling(): void {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    const s = useSyncStateStore.getState();
    if (!s.signedIn || !s.onboardingComplete || s.paused || s.liveConnected) return;
    void accountSyncEngine.syncNow({reason: 'poll'});
  }, FALLBACK_POLL_MS);
}

function applyActiveSessionToStores(): boolean {
  invalidateSessionWork();
  const activeKey = accountBackendEnabled ? getActiveAccountKey() : null;
  const session = activeKey ? getActiveAccountSession() : null;
  const savedAccounts = accountBackendEnabled ? listSavedAccounts() : [];
  const syncStore = useSyncStateStore.getState();

  if (!activeKey || !session) {
    setMediaRegistryScope('guest');
    usePersonalTrackingStore.getState().switchScope('guest');
    syncStore.switchProfileScope('guest');
    loadProfileData('guest');
    syncStore.setSessionSlice({
      signedIn: false,
      scopeKey: null,
      profileScope: 'guest',
      serverUrl: null,
      serverId: null,
      webOrigin: null,
      account: null,
      primaryProfile: null,
      verifiedEmail: null,
      twoFactorEnabled: false,
      device: null,
      quotas: null,
      usage: null,
      savedAccounts,
    });
    return false;
  }

  const profileScope = profileNamespaceKey(
    session.serverId,
    session.accountId,
    session.primaryProfileId,
  );
  setMediaRegistryScope(profileScope);
  usePersonalTrackingStore.getState().switchScope(profileScope);
  syncStore.switchProfileScope(profileScope);
  loadProfileData(profileScope);
  for (const category of DIFF_EXPORT_CATEGORIES) enqueueChangedOpsForCategory(category, true);
  syncStore.setSessionSlice({
    signedIn: true,
    scopeKey: activeKey,
    profileScope,
    serverUrl: session.serverUrl,
    serverId: session.serverId,
    webOrigin: session.webOrigin,
    account: {
      id: session.accountId,
      username: session.username,
      primaryProfileId: session.primaryProfileId,
      state: 'active',
      createdAt: 0,
    },
    device: {
      id: session.deviceId,
      name: session.deviceName,
      platform: session.platform,
    },
    savedAccounts,
  });
  return true;
}

function resetGeneration(category: SyncCategory, generation: number): void {
  const s = useSyncStateStore.getState();
  const revisions = {...s.revisions};
  const removed = [];
  for (const key of Object.keys(revisions)) {
    if (!key.startsWith(category + ':')) continue;
    const [, kind, ...parts] = key.split(':');
    removed.push({
      kind, recordId: parts.join(':'), deleted: true, revision: 0, schemaVersion: 1,
      titleId: null, episodeId: null, payload: null, updatedAt: Date.now(),
    });
    delete revisions[key];
  }
  applyRemoteCategoryRecords(category, removed);
  const stale = s.outbox.filter(op => op.category === category);
  s.updatePersisted({
    revisions,
    outbox: s.outbox.filter(op => op.category !== category),
    conflicts: [
      ...s.conflicts.filter(c => c.category !== category),
      ...stale.map(op => ({
        id: 'reset_' + op.opId, category, kind: op.kind, recordId: op.recordId,
        titleId: op.titleId ?? null, episodeId: op.episodeId ?? null,
        localPayload: op.payload, localDeleted: op.deleted, remotePayload: null,
        remoteDeleted: true, remoteRevision: 0, createdAt: Date.now(),
      })),
    ],
    generations: {...s.generations, [category]: generation},
    cursors: {...s.cursors, [category]: 0},
    ...(category === 'progress' ? {handoffCheckpoints: {}} : {}),
  });
  if (DIFF_EXPORT_CATEGORIES.includes(category)) enqueueChangedOpsForCategory(category, true);
  notifyFolderSyncRebase();
}

async function pullCategory(
  profileId: string,
  scopeKey: string,
  category: SyncCategory,
  epoch: number,
): Promise<void> {
  const syncStore = useSyncStateStore.getState();
  let generation = syncStore.generations[category] || 1;
  let cursor = syncStore.cursors[category] || 0;
  let useSnapshot = cursor === 0;

  while (canSync(epoch, category)) {
    let page;
    try {
      page = useSnapshot
        ? await pullSyncSnapshot(
            profileId,
            {category, after: cursor, limit: PULL_PAGE_LIMIT, generation: cursor > 0 ? generation : undefined},
            scopeKey,
          )
        : await pullSyncDelta(
            profileId,
            {category, since: cursor, limit: PULL_PAGE_LIMIT, generation},
            scopeKey,
          );
    } catch (err) {
      if (
        err instanceof AccountApiError &&
        (err.code === 'stale_generation' || err.code === 'cursor_expired' || err.code === 'invalid_cursor')
      ) {
        if (useSnapshot && cursor === 0) throw err;
        useSnapshot = true;
        cursor = 0;
        continue;
      }
      throw err;
    }

    if (!canSync(epoch, category)) return;
    if (!page.initialized) {
      syncStore.setCursorAndGeneration(category, page.generation || 1, 0, Date.now());
      return;
    }

    if (page.encoding === 'sealed') {
      throw new Error('Encrypted sync is unavailable on this device.');
    }
    if (page.generation !== generation) {
      // Old operations must never be relabelled with a new generation after
      // another device clears or replaces a category.
      resetGeneration(category, page.generation);
    }
    if (page.media) {
      ingestRemoteMediaBundle(page.media);
    }
    if (page.records.length > 0) {
      const state = useSyncStateStore.getState();
      const unapplied = page.records.filter(record => {
        const revision = state.getRecordRevision(category, record.kind, record.recordId);
        // Acknowledged local writes can echo back after a newer local edit.
        return record.revision > revision;
      });
      applyRemoteCategoryRecords(category, unapplied);
      if (category === 'settings') enqueueChangedOpsForCategory(category, true);
      notifyFolderSyncRebase();
    }

    generation = page.generation;
    cursor = page.nextCursor;
    syncStore.setCursorAndGeneration(category, generation, cursor, Date.now());

    if (!page.hasMore) {
      await ackSyncCursor(profileId, {category, generation, cursor}, scopeKey).catch(() => {
        // Cursor is durably applied locally; server ack can retry on the next sync.
      });
      return;
    }
  }
}

async function pushCategoryOutbox(
  profileId: string,
  scopeKey: string,
  category: SyncCategory,
  epoch: number,
): Promise<void> {
  const syncStore = useSyncStateStore.getState();
  const localOps = new Set<string>();
  const pending = syncStore.outbox.filter(op => {
    if (op.category !== category) return false;
    const ref = op.titleId ? findProviderLinkForTitle(op.titleId) : null;
    if (op.payload?.providerRef === 'local' || (ref && isLocalImport(ref.providerValue, ref.link))) {
      localOps.add(op.opId);
      return false;
    }
    return true;
  });
  if (localOps.size) syncStore.removeOutboxOps(localOps);
  if (pending.length === 0) return;

  for (let i = 0; i < pending.length; i += PUSH_BATCH_SIZE) {
    if (!canSync(epoch, category)) return;
    const current = useSyncStateStore.getState();
    const personal = usePersonalTrackingStore.getState();
    const batch = pending.slice(i, i + PUSH_BATCH_SIZE).filter(op =>
      (!op.titleId || !personal.isTitleExcluded(op.titleId)) &&
      current.outbox.some(queued => queued.opId === op.opId),
    );
    if (!batch.length) continue;
    const generation = useSyncStateStore.getState().generations[category] || 1;
    const cursor = useSyncStateStore.getState().cursors[category] || 0;
    for (const op of batch) {
      if (!op.deleted && op.titleId && op.episodeId) {
        promoteTitleToSeries(op.titleId);
      }
    }
    const titleIds = batch
      .map(op => op.titleId)
      .filter((id): id is string => Boolean(id));
    const episodeIds = batch
      .map(op => op.episodeId)
      .filter((id): id is string => Boolean(id));
    const media = buildMediaBundleForIds(titleIds, episodeIds);
    // Self-heal missing or misclassified media metadata for queued operations,
    // including already-stuck outbox items from before a title was promoted.
    for (const op of batch) {
      if (op.deleted || !op.titleId) continue;
      let existingTitle = media.titles.find(t => t.id === op.titleId);
      if (!existingTitle) {
        const rawTitle =
          typeof op.payload?.title === 'string' && op.payload.title.trim()
            ? op.payload.title.trim().slice(0, 300)
            : 'Untitled';
        existingTitle = {
          id: op.titleId,
          kind: op.episodeId || op.payload?.kind === 'series' ? 'series' : 'movie',
          title: rawTitle,
        };
        media.titles.push(existingTitle);
      } else if (op.episodeId && existingTitle.kind !== 'series') {
        existingTitle.kind = 'series';
      }
      if (
        op.episodeId &&
        !media.episodes.some(ep => ep.id === op.episodeId && ep.seriesId === op.titleId)
      ) {
        media.episodes.push({id: op.episodeId, seriesId: op.titleId});
      }
    }

    const res = await pushSyncOperations(
      profileId,
      {
        media: media.titles.length || media.aliases.length || media.episodes.length ? media : undefined,
        operations: batch.map(op => ({
          opId: op.opId,
          category: op.category,
          generation,
          cursor,
          kind: op.kind,
          recordId: op.recordId,
          baseRevision: op.baseRevision,
          schemaVersion: 1,
          titleId: op.deleted ? null : op.titleId ?? null,
          episodeId: op.deleted ? null : op.episodeId ?? null,
          payload: op.deleted ? null : op.payload,
          deleted: op.deleted,
        })),
      },
      scopeKey,
    );

    if (!canSync(epoch, category)) return;
    const removeIds = new Set<string>();
    const retryIds = new Set<string>();
    let needsRebase = false;

    for (const outcome of res.results) {
      const original = batch.find(b => b.opId === outcome.opId);
      if (outcome.status === 'accepted') {
        removeIds.add(outcome.opId);
        if (typeof outcome.revision === 'number') {
          const state = useSyncStateStore.getState();
          const revision = outcome.revision;
          const key = makeRecordRevKey(category, outcome.kind, outcome.recordId);
          state.updatePersisted({
            revisions: {...state.revisions, [key]: revision},
            outbox: state.outbox.map(op =>
              op.opId !== outcome.opId && op.category === category &&
              op.kind === outcome.kind && op.recordId === outcome.recordId &&
              op.baseRevision === original?.baseRevision ? {...op, baseRevision: revision} : op,
            ),
          });
        }
      } else if (outcome.status === 'conflict') {
        removeIds.add(outcome.opId);
        if (original) {
          useSyncStateStore.getState().addConflict({
            id: `cnf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
            category: outcome.category,
            kind: outcome.kind,
            recordId: outcome.recordId,
            titleId: original.titleId ?? null,
            episodeId: original.episodeId ?? null,
            localPayload: original.payload,
            localDeleted: original.deleted,
            remotePayload: outcome.current?.payload ?? null,
            remoteDeleted: outcome.current?.deleted ?? true,
            remoteRevision: outcome.current?.revision ?? 0,
            createdAt: Date.now(),
          });
        }
      } else if (outcome.status === 'stale_generation' || outcome.status === 'cursor_expired') {
        needsRebase = true;
        retryIds.add(outcome.opId);
      } else if (outcome.status === 'category_disabled') {
        selectionDirty = true;
        throw new Error('Device sync selection changed. Retry to reconnect.');
      } else if (outcome.status === 'op_id_conflict') {
        removeIds.add(outcome.opId);
        useSyncStateStore.getState().addDiagnostic({
          category: outcome.category,
          level: 'warn',
          code: 'op_id_conflict',
          message: `Skipped conflicting operation ${outcome.recordId}`,
        });
      } else if (outcome.status === 'device_revoked' || outcome.status === 'account_inactive') {
        setActiveAccountKey(null);
        removeAccountSession(scopeKey);
        stopLiveConnection();
        applyActiveSessionToStores();
        return;
      } else {
        retryIds.add(outcome.opId);
      }
    }

    useSyncStateStore.getState().removeOutboxOps(removeIds);
    useSyncStateStore.getState().incrementOutboxAttempts(retryIds);

    if (needsRebase) {
      useSyncStateStore.getState().setCursorAndGeneration(category, generation, 0);
      await pullCategory(profileId, scopeKey, category, epoch);
      if (canSync(epoch, category) && batch.every(op => op.attempts === 0)) {
        pendingCategories.add(category);
      }
      return;
    }
  }
}

export const accountSyncEngine = {
  async bootstrap(): Promise<void> {
    if (!accountBackendEnabled || bootstrapped) return;
    bootstrapped = true;

    setPersonalChangeListener(handlePersonalEvent);
    setSessionRevokedHandler((revokedKey, reason) => {
      if (useSyncStateStore.getState().scopeKey === revokedKey) {
        setActiveAccountKey(null);
        stopLiveConnection();
        clearTimers();
        useSyncStateStore.getState().addDiagnostic({
          level: 'warn',
          code: reason,
          message: 'Session ended. Sign in again to resume cloud sync.',
        });
        applyActiveSessionToStores();
      }
    });

    usePersonalTrackingStore.subscribe((state, previous) => {
      if (previous.excludedTitleIds === state.excludedTitleIds || previous.scope !== state.scope) return;
      const sync = useSyncStateStore.getState();
      sync.removeOutboxOps(new Set(sync.outbox
        .filter(op => op.titleId && state.excludedTitleIds.includes(op.titleId))
        .map(op => op.opId)));
    });

    // Subscribe to existing stores for automatic outbox enqueueing when categories are enabled.
    let prevWatchList = useWatchListStore.getState().watchList;
    let prevCollections = useWatchListStore.getState().collections;
    useWatchListStore.subscribe(state => {
      const s = useSyncStateStore.getState();
      if (isApplyingCloudSync() || !s.signedIn || !s.onboardingComplete || !s.enabledCategories.library) {
        prevWatchList = state.watchList;
        prevCollections = state.collections;
        return;
      }
      if (usePersonalTrackingStore.getState().incognitoMode) {
        prevWatchList = state.watchList;
        prevCollections = state.collections;
        return;
      }
      const nextByLink = new Map(state.watchList.map(item => [item.link, item]));
      for (const prevItem of prevWatchList) {
        if (isLocalImport(prevItem.provider, prevItem.link)) continue;
        const titleId = prevItem.link.startsWith('vega:')
          ? prevItem.link.slice(5)
          : findTitleIdByProviderLink(prevItem.provider, prevItem.link);
        if (!titleId) continue;
        const nextItem = nextByLink.get(prevItem.link);
        for (const id of prevItem.collections ?? []) {
          if (nextItem?.collections?.includes(id)) continue;
          const recordId = id + '::' + titleId;
          s.enqueueOp({
            category: 'library', kind: 'membership', recordId,
            baseRevision: s.getRecordRevision('library', 'membership', recordId),
            payload: null, deleted: true,
          });
        }
        if (nextItem) continue;
        s.enqueueOp({
          category: 'library',
          kind: 'item',
          recordId: titleId,
          baseRevision: s.getRecordRevision('library', 'item', titleId),
          titleId: null,
          episodeId: null,
          payload: null,
          deleted: true,
        });
      }
      const nextCollectionIds = new Set(state.collections.map(c => c.id));
      for (const prevCol of prevCollections) {
        if (nextCollectionIds.has(prevCol.id)) continue;
        s.enqueueOp({
          category: 'library',
          kind: 'collection',
          recordId: prevCol.id,
          baseRevision: s.getRecordRevision('library', 'collection', prevCol.id),
          titleId: null,
          episodeId: null,
          payload: null,
          deleted: true,
        });
      }
      const previousItems = new Map(prevWatchList.map(item => [item.link, item]));
      const previousCols = new Map(prevCollections.map(col => [col.id, col]));
      const changed = new Set<string>();
      for (const item of state.watchList) {
        if (JSON.stringify(item) !== JSON.stringify(previousItems.get(item.link))) changed.add(item.link);
      }
      for (const col of state.collections) {
        if (JSON.stringify(col) !== JSON.stringify(previousCols.get(col.id))) changed.add(col.id);
      }
      prevWatchList = state.watchList;
      prevCollections = state.collections;
      for (const op of buildExportOpsForCategory('library', changed)) {
        s.enqueueOp(op);
      }
      scheduleDebouncedSync();
    });

    useExternalListStore.subscribe((state, previous) => {
      const s = useSyncStateStore.getState();
      if (state.importedLists === previous.importedLists || isApplyingCloudSync() ||
          !s.signedIn || !s.onboardingComplete || !s.enabledCategories.imports) return;
      const ids = new Set(state.importedLists.map(list => list.id));
      for (const list of previous.importedLists) {
        if (ids.has(list.id)) continue;
        s.enqueueOp({
          category: 'imports', kind: 'external_list', recordId: list.id,
          baseRevision: s.getRecordRevision('imports', 'external_list', list.id),
          payload: null, deleted: true,
        });
      }
      for (const op of buildExportOpsForCategory('imports')) {
        const next = state.importedLists.find(list => list.id === op.recordId);
        if (next && !previous.importedLists.includes(next)) s.enqueueOp(op);
      }
      scheduleDebouncedSync();
    });

    let prevFeedCatalogs = useFeedStore.getState().catalogs;
    useFeedStore.subscribe(state => {
      const s = useSyncStateStore.getState();
      if (isApplyingCloudSync()) {
        prevFeedCatalogs = state.catalogs;
        return;
      }
      if (!s.userModifiedFeed) s.updatePersisted({userModifiedFeed: true});
      if (!s.signedIn || !s.onboardingComplete || !s.enabledCategories.feed) {
        prevFeedCatalogs = state.catalogs;
        return;
      }
      const nextCatalogIds = new Set(state.catalogs.map(c => c.id));
      for (const prevCat of prevFeedCatalogs) {
        if (nextCatalogIds.has(prevCat.id)) continue;
        s.enqueueOp({
          category: 'feed',
          kind: 'catalog',
          recordId: prevCat.id,
          baseRevision: s.getRecordRevision('feed', 'catalog', prevCat.id),
          titleId: null,
          episodeId: null,
          payload: null,
          deleted: true,
        });
      }
      prevFeedCatalogs = state.catalogs;
      for (const op of buildExportOpsForCategory('feed')) {
        s.enqueueOp(op);
      }
      scheduleDebouncedSync();
    });

    let prevFollowedShows = useFollowedShowsStore.getState().shows;
    useFollowedShowsStore.subscribe(state => {
      const s = useSyncStateStore.getState();
      if (isApplyingCloudSync() || !s.signedIn || !s.onboardingComplete || !s.enabledCategories.follows) {
        prevFollowedShows = state.shows;
        return;
      }
      const nextIds = new Set(state.shows.map(show => show.id));
      for (const prevShow of prevFollowedShows) {
        if (nextIds.has(prevShow.id)) continue;
        const titleId = findTitleIdByProviderLink(prevShow.provider, prevShow.link);
        if (!titleId) continue;
        s.enqueueOp({
          category: 'follows',
          kind: 'follow',
          recordId: titleId,
          baseRevision: s.getRecordRevision('follows', 'follow', titleId),
          titleId: null,
          episodeId: null,
          payload: null,
          deleted: true,
        });
      }
      const previous = new Map(prevFollowedShows.map(show => [show.id, show]));
      const changed = new Set(state.shows.filter(show => {
        const old = previous.get(show.id);
        return !old || old.seasonTitle !== show.seasonTitle;
      }).map(show => show.id));
      prevFollowedShows = state.shows;
      for (const op of buildExportOpsForCategory('follows', changed)) {
        s.enqueueOp(op);
      }
      scheduleDebouncedSync();
    });

    let prevContinueWatching = useContinueWatchingStore.getState().items;
    useContinueWatchingStore.subscribe(state => {
      const s = useSyncStateStore.getState();
      if (isApplyingCloudSync() || !s.signedIn || !s.onboardingComplete || !s.enabledCategories.progress) {
        prevContinueWatching = state.items;
        return;
      }
      if (usePersonalTrackingStore.getState().incognitoMode) {
        prevContinueWatching = state.items;
        return;
      }
      // Trimming at the 30-item Continue Watching cap must never emit cloud deletions.
      const prevIds = new Set(prevContinueWatching.map(item => item.id));
      const nextIds = new Set(state.items.map(item => item.id));
      const trimmedAtCapacity =
        prevContinueWatching.length >= 30 &&
        state.items.length >= 30 &&
        state.items.some(item => !prevIds.has(item.id));
      if (!trimmedAtCapacity) {
        for (const prevItem of prevContinueWatching) {
          if (nextIds.has(prevItem.id) || isLocalImport(prevItem.providerValue, prevItem.infoUrl)) continue;
          const titleId = findTitleIdByProviderLink(prevItem.providerValue, prevItem.infoUrl);
          if (!titleId) continue;
          s.enqueueOp({
            category: 'progress',
            kind: 'resume',
            recordId: titleId,
            baseRevision: s.getRecordRevision('progress', 'resume', titleId),
            titleId,
            episodeId: null,
            payload: {dismissed: true, updatedAtMs: Date.now()},
            deleted: false,
          });
        }
      }
      const changed = new Set(state.items.filter(item => !prevContinueWatching.includes(item)).map(item => item.id));
      prevContinueWatching = state.items;
      for (const op of buildExportOpsForCategory('progress', changed)) {
        s.enqueueOp(op);
      }
      scheduleDebouncedSync();
    });

    const signedIn = applyActiveSessionToStores();
    if (signedIn) {
      await this.refreshProfile().catch(() => {});
      const s = useSyncStateStore.getState();
      if (s.onboardingComplete && !s.paused) {
        void this.syncNow({reason: 'bootstrap'});
        void this.connectLiveSync();
        ensureFallbackPolling();
      }
    }
  },

  async onSignedIn(): Promise<{
    summary: SyncSummaryResponse | null;
    localCounts: Record<SyncCategory, number>;
    canSkipMergeReview: boolean;
  }> {
    requireAccountBackend();
    applyActiveSessionToStores();
    await this.refreshProfile().catch(() => {});
    const preview = await this.prepareFirstSignInPreview();
    const syncStore = useSyncStateStore.getState();
    if (!syncStore.onboardingComplete) {
      syncStore.setRuntimeSlice({pendingOnboarding: true});
    } else {
      this.onAppForeground();
    }
    return preview;
  },

  async refreshProfile(): Promise<void> {
    const scopeKey = useSyncStateStore.getState().scopeKey;
    if (!scopeKey) return;
    const epoch = sessionEpoch;
    const me = await getMe(scopeKey);
    if (epoch !== sessionEpoch) return;
    lastProfileRefreshAt = Date.now();
    updateAccountSessionMeta(scopeKey, {
      username: me.account.username,
      primaryProfileId: me.account.primaryProfileId,
    });
    useSyncStateStore.getState().setSessionSlice({
      account: me.account,
      primaryProfile: me.primaryProfile,
      verifiedEmail: me.verifiedEmail,
      twoFactorEnabled: me.twoFactorEnabled,
      quotas: me.quotas,
      usage: me.usage,
      savedAccounts: listSavedAccounts(),
    });
  },

  async prepareFirstSignInPreview(): Promise<{
    summary: SyncSummaryResponse | null;
    localCounts: Record<SyncCategory, number>;
    canSkipMergeReview: boolean;
  }> {
    const epoch = sessionEpoch;
    const localCounts = {...countLocalItemsByCategory(), ...guestCounts()};
    const s = useSyncStateStore.getState();
    let summary: SyncSummaryResponse | null = null;
    if (s.scopeKey && s.account?.primaryProfileId) {
      try {
        summary = await getSyncSummary(s.account.primaryProfileId, s.scopeKey);
        if (epoch === sessionEpoch) s.setSessionSlice({quotas: summary.quotas, usage: summary.usage});
      } catch {
        summary = null;
      }
    }
    const totalLocal = Object.values(localCounts).reduce((sum, n) => sum + n, 0);
    return {
      summary,
      localCounts,
      canSkipMergeReview: totalLocal === 0 && s.conflicts.length === 0,
    };
  },

  async completeOnboarding(options: {
    mode: 'all' | 'custom' | 'local';
    categories?: Partial<Record<SyncCategory, boolean>>;
    mergeGuestData: boolean;
  }): Promise<void> {
    const syncStore = useSyncStateStore.getState();
    const scopeKey = syncStore.scopeKey;
    const profileId = syncStore.account?.primaryProfileId;
    if (!scopeKey || !profileId) return;

    const enabled = createCategoryMap(category => {
      if (options.mode === 'all') return true;
      if (options.mode === 'local') return false;
      return Boolean(options.categories?.[category]);
    });

    const epoch = sessionEpoch;
    if (options.mode !== 'local') {
      const summary = await updateSyncSelection(profileId, {categories: enabled}, scopeKey);
      if (epoch !== sessionEpoch) return;
      selectionDirty = false;
      for (const item of summary.categories) {
        if (enabled[item.category]) syncStore.setCursorAndGeneration(item.category, item.generation || 1, 0);
      }
    }
    // Device settings and extensions may have changed while setup was open.
    // Only changes made after this decision qualify for incremental upload.
    for (const category of DIFF_EXPORT_CATEGORIES) enqueueChangedOpsForCategory(category, true);
    if (options.mergeGuestData) {
      loadProfileData(syncStore.profileScope, true);
      copyGuestMediaIntoScope(syncStore.profileScope);
      copyGuestPersonalDataIntoScope(syncStore.profileScope);
      usePersonalTrackingStore.getState().switchScope(syncStore.profileScope);
    }

    syncStore.updatePersisted({
      onboardingComplete: true,
      enabledCategories: enabled,
      paused: options.mode === 'local',
    });
    syncStore.setRuntimeSlice({pendingOnboarding: false});

    if (options.mode !== 'local') {
      for (const category of SYNC_CATEGORIES) {
        if (!enabled[category] || !options.mergeGuestData) continue;
        // Enqueue local data for selected categories without auto-installing any provider/source.
        for (const op of buildExportOpsForCategory(category)) {
          useSyncStateStore.getState().enqueueOp(op);
        }
      }
      await this.syncNow({reason: 'onboarding'});
      if (epoch !== sessionEpoch) return;
      void this.connectLiveSync();
      ensureFallbackPolling();
    }
  },

  async setCategoryToggle(category: SyncCategory, enabled: boolean): Promise<void> {
    const state = useSyncStateStore.getState();
    if (!state.onboardingComplete) return;
    state.setCategoryEnabled(category, enabled);
    await this.selectionChanged();
  },

  async setAllCategoriesToggle(enabled: boolean): Promise<void> {
    const state = useSyncStateStore.getState();
    if (!state.onboardingComplete) return;
    state.setAllCategoriesEnabled(enabled);
    await this.selectionChanged();
  },

  async selectionChanged(): Promise<void> {
    selectionDirty = true;
    stopLiveConnection();
    const epoch = sessionEpoch;
    await this.syncNow({reason: 'selection'});
    if (epoch === sessionEpoch && !selectionDirty) void this.connectLiveSync();
  },

  setPaused(paused: boolean): void {
    useSyncStateStore.getState().setPaused(paused);
    if (paused) {
      this.disconnectLiveSync();
    } else {
      this.onAppForeground();
    }
  },

  async syncNow(options?: {categories?: SyncCategory[]; reason?: string}): Promise<void> {
    if (!accountBackendEnabled) return;
    const s = useSyncStateStore.getState();
    if (!s.signedIn || !s.onboardingComplete || !s.scopeKey || !s.account?.primaryProfileId || s.paused) return;
    const epoch = sessionEpoch;
    const profileId = s.account.primaryProfileId;
    const scopeKey = s.scopeKey;
    const queue = pendingCategories;
    for (const category of options?.categories ?? SYNC_CATEGORIES) {
      if (s.enabledCategories[category]) queue.add(category);
    }
    if (syncFlight) return syncFlight;
    if (!queue.size && !selectionDirty) return;

    // Drain subsequent live events and local edits even if their category was
    // already processed by the current pass.
    syncFlight = Promise.resolve().then(async () => {
      if (epoch !== sessionEpoch) return;
      s.setRuntimeSlice({isSyncing: true, lastSyncError: null});
      let failed = false;
      try {
        while (epoch === sessionEpoch && !useSyncStateStore.getState().paused &&
               (selectionDirty || queue.size)) {
          if (selectionDirty) {
            const categories = useSyncStateStore.getState().enabledCategories;
            await updateSyncSelection(profileId, {categories}, scopeKey);
            if (epoch !== sessionEpoch) return;
            if (categories !== useSyncStateStore.getState().enabledCategories) continue;
            selectionDirty = false;
            if (useSyncStateStore.getState().paused) return;
          }
          const category = queue.values().next().value;
          if (!category) break;
          queue.delete(category);
          if (!canSync(epoch, category)) continue;
          try {
            if (DIFF_EXPORT_CATEGORIES.includes(category)) enqueueChangedOpsForCategory(category);
            await pullCategory(profileId, scopeKey, category, epoch);
            if (!canSync(epoch, category)) continue;
            if (category === 'progress') {
              const key = 'resume-card-v1:' + scopeKey + ':' + profileId;
              if (!mainStorage.getBool(key)) {
                const local = useContinueWatchingStore.getState().items.filter(item =>
                  !item.episode?.link?.startsWith('vega-sync://') && !isLocalImport(item.providerValue, item.infoUrl));
                for (const op of buildExportOpsForCategory('progress', new Set(local.map(item => item.id)))) {
                  const cp = op.titleId && useSyncStateStore.getState().handoffCheckpoints[op.titleId];
                  if (cp && cp.updatedAtMs > Number(op.payload?.updatedAtMs)) continue;
                  s.enqueueOp(op);
                }
                mainStorage.setBool(key, true);
              }
            }
            await pushCategoryOutbox(profileId, scopeKey, category, epoch);
          } catch (err) {
            if (!canSync(epoch, category)) continue;
            if (err instanceof AccountApiError && err.code === 'category_disabled') selectionDirty = true;
            if (selectionDirty || !(err instanceof AccountApiError) || err.status !== 400) throw err;
            failed = true;
            s.setRuntimeSlice({lastSyncError: err.message});
            s.addDiagnostic({category, level: 'error', code: err.code, message: err.message});
          }
        }
        if (epoch !== sessionEpoch || failed || useSyncStateStore.getState().paused) return;
        s.updatePersisted({lastFullSyncAt: Date.now()});
        backoffMs = 2000;
      } catch (err) {
        if (epoch !== sessionEpoch) return;
        const message = err instanceof Error ? err.message : 'Sync failed';
        s.setRuntimeSlice({lastSyncError: message});
        s.addDiagnostic({
          level: 'error',
          code: err instanceof AccountApiError ? err.code : 'sync_error',
          message,
        });
        backoffMs = Math.min(backoffMs * 2, 120_000);
      } finally {
        if (epoch === sessionEpoch) {
          syncFlight = null;
          s.setRuntimeSlice({isSyncing: false});
        }
      }
    });
    return syncFlight;
  },

  async connectLiveSync(): Promise<void> {
    if (!accountBackendEnabled) return;
    const s = useSyncStateStore.getState();
    if (!s.signedIn || !s.onboardingComplete || !s.scopeKey || !s.account?.primaryProfileId || !s.serverUrl || s.paused) {
      return;
    }
    const categories = SYNC_CATEGORIES.filter(cat => s.enabledCategories[cat]);
    if (categories.length === 0) return;

    stopLiveConnection();
    const attempt = connectionEpoch;
    try {
      const ticketRes = await createLiveSyncTicket(
        s.account.primaryProfileId,
        categories,
        s.scopeKey,
      );
      if (attempt !== connectionEpoch || useSyncStateStore.getState().paused) return;
      const wsUrl = buildWsUrl(s.serverUrl, s.account.primaryProfileId, ticketRes.categories);
      const socket = new WebSocket(wsUrl, ['vega-sync-v1', `vega-ticket.${ticketRes.ticket}`]);
      liveSocket = socket;

      socket.onopen = () => {
        if (attempt !== connectionEpoch) return;
        backoffMs = 2000;
        useSyncStateStore.getState().setRuntimeSlice({liveConnected: true});
      };

      socket.onmessage = event => {
        if (attempt !== connectionEpoch) return;
        try {
          const data = JSON.parse(String(event.data)) as {
            type?: string;
            category?: string;
            originDeviceId?: string;
          };
          if (data?.type !== 'category_changed' || !data.category || !isKnownSyncCategory(data.category)) {
            return;
          }
          const cur = useSyncStateStore.getState();
          if (data.originDeviceId && data.originDeviceId === cur.device?.id) return;
          if (!cur.enabledCategories[data.category]) return;
          void accountSyncEngine.syncNow({categories: [data.category], reason: 'live'});
        } catch {
          // ignore malformed messages
        }
      };

      socket.onclose = event => {
        if (attempt !== connectionEpoch || liveSocket !== socket) return;
        liveSocket = null;
        useSyncStateStore.getState().setRuntimeSlice({liveConnected: false});
        if (event.code === 4001) {
          void accountSyncEngine.refreshProfile().catch(() => {});
        }
        reconnectTimer = setTimeout(() => {
          reconnectTimer = undefined;
          if (attempt !== connectionEpoch) return;
          void accountSyncEngine.syncNow({reason: 'reconnect'});
          void accountSyncEngine.connectLiveSync();
        }, Math.min(backoffMs + Math.floor(Math.random() * 1000), 60_000));
        backoffMs = Math.min(backoffMs * 2, 60_000);
      };

      socket.onerror = () => {
        // onclose handles reconnect / fallback polling
      };
    } catch {
      if (attempt !== connectionEpoch) return;
      useSyncStateStore.getState().setRuntimeSlice({liveConnected: false});
      ensureFallbackPolling();
    }
  },

  disconnectLiveSync(): void {
    stopLiveConnection();
    clearTimers();
  },

  onAppForeground(): void {
    if (!accountBackendEnabled) return;
    const s = useSyncStateStore.getState();
    if (!s.signedIn) return;
    if (!s.primaryProfile || Date.now() - lastProfileRefreshAt >= PROFILE_REFRESH_INTERVAL_MS) {
      void this.refreshProfile().catch(() => {});
    }
    if (!s.onboardingComplete || s.paused) return;
    void this.syncNow({reason: 'foreground'});
    void this.connectLiveSync();
    ensureFallbackPolling();
  },

  onAppBackground(): void {
    if (!accountBackendEnabled) return;
    this.disconnectLiveSync();
    const s = useSyncStateStore.getState();
    if (s.signedIn && s.onboardingComplete && !s.paused && s.outbox.length > 0) {
      void this.syncNow({reason: 'background'});
    }
  },

  async checkHandoffBeforePlay(titleId: string): Promise<HandoffCheckpoint | null> {
    const s = useSyncStateStore.getState();
    const epoch = sessionEpoch;
    if (!canSync(epoch, 'progress')) return null;
    const existing = s.handoffCheckpoints[titleId] ?? null;
    if (!s.signedIn || !s.scopeKey || !s.account?.primaryProfileId || !s.enabledCategories.progress) {
      return existing;
    }
    try {
      const page = await pullSyncDelta(
        s.account.primaryProfileId,
        {
          category: 'progress',
          since: s.cursors.progress || 0,
          generation: s.generations.progress || 1,
          limit: 50,
        },
        s.scopeKey,
        1500,
      );
      if (!canSync(epoch, 'progress')) return null;
      if (page.records.length > 0) {
        ingestRemoteMediaBundle(page.media);
        applyRemoteCategoryRecords('progress', page.records);
      }
      return useSyncStateStore.getState().handoffCheckpoints[titleId] ?? null;
    } catch {
      return canSync(epoch, 'progress') ? existing : null;
    }
  },

  resolveConflict(conflictId: string, choice: 'local' | 'cloud'): void {
    const s = useSyncStateStore.getState();
    const conflict = s.conflicts.find(c => c.id === conflictId);
    if (!conflict) return;
    const {category, kind, recordId, titleId, episodeId} = conflict;
    const revision = s.getRecordRevision(category, kind, recordId);
    const local = choice === 'local';
    const payload = local ? conflict.localPayload : conflict.remotePayload;
    const deleted = local ? conflict.localDeleted : conflict.remoteDeleted;
    // A newer pull can supersede the version that opened the dialog.
    if (local || revision <= conflict.remoteRevision) {
      applyRemoteCategoryRecords(category, [{
        kind, recordId, revision: Math.max(revision, conflict.remoteRevision),
        titleId, episodeId: episodeId ?? null, schemaVersion: 1, payload, deleted, updatedAt: Date.now(),
      }]);
      notifyFolderSyncRebase();
      if (category === 'settings') enqueueChangedOpsForCategory(category, true);
    }
    if (local) {
      s.enqueueOp({category, kind, recordId, titleId, episodeId, payload, deleted,
        baseRevision: conflict.remoteRevision});
    }
    s.resolveConflict(conflictId);
    void this.syncNow({categories: [category], reason: 'conflict_resolved'});
  },

  async restoreSelectedProvidersAndSources(selection: {
    sourceRecordIds: string[];
    providerRecordIds: string[];
  }): Promise<{
    sourcesAdded: string[];
    sourcesFailed: Array<{id: string; error: string}>;
    providersInstalled: string[];
    providersFailed: Array<{id: string; error: string}>;
  }> {
    requireAccountBackend();
    const syncStore = useSyncStateStore.getState();
    const epoch = sessionEpoch;
    const sourcesAdded: string[] = [];
    const sourcesFailed: Array<{id: string; error: string}> = [];
    const providersInstalled: string[] = [];
    const providersFailed: Array<{id: string; error: string}> = [];

    const selectedSources = syncStore.pendingProviderInventory.sources.filter(s =>
      selection.sourceRecordIds.includes(s.recordId),
    );
    for (const src of selectedSources) {
      if (epoch !== sessionEpoch) break;
      if (sourceTokenStorage.has(src.author.trim()) ||
          extensionStorage.getProviderSources().some(source => source.author === src.author.trim())) {
        sourcesFailed.push({id: src.recordId, error: 'Source already configured. Kept existing source.'});
        continue;
      }
      const validated = validatePublicHttpsUrl(src.manifestUrl, 2048);
      if (!validated.ok) {
        sourcesFailed.push({id: src.recordId, error: validated.reason});
        continue;
      }
      try {
        const author = src.author.trim();
        if (!author || /[?#]/.test(validated.url)) throw new Error('Invalid public source URL');
        const baseUrl = new URL('.', validated.url).toString().replace(/\/+$/, '');
        await extensionManager.fetchManifest({
          author, url: baseUrl, manifestUrl: validated.url, name: src.displayName,
        }, true);
        if (epoch !== sessionEpoch) break;
        if (extensionStorage.getProviderSources().some(source => source.author === author)) {
          throw new Error('Source added while restoring. Kept existing source.');
        }
        extensionStorage.addProviderSources(author, baseUrl, validated.url, src.displayName);
        sourcesAdded.push(src.author);
        syncStore.removePendingSource(src.recordId);
      } catch (err) {
        sourcesFailed.push({
          id: src.recordId,
          error: err instanceof Error ? err.message : 'Failed to add source',
        });
      }
    }

    const selectedProviders = syncStore.pendingProviderInventory.providers.filter(p =>
      selection.providerRecordIds.includes(p.recordId),
    );
    for (const prov of selectedProviders) {
      if (epoch !== sessionEpoch) break;
      try {
        if (extensionStorage.getInstalledProviders().some(p =>
          p.source?.author === prov.sourceRef && p.value === prov.providerValue)) {
          throw new Error('Provider already installed. Kept existing provider.');
        }
        const source = extensionStorage.getProviderSources().find(p => p.author === prov.sourceRef);
        if (!source) throw new Error('Review and add the provider source first');
        const available = extensionStorage.getAvailableProviders(prov.sourceRef);
        const match = available.find(a => a.value === prov.providerValue &&
          a.source?.author === prov.sourceRef && a.source.url === source.url);
        if (!match) {
          throw new Error('Provider not found in source manifest');
        }
        await extensionManager.installProvider(match);
        if (!prov.enabled) {
          const installed = extensionStorage.getInstalledProviders().map(item =>
            item.value === prov.providerValue && item.source?.author === prov.sourceRef
              ? {...item, disabled: true}
              : item,
          );
          extensionStorage.setInstalledProviders(installed);
        }
        useContentStore.getState().setInstalledProviders(extensionStorage.getInstalledProviders());
        if (epoch !== sessionEpoch) break;
        providersInstalled.push(`${prov.sourceRef}::${prov.providerValue}`);
        syncStore.removePendingProvider(prov.recordId);
      } catch (err) {
        providersFailed.push({
          id: prov.recordId,
          error: err instanceof Error ? err.message : 'Failed to install provider',
        });
      }
    }

    return {sourcesAdded, sourcesFailed, providersInstalled, providersFailed};
  },

  async switchAccount(targetScopeKey: string): Promise<void> {
    if (!accountBackendEnabled) return;
    setActiveAccountKey(targetScopeKey);
    applyActiveSessionToStores();
    await this.refreshProfile().catch(() => {});
    const s = useSyncStateStore.getState();
    if (s.onboardingComplete && !s.paused) {
      void this.syncNow({reason: 'account_switch'});
      void this.connectLiveSync();
      ensureFallbackPolling();
    }
  },

  async signOutCurrentAccount(): Promise<void> {
    if (!accountBackendEnabled) return;
    const scopeKey = useSyncStateStore.getState().scopeKey;
    if (!scopeKey) return;
    const session = getActiveAccountSession();
    setActiveAccountKey(null);
    applyActiveSessionToStores();
    await logoutSession(scopeKey).catch(() => {});
    if (session && getAccountSession(scopeKey)?.deviceId === session.deviceId) {
      removeAccountSession(scopeKey);
    }
    useSyncStateStore.getState().setSessionSlice({savedAccounts: listSavedAccounts()});
  },

  resetAfterLocalErase(): void {
    applyActiveSessionToStores();
  },

  enqueueManualImdbRemoval(titleId: string): void {
    const s = useSyncStateStore.getState();
    if (!s.signedIn || !s.scopeKey || !s.account?.primaryProfileId ||
        !s.onboardingComplete || s.paused || usePersonalTrackingStore.getState().incognitoMode ||
        usePersonalTrackingStore.getState().isTitleExcluded(titleId) ||
        !SYNC_CATEGORIES.some(cat => s.enabledCategories[cat] &&
          ['library', 'ratings', 'status', 'history', 'progress', 'lists', 'notes', 'follows'].includes(cat))) return;
    const {removeImdbAliasRemote} = require('./apiClient') as typeof import('./apiClient');
    void removeImdbAliasRemote(s.account.primaryProfileId, titleId, s.scopeKey).catch(() => {});
  },

  enqueueManualImdbAttachment(titleId: string, imdbId: string, editionKey = ''): void {
    const s = useSyncStateStore.getState();
    if (!s.signedIn || !s.scopeKey || !s.account?.primaryProfileId ||
        !s.onboardingComplete || s.paused || usePersonalTrackingStore.getState().incognitoMode ||
        usePersonalTrackingStore.getState().isTitleExcluded(titleId) ||
        !SYNC_CATEGORIES.some(cat => s.enabledCategories[cat] &&
          ['library', 'ratings', 'status', 'history', 'progress', 'lists', 'notes', 'follows'].includes(cat))) return;
    const {attachMediaAliasRemote} = require('./apiClient') as typeof import('./apiClient');
    void attachMediaAliasRemote(
      s.account.primaryProfileId,
      titleId,
      {namespace: 'imdb', externalId: imdbId, editionKey, origin: 'manual'},
      s.scopeKey,
    ).catch(() => {});
  },

  createPlaybackSession(params: {
    titleId: string;
    episodeId?: string | null;
    title: string;
    poster?: string;
    kind: 'movie' | 'series';
    providerRef?: string;
    infoUrl?: string;
    seasonTitle?: string;
    seasonNumber?: number;
    episodeNumber?: number;
    episodeName?: string;
  }) {
    const epoch = sessionEpoch;
    const viewingId = `vw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
    const sourceRef = resolveSourceRefForProvider(params.providerRef);
    let accumulatedMs = 0;
    let startedAt = 0;
    let completed = false;
    let segIndex = 0;

    return {
      viewingId,
      start() {
        if (startedAt || epoch !== sessionEpoch) return;
        startedAt = Date.now();
        usePersonalTrackingStore.getState().recordViewing({
          id: viewingId,
          titleId: params.titleId,
          episodeId: params.episodeId ?? null,
          atMs: startedAt,
          title: params.title,
          poster: params.poster,
          kind: params.kind,
          seasonNumber: params.seasonNumber,
          episodeNumber: params.episodeNumber,
          episodeName: params.episodeName,
          providerRef: params.providerRef,
          sourceRef: sourceRef || undefined,
        });
      },
      recordElapsed(playedMs: number) {
        if (epoch !== sessionEpoch || playedMs <= 0 || !Number.isFinite(playedMs)) return;
        accumulatedMs += playedMs;
        if (accumulatedMs >= 30_000) {
          this.flushSegment();
        }
      },
      flushSegment() {
        if (epoch !== sessionEpoch || accumulatedMs <= 0) return;
        const delta = Math.round(accumulatedMs);
        accumulatedMs = 0;
        segIndex += 1;
        usePersonalTrackingStore.getState().recordSegment({
          id: `${viewingId}_seg_${segIndex}`,
          titleId: params.titleId,
          episodeId: params.episodeId ?? null,
          viewingId,
          atMs: Date.now(),
          playedMs: delta,
        });
      },
      checkpoint(positionSec: number, durationSec: number, markCompleted = false) {
        const s = useSyncStateStore.getState();
        const personal = usePersonalTrackingStore.getState();
        if (
          personal.incognitoMode ||
          personal.isTitleExcluded(params.titleId) || epoch !== sessionEpoch ||
          !Number.isFinite(positionSec) || !Number.isFinite(durationSec)
        ) {
          return;
        }
        const updatedAtMs = Date.now();
        if (markCompleted && !completed) {
          completed = true;
          usePersonalTrackingStore.getState().recordViewing({
            id: viewingId,
            titleId: params.titleId,
            episodeId: params.episodeId ?? null,
            atMs: startedAt || updatedAtMs,
            completedAtMs: updatedAtMs,
            title: params.title,
            poster: params.poster,
            kind: params.kind,
            seasonNumber: params.seasonNumber,
            episodeNumber: params.episodeNumber,
            episodeName: params.episodeName,
            providerRef: params.providerRef,
            sourceRef: sourceRef || undefined,
          });
        }
        if (!s.signedIn || !s.onboardingComplete || !s.enabledCategories.progress) return;
        const deviceName = s.device?.name || 'Vega Mobile';
        const checkpointId = params.episodeId ? `cp_${params.episodeId}` : `cp_${params.titleId}`;
        s.enqueueOp({
          category: 'progress',
          kind: 'checkpoint',
          recordId: checkpointId,
          baseRevision: s.getRecordRevision('progress', 'checkpoint', checkpointId),
          titleId: params.titleId,
          episodeId: params.episodeId ?? null,
          payload: {
            positionMs: Math.max(0, Math.round(positionSec * 1000)),
            durationMs: Math.max(0, Math.round(durationSec * 1000)),
            updatedAtMs,
            deviceName,
            viewingId,
            ...(markCompleted ? {completed: true} : {}),
          },
          deleted: false,
        });
        s.enqueueOp({
          category: 'progress',
          kind: 'resume',
          recordId: params.titleId,
          baseRevision: s.getRecordRevision('progress', 'resume', params.titleId),
          titleId: params.titleId,
          episodeId: params.episodeId ?? null,
          payload: {
            ...(params.episodeId ? {episodeId: params.episodeId} : {}),
            card: resumeCard(params.title, params.providerRef, params.infoUrl, params.poster,
              params.seasonNumber, params.episodeNumber, params.seasonTitle, params.episodeName),
            checkpointId,
            updatedAtMs,
            deviceName,
          },
          deleted: false,
        });
        scheduleDebouncedSync();
      },
    };
  },
};
