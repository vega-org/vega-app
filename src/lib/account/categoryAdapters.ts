import {resumeCard, type ResumeCard} from './resumeCard';
import {DEFAULT_FEED_CATALOG_IDS} from '../feed/feedDefaults';
import type {
  FeedCatalog,
  FeedCatalogFilters,
  FeedCatalogSource,
  FeedService,
} from '../feed/feedTypes';
import type {ExternalListService, ImportedListTarget} from '../library/externalListTypes';
import {extensionStorage} from '../storage/extensionStorage';
import {sourceTokenStorage} from '../storage/sourceTokenStorage';
import {settingsStorage, type ThemeMode} from '../storage/SettingsStorage';
import {watchListStorage, type LibraryCollection, type WatchListItem} from '../storage/WatchListStorage';
import {watchProgressStorage} from '../storage/WatchProgressStorage';
import {followedShowsStorage, type FollowedShow} from '../storage/FollowedShowsStorage';
import useContinueWatchingStore, {type ContinueWatchingItem} from '../zustand/continueWatchingStore';
import useExternalListStore from '../zustand/externalListStore';
import useFeedStore from '../zustand/feedStore';
import useFollowedShowsStore from '../zustand/followedShowsStore';
import useNavigationPreferencesStore from '../zustand/navigationPreferencesStore';
import useThemeStore from '../zustand/themeStore';
import useWatchListStore from '../zustand/watchListStore';
import {runWithCloudSyncGuard} from './folderSyncBridge';
import {validatePublicHttpsUrl} from './iconPresets';
import {
  findProviderLinkForTitle, rememberProviderLink,
  getMediaTitle,
  resolveOrCreateTitle,
  resolveSourceRefForProvider,
  upsertLocalEpisode,
  createVegaEpisodeId,
} from './mediaRegistry';
import usePersonalTrackingStore from './personalTrackingStore';
import useSyncStateStore, {type QueuedSyncOp} from './syncStateStore';
import {
  PORTABLE_SETTING_KEYS,
  SYNC_CATEGORIES,
  type PortableSettingKey,
  type ResolvedFeedCatalog,
  type SyncCategory,
  type SyncRecord,
} from './types';

export interface LocalFeedCapabilities {
  maxCatalogVersion: number;
  installedProviders: Array<{
    sourceRef: string;
    providerValue: string;
    enabled: boolean;
  }>;
  connectedAccounts: Partial<Record<'trakt' | 'anilist' | 'myanimelist', string>>;
  collectionIds: string[];
  importedListIds: string[];
  customListIds: string[];
}

export function resolveLocalFeedDependencies<
  T extends {
    id: string;
    name: string;
    service: string;
    source: {
      kind: string;
      sourceRef?: string;
      providerValue?: string;
      accountHint?: string;
      collectionId?: string;
      importedListId?: string;
      customListId?: string;
    };
    catalogVersion?: number;
  },
>(catalogs: T[], capabilities: LocalFeedCapabilities): ResolvedFeedCatalog<T>[] {
  return catalogs.map((catalog, position) => {
    const version = catalog.catalogVersion ?? 1;
    if (version > capabilities.maxCatalogVersion) {
      return {catalog, position, status: 'unsupported_version', recoveryAction: 'update_vega'};
    }
    const kind = catalog.source.kind;
    if (kind === 'provider-catalog') {
      const match = capabilities.installedProviders.find(
        p =>
          p.providerValue === catalog.source.providerValue &&
          (!catalog.source.sourceRef || p.sourceRef === catalog.source.sourceRef),
      );
      if (!match) {
        return {catalog, position, status: 'provider_missing', recoveryAction: 'install_provider'};
      }
      if (!match.enabled) {
        return {catalog, position, status: 'provider_disabled', recoveryAction: 'enable_provider'};
      }
      return {catalog, position, status: 'ready', recoveryAction: null};
    }

    if (
      kind === 'trakt-personal' ||
      kind === 'anilist-personal' ||
      kind === 'anilist-sequels' ||
      kind === 'mal-personal'
    ) {
      const service = kind.startsWith('trakt')
        ? 'trakt'
        : kind.startsWith('anilist')
          ? 'anilist'
          : 'myanimelist';
      const connectedId = capabilities.connectedAccounts[service];
      if (!connectedId) {
        return {catalog, position, status: 'account_disconnected', recoveryAction: 'connect_account'};
      }
      if (catalog.source.accountHint && catalog.source.accountHint !== connectedId) {
        return {catalog, position, status: 'account_mismatch', recoveryAction: 'rebind_account'};
      }
      return {catalog, position, status: 'ready', recoveryAction: null};
    }

    if (kind === 'library-local') {
      if (
        catalog.source.collectionId !== '__all__' &&
        (!catalog.source.collectionId || !capabilities.collectionIds.includes(catalog.source.collectionId))
      ) {
        return {
          catalog,
          position,
          status: 'collection_missing',
          recoveryAction: 'enable_library_or_relink',
        };
      }
      return {catalog, position, status: 'ready', recoveryAction: null};
    }

    if (kind === 'library-imported') {
      if (
        !catalog.source.importedListId ||
        !capabilities.importedListIds.includes(catalog.source.importedListId)
      ) {
        return {catalog, position, status: 'list_missing', recoveryAction: 'import_or_relink_list'};
      }
      return {catalog, position, status: 'ready', recoveryAction: null};
    }

    if (kind === 'custom-list') {
      if (
        !catalog.source.customListId ||
        !capabilities.customListIds.includes(catalog.source.customListId)
      ) {
        return {catalog, position, status: 'list_missing', recoveryAction: 'enable_lists_or_relink'};
      }
      return {catalog, position, status: 'ready', recoveryAction: null};
    }

    return {catalog, position, status: 'ready', recoveryAction: null};
  });
}

export function mergeOrderedIds(
  base: string[],
  local: string[],
  remote: string[],
  deletedIds: Iterable<string> = [],
): {orderedIds: string[]; conflict: boolean} {
  const sameSeq = (a: string[], b: string[]) =>
    a.length === b.length && a.every((id, i) => id === b[i]);
  const deleted = new Set(deletedIds);
  const baseSet = new Set(base);
  const localF = local.filter(id => !deleted.has(id));
  const remoteF = remote.filter(id => !deleted.has(id));
  const baseF = base.filter(id => !deleted.has(id));
  const localExisting = localF.filter(id => baseSet.has(id));
  const remoteExisting = remoteF.filter(id => baseSet.has(id));
  const localReordered = !sameSeq(
    baseF.filter(id => localExisting.includes(id)),
    localExisting,
  );
  const remoteReordered = !sameSeq(
    baseF.filter(id => remoteExisting.includes(id)),
    remoteExisting,
  );
  const conflict = localReordered && remoteReordered && !sameSeq(localExisting, remoteExisting);
  const primary = remoteReordered && !localReordered ? remoteF : localF;
  const result: string[] = [];
  const seen = new Set<string>();
  for (const id of [...primary, ...localF, ...remoteF]) {
    if (deleted.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return {orderedIds: result, conflict};
}

export function readPortableSettings(): Partial<Record<PortableSettingKey, string | number | boolean>> {
  return {
    theme: settingsStorage.getThemeMode(),
    accentColor: settingsStorage.getPrimaryColor(),
    isCustomTheme: settingsStorage.isCustomTheme(),
    autoplayNext: settingsStorage.isAutoPlayNextEpisodeEnabled(),
    subtitleSize: settingsStorage.getSubtitleFontSize(),
    subtitleTextColor: settingsStorage.getSubtitleTextColor(),
    subtitleFontFamily: settingsStorage.getSubtitleFontFamily(),
    subtitleBottomPadding: settingsStorage.getSubtitleBottomPadding(),
    watchedThresholdPercent: settingsStorage.getWatchedPercent(),
    hapticsEnabled: settingsStorage.isHapticFeedbackEnabled(),
    showContinueWatching: settingsStorage.showContinueWatching(),
    hideAdultProviders: settingsStorage.hideAdultProviders(),
    hideAdultFromContinueWatching: settingsStorage.hideAdultFromContinueWatching(),
    infoPageDynamicTheme: settingsStorage.isDynamicInfoAccentEnabled(),
    showTabBarLabels: settingsStorage.showTabBarLabels(),
    ambientVideo: settingsStorage.isAmbientVideoEnabled(),
  };
}

export function applyPortableSetting(key: string, value: unknown): void {
  if (!(PORTABLE_SETTING_KEYS as readonly string[]).includes(key)) return;
  switch (key as PortableSettingKey) {
    case 'theme':
      if (value === 'system' || value === 'light' || value === 'dark') {
        settingsStorage.setThemeMode(value as ThemeMode);
        useThemeStore.setState({mode: value as ThemeMode});
      }
      break;
    case 'accentColor':
      if (typeof value === 'string' && value.trim()) {
        settingsStorage.setPrimaryColor(value.trim());
        useThemeStore.setState({primary: value.trim()});
      }
      break;
    case 'isCustomTheme':
      if (typeof value === 'boolean') {
        settingsStorage.setCustomTheme(value);
        useThemeStore.setState({isCustom: value});
      }
      break;
    case 'autoplayNext':
      if (typeof value === 'boolean') settingsStorage.setAutoPlayNextEpisode(value);
      break;
    case 'subtitleSize':
      if (typeof value === 'number' && Number.isFinite(value)) settingsStorage.setSubtitleFontSize(value);
      break;
    case 'subtitleTextColor':
      if (typeof value === 'string' && value.trim()) settingsStorage.setSubtitleTextColor(value.trim());
      break;
    case 'subtitleFontFamily':
      if (typeof value === 'string' && value.trim()) settingsStorage.setSubtitleFontFamily(value.trim());
      break;
    case 'subtitleBottomPadding':
      if (typeof value === 'number' && Number.isFinite(value)) settingsStorage.setSubtitleBottomPadding(value);
      break;
    case 'watchedThresholdPercent':
      if (typeof value === 'number' && Number.isFinite(value)) settingsStorage.setWatchedPercent(value);
      break;
    case 'hapticsEnabled':
      if (typeof value === 'boolean') settingsStorage.setHapticFeedbackEnabled(value);
      break;
    case 'showContinueWatching':
      if (typeof value === 'boolean') {
        settingsStorage.setShowContinueWatching(value);
        useNavigationPreferencesStore.getState().syncFromStorage();
      }
      break;
    case 'hideAdultProviders':
      if (typeof value === 'boolean') {
        settingsStorage.setHideAdultProviders(value);
        useNavigationPreferencesStore.getState().syncFromStorage();
      }
      break;
    case 'hideAdultFromContinueWatching':
      if (typeof value === 'boolean') {
        settingsStorage.setHideAdultFromContinueWatching(value);
        useNavigationPreferencesStore.getState().syncFromStorage();
      }
      break;
    case 'infoPageDynamicTheme':
      if (typeof value === 'boolean') settingsStorage.setDynamicInfoAccentEnabled(value);
      break;
    case 'showTabBarLabels':
      if (typeof value === 'boolean') {
        settingsStorage.setShowTabBarLabels(value);
        useNavigationPreferencesStore.getState().syncFromStorage();
      }
      break;
    case 'ambientVideo':
      if (typeof value === 'boolean') settingsStorage.setAmbientVideoEnabled(value);
      break;
    default:
      break;
  }
}

export function isUntouchedDefaultFeed(catalogs: FeedCatalog[], userModifiedFeed: boolean): boolean {
  if (userModifiedFeed) return false;
  if (catalogs.length !== DEFAULT_FEED_CATALOG_IDS.length) return false;
  const defaults = new Set<string>(DEFAULT_FEED_CATALOG_IDS);
  return catalogs.every(c => defaults.has(c.id));
}

function encodeFeedCatalogSource(source: FeedCatalogSource): Record<string, unknown> {
  const out: Record<string, unknown> = {kind: source.kind};
  const params: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === 'kind' || value === undefined) continue;
    if (['accountHint', 'sourceRef', 'customListId'].includes(key)) {
      out[key] = value;
      continue;
    }
    if (key === 'providerValue' && typeof value === 'string') {
      out.providerValue = value;
      const sourceRef = resolveSourceRefForProvider(value);
      if (sourceRef && !out.sourceRef) out.sourceRef = sourceRef;
      continue;
    }
    if (key === 'collectionId' && typeof value === 'string') {
      out.collectionId = value;
      continue;
    }
    if (key === 'importedListId' && typeof value === 'string') {
      out.importedListId = value;
      continue;
    }
    params[key] = value;
  }
  if (Object.keys(params).length > 0) {
    out.params = params;
  }
  return out;
}

function decodeFeedCatalogSource(raw: Record<string, unknown>): FeedCatalogSource {
  const kind = String(raw.kind || 'tmdb-preset');
  const params =
    raw.params && typeof raw.params === 'object' ? (raw.params as Record<string, unknown>) : {};
  const merged: Record<string, unknown> = {...params, kind};
  if (raw.providerValue !== undefined) merged.providerValue = raw.providerValue;
  if (raw.collectionId !== undefined) merged.collectionId = raw.collectionId;
  if (raw.importedListId !== undefined) merged.importedListId = raw.importedListId;
  if (raw.accountHint !== undefined) merged.accountHint = raw.accountHint;
  if (raw.customListId !== undefined) merged.customListId = raw.customListId;
  if (raw.sourceRef !== undefined) merged.sourceRef = raw.sourceRef;
  return merged as unknown as FeedCatalogSource;
}

function encodeSourceManifestUrl(source: {url: string; manifestUrl?: string}): string | null {
  const candidate = source.manifestUrl?.trim() || `${source.url.replace(/\/+$/, '')}/manifest.json`;
  const validated = validatePublicHttpsUrl(candidate, 2048);
  return validated.ok && !/[?#]/.test(validated.url) ? validated.url : null;
}

function safeRecordOp(
  category: SyncCategory,
  kind: string,
  recordId: string,
  payload: Record<string, unknown> | null,
  extra?: {titleId?: string | null; episodeId?: string | null; deleted?: boolean},
): Omit<QueuedSyncOp, 'opId' | 'createdAt' | 'attempts'> {
  return {
    category,
    kind,
    recordId,
    baseRevision: useSyncStateStore.getState().getRecordRevision(category, kind, recordId),
    titleId: extra?.titleId ?? null,
    episodeId: extra?.episodeId ?? null,
    payload,
    deleted: extra?.deleted ?? false,
  };
}

export function isLocalImport(provider?: string | null, link?: string | null): boolean {
  return provider === 'local' || /^(vega-local|local|file|content):/i.test(link ?? '');
}

export function countLocalItemsByCategory(): Record<SyncCategory, number> {
  const personal = usePersonalTrackingStore.getState();
  const publicSources = extensionStorage
    .getProviderSources()
    .filter(s => !sourceTokenStorage.has(s.author) && Boolean(encodeSourceManifestUrl(s)));
  return {
    settings: Object.keys(readPortableSettings()).length,
    history:
      Object.keys(personal.viewings).length +
      Object.keys(personal.segments).length +
      Object.keys(personal.marks).length,
    progress: useContinueWatchingStore.getState().items.filter(i => !isLocalImport(i.providerValue, i.infoUrl)).length,
    library:
      watchListStorage.getWatchList().length + watchListStorage.getCollections().length,
    imports: useExternalListStore.getState().importedLists.length,
    sources: publicSources.length,
    providers: extensionStorage.getInstalledProviders().length,
    feed: useFeedStore.getState().catalogs.length,
    follows: useFollowedShowsStore.getState().shows.length,
    status: Object.values(personal.statuses).filter(s => s.state !== null).length,
    ratings:
      Object.values(personal.ratings).filter(r => r.score !== null).length +
      Object.values(personal.reviews).filter(r => r.body !== null).length,
    lists:
      Object.keys(personal.customLists).length + Object.keys(personal.customListItems).length,
    notes: Object.keys(personal.notes).length,
  };
}

export function buildExportOpsForCategory(
  category: SyncCategory,
  changed?: ReadonlySet<string>,
): Array<Omit<QueuedSyncOp, 'opId' | 'createdAt' | 'attempts'>> {
  const personal = usePersonalTrackingStore.getState();
  const excluded = new Set(personal.excludedTitleIds);
  const ops: Array<Omit<QueuedSyncOp, 'opId' | 'createdAt' | 'attempts'>> = [];

  if (category === 'settings') {
    for (const [key, value] of Object.entries(readPortableSettings())) {
      ops.push(safeRecordOp('settings', 'preference', key, {key, value}));
    }
    return ops;
  }

  if (category === 'history') {
    for (const v of Object.values(personal.viewings)) {
      if (excluded.has(v.titleId) || v.providerRef === 'local') continue;
      const payload: Record<string, unknown> = {atMs: v.atMs};
      if (v.completedAtMs !== undefined) payload.completedAtMs = v.completedAtMs;
      if (v.title !== undefined) payload.title = v.title;
      if (v.poster !== undefined) payload.poster = v.poster;
      if (v.year !== undefined) payload.year = v.year;
      if (v.kind !== undefined) payload.kind = v.kind;
      if (v.seasonNumber !== undefined) payload.seasonNumber = v.seasonNumber;
      if (v.episodeNumber !== undefined) payload.episodeNumber = v.episodeNumber;
      if (v.episodeName !== undefined) payload.episodeName = v.episodeName;
      if (v.providerRef !== undefined) payload.providerRef = v.providerRef;
      if (v.sourceRef !== undefined) payload.sourceRef = v.sourceRef;
      if (v.legacyLastPlayedOnly !== undefined) payload.legacyLastPlayedOnly = v.legacyLastPlayedOnly;
      ops.push(safeRecordOp('history', 'viewing', v.id, payload, {titleId: v.titleId, episodeId: v.episodeId ?? null}));
    }
    for (const s of Object.values(personal.segments)) {
      if (excluded.has(s.titleId) || personal.viewings[s.viewingId]?.providerRef === 'local') continue;
      ops.push(
        safeRecordOp(
          'history',
          'segment',
          s.id,
          {atMs: s.atMs, viewingId: s.viewingId, playedMs: Math.round(s.playedMs)},
          {titleId: s.titleId, episodeId: s.episodeId ?? null},
        ),
      );
    }
    for (const m of Object.values(personal.marks)) {
      if (excluded.has(m.titleId)) continue;
      ops.push(
        safeRecordOp(
          'history',
          'mark',
          m.id,
          {atMs: m.atMs, action: m.action},
          {titleId: m.titleId, episodeId: m.episodeId ?? null},
        ),
      );
    }
    return ops;
  }

  if (category === 'progress') {
    const deviceName = useSyncStateStore.getState().device?.name || 'Vega Mobile';
    for (const item of useContinueWatchingStore.getState().items) {
      if (changed && !changed.has(item.id)) continue;
      if (isLocalImport(item.providerValue, item.infoUrl)) continue;
      const title = resolveOrCreateTitle({
        providerValue: item.providerValue,
        link: item.infoUrl,
        kind: item.type === 'series' ? 'series' : 'movie',
        title: item.title,
        poster: item.poster,
      });
      if (excluded.has(title.id)) continue;
      const episodeId =
        item.type === 'series'
          ? createVegaEpisodeId(title.id, undefined, undefined, item.episode?.id || item.episode?.title || item.episodeTitle)
          : null;
      if (episodeId) {
        upsertLocalEpisode({
          id: episodeId,
          seriesId: title.id,
          seasonNumber: item.episode?.seasonNumber, episodeNumber: item.episode?.episodeNumber,
          label: item.episodeTitle || item.episode?.title || null,
        });
      }
      const checkpointId = episodeId ? `cp_${episodeId}` : `cp_${title.id}`;
      ops.push(
        safeRecordOp(
          'progress',
          'checkpoint',
          checkpointId,
          {
            positionMs: Math.max(0, Math.round((item.position || 0) * 1000)),
            durationMs: Math.max(0, Math.round((item.duration || 0) * 1000)),
            updatedAtMs: Math.max(0, Math.round(item.updatedAt || Date.now())),
            deviceName,
          },
          {titleId: title.id, episodeId},
        ),
      );
      ops.push(
        safeRecordOp(
          'progress',
          'resume',
          title.id,
          {
            ...(episodeId ? {episodeId} : {}),
            card: resumeCard(item.title, item.providerValue, item.infoUrl, item.poster,
              item.episode?.seasonNumber, item.episode?.episodeNumber, item.seasonTitle, item.episodeTitle || item.episode?.title),
            checkpointId,
            updatedAtMs: Math.max(0, Math.round(item.updatedAt || Date.now())),
            deviceName,
          },
          {titleId: title.id, episodeId},
        ),
      );
    }
    return ops;
  }

  if (category === 'library') {
    const collections = watchListStorage.getCollections();
    for (const col of collections) {
      if (changed && !changed.has(col.id)) continue;
      ops.push(
        safeRecordOp('library', 'collection', col.id, {
          name: col.name,
          ...(col.icon ? {icon: col.icon} : {}),
          ...(col.color ? {color: col.color} : {}),
          createdAtMs: col.createdAt || 0,
        }),
      );
    }
    for (const item of watchListStorage.getWatchList()) {
      if (changed && !changed.has(item.link)) continue;
      if (isLocalImport(item.provider, item.link)) continue;
      const ext = item.externalItem;
      const cloudTitle = item.link.startsWith('vega:') ? getMediaTitle(item.link.slice(5)) : undefined;
      const followedShows = useFollowedShowsStore.getState().shows;
      const cwItems = useContinueWatchingStore.getState().items;
      const inferredKind: 'movie' | 'series' =
        ext?.kind === 'series' ||
        followedShows.some(show => show.provider === item.provider && show.link === item.link) ||
        cwItems.some(
          cw => cw.providerValue === item.provider && cw.infoUrl === item.link && cw.type === 'series',
        )
          ? 'series'
          : (ext?.kind ?? 'movie');
      const title = cloudTitle ?? resolveOrCreateTitle({
        providerValue: item.provider,
        link: item.link,
        kind: inferredKind,
        title: item.title,
        poster: item.poster || undefined,
        releaseYear: ext?.year ?? null,
        imdbId: ext?.imdbId ?? null,
        tmdbId: ext?.tmdbId ?? null,
        anilistId: ext?.anilistId ?? null,
        malId: ext?.malId ?? null,
      });
      if (excluded.has(title.id)) continue;
      ops.push(
        safeRecordOp(
          'library',
          'item',
          title.id,
          {
            title: item.title,
            ...(item.poster ? {poster: item.poster} : {}),
            ...(ext?.year ? {year: ext.year} : {}),
            kind: title.kind,
            addedAtMs: item.updatedAt || Date.now(),
          },
          {titleId: title.id},
        ),
      );
      for (const colId of item.collections ?? []) {
        ops.push(
          safeRecordOp(
            'library',
            'membership',
            `${colId}::${title.id}`,
            {containerId: colId, addedAtMs: item.updatedAt || Date.now()},
            {titleId: title.id},
          ),
        );
      }
    }
    return ops;
  }

  if (category === 'imports') {
    for (const list of useExternalListStore.getState().importedLists) {
      ops.push(
        safeRecordOp('imports', 'external_list', list.id, {
          service: list.service,
          name: list.name,
          ...(list.subtitle ? {subtitle: list.subtitle} : {}),
          target: list.target,
        }),
      );
    }
    return ops;
  }

  if (category === 'sources') {
    for (const source of extensionStorage.getProviderSources()) {
      if (sourceTokenStorage.has(source.author)) continue;
      const manifestUrl = encodeSourceManifestUrl(source);
      if (!manifestUrl) continue;
      ops.push(
        safeRecordOp('sources', 'source_ref', source.author, {
          sourceId: source.author,
          author: source.author,
          displayName: source.name?.trim() || source.author,
          manifestUrl,
        }),
      );
    }
    return ops;
  }

  if (category === 'providers') {
    for (const p of extensionStorage.getInstalledProviders()) {
      const sourceRef = p.source?.author?.trim();
      if (!sourceRef || sourceTokenStorage.has(sourceRef)) continue;
      const recordId = `${sourceRef}::${p.value}`;
      ops.push(
        safeRecordOp('providers', 'provider_ref', recordId, {
          sourceRef,
          providerValue: p.value,
          displayName: p.display_name,
          versionHint: p.version,
          enabled: !p.disabled,
        }),
      );
    }
    return ops;
  }

  if (category === 'feed') {
    const feed = useFeedStore.getState();
    const userModified = useSyncStateStore.getState().userModifiedFeed;
    if (!isUntouchedDefaultFeed(feed.catalogs, userModified)) {
      for (const catalog of feed.catalogs) {
        ops.push(
          safeRecordOp('feed', 'catalog', catalog.id, {
            name: catalog.name,
            service: catalog.service,
            source: encodeFeedCatalogSource(catalog.source),
            ...(catalog.filters ? {filters: catalog.filters as Record<string, unknown>} : {}),
            ...(catalog.hidden !== undefined ? {hidden: catalog.hidden} : {}),
            catalogVersion: 1,
          }),
        );
      }
      ops.push(
        safeRecordOp('feed', 'order', 'feed_order', {
          catalogIds: feed.catalogs.map(c => c.id),
        }),
      );
    }
    ops.push(
      safeRecordOp('feed', 'display', 'feed_display', {
        showHero: feed.showHero,
        showSearch: feed.showSearch,
      }),
    );
    return ops;
  }

  if (category === 'follows') {
    for (const show of useFollowedShowsStore.getState().shows) {
      if (changed && !changed.has(show.id)) continue;
      if (isLocalImport(show.provider, show.link)) continue;
      const title = resolveOrCreateTitle({
        providerValue: show.provider,
        link: show.link,
        kind: 'series',
        title: show.title,
        poster: show.poster || undefined,
      });
      if (excluded.has(title.id)) continue;
      const sourceRef = resolveSourceRefForProvider(show.provider);
      ops.push(
        safeRecordOp(
          'follows',
          'follow',
          title.id,
          {
            ...(sourceRef ? {sourceRef} : {}),
            providerRef: show.provider,
            selectedSeason: show.seasonTitle,
            followedAtMs: show.createdAt || Date.now(),
          },
          {titleId: title.id},
        ),
      );
    }
    return ops;
  }

  if (category === 'status') {
    for (const [titleId, st] of Object.entries(personal.statuses)) {
      if (excluded.has(titleId)) continue;
      if (st.state === null) continue;
      ops.push(safeRecordOp('status', 'status', titleId, {state: st.state}, {titleId}));
    }
    return ops;
  }

  if (category === 'ratings') {
    for (const [titleId, rt] of Object.entries(personal.ratings)) {
      if (excluded.has(titleId) || rt.score === null) continue;
      ops.push(safeRecordOp('ratings', 'rating', titleId, {score: rt.score}, {titleId}));
    }
    for (const [titleId, rv] of Object.entries(personal.reviews)) {
      if (excluded.has(titleId) || !rv.body) continue;
      ops.push(
        safeRecordOp('ratings', 'review', titleId, {body: rv.body, updatedAtMs: rv.updatedAt}, {titleId}),
      );
    }
    return ops;
  }

  if (category === 'lists') {
    for (const list of Object.values(personal.customLists)) {
      ops.push(
        safeRecordOp('lists', 'list', list.id, {
          name: list.name,
          ...(list.description ? {description: list.description} : {}),
          createdAtMs: list.createdAtMs,
        }),
      );
    }
    for (const item of Object.values(personal.customListItems)) {
      if (excluded.has(item.titleId)) continue;
      ops.push(
        safeRecordOp(
          'lists',
          'list_item',
          item.id,
          {
            containerId: item.containerId,
            ...(item.note ? {note: item.note} : {}),
            addedAtMs: item.addedAtMs,
          },
          {titleId: item.titleId},
        ),
      );
    }
    for (const [containerId, ord] of Object.entries(personal.customListOrder)) {
      ops.push(
        safeRecordOp('lists', 'order', containerId, {containerId, orderedIds: ord.orderedIds}),
      );
    }
    return ops;
  }

  if (category === 'notes') {
    for (const note of Object.values(personal.notes)) {
      if (excluded.has(note.titleId)) continue;
      ops.push(
        safeRecordOp(
          'notes',
          'note',
          note.id,
          {body: note.body, updatedAtMs: note.updatedAtMs},
          {titleId: note.titleId, episodeId: note.episodeId ?? null},
        ),
      );
    }
    return ops;
  }

  return ops;
}

export function applyRemoteCategoryRecords(category: SyncCategory, records: SyncRecord[]): void {
  if (records.length === 0) return;
  const syncStore = useSyncStateStore.getState();

  runWithCloudSyncGuard(() => {
    for (const rec of records) {
      syncStore.setRecordRevision(category, rec.kind, rec.recordId, rec.revision);
    }

    if (category === 'settings') {
      for (const rec of records) {
        if (rec.deleted || !rec.payload) continue;
        applyPortableSetting(String(rec.payload.key || rec.recordId), rec.payload.value);
      }
      return;
    }

    if (category === 'history') {
      const current = usePersonalTrackingStore.getState();
      const viewings = {...current.viewings};
      const segments = {...current.segments};
      const marks = {...current.marks};
      for (const rec of records) {
        if (rec.kind === 'viewing') {
          if (rec.deleted) delete viewings[rec.recordId];
          else if (rec.payload && rec.titleId) {
            viewings[rec.recordId] = {
              id: rec.recordId,
              titleId: rec.titleId,
              episodeId: rec.episodeId,
              atMs: Number(rec.payload.atMs) || 0,
              completedAtMs:
                rec.payload.completedAtMs !== undefined ? Number(rec.payload.completedAtMs) : undefined,
              title: typeof rec.payload.title === 'string' ? rec.payload.title : undefined,
              poster: typeof rec.payload.poster === 'string' ? rec.payload.poster : undefined,
              year: typeof rec.payload.year === 'number' ? rec.payload.year : undefined,
              kind: rec.payload.kind === 'series' ? 'series' : rec.payload.kind === 'movie' ? 'movie' : undefined,
              seasonNumber: typeof rec.payload.seasonNumber === 'number' ? rec.payload.seasonNumber : undefined,
              episodeNumber: typeof rec.payload.episodeNumber === 'number' ? rec.payload.episodeNumber : undefined,
              episodeName: typeof rec.payload.episodeName === 'string' ? rec.payload.episodeName : undefined,
              providerRef: typeof rec.payload.providerRef === 'string' ? rec.payload.providerRef : undefined,
              sourceRef: typeof rec.payload.sourceRef === 'string' ? rec.payload.sourceRef : undefined,
              legacyLastPlayedOnly: Boolean(rec.payload.legacyLastPlayedOnly),
              revision: rec.revision,
            };
          }
        } else if (rec.kind === 'segment') {
          if (rec.deleted) delete segments[rec.recordId];
          else if (rec.payload && rec.titleId) {
            segments[rec.recordId] = {
              id: rec.recordId,
              titleId: rec.titleId,
              episodeId: rec.episodeId,
              viewingId: String(rec.payload.viewingId || ''),
              atMs: Number(rec.payload.atMs) || 0,
              playedMs: Number(rec.payload.playedMs) || 0,
              revision: rec.revision,
            };
          }
        } else if (rec.kind === 'mark') {
          if (rec.deleted) delete marks[rec.recordId];
          else if (rec.payload && rec.titleId) {
            marks[rec.recordId] = {
              id: rec.recordId,
              titleId: rec.titleId,
              episodeId: rec.episodeId,
              atMs: Number(rec.payload.atMs) || 0,
              action: rec.payload.action === 'unwatched' ? 'unwatched' : 'watched',
              revision: rec.revision,
            };
          }
        }
      }
      current.applyPersistedPatch({viewings, segments, marks});
      return;
    }

    if (category === 'progress') {
      const cwItems = [...useContinueWatchingStore.getState().items];
      for (const rec of records) {
        if (rec.kind === 'checkpoint') {
          if (rec.deleted || !rec.payload || !rec.titleId) continue;
          const posMs = Number(rec.payload.positionMs) || 0;
          const durMs = Number(rec.payload.durationMs) || 0;
          const updatedAtMs = Number(rec.payload.updatedAtMs) || rec.updatedAt;
          const deviceName = typeof rec.payload.deviceName === 'string' ? rec.payload.deviceName : 'Another device';
          const previous = useSyncStateStore.getState().handoffCheckpoints[rec.titleId];
          if (previous && previous.updatedAtMs > updatedAtMs) continue;
          // Display names are not unique. The engine filters our own acknowledged writes.
          syncStore.setHandoffCheckpoint({
            titleId: rec.titleId,
            episodeId: rec.episodeId,
            positionMs: posMs,
            durationMs: durMs,
            deviceName,
            updatedAtMs,
            viewingId: typeof rec.payload.viewingId === 'string' ? rec.payload.viewingId : undefined,
          });
          const localLink = findProviderLinkForTitle(rec.titleId);
          if (!localLink || durMs <= 0) continue;
          const idx = cwItems.findIndex(item => item.infoUrl === localLink.link &&
            item.providerValue === localLink.providerValue);
          const current = cwItems[idx];
          if (current && current.updatedAt > updatedAtMs) continue;
          if (rec.episodeId) {
            if (!current || current.type !== 'series') continue;
            const localEpisodeId = createVegaEpisodeId(rec.titleId, undefined, undefined,
              current.episode?.id || current.episode?.title || current.episodeTitle);
            if (localEpisodeId !== rec.episodeId && current.episode.link !== 'vega-sync://' + rec.episodeId) continue;
          }
          if (current) {
            cwItems[idx] = {...current, position: posMs / 1000, duration: durMs / 1000, updatedAt: updatedAtMs};
          }
          watchProgressStorage.setProgress(current?.episode?.link || localLink.link,
            posMs / 1000, durMs / 1000, localLink.providerValue);
        } else if (rec.kind === 'resume') {
          if (!rec.titleId && !rec.recordId) continue;
          const targetTitleId = rec.titleId || rec.recordId;
          const localLink = findProviderLinkForTitle(targetTitleId);
          if (rec.deleted || rec.payload?.dismissed === true) {
            syncStore.clearHandoffCheckpoint(targetTitleId);
            if (localLink) {
              const idx = cwItems.findIndex(item => item.infoUrl === localLink.link && item.providerValue === localLink.providerValue);
              if (idx >= 0) cwItems.splice(idx, 1);
            }
          } else if (rec.payload?.card) {
            const card = rec.payload.card as ResumeCard;
            const cp = useSyncStateStore.getState().handoffCheckpoints[targetTitleId];
            const updatedAt = Number(rec.payload.updatedAtMs) || rec.updatedAt;
            const idx = cwItems.findIndex(item => item.infoUrl === card.link && item.providerValue === card.provider);
            const existing = cwItems[idx];
            if (existing && existing.updatedAt > updatedAt) continue;
            rememberProviderLink(targetTitleId, card.provider, card.link);
            const same = cp && (cp.episodeId ?? null) === (rec.episodeId ?? null);
            const position = same ? cp.positionMs / 1000 : 0;
            const duration = same ? cp.durationMs / 1000 : 0;
            const item: ContinueWatchingItem = {
              id: existing?.id || card.link,
              title: card.title, poster: card.poster || existing?.poster,
              infoUrl: card.link, providerValue: card.provider,
              episodeTitle: card.episodeName, seasonTitle: card.seasonTitle,
              episode: {title: card.episodeName || card.title, seasonNumber: card.seasonNumber,
                episodeNumber: card.episodeNumber, link: rec.episodeId ? 'vega-sync://' + rec.episodeId : card.link},
              type: rec.episodeId ? 'series' : 'movie', position, duration, updatedAt,
            };
            if (idx < 0) cwItems.push(item);
            else cwItems[idx] = item;
            if (!rec.episodeId && duration > 0) watchProgressStorage.setProgress(card.link, position, duration, card.provider);
          } else if (rec.payload && localLink) {
            const media = getMediaTitle(targetTitleId);
            const existing = cwItems.find(item => item.infoUrl === localLink.link && item.providerValue === localLink.providerValue);
            if (!existing && media?.kind === 'movie') {
              const cp = useSyncStateStore.getState().handoffCheckpoints[targetTitleId];
              cwItems.push({
                id: `${localLink.providerValue}:${localLink.link}`,
                title: media.title,
                episode: {title: media.title, link: localLink.link},
                type: media.kind,
                poster: media.poster,
                providerValue: localLink.providerValue,
                infoUrl: localLink.link,
                position: cp ? cp.positionMs / 1000 : 0,
                duration: cp ? cp.durationMs / 1000 : 0,
                updatedAt: Number(rec.payload.updatedAtMs) || rec.updatedAt,
              } satisfies ContinueWatchingItem);
            }
          }
        }
      }
      useContinueWatchingStore.setState({items: cwItems.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30)});
      return;
    }

    if (category === 'library') {
      let collections: LibraryCollection[] = [...watchListStorage.getCollections()];
      let watchList: WatchListItem[] = [...watchListStorage.getWatchList()];
      const membershipChanges = new Map<string, {toAdd: Set<string>; toRemove: Set<string>}>();

      for (const rec of records) {
        if (rec.kind === 'collection') {
          if (rec.deleted) {
            collections = collections.filter(c => c.id !== rec.recordId);
            watchList = watchList.map(item => item.collections?.includes(rec.recordId)
              ? {...item, collections: item.collections.filter(id => id !== rec.recordId)}
              : item);
          } else if (rec.payload) {
            const col: LibraryCollection = {
              id: rec.recordId,
              name: String(rec.payload.name || 'Collection'),
              icon: typeof rec.payload.icon === 'string' ? rec.payload.icon : 'bookmark',
              color: typeof rec.payload.color === 'string' ? rec.payload.color : undefined,
              createdAt: Number(rec.payload.createdAtMs) || 0,
              updatedAt: rec.updatedAt,
            };
            const idx = collections.findIndex(c => c.id === col.id);
            if (idx >= 0) collections[idx] = col;
            else collections.push(col);
          }
        } else if (rec.kind === 'item') {
          const titleId = rec.titleId || rec.recordId;
          const link = findProviderLinkForTitle(titleId)?.link ?? `vega:${titleId}`;
          if (rec.deleted) {
            watchList = watchList.filter(i => i.link !== link && i.link !== `vega:${titleId}`);
          } else if (rec.payload) {
            const localLink = findProviderLinkForTitle(titleId);
            const media = getMediaTitle(titleId);
            const existingIdx = watchList.findIndex(
              i => i.link === link || i.link === `vega:${titleId}`,
            );
            const entry: WatchListItem = {
              ...(existingIdx >= 0 ? watchList[existingIdx] : {}),
              title: String(rec.payload.title || media?.title || 'Untitled'),
              poster: typeof rec.payload.poster === 'string' ? rec.payload.poster : media?.poster || '',
              link: localLink?.link ?? `vega:${titleId}`,
              provider: localLink?.providerValue ?? 'vega-cloud',
              updatedAt: rec.updatedAt,
              externalItem:
                localLink
                  ? undefined
                  : (() => {
                      const imdbId = media?.aliases.find(a => a.namespace === 'imdb')?.externalId;
                      const tmdbRaw = media?.aliases.find(a => a.namespace === 'tmdb')?.externalId;
                      const anilistRaw = media?.aliases.find(a => a.namespace === 'anilist')?.externalId;
                      const malRaw = media?.aliases.find(a => a.namespace === 'mal')?.externalId;
                      const tmdbId = tmdbRaw && /^\d+$/.test(tmdbRaw) ? Number(tmdbRaw) : undefined;
                      const anilistId = anilistRaw && /^\d+$/.test(anilistRaw) ? Number(anilistRaw) : undefined;
                      const malId = malRaw && /^\d+$/.test(malRaw) ? Number(malRaw) : undefined;
                      return {
                        key: `vega:${media?.kind ?? 'movie'}:${titleId}`,
                        service: 'provider' as const,
                        remoteId: titleId,
                        kind: (rec.payload.kind === 'series' ? 'series' : media?.kind ?? 'movie') as 'movie' | 'series',
                        title: String(rec.payload.title || media?.title || 'Untitled'),
                        poster:
                          typeof rec.payload.poster === 'string' ? rec.payload.poster : media?.poster,
                        year: typeof rec.payload.year === 'number' ? rec.payload.year : undefined,
                        ...(imdbId ? {imdbId} : {}),
                        ...(tmdbId !== undefined ? {tmdbId} : {}),
                        ...(anilistId !== undefined ? {anilistId} : {}),
                        ...(malId !== undefined ? {malId} : {}),
                      };
                    })(),
            };
            if (existingIdx >= 0) watchList[existingIdx] = entry;
            else watchList.push(entry);
          }
        } else if (rec.kind === 'membership') {
          const [colId, titleIdFromId] = rec.recordId.split('::');
          const titleId = rec.titleId || titleIdFromId;
          if (!colId || !titleId) continue;
          const bucket = membershipChanges.get(titleId) ?? {toAdd: new Set(), toRemove: new Set()};
          if (rec.deleted) bucket.toRemove.add(colId);
          else bucket.toAdd.add(String(rec.payload?.containerId || colId));
          membershipChanges.set(titleId, bucket);
        }
      }

      if (membershipChanges.size > 0) {
        watchList = watchList.map(item => {
          const titleId = item.link.startsWith('vega:') ? item.link.slice(5) : undefined;
          const matchedEntry = titleId
            ? membershipChanges.get(titleId)
            : [...membershipChanges.entries()].find(
                ([tid]) => findProviderLinkForTitle(tid)?.link === item.link,
              )?.[1];
          if (!matchedEntry) return item;
          const nextCols = new Set(item.collections ?? []);
          for (const id of matchedEntry.toAdd) nextCols.add(id);
          for (const id of matchedEntry.toRemove) nextCols.delete(id);
          return {...item, collections: [...nextCols]};
        });
      }

      watchListStorage.saveCollections(collections);
      watchListStorage.saveWatchList(watchList);
      useWatchListStore.setState({collections, watchList});
      return;
    }

    if (category === 'imports') {
      const store = useExternalListStore.getState();
      for (const rec of records) {
        if (rec.kind !== 'external_list') continue;
        if (rec.deleted) {
          store.removeImportedList(rec.recordId);
        } else if (rec.payload && rec.payload.target) {
          store.addImportedList({
            service: rec.payload.service as ExternalListService,
            name: String(rec.payload.name || 'Imported list'),
            subtitle: typeof rec.payload.subtitle === 'string' ? rec.payload.subtitle : undefined,
            target: rec.payload.target as ImportedListTarget,
          }, rec.recordId);
        }
      }
      return;
    }

    if (category === 'sources') {
      const localAuthors = new Set(extensionStorage.getProviderSources().map(s => s.author));
      for (const rec of records) {
        if (rec.kind !== 'source_ref') continue;
        if (rec.deleted) {
          syncStore.removePendingSource(rec.recordId);
          continue;
        }
        if (!rec.payload) continue;
        const manifestUrl = String(rec.payload.manifestUrl || '');
        if (!validatePublicHttpsUrl(manifestUrl, 2048).ok) continue;
        const author = String(rec.payload.author || rec.payload.sourceId || rec.recordId);
        syncStore.upsertPendingSource({
          recordId: rec.recordId,
          sourceId: String(rec.payload.sourceId || author),
          author,
          displayName: String(rec.payload.displayName || author),
          manifestUrl,
          revision: rec.revision,
          alreadyConfigured: localAuthors.has(author),
        });
      }
      return;
    }

    if (category === 'providers') {
      const localInstalled = extensionStorage.getInstalledProviders();
      for (const rec of records) {
        if (rec.kind !== 'provider_ref') continue;
        if (rec.deleted) {
          syncStore.removePendingProvider(rec.recordId);
          continue;
        }
        if (!rec.payload) continue;
        const sourceRef = String(rec.payload.sourceRef || '');
        const providerValue = String(rec.payload.providerValue || '');
        if (!sourceRef || !providerValue) continue;
        const alreadyInstalled = localInstalled.some(
          p => p.value === providerValue && p.source?.author === sourceRef,
        );
        syncStore.upsertPendingProvider({
          recordId: rec.recordId,
          sourceRef,
          providerValue,
          displayName: typeof rec.payload.displayName === 'string' ? rec.payload.displayName : undefined,
          versionHint: typeof rec.payload.versionHint === 'string' ? rec.payload.versionHint : undefined,
          enabled: rec.payload.enabled !== false,
          revision: rec.revision,
          alreadyInstalled,
        });
      }
      return;
    }

    if (category === 'feed') {
      const feed = useFeedStore.getState();
      const replaceDefaults = isUntouchedDefaultFeed(feed.catalogs, syncStore.userModifiedFeed) &&
        records.some(r => !r.deleted && (r.kind === 'catalog' || r.kind === 'order'));
      let catalogs = replaceDefaults ? [] : [...feed.catalogs];
      let nextOrder: string[] | null = null;
      let sawCatalogChange = false;
      for (const rec of records) {
        if (rec.kind === 'display' && !rec.deleted && rec.payload) {
          feed.setShowHero(Boolean(rec.payload.showHero));
          feed.setShowSearch(Boolean(rec.payload.showSearch));
        } else if (rec.kind === 'catalog') {
          sawCatalogChange = true;
          if (rec.deleted) {
            catalogs = catalogs.filter(c => c.id !== rec.recordId);
          } else if (rec.payload && rec.payload.source && typeof rec.payload.source === 'object') {
            const cat: FeedCatalog = {
              id: rec.recordId,
              name: String(rec.payload.name || 'Catalog'),
              service: String(rec.payload.service || 'tmdb') as FeedService,
              source: decodeFeedCatalogSource(rec.payload.source as Record<string, unknown>),
              filters:
                rec.payload.filters && typeof rec.payload.filters === 'object'
                  ? (rec.payload.filters as FeedCatalogFilters)
                  : undefined,
              hidden: Boolean(rec.payload.hidden),
              createdAt: rec.updatedAt,
              updatedAt: rec.updatedAt,
            };
            const idx = catalogs.findIndex(c => c.id === cat.id);
            if (idx >= 0) catalogs[idx] = cat;
            else catalogs.push(cat);
          }
        } else if (rec.kind === 'order' && !rec.deleted && Array.isArray(rec.payload?.catalogIds)) {
          nextOrder = rec.payload.catalogIds.filter((id): id is string => typeof id === 'string');
        }
      }
      if (sawCatalogChange || nextOrder) {
        if (nextOrder) {
          const map = new Map(catalogs.map(c => [c.id, c]));
          const ordered: FeedCatalog[] = [];
          for (const id of nextOrder) {
            const found = map.get(id);
            if (found) {
              ordered.push(found);
              map.delete(id);
            }
          }
          catalogs = [...ordered, ...map.values()];
        }
        useFeedStore.setState({catalogs});
        const {mainStorage} = require('../storage/StorageService') as typeof import('../storage/StorageService');
        const {FEED_CATALOGS_KEY, FEED_DEFAULTS_SEEDED_KEY} = require('../feed/feedTypes') as typeof import('../feed/feedTypes');
        mainStorage.setArray(FEED_CATALOGS_KEY, catalogs);
        mainStorage.setBool(FEED_DEFAULTS_SEEDED_KEY, true);
        syncStore.updatePersisted({userModifiedFeed: true});
      }
      return;
    }

    if (category === 'follows') {
      const current = [...followedShowsStorage.getFollowedShows()];
      for (const rec of records) {
        if (rec.kind !== 'follow') continue;
        const titleId = rec.titleId || rec.recordId;
        const localLink = findProviderLinkForTitle(titleId);
        if (rec.deleted) {
          if (localLink) {
            const idx = current.findIndex(
              s => s.provider === localLink.providerValue && s.link === localLink.link,
            );
            if (idx >= 0) current.splice(idx, 1);
          }
          continue;
        }
        if (!rec.payload) continue;
        const media = getMediaTitle(titleId);
        if (!localLink) continue;
        const id = `${localLink.providerValue}::${localLink.link}`;
        const existingIdx = current.findIndex(s => s.id === id);
        if (existingIdx >= 0) {
          current[existingIdx] = {
            ...current[existingIdx],
            seasonTitle:
              typeof rec.payload.selectedSeason === 'string'
                ? rec.payload.selectedSeason
                : current[existingIdx].seasonTitle,
            updatedAt: rec.updatedAt,
          };
        } else {
          // Establish a quiet baseline after restore so notifications do not spam.
          const quiet: FollowedShow = {
            id,
            link: localLink.link,
            provider: localLink.providerValue,
            providerName: localLink.providerValue,
            title: media?.title || 'Followed Show',
            poster: media?.poster || '',
            seasonTitle:
              typeof rec.payload.selectedSeason === 'string'
                ? rec.payload.selectedSeason
                : 'Season 1',
            seasonIndex: 0,
            knownEpisodeKeys: [],
            knownEpisodeTitles: [],
            knownEpisodeCount: 0,
            createdAt: Number(rec.payload.followedAtMs) || rec.updatedAt,
            updatedAt: rec.updatedAt,
          };
          current.push(quiet);
        }
      }
      followedShowsStorage.saveFollowedShows(current);
      useFollowedShowsStore.setState({shows: current});
      return;
    }

    if (category === 'status') {
      const personal = usePersonalTrackingStore.getState();
      const statuses = {...personal.statuses};
      for (const rec of records) {
        if (rec.kind !== 'status') continue;
        const titleId = rec.titleId || rec.recordId;
        if (rec.deleted) {
          statuses[titleId] = {state: null, revision: rec.revision, updatedAt: rec.updatedAt};
        } else if (rec.payload && (rec.payload.state === 'watching' || rec.payload.state === 'watched')) {
          statuses[titleId] = {
            state: rec.payload.state,
            revision: rec.revision,
            updatedAt: rec.updatedAt,
          };
        }
      }
      personal.applyPersistedPatch({statuses});
      return;
    }

    if (category === 'ratings') {
      const personal = usePersonalTrackingStore.getState();
      const ratings = {...personal.ratings};
      const reviews = {...personal.reviews};
      for (const rec of records) {
        const titleId = rec.titleId || rec.recordId;
        if (rec.kind === 'rating') {
          if (rec.deleted) {
            ratings[titleId] = {score: null, revision: rec.revision, updatedAt: rec.updatedAt};
          } else if (
            rec.payload &&
            typeof rec.payload.score === 'number' &&
            Number.isInteger(rec.payload.score) &&
            rec.payload.score >= 1 &&
            rec.payload.score <= 10
          ) {
            ratings[titleId] = {
              score: rec.payload.score,
              revision: rec.revision,
              updatedAt: rec.updatedAt,
            };
          }
        } else if (rec.kind === 'review') {
          if (rec.deleted) {
            reviews[titleId] = {body: null, revision: rec.revision, updatedAt: rec.updatedAt};
          } else if (rec.payload && typeof rec.payload.body === 'string') {
            reviews[titleId] = {
              body: rec.payload.body,
              revision: rec.revision,
              updatedAt: rec.updatedAt,
            };
          }
        }
      }
      personal.applyPersistedPatch({ratings, reviews});
      return;
    }

    if (category === 'lists') {
      const personal = usePersonalTrackingStore.getState();
      const customLists = {...personal.customLists};
      const customListItems = {...personal.customListItems};
      const customListOrder = {...personal.customListOrder};
      for (const rec of records) {
        if (rec.kind === 'list') {
          if (rec.deleted) delete customLists[rec.recordId];
          else if (rec.payload) {
            customLists[rec.recordId] = {
              id: rec.recordId,
              name: String(rec.payload.name || 'List'),
              description: typeof rec.payload.description === 'string' ? rec.payload.description : undefined,
              createdAtMs: Number(rec.payload.createdAtMs) || rec.updatedAt,
              updatedAt: rec.updatedAt,
              revision: rec.revision,
            };
          }
        } else if (rec.kind === 'list_item') {
          if (rec.deleted) delete customListItems[rec.recordId];
          else if (rec.payload && rec.titleId) {
            customListItems[rec.recordId] = {
              id: rec.recordId,
              containerId: String(rec.payload.containerId || ''),
              titleId: rec.titleId,
              note: typeof rec.payload.note === 'string' ? rec.payload.note : undefined,
              addedAtMs: Number(rec.payload.addedAtMs) || rec.updatedAt,
              revision: rec.revision,
            };
          }
        } else if (rec.kind === 'order' && rec.deleted) {
          delete customListOrder[rec.recordId];
        } else if (rec.kind === 'order' && Array.isArray(rec.payload?.orderedIds)) {
          customListOrder[rec.recordId] = {
            orderedIds: rec.payload.orderedIds.filter((id): id is string => typeof id === 'string'),
            revision: rec.revision,
          };
        }
      }
      personal.applyPersistedPatch({customLists, customListItems, customListOrder});
      return;
    }

    if (category === 'notes') {
      const personal = usePersonalTrackingStore.getState();
      const notes = {...personal.notes};
      for (const rec of records) {
        if (rec.kind !== 'note') continue;
        if (rec.deleted) delete notes[rec.recordId];
        else if (rec.payload && rec.titleId) {
          notes[rec.recordId] = {
            id: rec.recordId,
            titleId: rec.titleId,
            episodeId: rec.episodeId,
            body: String(rec.payload.body || ''),
            updatedAtMs: Number(rec.payload.updatedAtMs) || rec.updatedAt,
            revision: rec.revision,
          };
        }
      }
      personal.applyPersistedPatch({notes});
    }
  });
}

export function isKnownSyncCategory(value: string): value is SyncCategory {
  return (SYNC_CATEGORIES as readonly string[]).includes(value);
}
