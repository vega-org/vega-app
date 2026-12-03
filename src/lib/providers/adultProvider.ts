import type {ProviderExtension} from '../storage/extensionStorage';

function getInstalledProviders(): ProviderExtension[] {
  try {
    // Prefer the in-memory Zustand store to avoid repeated MMKV JSON parsing.
    const storeModule = require('../zustand/contentStore') as {
      default?: {getState?: () => {installedProviders?: ProviderExtension[]}};
    };
    const inMemory = storeModule.default?.getState?.()?.installedProviders;
    if (Array.isArray(inMemory) && inMemory.length > 0) {
      return inMemory;
    }
  } catch {
    // Fall back to storage if store cannot be loaded in isolated test contexts.
  }
  try {
    const {extensionStorage} = require('../storage/extensionStorage') as {
      extensionStorage?: {getInstalledProviders?: () => ProviderExtension[]};
    };
    const stored = extensionStorage?.getInstalledProviders?.();
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

/**
 * Returns the set of installed provider values marked as 18+ / adult.
 */
export function getAdultProviderValues(): Set<string> {
  const adultValues = new Set<string>();
  for (const provider of getInstalledProviders()) {
    if (provider?.adult === true && provider.value) {
      adultValues.add(provider.value);
    }
  }
  return adultValues;
}

/**
 * Returns true when the given provider is marked as an 18+ / adult extension.
 */
export function isAdultProvider(providerValue?: string | null): boolean {
  if (!providerValue) {
    return false;
  }
  return getAdultProviderValues().has(providerValue);
}

export function isAdultHiddenFromContinueWatching(): boolean {
  try {
    const {settingsStorage} = require('../storage') as {
      settingsStorage?: {hideAdultFromContinueWatching?: () => boolean};
    };
    if (typeof settingsStorage?.hideAdultFromContinueWatching === 'function') {
      return settingsStorage.hideAdultFromContinueWatching();
    }
  } catch {
    // Default to hidden in isolated test contexts.
  }
  return true;
}

export function shouldExcludeAdultHistory(providerValue?: string | null): boolean {
  return isAdultHiddenFromContinueWatching() && isAdultProvider(providerValue);
}
