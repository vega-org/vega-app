import {NativeModules, Platform} from 'react-native';
import Constants from 'expo-constants';
import {requireOptionalNativeModule} from 'expo-modules-core';

export interface AppBuildExtra {
  isPlayStore?: boolean;
  hasFirebase?: boolean;
  distributionChannel?: 'playstore' | 'github' | 'standalone' | string;
  startupNoticeBuild?: 'playstore' | 'github' | 'standalone' | string;
  isTV?: boolean;
  tmdbApiKey?: string;
  malClientId?: string;
  anilistClientId?: string;
  traktClientId?: string;
  proxyApiUrl?: string;
  vegaAccountApiUrl?: string;
  vegaAccountWebUrl?: string;
  vegaCastServiceUrl?: string;
  vegaCastIceServers?: unknown[];
  buildCommitSha?: string;
}

interface EmbeddedAppConfig {
  version?: string;
  extra?: AppBuildExtra;
}

interface NativeBuildConfigModule {
  isPlayStore?: boolean;
  distributionChannel?: string;
  packageName?: string;
  getConstants?: () => {
    isPlayStore?: boolean;
    distributionChannel?: string;
    packageName?: string;
  };
}

const BUILD_INVARIANT_EXTRA_KEYS: ReadonlyArray<keyof AppBuildExtra> = [
  'isPlayStore',
  'hasFirebase',
  'distributionChannel',
  'startupNoticeBuild',
  'isTV',
  'tmdbApiKey',
  'malClientId',
  'anilistClientId',
  'traktClientId',
  'proxyApiUrl',
  'vegaCastServiceUrl',
  'vegaCastIceServers',
  'buildCommitSha',
];

let cachedRawManifest: unknown = undefined;
let cachedParsedConfig: EmbeddedAppConfig | undefined = undefined;

function getNativeBuildConfig():
  | {
      isPlayStore?: boolean;
      distributionChannel?: string;
      packageName?: string;
    }
  | undefined {
  if (Platform.OS !== 'android') {
    return undefined;
  }
  const native = (
    NativeModules as {VegaBuildConfig?: NativeBuildConfigModule}
  )?.VegaBuildConfig;
  if (!native) {
    return undefined;
  }
  if (
    native.isPlayStore !== undefined ||
    native.distributionChannel !== undefined
  ) {
    return native;
  }
  return native.getConstants?.();
}

export function getEmbeddedAppConfig(): EmbeddedAppConfig | undefined {
  const nativeConstants = requireOptionalNativeModule<{manifest?: unknown}>(
    'ExponentConstants',
  );
  const rawManifest = nativeConstants?.manifest;
  if (rawManifest == null) {
    cachedRawManifest = undefined;
    cachedParsedConfig = undefined;
    return undefined;
  }

  if (rawManifest === cachedRawManifest) {
    return cachedParsedConfig;
  }

  let parsed: unknown = rawManifest;
  if (typeof rawManifest === 'string') {
    try {
      parsed = JSON.parse(rawManifest);
    } catch {
      cachedRawManifest = rawManifest;
      cachedParsedConfig = undefined;
      return undefined;
    }
  }

  cachedRawManifest = rawManifest;
  cachedParsedConfig =
    parsed && typeof parsed === 'object'
      ? (parsed as EmbeddedAppConfig)
      : undefined;
  return cachedParsedConfig;
}

export function getEmbeddedAppExtra(): AppBuildExtra {
  const runtimeExtra = (Constants?.expoConfig?.extra ?? {}) as AppBuildExtra;
  const embedded = getEmbeddedAppConfig();
  const embeddedExtra = embedded?.extra ?? {};
  // Only development clients without an embedded manifest use Metro's URLs.
  // An OTA must not enable accounts on older binaries missing these keys.
  const accountConfig = !embedded && typeof __DEV__ !== 'undefined' && __DEV__
    ? runtimeExtra
    : embeddedExtra;
  const merged: AppBuildExtra = {
    ...runtimeExtra,
    vegaAccountApiUrl: accountConfig.vegaAccountApiUrl ?? '',
    vegaAccountWebUrl: accountConfig.vegaAccountWebUrl ?? '',
  };
  for (const key of BUILD_INVARIANT_EXTRA_KEYS) {
    const embeddedValue = embeddedExtra[key];
    if (embeddedValue !== undefined) {
      (merged as Record<string, unknown>)[key] = embeddedValue;
    }
  }
  return merged;
}

export function isPlayStoreBuild(): boolean {
  const native = getNativeBuildConfig();
  if (typeof native?.isPlayStore === 'boolean') {
    return native.isPlayStore;
  }
  return Boolean(getEmbeddedAppExtra().isPlayStore);
}

export function getStartupNoticeBuild(): string {
  const nativeChannel = getNativeBuildConfig()?.distributionChannel;
  if (typeof nativeChannel === 'string' && nativeChannel.trim()) {
    return nativeChannel.trim();
  }
  const extra = getEmbeddedAppExtra();
  const extraChannel =
    typeof extra.distributionChannel === 'string' &&
    extra.distributionChannel.trim()
      ? extra.distributionChannel.trim()
      : typeof extra.startupNoticeBuild === 'string' &&
          extra.startupNoticeBuild.trim()
        ? extra.startupNoticeBuild.trim()
        : undefined;
  if (extraChannel) {
    return extraChannel;
  }
  return isPlayStoreBuild() ? 'playstore' : 'standalone';
}

export function getBuildCommitSha(): string | undefined {
  const raw = getEmbeddedAppExtra().buildCommitSha;
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  return trimmed || undefined;
}

export function getAppConfigVersion(): string | undefined {
  const runtimeVersion = Constants?.expoConfig?.version;
  if (typeof runtimeVersion === 'string' && runtimeVersion.trim()) {
    return runtimeVersion;
  }
  const embeddedVersion = getEmbeddedAppConfig()?.version;
  return typeof embeddedVersion === 'string' && embeddedVersion.trim()
    ? embeddedVersion
    : undefined;
}
