import {Platform} from 'react-native';
import {isAdultProvider} from '../providers/adultProvider';
import {settingsStorage, watchProgressStorage} from '../storage';
import {isTV} from '../tv';
import useContinueWatchingStore from '../zustand/continueWatchingStore';
import useDownloadsStore from '../zustand/downloadsStore';
import useLocalContentStore from '../zustand/localContentStore';
import useNavigationPreferencesStore from '../zustand/navigationPreferencesStore';
import {
  drainNativeCarProgress,
  setNativeCarAudioContinueWhileDriving,
  supportsCarPlayback,
  syncNativeCarCatalog,
} from './carBridge';
import {
  buildCarCatalog,
  type CarProgressUpdate,
  parseCarProgressUpdates,
  reconcileCarProgress,
} from './carCatalog';

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let lastCatalogSignature = '';
let inFlightSync = false;
let syncRequestedAgain = false;
let inFlightDrain: Promise<number> | null = null;
let drainRequestedAgain = false;
const progressAppliedListeners = new Set<
  (updates: CarProgressUpdate[]) => void
>();

export function subscribeCarProgressApplied(
  listener: (updates: CarProgressUpdate[]) => void,
): () => void {
  progressAppliedListeners.add(listener);
  return () => {
    progressAppliedListeners.delete(listener);
  };
}

function isEnabledOnPlatform(): boolean {
  return supportsCarPlayback && !isTV;
}

function areCatalogStoresHydrated(): boolean {
  return (
    useDownloadsStore.persist.hasHydrated() &&
    useLocalContentStore.persist.hasHydrated() &&
    useContinueWatchingStore.persist.hasHydrated()
  );
}

export async function syncCarCatalogNow(force = false): Promise<void> {
  if (!isEnabledOnPlatform() || !areCatalogStoresHydrated()) {
    return;
  }
  if (inFlightSync) {
    syncRequestedAgain = true;
    return;
  }
  inFlightSync = true;
  try {
    const snapshot = buildCarCatalog({
      downloads: useDownloadsStore.getState().downloads,
      localTitles: useLocalContentStore.getState().titles,
      continueWatching: useContinueWatchingStore.getState().items,
      readProgress: key => watchProgressStorage.getProgress(key),
      isAdultProvider,
      hideAdult: settingsStorage.hideAdultFromContinueWatching(),
      excludeCompatibilityFormats: Platform.OS === 'ios',
      watchedFraction: settingsStorage.getWatchedPercent() / 100,
    });
    const signature = JSON.stringify({
      watchedFraction: snapshot.watchedFraction,
      items: snapshot.items,
    });
    if (!force && signature === lastCatalogSignature) {
      return;
    }
    await syncNativeCarCatalog(snapshot);
    lastCatalogSignature = signature;
  } catch (error) {
    console.warn('[CarPlayback] Failed to sync catalog:', error);
  } finally {
    inFlightSync = false;
    if (syncRequestedAgain) {
      syncRequestedAgain = false;
      scheduleCarCatalogSync(250);
    }
  }
}

export function scheduleCarCatalogSync(delayMs = 500): void {
  if (!isEnabledOnPlatform()) {
    return;
  }
  if (pendingTimer) {
    clearTimeout(pendingTimer);
  }
  pendingTimer = setTimeout(() => {
    pendingTimer = null;
    syncCarCatalogNow().catch(() => {});
  }, delayMs);
}

export async function drainCarProgressUpdates(): Promise<number> {
  if (!isEnabledOnPlatform() || !areCatalogStoresHydrated()) {
    return 0;
  }
  if (inFlightDrain) {
    // A caller after notifyPhonePlaybackStarted() must see progress flushed
    // after the in-flight read began, so force one follow-up pass.
    drainRequestedAgain = true;
    return inFlightDrain;
  }
  inFlightDrain = (async () => {
    try {
      let totalApplied = 0;
      do {
        drainRequestedAgain = false;
        const raw = await drainNativeCarProgress();
        const updates = parseCarProgressUpdates(raw);
        if (updates.length === 0) {
          continue;
        }
        const continueStore = useContinueWatchingStore.getState();
        const localStore = useLocalContentStore.getState();
        const appliedUpdates: CarProgressUpdate[] = [];
        const applied = reconcileCarProgress(updates, {
          continueWatching: continueStore.items,
          localTitles: localStore.titles,
          downloads: useDownloadsStore.getState().downloads,
          updateContinueWatchingProgress: continueStore.updateProgress,
          upsertContinueWatchingItem: continueStore.upsertItem,
          finishContinueWatchingEpisode: continueStore.finishEpisode,
          readProgress: key => watchProgressStorage.getProgress(key),
          saveLocalPlayback: localStore.savePlayback,
          setStoredProgress: (key, position, duration) =>
            watchProgressStorage.setProgress(key, position, duration),
          onApplied: update => appliedUpdates.push(update),
        });
        if (appliedUpdates.length > 0) {
          progressAppliedListeners.forEach(listener => {
            try {
              listener(appliedUpdates);
            } catch {}
          });
        }
        totalApplied += applied;
      } while (drainRequestedAgain);
      return totalApplied;
    } catch (error) {
      console.warn('[CarPlayback] Failed to drain car progress:', error);
      return 0;
    } finally {
      inFlightDrain = null;
    }
  })();
  return inFlightDrain;
}

export function syncCarAudioPreference(): void {
  if (!isEnabledOnPlatform()) {
    return;
  }
  setNativeCarAudioContinueWhileDriving(
    settingsStorage.isCarAudioContinueWhileDrivingEnabled(),
  ).catch(error =>
    console.warn('[CarPlayback] Failed to sync preference:', error),
  );
}

export function startCarCatalogSync(): () => void {
  if (!isEnabledOnPlatform()) {
    return () => {};
  }
  let active = true;
  const runInitialSync = () => {
    if (!active || !areCatalogStoresHydrated()) {
      return;
    }
    drainCarProgressUpdates()
      .then(() => syncCarCatalogNow(true))
      .catch(() => {});
  };

  syncCarAudioPreference();
  const unsubHydration: Array<() => void> = [];
  if (areCatalogStoresHydrated()) {
    runInitialSync();
  } else {
    for (const store of [
      useDownloadsStore,
      useLocalContentStore,
      useContinueWatchingStore,
    ]) {
      if (!store.persist.hasHydrated()) {
        unsubHydration.push(store.persist.onFinishHydration(runInitialSync));
      }
    }
  }

  const unsubDownloads = useDownloadsStore.subscribe(() =>
    scheduleCarCatalogSync(800),
  );
  const unsubLocal = useLocalContentStore.subscribe(() =>
    scheduleCarCatalogSync(500),
  );
  const unsubContinue = useContinueWatchingStore.subscribe(() =>
    scheduleCarCatalogSync(1000),
  );
  let lastHideAdult =
    useNavigationPreferencesStore.getState().hideAdultFromContinueWatching;
  const unsubPrefs = useNavigationPreferencesStore.subscribe(state => {
    if (state.hideAdultFromContinueWatching !== lastHideAdult) {
      lastHideAdult = state.hideAdultFromContinueWatching;
      scheduleCarCatalogSync(250);
    }
  });

  return () => {
    active = false;
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    unsubHydration.forEach(fn => fn());
    unsubDownloads();
    unsubLocal();
    unsubContinue();
    unsubPrefs();
  };
}
