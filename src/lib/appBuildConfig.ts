import {Platform} from 'react-native';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import {requireOptionalNativeModule} from 'expo-modules-core';

export interface AppBuildExtra {
  isPlayStore?: boolean;
  hasFirebase?: boolean;
  startupNoticeBuild?: 'playstore' | 'github' | 'standalone' | string;
  isTV?: boolean;
  tmdbApiKey?: string;
  proxyApiUrl?: string;
  vegaCastServiceUrl?: string;
  vegaCastIceServers?: unknown[];
  buildCommitSha?: string;
}

interface EmbeddedAppConfig {
  version?: string;
  extra?: AppBuildExtra;
}

const BUILD_INVARIANT_EXTRA_KEYS: ReadonlyArray<keyof AppBuildExtra> = [
  'isPlayStore',
  'hasFirebase',
  'startupNoticeBuild',
  'isTV',
  'tmdbApiKey',
  'proxyApiUrl',
  'vegaCastServiceUrl',
  'vegaCastIceServers',
  'buildCommitSha',
];

let cachedRawManifest: unknown = undefined;
let cachedParsedConfig: EmbeddedAppConfig | undefined = undefined;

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
  const embeddedExtra = getEmbeddedAppConfig()?.extra;
  if (!embeddedExtra || typeof embeddedExtra !== 'object') {
    return runtimeExtra;
  }

  const merged: AppBuildExtra = {...runtimeExtra};
  for (const key of BUILD_INVARIANT_EXTRA_KEYS) {
    const embeddedValue = embeddedExtra[key];
    if (embeddedValue !== undefined) {
      (merged as Record<string, unknown>)[key] = embeddedValue;
    }
  }
  return merged;
}

export function isPlayStoreBuild(): boolean {
  return (
    Boolean(getEmbeddedAppExtra().isPlayStore) ||
    (Platform.OS === 'android' && Application.applicationId === 'vega.app')
  );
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
