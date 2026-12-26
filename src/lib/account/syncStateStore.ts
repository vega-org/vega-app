import {create} from 'zustand';
import {mainStorage} from '../storage/StorageService';
import {
  SYNC_CATEGORIES,
  type AccountQuotas,
  type AccountSummary,
  type AccountUsage,
  type HandoffCheckpoint,
  type PendingProviderRef,
  type PendingSourceRef,
  type ProfileSummary,
  type SavedAccountSummary,
  type SyncCategory,
  type SyncConflict,
  type SyncDiagnosticEntry,
} from './types';

export interface QueuedSyncOp {
  opId: string;
  category: SyncCategory;
  kind: string;
  recordId: string;
  baseRevision: number;
  titleId?: string | null;
  episodeId?: string | null;
  payload: Record<string, unknown> | null;
  deleted: boolean;
  createdAt: number;
  attempts: number;
}

export interface PersistedSyncState {
  onboardingComplete: boolean;
  paused: boolean;
  enabledCategories: Record<SyncCategory, boolean>;
  cursors: Record<SyncCategory, number>;
  generations: Record<SyncCategory, number>;
  lastSuccessAt: Record<SyncCategory, number | null>;
  revisions: Record<string, number>;
  userModifiedFeed: boolean;
  outbox: QueuedSyncOp[];
  pendingProviderInventory: {
    sources: PendingSourceRef[];
    providers: PendingProviderRef[];
  };
  conflicts: SyncConflict[];
  diagnostics: SyncDiagnosticEntry[];
  handoffCheckpoints: Record<string, HandoffCheckpoint>;
  lastFullSyncAt: number | null;
  cachedProfile: ProfileSummary | null;
  cachedVerifiedEmail: string | null;
  cachedTwoFactorEnabled: boolean;
}

export interface SyncSessionSlice {
  signedIn: boolean;
  scopeKey: string | null;
  profileScope: string;
  serverUrl: string | null;
  serverId: string | null;
  webOrigin: string | null;
  account: AccountSummary | null;
  primaryProfile: ProfileSummary | null;
  verifiedEmail: string | null;
  twoFactorEnabled: boolean;
  device: {id: string; name: string; platform: string} | null;
  quotas: AccountQuotas | null;
  usage: AccountUsage | null;
  savedAccounts: SavedAccountSummary[];
}

export interface SyncRuntimeSlice {
  isSyncing: boolean;
  liveConnected: boolean;
  lastSyncError: string | null;
  pendingOnboarding: boolean;
}

const STORAGE_PREFIX = 'vega-account-sync:';
const GUEST_SCOPE = 'guest';
const MAX_DIAGNOSTICS = 80;

export function makeRecordRevKey(category: SyncCategory, kind: string, recordId: string): string {
  return `${category}:${kind}:${recordId}`;
}

export function createCategoryMap<T>(factory: (category: SyncCategory) => T): Record<SyncCategory, T> {
  const out = {} as Record<SyncCategory, T>;
  for (const cat of SYNC_CATEGORIES) {
    out[cat] = factory(cat);
  }
  return out;
}

export function emptyPersistedSyncState(): PersistedSyncState {
  return {
    onboardingComplete: false,
    paused: false,
    enabledCategories: createCategoryMap(() => false),
    cursors: createCategoryMap(() => 0),
    generations: createCategoryMap(() => 1),
    lastSuccessAt: createCategoryMap(() => null),
    revisions: {},
    userModifiedFeed: false,
    outbox: [],
    pendingProviderInventory: {sources: [], providers: []},
    conflicts: [],
    diagnostics: [],
    handoffCheckpoints: {},
    lastFullSyncAt: null,
    cachedProfile: null,
    cachedVerifiedEmail: null,
    cachedTwoFactorEnabled: false,
  };
}

function parseCachedProfile(raw: unknown): ProfileSummary | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<ProfileSummary>;
  if (typeof candidate.id !== 'string' || !candidate.id) return null;
  if (typeof candidate.displayName !== 'string') return null;
  const icon = candidate.icon as Partial<ProfileSummary['icon']> | undefined;
  if (!icon || typeof icon !== 'object') return null;
  if (icon.iconType !== 'preset' && icon.iconType !== 'url' && icon.iconType !== 'gravatar') {
    return null;
  }
  if (typeof icon.fallbackPresetId !== 'string') return null;
  return {
    id: candidate.id,
    displayName: candidate.displayName,
    icon: {
      iconType: icon.iconType,
      presetId: typeof icon.presetId === 'string' ? icon.presetId : null,
      url: typeof icon.url === 'string' ? icon.url : null,
      gravatarUrl: typeof icon.gravatarUrl === 'string' ? icon.gravatarUrl : null,
      fallbackPresetId: icon.fallbackPresetId,
    },
    restricted: Boolean(candidate.restricted),
    revision: typeof candidate.revision === 'number' ? candidate.revision : 0,
    createdAt: typeof candidate.createdAt === 'number' ? candidate.createdAt : 0,
  };
}

function storageKey(scope: string): string {
  return `${STORAGE_PREFIX}${scope}`;
}

function loadPersistedSyncState(scope: string): PersistedSyncState {
  const base = emptyPersistedSyncState();
  const raw = mainStorage.getObject<Partial<PersistedSyncState>>(storageKey(scope));
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  return {
    onboardingComplete: Boolean(raw.onboardingComplete),
    paused: Boolean(raw.paused),
    enabledCategories: {...base.enabledCategories, ...(raw.enabledCategories ?? {})},
    cursors: {...base.cursors, ...(raw.cursors ?? {})},
    generations: {...base.generations, ...(raw.generations ?? {})},
    lastSuccessAt: {...base.lastSuccessAt, ...(raw.lastSuccessAt ?? {})},
    revisions: raw.revisions && typeof raw.revisions === 'object' ? raw.revisions : {},
    userModifiedFeed: Boolean(raw.userModifiedFeed),
    outbox: Array.isArray(raw.outbox) ? raw.outbox : [],
    pendingProviderInventory: {
      sources: Array.isArray(raw.pendingProviderInventory?.sources)
        ? raw.pendingProviderInventory.sources
        : [],
      providers: Array.isArray(raw.pendingProviderInventory?.providers)
        ? raw.pendingProviderInventory.providers
        : [],
    },
    conflicts: Array.isArray(raw.conflicts) ? raw.conflicts : [],
    diagnostics: Array.isArray(raw.diagnostics) ? raw.diagnostics.slice(-MAX_DIAGNOSTICS) : [],
    handoffCheckpoints:
      raw.handoffCheckpoints && typeof raw.handoffCheckpoints === 'object'
        ? raw.handoffCheckpoints
        : {},
    lastFullSyncAt: typeof raw.lastFullSyncAt === 'number' ? raw.lastFullSyncAt : null,
    cachedProfile: parseCachedProfile(raw.cachedProfile),
    cachedVerifiedEmail: typeof raw.cachedVerifiedEmail === 'string' ? raw.cachedVerifiedEmail : null,
    cachedTwoFactorEnabled: Boolean(raw.cachedTwoFactorEnabled),
  };
}

function redactMessage(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
    .replace(/https?:\/\/[^\s"']*?(?:token|sig|signature|auth|key)=[^\s&"']+/gi, '[redacted-url]')
    .slice(0, 300);
}

function persist(scope: string, state: PersistedSyncState): void {
  mainStorage.setObject(storageKey(scope), {
    onboardingComplete: state.onboardingComplete,
    paused: state.paused,
    enabledCategories: state.enabledCategories,
    cursors: state.cursors,
    generations: state.generations,
    lastSuccessAt: state.lastSuccessAt,
    revisions: state.revisions,
    userModifiedFeed: state.userModifiedFeed,
    outbox: state.outbox,
    pendingProviderInventory: state.pendingProviderInventory,
    conflicts: state.conflicts,
    diagnostics: state.diagnostics.slice(-MAX_DIAGNOSTICS),
    handoffCheckpoints: state.handoffCheckpoints,
    lastFullSyncAt: state.lastFullSyncAt,
    cachedProfile: state.cachedProfile,
    cachedVerifiedEmail: state.cachedVerifiedEmail,
    cachedTwoFactorEnabled: state.cachedTwoFactorEnabled,
  } satisfies PersistedSyncState);
}

interface SyncStateStore extends PersistedSyncState, SyncSessionSlice, SyncRuntimeSlice {
  setSessionSlice: (patch: Partial<SyncSessionSlice>) => void;
  setRuntimeSlice: (patch: Partial<SyncRuntimeSlice>) => void;
  switchProfileScope: (profileScope: string) => void;
  resetProfileScope: (profileScope?: string) => void;
  updatePersisted: (patch: Partial<PersistedSyncState>) => void;
  setCategoryEnabled: (category: SyncCategory, enabled: boolean) => void;
  setAllCategoriesEnabled: (enabled: boolean) => void;
  setPaused: (paused: boolean) => void;
  setCursorAndGeneration: (
    category: SyncCategory,
    generation: number,
    cursor: number,
    lastSuccessAt?: number,
  ) => void;
  setRecordRevision: (category: SyncCategory, kind: string, recordId: string, revision: number) => void;
  getRecordRevision: (category: SyncCategory, kind: string, recordId: string) => number;
  enqueueOp: (op: Omit<QueuedSyncOp, 'opId' | 'createdAt' | 'attempts'> & {opId?: string}) => QueuedSyncOp;
  removeOutboxOps: (opIds: ReadonlySet<string>) => void;
  incrementOutboxAttempts: (opIds: ReadonlySet<string>) => void;
  dropOutboxForCategory: (category: SyncCategory) => void;
  upsertPendingSource: (source: PendingSourceRef) => void;
  removePendingSource: (recordId: string) => void;
  upsertPendingProvider: (provider: PendingProviderRef) => void;
  removePendingProvider: (recordId: string) => void;
  addConflict: (conflict: SyncConflict) => void;
  resolveConflict: (conflictId: string) => void;
  addDiagnostic: (entry: Omit<SyncDiagnosticEntry, 'id' | 'atMs'>) => void;
  clearDiagnostics: () => void;
  setHandoffCheckpoint: (checkpoint: HandoffCheckpoint) => void;
  clearHandoffCheckpoint: (titleId: string) => void;
}

const initialSession: SyncSessionSlice = {
  signedIn: false,
  scopeKey: null,
  profileScope: GUEST_SCOPE,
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
  savedAccounts: [],
};

const initialRuntime: SyncRuntimeSlice = {
  isSyncing: false,
  liveConnected: false,
  lastSyncError: null,
  pendingOnboarding: false,
};

const useSyncStateStore = create<SyncStateStore>()((set, get) => ({
  ...emptyPersistedSyncState(),
  ...initialSession,
  ...initialRuntime,

  setSessionSlice: patch => {
    const current = get();
    const nextScope = patch.profileScope ?? current.profileScope;
    const nextSignedIn = patch.signedIn ?? current.signedIn;
    if (nextSignedIn && nextScope !== GUEST_SCOPE) {
      const cachePatch: Partial<
        Pick<PersistedSyncState, 'cachedProfile' | 'cachedVerifiedEmail' | 'cachedTwoFactorEnabled'>
      > = {};
      if ('primaryProfile' in patch && patch.primaryProfile) {
        cachePatch.cachedProfile = patch.primaryProfile;
      }
      if ('verifiedEmail' in patch) {
        cachePatch.cachedVerifiedEmail = patch.verifiedEmail ?? null;
      }
      if ('twoFactorEnabled' in patch && typeof patch.twoFactorEnabled === 'boolean') {
        cachePatch.cachedTwoFactorEnabled = patch.twoFactorEnabled;
      }
      if (Object.keys(cachePatch).length > 0) {
        set({...patch, ...cachePatch});
        persist(nextScope, get());
        return;
      }
    }
    set(patch);
  },
  setRuntimeSlice: patch => set(patch),

  switchProfileScope: profileScope => {
    const scope = profileScope || GUEST_SCOPE;
    const loaded = loadPersistedSyncState(scope);
    set({
      ...initialSession,
      ...initialRuntime,
      ...loaded,
      profileScope: scope,
      primaryProfile: scope === GUEST_SCOPE ? null : loaded.cachedProfile,
      verifiedEmail: scope === GUEST_SCOPE ? null : loaded.cachedVerifiedEmail,
      twoFactorEnabled: scope === GUEST_SCOPE ? false : loaded.cachedTwoFactorEnabled,
    });
  },

  resetProfileScope: profileScope => {
    const scope = profileScope ?? get().profileScope;
    mainStorage.delete(storageKey(scope));
    if (scope === get().profileScope) {
      set({
        ...emptyPersistedSyncState(),
        primaryProfile: null,
        verifiedEmail: null,
        twoFactorEnabled: false,
      });
    }
  },

  updatePersisted: patch => {
    const current = get();
    const next: PersistedSyncState = {
      onboardingComplete: patch.onboardingComplete ?? current.onboardingComplete,
      paused: patch.paused ?? current.paused,
      enabledCategories: patch.enabledCategories ?? current.enabledCategories,
      cursors: patch.cursors ?? current.cursors,
      generations: patch.generations ?? current.generations,
      lastSuccessAt: patch.lastSuccessAt ?? current.lastSuccessAt,
      revisions: patch.revisions ?? current.revisions,
      userModifiedFeed: patch.userModifiedFeed ?? current.userModifiedFeed,
      outbox: patch.outbox ?? current.outbox,
      pendingProviderInventory: patch.pendingProviderInventory ?? current.pendingProviderInventory,
      conflicts: patch.conflicts ?? current.conflicts,
      diagnostics: patch.diagnostics ?? current.diagnostics,
      handoffCheckpoints: patch.handoffCheckpoints ?? current.handoffCheckpoints,
      lastFullSyncAt: patch.lastFullSyncAt !== undefined ? patch.lastFullSyncAt : current.lastFullSyncAt,
      cachedProfile: patch.cachedProfile !== undefined ? patch.cachedProfile : current.cachedProfile,
      cachedVerifiedEmail:
        patch.cachedVerifiedEmail !== undefined
          ? patch.cachedVerifiedEmail
          : current.cachedVerifiedEmail,
      cachedTwoFactorEnabled:
        patch.cachedTwoFactorEnabled !== undefined
          ? patch.cachedTwoFactorEnabled
          : current.cachedTwoFactorEnabled,
    };
    set(next);
    persist(current.profileScope, next);
  },

  setCategoryEnabled: (category, enabled) => {
    const current = get();
    const enabledCategories = {...current.enabledCategories, [category]: enabled};
    current.updatePersisted({enabledCategories});
    if (!enabled) {
      current.dropOutboxForCategory(category);
    }
  },

  setAllCategoriesEnabled: enabled => {
    const current = get();
    const enabledCategories = createCategoryMap(() => enabled);
    current.updatePersisted({enabledCategories});
    if (!enabled) {
      current.updatePersisted({outbox: []});
    }
  },

  setPaused: paused => get().updatePersisted({paused}),

  setCursorAndGeneration: (category, generation, cursor, lastSuccessAt) => {
    const current = get();
    current.updatePersisted({
      generations: {...current.generations, [category]: generation},
      cursors: {...current.cursors, [category]: cursor},
      lastSuccessAt:
        lastSuccessAt !== undefined
          ? {...current.lastSuccessAt, [category]: lastSuccessAt}
          : current.lastSuccessAt,
    });
  },

  setRecordRevision: (category, kind, recordId, revision) => {
    const current = get();
    const key = makeRecordRevKey(category, kind, recordId);
    current.updatePersisted({
      revisions: {...current.revisions, [key]: revision},
    });
  },

  getRecordRevision: (category, kind, recordId) =>
    get().revisions[makeRecordRevKey(category, kind, recordId)] ?? 0,

  enqueueOp: incoming => {
    const current = get();
    const op: QueuedSyncOp = {
      ...incoming,
      opId:
        incoming.opId ??
        `op_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`,
      createdAt: Date.now(),
      attempts: 0,
    };
    // A viewing is updated on completion. Separate events already have distinct IDs.
    const filtered = current.outbox.filter(existing =>
      existing.category !== op.category || existing.kind !== op.kind || existing.recordId !== op.recordId,
    );
    current.updatePersisted({outbox: [...filtered, op]});
    return op;
  },

  removeOutboxOps: opIds => {
    if (opIds.size === 0) return;
    const current = get();
    current.updatePersisted({outbox: current.outbox.filter(op => !opIds.has(op.opId))});
  },

  incrementOutboxAttempts: opIds => {
    if (opIds.size === 0) return;
    const current = get();
    current.updatePersisted({
      outbox: current.outbox.map(op =>
        opIds.has(op.opId) ? {...op, attempts: op.attempts + 1} : op,
      ),
    });
  },

  dropOutboxForCategory: category => {
    const current = get();
    current.updatePersisted({outbox: current.outbox.filter(op => op.category !== category)});
  },

  upsertPendingSource: source => {
    const current = get();
    const rest = current.pendingProviderInventory.sources.filter(
      s => s.recordId !== source.recordId && s.author !== source.author,
    );
    current.updatePersisted({
      pendingProviderInventory: {
        ...current.pendingProviderInventory,
        sources: [...rest, source],
      },
    });
  },

  removePendingSource: recordId => {
    const current = get();
    current.updatePersisted({
      pendingProviderInventory: {
        ...current.pendingProviderInventory,
        sources: current.pendingProviderInventory.sources.filter(s => s.recordId !== recordId),
      },
    });
  },

  upsertPendingProvider: provider => {
    const current = get();
    const rest = current.pendingProviderInventory.providers.filter(
      p =>
        p.recordId !== provider.recordId &&
        !(p.sourceRef === provider.sourceRef && p.providerValue === provider.providerValue),
    );
    current.updatePersisted({
      pendingProviderInventory: {
        ...current.pendingProviderInventory,
        providers: [...rest, provider],
      },
    });
  },

  removePendingProvider: recordId => {
    const current = get();
    current.updatePersisted({
      pendingProviderInventory: {
        ...current.pendingProviderInventory,
        providers: current.pendingProviderInventory.providers.filter(p => p.recordId !== recordId),
      },
    });
  },

  addConflict: conflict => {
    const current = get();
    const rest = current.conflicts.filter(
      c =>
        !(
          c.category === conflict.category &&
          c.kind === conflict.kind &&
          c.recordId === conflict.recordId
        ),
    );
    current.updatePersisted({conflicts: [...rest, conflict]});
  },

  resolveConflict: conflictId => {
    const current = get();
    current.updatePersisted({
      conflicts: current.conflicts.filter(c => c.id !== conflictId),
    });
  },

  addDiagnostic: entry => {
    const current = get();
    const item: SyncDiagnosticEntry = {
      ...entry,
      id: `diag_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      atMs: Date.now(),
      message: redactMessage(entry.message),
    };
    current.updatePersisted({
      diagnostics: [...current.diagnostics.slice(-(MAX_DIAGNOSTICS - 1)), item],
    });
  },

  clearDiagnostics: () => get().updatePersisted({diagnostics: []}),

  setHandoffCheckpoint: checkpoint => {
    const current = get();
    current.updatePersisted({
      handoffCheckpoints: {
        ...current.handoffCheckpoints,
        [checkpoint.titleId]: checkpoint,
      },
    });
  },

  clearHandoffCheckpoint: titleId => {
    const current = get();
    if (!current.handoffCheckpoints[titleId]) return;
    const next = {...current.handoffCheckpoints};
    delete next[titleId];
    current.updatePersisted({handoffCheckpoints: next});
  },
}));

export function cacheProfileForScope(scope: string, profile: ProfileSummary): void {
  if (!scope || scope === GUEST_SCOPE) return;
  const current = useSyncStateStore.getState();
  if (current.profileScope === scope) {
    current.updatePersisted({cachedProfile: profile});
    useSyncStateStore.setState({primaryProfile: profile});
    return;
  }
  const loaded = loadPersistedSyncState(scope);
  persist(scope, {...loaded, cachedProfile: profile});
}

export default useSyncStateStore;
