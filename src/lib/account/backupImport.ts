import {extensionStorage} from '../storage/extensionStorage';
import {pickBackup, type VegaBackup} from '../backup';
import {validatePublicHttpsUrl} from './iconPresets';
import {resolveOrCreateTitle} from './mediaRegistry';
import usePersonalTrackingStore from './personalTrackingStore';
import {applyPortableSetting} from './categoryAdapters';
import {runWithCloudSyncGuard} from './folderSyncBridge';
import useSyncStateStore from './syncStateStore';
import {accountSyncEngine} from './syncEngine';

export interface AccountBackupImportReport {
  importedSections: string[];
  stagedSources: number;
  stagedProviders: number;
  skippedSections: string[];
}

export async function pickAndImportBackupIntoAccount(): Promise<AccountBackupImportReport | null> {
  const scope = useSyncStateStore.getState().profileScope;
  const backup = await pickBackup();
  if (scope !== useSyncStateStore.getState().profileScope) return null;
  if (!backup) return null;
  return importVegaBackupIntoAccount(backup);
}

export async function importVegaBackupIntoAccount(
  backup: VegaBackup,
): Promise<AccountBackupImportReport> {
  const importedSections: string[] = [];
  const skippedSections: string[] = [];
  let stagedSources = 0;
  let stagedProviders = 0;
  const syncStore = useSyncStateStore.getState();

  runWithCloudSyncGuard(() => {
    if (backup.settings && typeof backup.settings === 'object') {
      const mapping: Record<string, string> = {
        themeMode: 'theme',
        primaryColor: 'accentColor',
        isCustomTheme: 'isCustomTheme',
        autoPlayNextEpisode: 'autoplayNext',
        subtitleFontSize: 'subtitleSize',
        subtitleTextColor: 'subtitleTextColor',
        subtitleFontFamily: 'subtitleFontFamily',
        subtitleBottomPadding: 'subtitleBottomPadding',
        watchedPercent: 'watchedThresholdPercent',
        hapticFeedback: 'hapticsEnabled',
        showContinueWatching: 'showContinueWatching',
        hideAdultProviders: 'hideAdultProviders',
        hideAdultFromContinueWatching: 'hideAdultFromContinueWatching',
        dynamicInfoAccent: 'infoPageDynamicTheme',
        showTabBarLabels: 'showTabBarLabels',
        ambientVideo: 'ambientVideo',
      };
      let count = 0;
      for (const [localKey, value] of Object.entries(backup.settings)) {
        const portableKey = mapping[localKey];
        if (!portableKey) continue;
        applyPortableSetting(portableKey, value);
        if (syncStore.enabledCategories.settings) {
          syncStore.enqueueOp({
            category: 'settings',
            kind: 'preference',
            recordId: portableKey,
            baseRevision: syncStore.getRecordRevision('settings', 'preference', portableKey),
            payload: {key: portableKey, value},
            deleted: false,
          });
        }
        count += 1;
      }
      if (count > 0) importedSections.push('settings');
    }

    if (Array.isArray(backup.history) && backup.history.length > 0) {
      const personal = usePersonalTrackingStore.getState();
      for (const item of backup.history) {
        if (!item?.infoUrl || !item?.title) continue;
        const title = resolveOrCreateTitle({
          providerValue: item.providerValue,
          link: item.infoUrl,
          kind: item.type === 'series' ? 'series' : 'movie',
          title: item.title,
          poster: item.poster,
        });
        const id = 'bkp_' + title.id + '_' + (item.updatedAt || 0);
        personal.recordViewing({
          id,
          titleId: title.id,
          atMs: item.updatedAt || Date.now(),
          title: item.title,
          poster: item.poster,
          kind: title.kind,
          providerRef: item.providerValue,
          legacyLastPlayedOnly: true,
        });
        const viewing = usePersonalTrackingStore.getState().viewings[id];
        if (viewing && syncStore.enabledCategories.history && !personal.incognitoMode &&
            !personal.isTitleExcluded(title.id)) {
          const {atMs, poster, kind, providerRef, legacyLastPlayedOnly} = viewing;
          syncStore.enqueueOp({
            category: 'history', kind: 'viewing', recordId: id, titleId: title.id,
            baseRevision: syncStore.getRecordRevision('history', 'viewing', id),
            payload: {atMs, title: viewing.title, poster, kind, providerRef, legacyLastPlayedOnly},
            deleted: false,
          });
        }
      }
      importedSections.push('history');
    }

    // Never auto-install providers or sources from a backup import into cloud account.
    // Stage valid public entries for explicit review in the Provider Restore dialog.
    if (backup.providers) {
      const sources = Array.isArray(backup.providers.sources) ? backup.providers.sources : [];
      for (const src of sources) {
        if (!src?.author || !src?.url) continue;
        const candidate =
          src.manifestUrl?.trim() || `${src.url.replace(/\/+$/, '')}/manifest.json`;
        const validated = validatePublicHttpsUrl(candidate, 2048);
        if (!validated.ok) continue;
        syncStore.upsertPendingSource({
          recordId: src.author,
          sourceId: src.author,
          author: src.author,
          displayName: src.name?.trim() || src.author,
          manifestUrl: validated.url,
          revision: 0,
          alreadyConfigured: extensionStorage.getProviderSources().some(s => s.author === src.author),
        });
        stagedSources += 1;
      }
      const installed = Array.isArray(backup.providers.installed)
        ? backup.providers.installed
        : [];
      for (const prov of installed) {
        if (!prov?.value || !prov?.source?.author) continue;
        syncStore.upsertPendingProvider({
          recordId: `${prov.source.author}::${prov.value}`,
          sourceRef: prov.source.author,
          providerValue: prov.value,
          displayName: prov.display_name,
          versionHint: prov.version,
          enabled: !prov.disabled,
          revision: 0,
          alreadyInstalled: extensionStorage.getInstalledProviders().some(p =>
            p.source?.author === prov.source.author && p.value === prov.value),
        });
        stagedProviders += 1;
      }
      if (stagedSources > 0 || stagedProviders > 0) {
        importedSections.push('provider inventory (staged for review)');
      }
    }

    if (backup.feed) skippedSections.push('feed (sync via Feed toggle)');
    if (backup.library) skippedSections.push('library (import via Data management)');
  });

  if (syncStore.signedIn && syncStore.onboardingComplete && !syncStore.paused) {
    await accountSyncEngine.syncNow({reason: 'backup_import'});
  }

  return {importedSections, stagedSources, stagedProviders, skippedSections};
}
