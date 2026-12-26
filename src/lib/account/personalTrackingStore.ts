import {create} from 'zustand';
import {mainStorage} from '../storage/StorageService';
import {isApplyingCloudSync} from './folderSyncBridge';

export type PersonalWatchStatus = 'watching' | 'watched' | null;

export interface PersonalStatusRecord {
  state: PersonalWatchStatus;
  revision: number;
  updatedAt: number;
}

export interface PersonalRatingRecord {
  score: number | null;
  revision: number;
  updatedAt: number;
}

export interface PersonalReviewRecord {
  body: string | null;
  revision: number;
  updatedAt: number;
}

export interface CustomListRecord {
  id: string;
  name: string;
  description?: string;
  createdAtMs: number;
  updatedAt: number;
  revision: number;
}

export interface CustomListItemRecord {
  id: string;
  containerId: string;
  titleId: string;
  note?: string;
  addedAtMs: number;
  revision: number;
}

export interface CustomListOrderRecord {
  orderedIds: string[];
  revision: number;
}

export interface WatchNoteRecord {
  id: string;
  titleId: string;
  episodeId?: string | null;
  body: string;
  updatedAtMs: number;
  revision: number;
}

export interface LocalViewingRecord {
  id: string;
  titleId: string;
  episodeId?: string | null;
  atMs: number;
  completedAtMs?: number;
  title?: string;
  poster?: string;
  year?: number;
  kind?: 'movie' | 'series';
  seasonNumber?: number;
  episodeNumber?: number;
  episodeName?: string;
  providerRef?: string;
  sourceRef?: string;
  legacyLastPlayedOnly?: boolean;
  revision: number;
}

export interface LocalSegmentRecord {
  id: string;
  titleId: string;
  episodeId?: string | null;
  viewingId: string;
  atMs: number;
  playedMs: number;
  revision: number;
}

export interface LocalMarkRecord {
  id: string;
  titleId: string;
  episodeId?: string | null;
  atMs: number;
  action: 'watched' | 'unwatched';
  revision: number;
}

export interface PersistedPersonalData {
  statuses: Record<string, PersonalStatusRecord>;
  ratings: Record<string, PersonalRatingRecord>;
  reviews: Record<string, PersonalReviewRecord>;
  customLists: Record<string, CustomListRecord>;
  customListItems: Record<string, CustomListItemRecord>;
  customListOrder: Record<string, CustomListOrderRecord>;
  notes: Record<string, WatchNoteRecord>;
  viewings: Record<string, LocalViewingRecord>;
  segments: Record<string, LocalSegmentRecord>;
  marks: Record<string, LocalMarkRecord>;
  excludedTitleIds: string[];
}

export type PersonalChangeEvent =
  | {category: 'status'; kind: 'status'; recordId: string; titleId: string; deleted: boolean; payload: {state: 'watching' | 'watched'} | null; baseRevision: number}
  | {category: 'ratings'; kind: 'rating'; recordId: string; titleId: string; deleted: boolean; payload: {score: number} | null; baseRevision: number}
  | {category: 'ratings'; kind: 'review'; recordId: string; titleId: string; deleted: boolean; payload: {body: string; updatedAtMs: number} | null; baseRevision: number}
  | {category: 'lists'; kind: 'list'; recordId: string; deleted: boolean; payload: {name: string; description?: string; createdAtMs?: number} | null; baseRevision: number}
  | {category: 'lists'; kind: 'list_item'; recordId: string; titleId: string; deleted: boolean; payload: {containerId: string; note?: string; addedAtMs?: number} | null; baseRevision: number}
  | {category: 'lists'; kind: 'order'; recordId: string; deleted: boolean; payload: {containerId: string; orderedIds: string[]} | null; baseRevision: number}
  | {category: 'notes'; kind: 'note'; recordId: string; titleId: string; episodeId?: string | null; deleted: boolean; payload: {body: string; updatedAtMs?: number} | null; baseRevision: number}
  | {category: 'history'; kind: 'viewing'; recordId: string; titleId: string; episodeId?: string | null; deleted: boolean; payload: Record<string, unknown> | null; baseRevision: number}
  | {category: 'history'; kind: 'segment'; recordId: string; titleId: string; episodeId?: string | null; deleted: boolean; payload: {atMs: number; viewingId: string; playedMs: number} | null; baseRevision: number}
  | {category: 'history'; kind: 'mark'; recordId: string; titleId: string; episodeId?: string | null; deleted: boolean; payload: {atMs: number; action: 'watched' | 'unwatched'} | null; baseRevision: number};

const STORAGE_PREFIX = 'vega-account-personal:';
const GUEST_SCOPE = 'guest';

let activeScope = GUEST_SCOPE;
let changeListener: ((event: PersonalChangeEvent) => void) | undefined;

function storageKey(scope: string): string {
  return `${STORAGE_PREFIX}${scope}`;
}

export function emptyPersonalData(): PersistedPersonalData {
  return {
    statuses: {},
    ratings: {},
    reviews: {},
    customLists: {},
    customListItems: {},
    customListOrder: {},
    notes: {},
    viewings: {},
    segments: {},
    marks: {},
    excludedTitleIds: [],
  };
}

function loadScope(scope: string): PersistedPersonalData {
  const raw = mainStorage.getObject<Partial<PersistedPersonalData>>(storageKey(scope));
  if (!raw || typeof raw !== 'object') {
    return emptyPersonalData();
  }
  return {
    statuses: raw.statuses && typeof raw.statuses === 'object' ? raw.statuses : {},
    ratings: raw.ratings && typeof raw.ratings === 'object' ? raw.ratings : {},
    reviews: raw.reviews && typeof raw.reviews === 'object' ? raw.reviews : {},
    customLists: raw.customLists && typeof raw.customLists === 'object' ? raw.customLists : {},
    customListItems:
      raw.customListItems && typeof raw.customListItems === 'object' ? raw.customListItems : {},
    customListOrder:
      raw.customListOrder && typeof raw.customListOrder === 'object' ? raw.customListOrder : {},
    notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
    viewings: raw.viewings && typeof raw.viewings === 'object' ? raw.viewings : {},
    segments: raw.segments && typeof raw.segments === 'object' ? raw.segments : {},
    marks: raw.marks && typeof raw.marks === 'object' ? raw.marks : {},
    excludedTitleIds: Array.isArray(raw.excludedTitleIds)
      ? raw.excludedTitleIds.filter((id): id is string => typeof id === 'string')
      : [],
  };
}

export const readGuestPersonalData = () => loadScope(GUEST_SCOPE);

function persistState(state: PersistedPersonalData): void {
  const snapshot: PersistedPersonalData = {
    statuses: state.statuses,
    ratings: state.ratings,
    reviews: state.reviews,
    customLists: state.customLists,
    customListItems: state.customListItems,
    customListOrder: state.customListOrder,
    notes: state.notes,
    viewings: state.viewings,
    segments: state.segments,
    marks: state.marks,
    excludedTitleIds: state.excludedTitleIds,
  };
  mainStorage.setObject(storageKey(activeScope), snapshot);
}

export function setPersonalChangeListener(
  listener: ((event: PersonalChangeEvent) => void) | undefined,
): void {
  changeListener = listener;
}

export function isValidVegaRating(score: number | null): boolean {
  if (score === null) return true;
  return Number.isInteger(score) && score >= 1 && score <= 10;
}

function createRecordId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

interface PersonalTrackingState extends PersistedPersonalData {
  scope: string;
  incognitoMode: boolean;
  setIncognitoMode: (enabled: boolean) => void;
  setTitleExcluded: (titleId: string, excluded: boolean) => void;
  isTitleExcluded: (titleId: string) => boolean;
  setWatchStatus: (titleId: string, state: PersonalWatchStatus, options?: {targetIsEpisode?: boolean}) => void;
  setPersonalRating: (titleId: string, score: number | null, options?: {targetIsEpisode?: boolean}) => void;
  setReview: (titleId: string, body: string | null, options?: {targetIsEpisode?: boolean}) => void;
  createCustomList: (name: string, description?: string) => CustomListRecord;
  deleteCustomList: (listId: string) => void;
  addTitleToCustomList: (listId: string, titleId: string, note?: string) => CustomListItemRecord;
  removeTitleFromCustomList: (listId: string, titleId: string) => void;
  saveNote: (params: {titleId: string; episodeId?: string | null; body: string; noteId?: string}) => WatchNoteRecord | null;
  deleteNote: (noteId: string) => void;
  recordViewing: (record: Omit<LocalViewingRecord, 'revision'>) => boolean;
  recordSegment: (record: Omit<LocalSegmentRecord, 'revision'>) => boolean;
  recordMark: (record: Omit<LocalMarkRecord, 'revision'>) => boolean;
  clearHistoryOnly: () => void;
  switchScope: (scope: string) => void;
  resetScope: (scope?: string) => void;
  applyPersistedPatch: (patch: Partial<PersistedPersonalData>) => void;
  migrateTitleRecords: (fromTitleId: string, toTitleId: string) => void;
}

function emit(state: PersonalTrackingState, event: PersonalChangeEvent, titleId?: string): void {
  if (isApplyingCloudSync() || state.incognitoMode) return;
  if (titleId && state.excludedTitleIds.includes(titleId)) return;
  changeListener?.(event);
}

const usePersonalTrackingStore = create<PersonalTrackingState>()((set, get) => ({
  ...loadScope(activeScope),
  scope: activeScope,
  incognitoMode: false,

  setIncognitoMode: enabled => set({incognitoMode: enabled}),

  setTitleExcluded: (titleId, excluded) => {
    const current = get().excludedTitleIds;
    const next = excluded
      ? [...new Set([...current, titleId])]
      : current.filter(id => id !== titleId);
    set({excludedTitleIds: next});
    persistState({...get(), excludedTitleIds: next});
  },

  isTitleExcluded: titleId => get().excludedTitleIds.includes(titleId),

  setWatchStatus: (titleId, state, options) => {
    if (options?.targetIsEpisode) {
      throw new Error('Watch status applies only to movies and series');
    }
    const current = get();
    const prev = current.statuses[titleId];
    const baseRevision = prev?.revision ?? 0;
    const nextRecord: PersonalStatusRecord = {
      state,
      revision: baseRevision,
      updatedAt: Date.now(),
    };
    const statuses = {...current.statuses, [titleId]: nextRecord};
    set({statuses});
    persistState({...current, statuses});
    emit(
      current,
      {
        category: 'status',
        kind: 'status',
        recordId: titleId,
        titleId,
        deleted: state === null,
        payload: state === null ? null : {state},
        baseRevision,
      },
      titleId,
    );
  },

  setPersonalRating: (titleId, score, options) => {
    if (options?.targetIsEpisode) {
      throw new Error('Ratings apply only to movies and whole series, never episodes or seasons');
    }
    if (!isValidVegaRating(score)) {
      throw new Error('Rating must be a whole number from 1 to 10');
    }
    const current = get();
    const prev = current.ratings[titleId];
    const baseRevision = prev?.revision ?? 0;
    const nextRecord: PersonalRatingRecord = {
      score,
      revision: baseRevision,
      updatedAt: Date.now(),
    };
    const ratings = {...current.ratings, [titleId]: nextRecord};
    set({ratings});
    persistState({...current, ratings});
    emit(
      current,
      {
        category: 'ratings',
        kind: 'rating',
        recordId: titleId,
        titleId,
        deleted: score === null,
        payload: score === null ? null : {score},
        baseRevision,
      },
      titleId,
    );
  },

  setReview: (titleId, body, options) => {
    if (options?.targetIsEpisode) {
      throw new Error('Reviews apply only to movies and whole series');
    }
    const current = get();
    const trimmed = body?.trim() ? body.trim() : null;
    const prev = current.reviews[titleId];
    const baseRevision = prev?.revision ?? 0;
    const updatedAt = Date.now();
    const reviews = {...current.reviews, [titleId]: {body: trimmed, revision: baseRevision, updatedAt}};
    set({reviews});
    persistState({...current, reviews});
    emit(
      current,
      {
        category: 'ratings',
        kind: 'review',
        recordId: titleId,
        titleId,
        deleted: trimmed === null,
        payload: trimmed === null ? null : {body: trimmed, updatedAtMs: updatedAt},
        baseRevision,
      },
      titleId,
    );
  },

  createCustomList: (name, description) => {
    const current = get();
    const now = Date.now();
    const record: CustomListRecord = {
      id: createRecordId('lst'),
      name: name.trim(),
      ...(description?.trim() ? {description: description.trim()} : {}),
      createdAtMs: now,
      updatedAt: now,
      revision: 0,
    };
    const customLists = {...current.customLists, [record.id]: record};
    set({customLists});
    persistState({...current, customLists});
    emit(current, {
      category: 'lists',
      kind: 'list',
      recordId: record.id,
      deleted: false,
      payload: {
        name: record.name,
        ...(record.description ? {description: record.description} : {}),
        createdAtMs: record.createdAtMs,
      },
      baseRevision: 0,
    });
    return record;
  },

  deleteCustomList: listId => {
    const current = get();
    const existing = current.customLists[listId];
    if (!existing) return;
    const customLists = {...current.customLists};
    delete customLists[listId];
    const customListItems = {...current.customListItems};
    const removedItems: CustomListItemRecord[] = [];
    for (const [id, item] of Object.entries(customListItems)) {
      if (item.containerId === listId) {
        removedItems.push(item);
        delete customListItems[id];
      }
    }
    const customListOrder = {...current.customListOrder};
    delete customListOrder[listId];
    set({customLists, customListItems, customListOrder});
    persistState({...current, customLists, customListItems, customListOrder});
    emit(current, {
      category: 'lists',
      kind: 'list',
      recordId: listId,
      deleted: true,
      payload: null,
      baseRevision: existing.revision,
    });
    for (const item of removedItems) {
      emit(current, {
        category: 'lists',
        kind: 'list_item',
        recordId: item.id,
        titleId: item.titleId,
        deleted: true,
        payload: null,
        baseRevision: item.revision,
      });
    }
  },

  addTitleToCustomList: (listId, titleId, note) => {
    const current = get();
    const id = `${listId}::${titleId}`;
    const prev = current.customListItems[id];
    const now = Date.now();
    const record: CustomListItemRecord = {
      id,
      containerId: listId,
      titleId,
      ...(note?.trim() ? {note: note.trim()} : {}),
      addedAtMs: prev?.addedAtMs ?? now,
      revision: prev?.revision ?? 0,
    };
    const customListItems = {...current.customListItems, [id]: record};
    const existingOrder = current.customListOrder[listId];
    const orderedIds = existingOrder
      ? existingOrder.orderedIds.includes(id)
        ? existingOrder.orderedIds
        : [...existingOrder.orderedIds, id]
      : [id];
    const customListOrder = {
      ...current.customListOrder,
      [listId]: {orderedIds, revision: existingOrder?.revision ?? 0},
    };
    set({customListItems, customListOrder});
    persistState({...current, customListItems, customListOrder});
    emit(
      current,
      {
        category: 'lists',
        kind: 'list_item',
        recordId: id,
        titleId,
        deleted: false,
        payload: {
          containerId: listId,
          ...(record.note ? {note: record.note} : {}),
          addedAtMs: record.addedAtMs,
        },
        baseRevision: prev?.revision ?? 0,
      },
      titleId,
    );
    emit(current, {
      category: 'lists',
      kind: 'order',
      recordId: listId,
      deleted: false,
      payload: {containerId: listId, orderedIds},
      baseRevision: existingOrder?.revision ?? 0,
    });
    return record;
  },

  removeTitleFromCustomList: (listId, titleId) => {
    const current = get();
    const id = `${listId}::${titleId}`;
    const existing = current.customListItems[id];
    if (!existing) return;
    const customListItems = {...current.customListItems};
    delete customListItems[id];
    const existingOrder = current.customListOrder[listId];
    const orderedIds = existingOrder ? existingOrder.orderedIds.filter(item => item !== id) : [];
    const customListOrder = existingOrder
      ? {...current.customListOrder, [listId]: {orderedIds, revision: existingOrder.revision}}
      : current.customListOrder;
    set({customListItems, customListOrder});
    persistState({...current, customListItems, customListOrder});
    emit(
      current,
      {
        category: 'lists',
        kind: 'list_item',
        recordId: id,
        titleId,
        deleted: true,
        payload: null,
        baseRevision: existing.revision,
      },
      titleId,
    );
  },

  saveNote: ({titleId, episodeId, body, noteId}) => {
    const current = get();
    const trimmed = body.trim();
    const targetId = noteId ?? (episodeId ? `note_${titleId}_${episodeId}` : `note_${titleId}`);
    if (!trimmed) {
      if (current.notes[targetId]) {
        current.deleteNote(targetId);
      }
      return null;
    }
    const prev = current.notes[targetId];
    const now = Date.now();
    const record: WatchNoteRecord = {
      id: targetId,
      titleId,
      episodeId: episodeId ?? null,
      body: trimmed,
      updatedAtMs: now,
      revision: prev?.revision ?? 0,
    };
    const notes = {...current.notes, [targetId]: record};
    set({notes});
    persistState({...current, notes});
    emit(
      current,
      {
        category: 'notes',
        kind: 'note',
        recordId: targetId,
        titleId,
        episodeId: episodeId ?? null,
        deleted: false,
        payload: {body: trimmed, updatedAtMs: now},
        baseRevision: prev?.revision ?? 0,
      },
      titleId,
    );
    return record;
  },

  deleteNote: noteId => {
    const current = get();
    const existing = current.notes[noteId];
    if (!existing) return;
    const notes = {...current.notes};
    delete notes[noteId];
    set({notes});
    persistState({...current, notes});
    emit(
      current,
      {
        category: 'notes',
        kind: 'note',
        recordId: noteId,
        titleId: existing.titleId,
        episodeId: existing.episodeId ?? null,
        deleted: true,
        payload: null,
        baseRevision: existing.revision,
      },
      existing.titleId,
    );
  },

  recordViewing: record => {
    const current = get();
    if (current.incognitoMode || current.excludedTitleIds.includes(record.titleId)) {
      return false;
    }
    const prev = current.viewings[record.id];
    const nextRecord: LocalViewingRecord = {...record, revision: prev?.revision ?? 0};
    const viewings = {...current.viewings, [record.id]: nextRecord};
    set({viewings});
    persistState({...current, viewings});
    const payload: Record<string, unknown> = {atMs: record.atMs};
    if (record.completedAtMs !== undefined) payload.completedAtMs = record.completedAtMs;
    if (record.title !== undefined) payload.title = record.title;
    if (record.poster !== undefined) payload.poster = record.poster;
    if (record.year !== undefined) payload.year = record.year;
    if (record.kind !== undefined) payload.kind = record.kind;
    if (record.seasonNumber !== undefined) payload.seasonNumber = record.seasonNumber;
    if (record.episodeNumber !== undefined) payload.episodeNumber = record.episodeNumber;
    if (record.episodeName !== undefined) payload.episodeName = record.episodeName;
    if (record.providerRef !== undefined) payload.providerRef = record.providerRef;
    if (record.sourceRef !== undefined) payload.sourceRef = record.sourceRef;
    if (record.legacyLastPlayedOnly !== undefined) {
      payload.legacyLastPlayedOnly = record.legacyLastPlayedOnly;
    }
    emit(
      current,
      {
        category: 'history',
        kind: 'viewing',
        recordId: record.id,
        titleId: record.titleId,
        episodeId: record.episodeId ?? null,
        deleted: false,
        payload,
        baseRevision: prev?.revision ?? 0,
      },
      record.titleId,
    );
    return true;
  },

  recordSegment: record => {
    const current = get();
    if (current.incognitoMode || current.excludedTitleIds.includes(record.titleId)) {
      return false;
    }
    if (record.playedMs <= 0) return false;
    const prev = current.segments[record.id];
    const nextRecord: LocalSegmentRecord = {...record, revision: prev?.revision ?? 0};
    const segments = {...current.segments, [record.id]: nextRecord};
    set({segments});
    persistState({...current, segments});
    emit(
      current,
      {
        category: 'history',
        kind: 'segment',
        recordId: record.id,
        titleId: record.titleId,
        episodeId: record.episodeId ?? null,
        deleted: false,
        payload: {
          atMs: record.atMs,
          viewingId: record.viewingId,
          playedMs: Math.round(record.playedMs),
        },
        baseRevision: prev?.revision ?? 0,
      },
      record.titleId,
    );
    return true;
  },

  recordMark: record => {
    const current = get();
    if (current.incognitoMode || current.excludedTitleIds.includes(record.titleId)) {
      return false;
    }
    const prev = current.marks[record.id];
    const nextRecord: LocalMarkRecord = {...record, revision: prev?.revision ?? 0};
    const marks = {...current.marks, [record.id]: nextRecord};
    set({marks});
    persistState({...current, marks});
    emit(
      current,
      {
        category: 'history',
        kind: 'mark',
        recordId: record.id,
        titleId: record.titleId,
        episodeId: record.episodeId ?? null,
        deleted: false,
        payload: {atMs: record.atMs, action: record.action},
        baseRevision: prev?.revision ?? 0,
      },
      record.titleId,
    );
    return true;
  },

  clearHistoryOnly: () => {
    const current = get();
    set({viewings: {}, segments: {}, marks: {}});
    persistState({...current, viewings: {}, segments: {}, marks: {}});
  },

  switchScope: scope => {
    activeScope = scope || GUEST_SCOPE;
    const data = loadScope(activeScope);
    set({...data, scope: activeScope, incognitoMode: false});
  },

  resetScope: (scope = activeScope) => {
    mainStorage.delete(storageKey(scope));
    if (scope === activeScope) {
      set({...emptyPersonalData(), scope: activeScope, incognitoMode: false});
    }
  },

  applyPersistedPatch: patch => {
    const current = get();
    const next: PersistedPersonalData = {
      statuses: patch.statuses ?? current.statuses,
      ratings: patch.ratings ?? current.ratings,
      reviews: patch.reviews ?? current.reviews,
      customLists: patch.customLists ?? current.customLists,
      customListItems: patch.customListItems ?? current.customListItems,
      customListOrder: patch.customListOrder ?? current.customListOrder,
      notes: patch.notes ?? current.notes,
      viewings: patch.viewings ?? current.viewings,
      segments: patch.segments ?? current.segments,
      marks: patch.marks ?? current.marks,
      excludedTitleIds: patch.excludedTitleIds ?? current.excludedTitleIds,
    };
    set(next);
    persistState(next);
  },

  migrateTitleRecords: (fromTitleId, toTitleId) => {
    if (!fromTitleId || !toTitleId || fromTitleId === toTitleId) return;
    const current = get();
    const statuses = {...current.statuses};
    if (statuses[fromTitleId]) {
      if (!statuses[toTitleId] || statuses[toTitleId].state === null) {
        statuses[toTitleId] = statuses[fromTitleId];
      }
      delete statuses[fromTitleId];
    }

    const ratings = {...current.ratings};
    if (ratings[fromTitleId]) {
      if (!ratings[toTitleId] || ratings[toTitleId].score === null) {
        ratings[toTitleId] = ratings[fromTitleId];
      }
      delete ratings[fromTitleId];
    }

    const reviews = {...current.reviews};
    if (reviews[fromTitleId]) {
      if (!reviews[toTitleId] || reviews[toTitleId].body === null) {
        reviews[toTitleId] = reviews[fromTitleId];
      }
      delete reviews[fromTitleId];
    }

    const notes = {...current.notes};
    for (const [id, note] of Object.entries(current.notes)) {
      if (note.titleId !== fromTitleId) continue;
      const targetKey = id.startsWith(`note_${fromTitleId}`)
        ? `note_${toTitleId}${id.slice(`note_${fromTitleId}`.length)}`
        : id;
      if (targetKey !== id) {
        if (!notes[targetKey]) {
          notes[targetKey] = {...note, id: targetKey, titleId: toTitleId};
        }
        delete notes[id];
      } else {
        notes[id] = {...note, titleId: toTitleId};
      }
    }

    const viewings = {...current.viewings};
    for (const [id, v] of Object.entries(viewings)) {
      if (v.titleId === fromTitleId) {
        viewings[id] = {...v, titleId: toTitleId};
      }
    }

    const segments = {...current.segments};
    for (const [id, seg] of Object.entries(segments)) {
      if (seg.titleId === fromTitleId) {
        segments[id] = {...seg, titleId: toTitleId};
      }
    }

    const marks = {...current.marks};
    for (const [id, m] of Object.entries(marks)) {
      if (m.titleId === fromTitleId) {
        marks[id] = {...m, titleId: toTitleId};
      }
    }

    const customListItems = {...current.customListItems};
    for (const [id, item] of Object.entries(current.customListItems)) {
      if (item.titleId !== fromTitleId) continue;
      const targetKey = `${item.containerId}::${toTitleId}`;
      if (!customListItems[targetKey]) {
        customListItems[targetKey] = {...item, id: targetKey, titleId: toTitleId};
      }
      if (targetKey !== id) {
        delete customListItems[id];
      }
    }

    const excludedTitleIds = current.excludedTitleIds.includes(fromTitleId)
      ? [
          ...new Set([
            ...current.excludedTitleIds.filter(id => id !== fromTitleId),
            toTitleId,
          ]),
        ]
      : current.excludedTitleIds;

    const next: PersistedPersonalData = {
      statuses,
      ratings,
      reviews,
      customLists: current.customLists,
      customListItems,
      customListOrder: current.customListOrder,
      notes,
      viewings,
      segments,
      marks,
      excludedTitleIds,
    };
    set(next);
    persistState(next);
  },
}));

export function copyGuestPersonalDataIntoScope(targetScope: string): void {
  if (!targetScope || targetScope === GUEST_SCOPE) return;
  const guest = loadScope(GUEST_SCOPE);
  const target = loadScope(targetScope);
  const merged: PersistedPersonalData = {
    statuses: {...guest.statuses, ...target.statuses},
    ratings: {...guest.ratings, ...target.ratings},
    reviews: {...guest.reviews, ...target.reviews},
    customLists: {...guest.customLists, ...target.customLists},
    customListItems: {...guest.customListItems, ...target.customListItems},
    customListOrder: {...guest.customListOrder, ...target.customListOrder},
    notes: {...guest.notes, ...target.notes},
    viewings: {...guest.viewings, ...target.viewings},
    segments: {...guest.segments, ...target.segments},
    marks: {...guest.marks, ...target.marks},
    excludedTitleIds: [...new Set([...guest.excludedTitleIds, ...target.excludedTitleIds])],
  };
  mainStorage.setObject(storageKey(targetScope), merged);
  if (activeScope === targetScope) {
    usePersonalTrackingStore.setState(merged);
  }
}

export default usePersonalTrackingStore;
