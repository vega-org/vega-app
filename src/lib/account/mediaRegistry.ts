import {extensionStorage} from '../storage/extensionStorage';
import {mainStorage} from '../storage/StorageService';
import {linkIdentity} from '../utils/providerLinks';
import useMetadataOverrideStore, {metadataOverrideKey} from '../zustand/metadataOverrideStore';
import type {
  AliasNamespace,
  AliasOrigin,
  EpisodeInput,
  MediaAliasInput,
  MediaBundle,
  MediaItemInput,
  MediaKind,
} from './types';

export const IMDB_ID_REGEX = /^tt\d+$/;
const RAW_URL_PATTERN = /(?:^https?:\/\/|^file:\/\/|:\/\/)/i;
const SIGNED_QUERY_PATTERN = /(?:[?&](?:token|sig|signature|expires|auth|key)=)/i;

export function isSafeProviderExternalId(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 256) return false;
  if (RAW_URL_PATTERN.test(trimmed)) return false;
  if (SIGNED_QUERY_PATTERN.test(trimmed)) return false;
  return true;
}

export interface LocalMediaAlias {
  namespace: AliasNamespace;
  sourceRef: string;
  providerRef: string;
  externalId: string;
  editionKey: string;
  origin: AliasOrigin;
}

export interface LocalMediaTitle {
  id: string;
  kind: MediaKind;
  title: string;
  releaseYear?: number | null;
  edition?: string | null;
  poster?: string;
  aliases: LocalMediaAlias[];
  manualImdbRemoved?: boolean;
  updatedAt: number;
}

export interface LocalMediaEpisode {
  id: string;
  seriesId: string;
  seasonNumber?: number | null;
  episodeNumber?: number | null;
  label?: string | null;
}

interface RegistrySnapshot {
  titles: Record<string, LocalMediaTitle>;
  episodes: Record<string, LocalMediaEpisode>;
  providerLinks: Record<string, string>;
}

const STORAGE_PREFIX = 'vega-account-media:';
const GUEST_SCOPE = 'guest';

let activeScope = GUEST_SCOPE;
let cached: RegistrySnapshot | undefined;
let seqCounter = 0;

function emptySnapshot(): RegistrySnapshot {
  return {titles: {}, episodes: {}, providerLinks: {}};
}

function storageKey(scope: string): string {
  return `${STORAGE_PREFIX}${scope}`;
}

function loadScope(scope: string): RegistrySnapshot {
  const raw = mainStorage?.getObject?.<Partial<RegistrySnapshot>>(storageKey(scope));
  if (!raw || typeof raw !== 'object') {
    return emptySnapshot();
  }
  return {
    titles: raw.titles && typeof raw.titles === 'object' ? {...raw.titles} : {},
    episodes: raw.episodes && typeof raw.episodes === 'object' ? {...raw.episodes} : {},
    providerLinks:
      raw.providerLinks && typeof raw.providerLinks === 'object' ? {...raw.providerLinks} : {},
  };
}

function getSnapshot(): RegistrySnapshot {
  if (!cached) {
    cached = loadScope(activeScope);
  }
  return cached;
}

function persistSnapshot(snapshot: RegistrySnapshot): void {
  cached = snapshot;
  mainStorage?.setObject?.(storageKey(activeScope), snapshot);
}

export function setMediaRegistryScope(scope: string): void {
  activeScope = scope || GUEST_SCOPE;
  cached = loadScope(activeScope);
}

export function getMediaRegistryScope(): string {
  return activeScope;
}

export function resetMediaRegistryScope(scope = activeScope): void {
  mainStorage.delete(storageKey(scope));
  if (scope === activeScope) {
    cached = emptySnapshot();
  }
}

export function createVegaTitleId(prefix = 'vg'): string {
  seqCounter = (seqCounter + 1) & 0xffff;
  const ts = Date.now().toString(16).padStart(11, '0');
  const seq = seqCounter.toString(16).padStart(4, '0');
  const rand = Math.floor(Math.random() * 0xffffffff)
    .toString(16)
    .padStart(8, '0');
  return `${prefix}_${ts}${seq}${rand}`;
}

export function createVegaEpisodeId(
  seriesId: string,
  seasonNumber?: number | null,
  episodeNumber?: number | null,
  fallbackKey?: string,
): string {
  if (
    typeof seasonNumber === 'number' &&
    Number.isInteger(seasonNumber) &&
    typeof episodeNumber === 'number' &&
    Number.isInteger(episodeNumber)
  ) {
    return `${seriesId}_s${seasonNumber}e${episodeNumber}`;
  }
  if (fallbackKey && isSafeProviderExternalId(fallbackKey)) {
    const clean = fallbackKey.trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 64);
    return `${seriesId}_ep_${clean}`;
  }
  return createVegaTitleId('ep');
}

function normalizeTitleText(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function localLinkKey(sourceRef: string, providerValue: string, link: string): string {
  return `${sourceRef}::${providerValue}::${link}`;
}

export function resolveSourceRefForProvider(providerValue?: string): string {
  if (!providerValue || !mainStorage?.getArray) return '';
  const installed = extensionStorage.getInstalledProviders();
  const matches = installed.filter(p => p.value === providerValue);
  if (matches.length !== 1) {
    return '';
  }
  return matches[0].source?.author?.trim() || '';
}

export function extractSafeProviderExternalId(
  providerValue: string | undefined,
  link: string,
): string | null {
  if (!providerValue || !link) return null;
  const rule = linkIdentity(providerValue);
  if (!rule) return null;
  let candidate: string | null = null;
  if (link.startsWith(rule.titlePrefix)) {
    candidate = link.slice(rule.titlePrefix.length);
  } else if (link.startsWith('{')) {
    try {
      const data = JSON.parse(link) as Record<string, unknown>;
      if (Object.prototype.hasOwnProperty.call(data, rule.titleField)) {
        const raw = data[rule.titleField];
        if (typeof raw === 'number' && Number.isSafeInteger(raw)) {
          candidate = String(raw);
        } else if (typeof raw === 'string' && raw.trim()) {
          candidate = raw.trim();
        }
      }
    } catch {
      candidate = null;
    }
  }
  if (candidate && isSafeProviderExternalId(candidate)) {
    return candidate;
  }
  return null;
}

function aliasMatches(a: LocalMediaAlias, b: LocalMediaAlias): boolean {
  return (
    a.namespace === b.namespace &&
    a.sourceRef === b.sourceRef &&
    a.providerRef === b.providerRef &&
    a.externalId === b.externalId &&
    a.editionKey === b.editionKey
  );
}

function upsertAlias(aliases: LocalMediaAlias[], incoming: LocalMediaAlias): LocalMediaAlias[] {
  const next = [...aliases];
  if (incoming.namespace !== 'provider') {
    const sameNsIndex = next.findIndex(
      a => a.namespace === incoming.namespace && a.editionKey === incoming.editionKey,
    );
    if (sameNsIndex >= 0) {
      const existing = next[sameNsIndex];
      if (existing.origin === 'manual' && incoming.origin !== 'manual') {
        return next;
      }
      next[sameNsIndex] = incoming;
      return next;
    }
  }
  const exactIndex = next.findIndex(a => aliasMatches(a, incoming));
  if (exactIndex >= 0) {
    const existing = next[exactIndex];
    if (existing.origin === 'manual' && incoming.origin !== 'manual') {
      return next;
    }
    next[exactIndex] = incoming;
    return next;
  }
  next.push(incoming);
  return next;
}

export interface ResolveTitleInput {
  providerValue?: string;
  sourceRef?: string;
  link?: string;
  kind: MediaKind;
  title: string;
  releaseYear?: number | null;
  edition?: string | null;
  poster?: string;
  imdbId?: string | null;
  tmdbId?: number | string | null;
  anilistId?: number | string | null;
  malId?: number | string | null;
  externalOrigin?: AliasOrigin;
  skipManualOverride?: boolean;
}

function buildExternalAliases(input: ResolveTitleInput): LocalMediaAlias[] {
  const origin: AliasOrigin = input.externalOrigin ?? 'provider';
  const editionKey = input.edition?.trim().toLowerCase() ?? '';
  const aliases: LocalMediaAlias[] = [];
  if (input.imdbId && IMDB_ID_REGEX.test(input.imdbId.trim())) {
    aliases.push({
      namespace: 'imdb',
      sourceRef: '',
      providerRef: '',
      externalId: input.imdbId.trim(),
      editionKey,
      origin,
    });
  }
  for (const [namespace, raw] of [
    ['tmdb', input.tmdbId],
    ['anilist', input.anilistId],
    ['mal', input.malId],
  ] as const) {
    if (raw !== undefined && raw !== null && /^\d+$/.test(String(raw))) {
      aliases.push({
        namespace,
        sourceRef: '',
        providerRef: '',
        externalId: String(raw),
        editionKey,
        origin,
      });
    }
  }
  return aliases;
}

function findByExternalAlias(
  titles: Record<string, LocalMediaTitle>,
  kind: MediaKind,
  alias: LocalMediaAlias,
): LocalMediaTitle | null {
  const hits = Object.values(titles).filter(
    t =>
      t.kind === kind &&
      t.aliases.some(
        a =>
          a.namespace === alias.namespace &&
          a.externalId === alias.externalId &&
          a.editionKey === alias.editionKey,
      ),
  );
  return hits.length === 1 ? hits[0] : null;
}

function findByProviderAlias(
  titles: Record<string, LocalMediaTitle>,
  kind: MediaKind,
  sourceRef: string,
  providerRef: string,
  externalId: string,
  editionKey: string,
): LocalMediaTitle | null {
  if (!sourceRef || !providerRef) return null;
  const hits = Object.values(titles).filter(
    t =>
      t.kind === kind &&
      t.aliases.some(
        a =>
          a.namespace === 'provider' &&
          a.sourceRef === sourceRef &&
          a.providerRef === providerRef &&
          a.externalId === externalId &&
          a.editionKey === editionKey,
      ),
  );
  return hits.length === 1 ? hits[0] : null;
}

export function resolveOrCreateTitle(input: ResolveTitleInput): LocalMediaTitle {
  const snapshot = getSnapshot();
  const sourceRef = input.sourceRef ?? resolveSourceRefForProvider(input.providerValue);
  const providerRef = input.providerValue ?? '';
  const editionKey = input.edition?.trim().toLowerCase() ?? '';
  const now = Date.now();

  let manualOverrideImdb: string | null = null;
  if (!input.skipManualOverride && providerRef && input.link) {
    const override = useMetadataOverrideStore.getState().overrides[
      metadataOverrideKey(providerRef, input.link)
    ];
    if (override?.imdbId && IMDB_ID_REGEX.test(override.imdbId.trim())) {
      manualOverrideImdb = override.imdbId.trim();
    }
  }

  let matched: LocalMediaTitle | null = null;

  if (providerRef && input.link) {
    const mappedId = snapshot.providerLinks[localLinkKey(sourceRef, providerRef, input.link)];
    if (mappedId && snapshot.titles[mappedId]) {
      matched = snapshot.titles[mappedId];
    }
  }

  if (manualOverrideImdb && !matched?.manualImdbRemoved) {
    const overrideAlias: LocalMediaAlias = {
      namespace: 'imdb',
      sourceRef: '',
      providerRef: '',
      externalId: manualOverrideImdb,
      editionKey,
      origin: 'manual',
    };
    const byOverride = findByExternalAlias(snapshot.titles, input.kind, overrideAlias);
    if (byOverride) {
      matched = byOverride;
    }
  }

  const externalAliases = buildExternalAliases(input);
  if (!matched) {
    for (const alias of externalAliases) {
      const hit = findByExternalAlias(snapshot.titles, input.kind, alias);
      if (hit) {
        matched = hit;
        break;
      }
    }
  }

  const safeProviderKey =
    providerRef && input.link ? extractSafeProviderExternalId(providerRef, input.link) : null;
  if (!matched && sourceRef && providerRef && safeProviderKey) {
    matched = findByProviderAlias(
      snapshot.titles,
      input.kind,
      sourceRef,
      providerRef,
      safeProviderKey,
      editionKey,
    );
  }

  if (!matched) {
    matched = {
      id: createVegaTitleId(),
      kind: input.kind,
      title: input.title.trim() || 'Untitled',
      releaseYear: input.releaseYear ?? null,
      edition: input.edition ?? null,
      poster: input.poster,
      aliases: [],
      updatedAt: now,
    };
  }

  let aliases = [...matched.aliases];
  if (manualOverrideImdb && !matched.manualImdbRemoved) {
    aliases = upsertAlias(aliases, {
      namespace: 'imdb',
      sourceRef: '',
      providerRef: '',
      externalId: manualOverrideImdb,
      editionKey,
      origin: 'manual',
    });
  }
  for (const alias of externalAliases) {
    if (alias.namespace === 'imdb' && matched.manualImdbRemoved) continue;
    aliases = upsertAlias(aliases, alias);
  }
  if (sourceRef && providerRef && safeProviderKey) {
    aliases = upsertAlias(aliases, {
      namespace: 'provider',
      sourceRef,
      providerRef,
      externalId: safeProviderKey,
      editionKey,
      origin: 'provider',
    });
  }

  const nextKind: MediaKind =
    matched.kind === 'series' || input.kind === 'series' ? 'series' : 'movie';
  const updated: LocalMediaTitle = {
    ...matched,
    kind: nextKind,
    title: matched.title || input.title.trim() || 'Untitled',
    releaseYear: matched.releaseYear ?? input.releaseYear ?? null,
    edition: matched.edition ?? input.edition ?? null,
    poster: matched.poster || input.poster,
    aliases,
    updatedAt: now,
  };

  const next: RegistrySnapshot = {
    titles: {...snapshot.titles, [updated.id]: updated},
    episodes: snapshot.episodes,
    providerLinks:
      providerRef && input.link
        ? {...snapshot.providerLinks, [localLinkKey(sourceRef, providerRef, input.link)]: updated.id}
        : snapshot.providerLinks,
  };
  persistSnapshot(next);
  return updated;
}

export function promoteTitleToSeries(titleId: string): LocalMediaTitle | undefined {
  const snapshot = getSnapshot();
  const existing = snapshot.titles[titleId];
  if (!existing || existing.kind === 'series') return existing;
  const updated: LocalMediaTitle = {
    ...existing,
    kind: 'series',
    updatedAt: Date.now(),
  };
  persistSnapshot({
    ...snapshot,
    titles: {...snapshot.titles, [titleId]: updated},
  });
  return updated;
}

export function getMediaTitle(titleId: string): LocalMediaTitle | undefined {
  return getSnapshot().titles[titleId];
}

export function findTitleIdByProviderLink(
  providerValue: string,
  link: string,
  sourceRef?: string,
): string | undefined {
  const snapshot = getSnapshot();
  const resolvedSource = sourceRef ?? resolveSourceRefForProvider(providerValue);
  const direct = snapshot.providerLinks[localLinkKey(resolvedSource, providerValue, link)];
  if (direct && snapshot.titles[direct]) return direct;
  const fallback = snapshot.providerLinks[localLinkKey('', providerValue, link)];
  if (fallback && snapshot.titles[fallback]) return fallback;
  return undefined;
}

export function rememberProviderLink(titleId: string, provider: string, link: string) {
  const snapshot = getSnapshot();
  const key = localLinkKey(resolveSourceRefForProvider(provider), provider, link);
  persistSnapshot({...snapshot, providerLinks: {...snapshot.providerLinks, [key]: titleId}});
}

export function findProviderLinkForTitle(
  titleId: string,
): {sourceRef: string; providerValue: string; link: string} | null {
  const snapshot = getSnapshot();
  for (const [key, mappedId] of Object.entries(snapshot.providerLinks)) {
    if (mappedId !== titleId) continue;
    const first = key.indexOf('::');
    const second = first >= 0 ? key.indexOf('::', first + 2) : -1;
    if (first === -1 || second === -1) continue;
    return {
      sourceRef: key.slice(0, first),
      providerValue: key.slice(first + 2, second),
      link: key.slice(second + 2),
    };
  }
  return null;
}

export function listAllMediaTitles(): LocalMediaTitle[] {
  return Object.values(getSnapshot().titles);
}

export function getManualImdbAlias(titleId: string): LocalMediaAlias | undefined {
  const title = getSnapshot().titles[titleId];
  return title?.aliases.find(a => a.namespace === 'imdb' && a.origin === 'manual');
}

export function findPossibleMatches(query: {
  kind: MediaKind;
  title: string;
  releaseYear?: number | null;
  aliases?: Array<{
    namespace: AliasNamespace;
    sourceRef?: string;
    providerRef?: string;
    externalId: string;
    editionKey?: string;
  }>;
}): {
  status: 'exact' | 'ambiguous' | 'none';
  matchedTitleId: string | null;
  reason: 'external_id' | 'provider_key' | 'title_suggestion' | 'none';
  candidates: LocalMediaTitle[];
} {
  const existing = Object.values(getSnapshot().titles);
  const queryAliases = query.aliases ?? [];

  for (const alias of queryAliases) {
    if (alias.namespace === 'provider') continue;
    const editionKey = alias.editionKey ?? '';
    const hits = existing.filter(
      item =>
        item.kind === query.kind &&
        item.aliases.some(
          a =>
            a.namespace === alias.namespace &&
            a.externalId === alias.externalId &&
            a.editionKey === editionKey,
        ),
    );
    if (hits.length === 1) {
      return {status: 'exact', matchedTitleId: hits[0].id, reason: 'external_id', candidates: hits};
    }
    if (hits.length > 1) {
      return {status: 'ambiguous', matchedTitleId: null, reason: 'external_id', candidates: hits};
    }
  }

  for (const alias of queryAliases) {
    if (alias.namespace !== 'provider') continue;
    const sourceRef = alias.sourceRef ?? '';
    const providerRef = alias.providerRef ?? '';
    const editionKey = alias.editionKey ?? '';
    if (!sourceRef || !providerRef) continue;
    const hits = existing.filter(
      item =>
        item.kind === query.kind &&
        item.aliases.some(
          a =>
            a.namespace === 'provider' &&
            a.sourceRef === sourceRef &&
            a.providerRef === providerRef &&
            a.externalId === alias.externalId &&
            a.editionKey === editionKey,
        ),
    );
    if (hits.length === 1) {
      return {status: 'exact', matchedTitleId: hits[0].id, reason: 'provider_key', candidates: hits};
    }
    if (hits.length > 1) {
      return {status: 'ambiguous', matchedTitleId: null, reason: 'provider_key', candidates: hits};
    }
  }

  const normalized = normalizeTitleText(query.title);
  if (normalized) {
    const suggestions = existing.filter(item => {
      if (item.kind !== query.kind) return false;
      if (normalizeTitleText(item.title) !== normalized) return false;
      if (
        query.releaseYear != null &&
        item.releaseYear != null &&
        query.releaseYear !== item.releaseYear
      ) {
        return false;
      }
      return true;
    });
    if (suggestions.length > 0) {
      return {
        status: 'ambiguous',
        matchedTitleId: null,
        reason: 'title_suggestion',
        candidates: suggestions,
      };
    }
  }

  return {status: 'none', matchedTitleId: null, reason: 'none', candidates: []};
}

export function attachManualImdbMatch(params: {
  providerValue: string;
  link: string;
  imdbId: string;
  kind: MediaKind;
  title: string;
  releaseYear?: number | null;
  poster?: string;
  allowMerge?: boolean;
}):
  | {ok: true; title: LocalMediaTitle; mergedFromId?: string}
  | {ok: false; conflict: true; existingTitleId: string; currentTitleId: string} {
  const cleanImdb = params.imdbId.trim();
  if (!IMDB_ID_REGEX.test(cleanImdb)) {
    throw new Error('Invalid IMDb ID');
  }
  const snapshot = getSnapshot();
  const sourceRef = resolveSourceRefForProvider(params.providerValue);
  const currentId = findTitleIdByProviderLink(params.providerValue, params.link, sourceRef);
  const current = currentId
    ? snapshot.titles[currentId]
    : resolveOrCreateTitle({
        providerValue: params.providerValue,
        sourceRef,
        link: params.link,
        kind: params.kind,
        title: params.title,
        releaseYear: params.releaseYear,
        poster: params.poster,
        skipManualOverride: true,
      });

  const existingByImdb = Object.values(getSnapshot().titles).find(
    t =>
      t.id !== current.id &&
      t.kind === params.kind &&
      t.aliases.some(a => a.namespace === 'imdb' && a.externalId === cleanImdb),
  );

  if (existingByImdb && !params.allowMerge) {
    return {
      ok: false,
      conflict: true,
      existingTitleId: existingByImdb.id,
      currentTitleId: current.id,
    };
  }

  const manualAlias: LocalMediaAlias = {
    namespace: 'imdb',
    sourceRef: '',
    providerRef: '',
    externalId: cleanImdb,
    editionKey: current.edition?.trim().toLowerCase() ?? '',
    origin: 'manual',
  };

  const nextSnap = getSnapshot();
  const targetBase = existingByImdb ?? current;
  let aliases = [...targetBase.aliases];
  if (existingByImdb) {
    for (const a of current.aliases) {
      aliases = upsertAlias(aliases, a);
    }
  }
  aliases = upsertAlias(aliases, manualAlias);

  const updated: LocalMediaTitle = {
    ...targetBase,
    kind:
      existingByImdb && (existingByImdb.kind === 'series' || current.kind === 'series')
        ? 'series'
        : targetBase.kind,
    title: targetBase.title || params.title,
    releaseYear: targetBase.releaseYear ?? params.releaseYear ?? null,
    poster: targetBase.poster || params.poster,
    aliases,
    manualImdbRemoved: false,
    updatedAt: Date.now(),
  };

  const nextTitles = {...nextSnap.titles, [updated.id]: updated};
  const nextLinks = {...nextSnap.providerLinks};
  if (existingByImdb) {
    for (const [k, v] of Object.entries(nextLinks)) {
      if (v === current.id) {
        nextLinks[k] = updated.id;
      }
    }
    delete nextTitles[current.id];
  }
  nextLinks[localLinkKey(sourceRef, params.providerValue, params.link)] = updated.id;

  persistSnapshot({
    titles: nextTitles,
    episodes: nextSnap.episodes,
    providerLinks: nextLinks,
  });

  if (existingByImdb) {
    const usePersonalTrackingStore = (
      require('./personalTrackingStore') as typeof import('./personalTrackingStore')
    ).default;
    usePersonalTrackingStore.getState().migrateTitleRecords(current.id, updated.id);
    const useSyncStateStore = (
      require('./syncStateStore') as typeof import('./syncStateStore')
    ).default;
    const syncState = useSyncStateStore.getState();
    const titleKeyedKinds = new Set(['status', 'rating', 'review', 'item', 'resume', 'follow']);
    if (syncState.outbox.some(op => op.titleId === current.id || (titleKeyedKinds.has(op.kind) && op.recordId === current.id))) {
      syncState.updatePersisted({
        outbox: syncState.outbox.map(op => {
          if (op.titleId !== current.id && !(titleKeyedKinds.has(op.kind) && op.recordId === current.id)) {
            return op;
          }
          const nextRecordId = titleKeyedKinds.has(op.kind) && op.recordId === current.id ? updated.id : op.recordId;
          return {
            ...op,
            titleId: op.titleId === current.id ? updated.id : op.titleId,
            recordId: nextRecordId,
          };
        }),
      });
    }
  }

  return {
    ok: true,
    title: updated,
    mergedFromId: existingByImdb ? current.id : undefined,
  };
}

export function removeManualImdbMatch(titleId: string): LocalMediaTitle | null {
  const snapshot = getSnapshot();
  const existing = snapshot.titles[titleId];
  if (!existing) return null;
  const updated: LocalMediaTitle = {
    ...existing,
    aliases: existing.aliases.filter(a => a.namespace !== 'imdb'),
    manualImdbRemoved: true,
    updatedAt: Date.now(),
  };
  persistSnapshot({
    ...snapshot,
    titles: {...snapshot.titles, [titleId]: updated},
  });
  return updated;
}

export function upsertLocalEpisode(episode: LocalMediaEpisode): LocalMediaEpisode {
  const snapshot = getSnapshot();
  const next: RegistrySnapshot = {
    ...snapshot,
    episodes: {...snapshot.episodes, [episode.id]: episode},
  };
  persistSnapshot(next);
  return episode;
}

export function getLocalEpisode(episodeId: string): LocalMediaEpisode | undefined {
  return getSnapshot().episodes[episodeId];
}

export function ingestRemoteMediaBundle(bundle: MediaBundle): void {
  if (!bundle.titles.length && !bundle.aliases.length && !bundle.episodes.length) {
    return;
  }
  const snapshot = getSnapshot();
  const titles = {...snapshot.titles};
  const episodes = {...snapshot.episodes};
  const now = Date.now();

  for (const t of bundle.titles) {
    const existing = titles[t.id];
    if (!existing) {
      titles[t.id] = {
        id: t.id,
        kind: t.kind,
        title: t.title,
        releaseYear: t.releaseYear ?? null,
        edition: t.edition ?? null,
        aliases: [],
        updatedAt: now,
      };
    } else {
      titles[t.id] = {
        ...existing,
        kind: existing.kind === 'series' || t.kind === 'series' ? 'series' : 'movie',
        title: t.title || existing.title,
        releaseYear: t.releaseYear ?? existing.releaseYear,
        edition: t.edition ?? existing.edition,
      };
    }
  }

  for (const alias of bundle.aliases) {
    const target = titles[alias.titleId];
    if (!target) continue;
    if (alias.namespace === 'imdb' && target.manualImdbRemoved && alias.origin !== 'manual') {
      continue;
    }
    const normalized: LocalMediaAlias = {
      namespace: alias.namespace,
      sourceRef: alias.sourceRef ?? '',
      providerRef: alias.providerRef ?? '',
      externalId: alias.externalId,
      editionKey: alias.editionKey ?? '',
      origin: alias.origin ?? 'provider',
    };
    titles[alias.titleId] = {
      ...target,
      aliases: upsertAlias(target.aliases, normalized),
    };
  }

  for (const ep of bundle.episodes) {
    episodes[ep.id] = {
      id: ep.id,
      seriesId: ep.seriesId,
      seasonNumber: ep.seasonNumber ?? null,
      episodeNumber: ep.episodeNumber ?? null,
      label: ep.label ?? null,
    };
  }

  persistSnapshot({titles, episodes, providerLinks: snapshot.providerLinks});
}

export function buildMediaBundleForIds(
  titleIds: Iterable<string>,
  episodeIds: Iterable<string> = [],
): MediaBundle {
  const snapshot = getSnapshot();
  const titleSet = new Set<string>();
  for (const id of titleIds) {
    if (id && snapshot.titles[id]) titleSet.add(id);
  }
  const epSet = new Set<string>();
  for (const id of episodeIds) {
    if (!id) continue;
    const ep = snapshot.episodes[id];
    if (ep && snapshot.titles[ep.seriesId]?.kind === 'series') {
      epSet.add(id);
      titleSet.add(ep.seriesId);
    }
  }

  const titles: MediaItemInput[] = [];
  const aliases: Array<MediaAliasInput & {titleId: string}> = [];
  for (const id of titleSet) {
    const t = snapshot.titles[id];
    titles.push({
      id: t.id,
      kind: t.kind,
      title: t.title,
      releaseYear: t.releaseYear ?? null,
      edition: t.edition ?? null,
    });
    for (const a of t.aliases) {
      if (a.namespace === 'provider' && (!a.sourceRef || !a.providerRef || !isSafeProviderExternalId(a.externalId))) {
        continue;
      }
      aliases.push({
        titleId: t.id,
        namespace: a.namespace,
        sourceRef: a.sourceRef,
        providerRef: a.providerRef,
        externalId: a.externalId,
        editionKey: a.editionKey,
        origin: a.origin,
      });
    }
  }

  const episodes: EpisodeInput[] = [];
  for (const id of epSet) {
    const ep = snapshot.episodes[id];
    episodes.push({
      id: ep.id,
      seriesId: ep.seriesId,
      seasonNumber: ep.seasonNumber ?? null,
      episodeNumber: ep.episodeNumber ?? null,
      label: ep.label ?? null,
    });
  }

  return {titles, aliases, episodes};
}

export function copyGuestMediaIntoScope(targetScope: string): void {
  if (!targetScope || targetScope === GUEST_SCOPE) return;
  const guest = loadScope(GUEST_SCOPE);
  const target = loadScope(targetScope);
  const merged: RegistrySnapshot = {
    titles: {...guest.titles, ...target.titles},
    episodes: {...guest.episodes, ...target.episodes},
    providerLinks: {...guest.providerLinks, ...target.providerLinks},
  };
  mainStorage.setObject(storageKey(targetScope), merged);
  if (activeScope === targetScope) {
    cached = merged;
  }
}
