import {useMemo} from 'react';
import {providerOrderKey} from '../providerOrder';
import {
  canBrowseProviderOnHome,
  canSearchStreamingProvider,
  canStreamFromProvider,
  hasProviderCapability,
} from '../providers/capabilities';
import type {ProviderExtension} from '../storage/extensionStorage';
import useContentStore from '../zustand/contentStore';
import useNavigationPreferencesStore from '../zustand/navigationPreferencesStore';

export const isProviderVisible = (provider: ProviderExtension, hideAdult: boolean) =>
  !hideAdult || provider.adult !== true;

export function useVisibleInstalledProviders() {
  const providers = useContentStore(state => state.installedProviders);
  const hideAdult = useNavigationPreferencesStore(state => state.hideAdultProviders);
  return useMemo(
    () => hideAdult ? providers.filter(provider => isProviderVisible(provider, true)) : providers,
    [hideAdult, providers],
  );
}

export function useHomeInstalledProviders() {
  const visible = useVisibleInstalledProviders();
  return useMemo(() => visible.filter(canBrowseProviderOnHome), [visible]);
}

export function useStreamingInstalledProviders() {
  const visible = useVisibleInstalledProviders();
  return useMemo(() => visible.filter(canStreamFromProvider), [visible]);
}

export function useSearchableStreamingProviders() {
  const visible = useVisibleInstalledProviders();
  return useMemo(() => visible.filter(canSearchStreamingProvider), [visible]);
}

export function useCatalogInstalledProviders() {
  const visible = useVisibleInstalledProviders();
  return useMemo(
    () => visible.filter(provider => hasProviderCapability(provider, 'catalog')),
    [visible],
  );
}

export function useBrowsingProvider() {
  const selected = useContentStore(state => state.provider);
  const providers = useContentStore(state => state.installedProviders);
  const hideAdult = useNavigationPreferencesStore(state => state.hideAdultProviders);
  return useMemo(() => {
    const allowed = (provider: ProviderExtension) =>
      isProviderVisible(provider, hideAdult) && canBrowseProviderOnHome(provider);
    const installed = providers.find(
      provider => providerOrderKey(provider) === providerOrderKey(selected),
    );
    if (allowed(installed ?? selected)) return selected;
    return providers.find(allowed) ?? {...selected, value: ''};
  }, [hideAdult, providers, selected]);
}
