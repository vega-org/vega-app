import { NativeModules, Platform, ToastAndroid } from 'react-native';
import { settingsStorage } from '../storage';

const { WarpModule, ByeDpiModule } = NativeModules;

export interface WarpStatus {
  running: boolean;
  port?: number;
}

let activeStartPromise: Promise<WarpStatus> | null = null;

export const isWarpSupported = (): boolean => {
  return Platform.OS === 'android' && Boolean(WarpModule);
};

export const startWarp = async (): Promise<WarpStatus> => {
  if (!isWarpSupported()) {
    return { running: false };
  }
  if (!activeStartPromise) {
    let pending: Promise<WarpStatus>;
    pending = (async (): Promise<WarpStatus> => await WarpModule.startWarp())().finally(
      () => {
        if (activeStartPromise === pending) {
          activeStartPromise = null;
        }
      },
    );
    activeStartPromise = pending;
  }
  return await activeStartPromise;
};

export const stopWarp = async (): Promise<WarpStatus> => {
  activeStartPromise = null;
  if (!isWarpSupported()) {
    return { running: false };
  }
  return await WarpModule.stopWarp();
};

export const getWarpStatus = async (): Promise<WarpStatus> => {
  if (!isWarpSupported()) {
    return { running: false };
  }
  return await WarpModule.getStatus();
};

export const waitForWarpReady = async (): Promise<boolean> => {
  if (!isWarpSupported()) {
    return false;
  }
  if (activeStartPromise) {
    try {
      const pending = await activeStartPromise;
      if (pending?.running && pending?.port) {
        return true;
      }
    } catch {
      // Fall through to status / fresh start check below.
    }
  }
  try {
    const status = await getWarpStatus();
    if (status?.running && status?.port) {
      return true;
    }
  } catch {
    // Ignore status probe errors and check setting below.
  }
  if (!settingsStorage.isWarpEnabled()) {
    return false;
  }
  try {
    const started = await startWarp();
    return Boolean(started?.running && started?.port);
  } catch {
    return false;
  }
};

export const toggleWarp = async (enabled: boolean): Promise<WarpStatus> => {
  settingsStorage.setWarpEnabled(enabled);
  if (enabled) {
    settingsStorage.setByeDpiEnabled(false);
    if (ByeDpiModule) {
      ByeDpiModule.stopByeDpi().catch(() => {});
    }
    return await startWarp();
  } else {
    return await stopWarp();
  }
};

export const syncWarpSettings = async (): Promise<void> => {
  if (!isWarpSupported()) {
    return;
  }
  const enabled = settingsStorage.isWarpEnabled();
  if (enabled) {
    try {
      await startWarp();
    } catch (e) {
      console.warn('[WARP] Startup initialization warning:', e);
      ToastAndroid.show(
        'Failed to start WARP.',
        ToastAndroid.SHORT,
      );
    }
  } else {
    await stopWarp();
  }
};
