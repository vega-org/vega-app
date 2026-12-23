import {isAdultProvider} from '../providers/adultProvider';
import {settingsStorage, watchProgressStorage} from '../storage';
import {isTV} from '../tv';
import useContinueWatchingStore from '../zustand/continueWatchingStore';
import useDownloadsStore from '../zustand/downloadsStore';
import useLocalContentStore from '../zustand/localContentStore';
import {
  drainNativeCarProgress,
  setNativeCarAudioContinueWhileDriving,
  supportsAndroidAuto,
  syncNativeCarCatalog,
} from './carBridge';
import {
  buildCarCatalog,
  parseCarProgressUpdates,
  reconcileCarProgress,
} from './carCatalog';

let pendingTimer: ReturnType<typeof setTimeout> | null = null;
let lastCatalogSignature = '';
let inFlightSync = false;
let syncRequestedAgain = false;

function isEnabledOnPlatform(): boolean {
  return supportsAndroidAuto && !isTV;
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
    });
    const signature = JSON.stringify(snapshot.items);
    if (!force && signature === lastCatalogSignature) {
      return;
    }
    await syncNativeCarCatalog(snapshot);
    lastCatalogSignature = signature;
  } catch (error) {
    console.warn('[AndroidAuto] Failed to sync catalog:', error);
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
  try {
    const raw = await drainNativeCarProgress();
    const updates = parseCarProgressUpdates(raw);
    if (updates.length === 0) {
      return 0;
    }
    const continueStore = useContinueWatchingStore.getState();
    const localStore = useLocalContentStore.getState();
    return reconcileCarProgress(updates, {
      continueWatching: continueStore.items,
      localTitles: localStore.titles,
      updateContinueWatchingProgress: continueStore.updateProgress,
      saveLocalPlayback: localStore.savePlayback,
      setStoredProgress: (key, position, duration) =>
        watchProgressStorage.setProgress(key, position, duration),
    });
  } catch (error) {
    console.warn('[AndroidAuto] Failed to drain car progress:', error);
    return 0;
  }
}

export function syncCarAudioPreference(): void {
  if (!isEnabledOnPlatform()) {
    return;
  }
  setNativeCarAudioContinueWhileDriving(
    settingsStorage.isCarAudioContinueWhileDrivingEnabled(),
  ).catch(error =>
    console.warn('[AndroidAuto] Failed to sync preference:', error),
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
  };
}
