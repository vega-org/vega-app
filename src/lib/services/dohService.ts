import {NativeModules, Platform} from 'react-native';
import {settingsStorage} from '../storage';

const {DohModule} = NativeModules;

export const DOH_PROVIDERS = [
  {label: 'Cloudflare (1.1.1.1)', value: 'cloudflare'},
  {label: 'Google (8.8.8.8)', value: 'google'},
  {label: 'AdGuard', value: 'adguard'},
  {label: 'Custom', value: 'custom'},
  {label: 'Off', value: 'off'},
] as const;

export type DohProviderValue = (typeof DOH_PROVIDERS)[number]['value'];

export const setWebViewProxyEnabled = async (enabled: boolean) => {
  if (Platform.OS !== 'android' || !DohModule) return;
  await DohModule.setWebViewProxyEnabled?.(enabled);
};

export const setExternalPlayerProxyEnabled = async (enabled: boolean) => {
  if (Platform.OS !== 'android' || !DohModule) return;
  await DohModule.setExternalPlayerProxyEnabled?.(enabled);
};

export const syncDohSettings = async () => {
  if (Platform.OS !== 'android' || !DohModule) return;

  const webViewProxyEnabled = settingsStorage.isWebViewProxyEnabled();
  const externalPlayerProxyEnabled =
    settingsStorage.isExternalPlayerProxyEnabled();
  const enabled = settingsStorage.isDohEnabled();
  const provider = settingsStorage.getDohProvider();
  const effectiveEnabled = enabled && provider !== 'off';
  const customUrl =
    effectiveEnabled && provider === 'custom'
      ? settingsStorage.getDohCustomUrl() || null
      : null;

  if (typeof DohModule.configure === 'function') {
    await DohModule.configure(
      effectiveEnabled,
      provider,
      customUrl,
      webViewProxyEnabled,
      externalPlayerProxyEnabled,
    );
    return;
  }

  await DohModule.setWebViewProxyEnabled?.(webViewProxyEnabled);
  await DohModule.setExternalPlayerProxyEnabled?.(externalPlayerProxyEnabled);

  if (!effectiveEnabled) {
    await DohModule.setEnabled(false);
    return;
  }

  await DohModule.setEnabled(true);

  if (provider === 'custom') {
    if (customUrl) {
      await DohModule.setCustomUrl(customUrl);
    }
  } else {
    await DohModule.setProvider(provider);
  }
};
