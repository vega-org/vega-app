import * as Application from 'expo-application';
import {Linking, NativeModules, Platform} from 'react-native';
import {
  getAppConfigVersion,
  getStartupNoticeBuild,
  isPlayStoreBuild,
} from '../appBuildConfig';
import useAppDialogStore, {showAppDialog} from '../zustand/appDialogStore';
import {compareAppVersions} from './appUpdateReleases';

const POLICY_URL =
  'https://cdn.jsdelivr.net/gh/vega-org/vega-app@main/update-policy.json';
const MAX_POLICY_SIZE = 16_384;
const FETCH_TIMEOUT_MS = 8000;

export const PLAY_MANDATORY_PRIORITY = 4;
export const DEFAULT_PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=vega.app';
export const DEFAULT_GITHUB_RELEASE_URL =
  'https://github.com/vega-org/vega-app/releases/latest';

export type MandatoryUpdateBuild =
  | 'playstore'
  | 'github'
  | 'standalone'
  | 'ios';

export interface MandatoryUpdatePolicy {
  minVersion: string;
  title: string;
  message: string;
  playStoreUrl: string;
  githubUrl: string;
  iosUrl: string;
}

export interface PlayUpdateInfo {
  supported: boolean;
  updateAvailable: boolean;
  inProgress: boolean;
  immediateAllowed: boolean;
  flexibleAllowed: boolean;
  updatePriority: number;
  availableVersionCode: number;
  stalenessDays: number;
  error?: string;
}

export type PlayImmediateResult =
  | 'ok'
  | 'cancelled'
  | 'failed'
  | 'unavailable'
  | 'not_available'
  | 'not_supported'
  | 'no_activity'
  | 'busy';

interface NativePlayUpdateModule {
  getUpdateInfo?: () => Promise<PlayUpdateInfo>;
  startImmediateUpdate?: () => Promise<PlayImmediateResult>;
}

const ALLOWED_BUILDS = new Set<MandatoryUpdateBuild>([
  'playstore',
  'github',
  'standalone',
  'ios',
]);

let inFlightCheck: Promise<boolean> | null = null;
let activePlayMandatory = false;
let activePolicy: MandatoryUpdatePolicy | null = null;

export const resetMandatoryUpdateStateForTests = (): void => {
  inFlightCheck = null;
  activePlayMandatory = false;
  activePolicy = null;
};

const asObject = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

const validText = (value: unknown, limit: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= limit;

function browserUrl(value: unknown): string | undefined {
  if (
    !validText(value, 2048) ||
    !/^https:\/\/[^\s/\\?#@]+(?:[/?#]|$)/.test(value) ||
    /[\s\\]/.test(value)
  ) {
    return;
  }
  try {
    const url = new URL(value);
    if (url.hostname) {
      return url.href;
    }
  } catch {
    return;
  }
}

export function getMatchingMandatoryUpdate(
  data: unknown,
  installedVersion: string,
  build: string,
): MandatoryUpdatePolicy | undefined {
  const raw = asObject(asObject(data)?.mandatoryUpdate);
  if (!raw) {
    return;
  }

  const {
    minVersion,
    title,
    message,
    builds,
    playStoreUrl,
    githubUrl,
    iosUrl,
  } = raw;

  if (typeof minVersion !== 'string') {
    return;
  }
  if (title !== undefined && !validText(title, 100)) {
    return;
  }
  if (message !== undefined && !validText(message, 2000)) {
    return;
  }

  const parsedPlayStoreUrl =
    playStoreUrl !== undefined ? browserUrl(playStoreUrl) : DEFAULT_PLAY_STORE_URL;
  const parsedGithubUrl =
    githubUrl !== undefined ? browserUrl(githubUrl) : DEFAULT_GITHUB_RELEASE_URL;
  const parsedIosUrl =
    iosUrl !== undefined ? browserUrl(iosUrl) : undefined;
  if (
    !parsedPlayStoreUrl ||
    !parsedGithubUrl ||
    ((build === 'ios' || iosUrl !== undefined) && !parsedIosUrl)
  ) {
    return;
  }

  if (builds !== undefined) {
    if (
      !Array.isArray(builds) ||
      builds.length === 0 ||
      builds.length > 4 ||
      new Set(builds).size !== builds.length ||
      builds.some(
        (item: unknown) => !ALLOWED_BUILDS.has(item as MandatoryUpdateBuild),
      ) ||
      !builds.includes(build)
    ) {
      return;
    }
  }

  const cmp = compareAppVersions(installedVersion, minVersion);
  if (cmp === undefined || cmp >= 0) {
    return;
  }

  return {
    minVersion,
    title: validText(title, 100) ? title.trim() : 'Update required',
    message: validText(message, 2000)
      ? message.trim()
      : 'A newer version of Vega is required to continue. Please update now.',
    playStoreUrl: parsedPlayStoreUrl,
    githubUrl: parsedGithubUrl,
    iosUrl: parsedIosUrl ?? parsedGithubUrl,
  };
}

const getNativeModule = (): NativePlayUpdateModule | undefined => {
  if (Platform.OS !== 'android') {
    return undefined;
  }
  return (NativeModules as {VegaPlayUpdate?: NativePlayUpdateModule})
    .VegaPlayUpdate;
};

export async function getPlayUpdateInfo(): Promise<PlayUpdateInfo | null> {
  if (Platform.OS !== 'android' || !isPlayStoreBuild()) {
    return null;
  }
  const native = getNativeModule();
  if (!native?.getUpdateInfo) {
    return null;
  }
  try {
    return await native.getUpdateInfo();
  } catch {
    return null;
  }
}

export async function startPlayImmediateUpdate(): Promise<PlayImmediateResult> {
  if (Platform.OS !== 'android' || !isPlayStoreBuild()) {
    return 'not_supported';
  }
  const native = getNativeModule();
  if (!native?.startImmediateUpdate) {
    return 'not_supported';
  }
  try {
    return await native.startImmediateUpdate();
  } catch {
    return 'unavailable';
  }
}

async function fetchRemotePolicyPayload(
  signal?: AbortSignal,
): Promise<unknown> {
  if (signal?.aborted) {
    return undefined;
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(abort, FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(POLICY_URL, {signal: controller.signal});
    if (!response.ok) {
      return undefined;
    }
    const body = await response.text();
    if (controller.signal.aborted || body.length > MAX_POLICY_SIZE) {
      return undefined;
    }
    return JSON.parse(body);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

const openPlayStoreListing = async (fallbackUrl: string): Promise<void> => {
  try {
    await Linking.openURL('market://details?id=vega.app');
    return;
  } catch {}
  await Linking.openURL(fallbackUrl).catch(() => {});
};

const showBlockingPlayDialog = (
  policy: MandatoryUpdatePolicy | null,
): void => {
  const title = policy?.title ?? 'Update required';
  const message =
    policy?.message ??
    'Please update Vega from Google Play to continue using the app.';
  const fallbackUrl = policy?.playStoreUrl ?? DEFAULT_PLAY_STORE_URL;

  showAppDialog({
    title,
    message,
    variant: 'warning',
    dismissible: false,
    actions: [
      {
        label: 'Update now',
        variant: 'primary',
        dismissOnPress: false,
        onPress: () => {
          void startPlayImmediateUpdate().then(result => {
            if (
              result === 'failed' ||
              result === 'no_activity' ||
              result === 'not_available' ||
              result === 'not_supported' ||
              result === 'unavailable'
            ) {
              return openPlayStoreListing(fallbackUrl);
            }
          });
        },
      },
    ],
  });
};

const showBlockingGithubDialog = (
  policy: MandatoryUpdatePolicy,
  onStartGithubUpdate?: (fallbackUrl: string, minVersion: string) => Promise<void>,
): void => {
  showAppDialog({
    title: policy.title,
    message: policy.message,
    variant: 'warning',
    dismissible: false,
    actions: [
      {
        label: 'Open GitHub',
        dismissOnPress: false,
        onPress: () => {
          void Linking.openURL(policy.githubUrl).catch(() => {});
        },
      },
      {
        label: 'Update now',
        variant: 'primary',
        dismissOnPress: false,
        onPress: () => {
          if (onStartGithubUpdate) {
            void onStartGithubUpdate(policy.githubUrl, policy.minVersion);
          } else {
            void Linking.openURL(policy.githubUrl).catch(() => {});
          }
        },
      },
    ],
  });
};

const showBlockingIosDialog = (policy: MandatoryUpdatePolicy): void => {
  showAppDialog({
    title: policy.title,
    message: policy.message,
    variant: 'warning',
    dismissible: false,
    actions: [
      {
        label: 'Update now',
        variant: 'primary',
        dismissOnPress: false,
        onPress: () => {
          void Linking.openURL(policy.iosUrl).catch(() => {});
        },
      },
    ],
  });
};

const ensurePlayDialogIfNeeded = (): void => {
  const current = useAppDialogStore.getState().dialog;
  if (current?.dismissible !== false) {
    showBlockingPlayDialog(activePolicy);
  }
};

async function runMandatoryUpdateCheck(options?: {
  signal?: AbortSignal;
  resumeOnly?: boolean;
  onStartGithubUpdate?: (fallbackUrl: string, minVersion: string) => Promise<void>;
}): Promise<boolean> {
  if (options?.signal?.aborted) {
    return false;
  }

  const isPlayStore = Platform.OS === 'android' && isPlayStoreBuild();
  const isIos = Platform.OS === 'ios';

  if (isPlayStore) {
    const playInfo = await getPlayUpdateInfo();
    if (options?.signal?.aborted) {
      return false;
    }

    if (playInfo?.inProgress) {
      activePlayMandatory = true;
      const result = await startPlayImmediateUpdate();
      if (result !== 'ok') {
        showBlockingPlayDialog(activePolicy);
      }
      return true;
    }

    const highPriority = Boolean(
      playInfo?.supported &&
        playInfo.updateAvailable &&
        playInfo.updatePriority >= PLAY_MANDATORY_PRIORITY,
    );
    if (options?.resumeOnly) {
      if (highPriority) activePlayMandatory = true;
      if (!activePlayMandatory) {
        return false;
      }
      if (playInfo?.updateAvailable && playInfo.immediateAllowed) {
        const result = await startPlayImmediateUpdate();
        if (result !== 'ok') {
          showBlockingPlayDialog(activePolicy);
        }
      } else {
        ensurePlayDialogIfNeeded();
      }
      return true;
    }

    const installedVersion =
      Application.nativeApplicationVersion || getAppConfigVersion() || '';
    const build = getStartupNoticeBuild();
    const rawPolicy = await fetchRemotePolicyPayload(options?.signal);
    if (options?.signal?.aborted) {
      return false;
    }

    const policy = getMatchingMandatoryUpdate(rawPolicy, installedVersion, build);
    if (!policy && !highPriority) {
      return false;
    }

    activePlayMandatory = true;
    activePolicy = policy ?? null;

    if (
      playInfo?.supported &&
      playInfo.updateAvailable &&
      playInfo.immediateAllowed
    ) {
      const result = await startPlayImmediateUpdate();
      if (result === 'ok') {
        return true;
      }
    }

    showBlockingPlayDialog(activePolicy);
    return true;
  }

  if (options?.resumeOnly) {
    if (!activePolicy) {
      return false;
    }
    const current = useAppDialogStore.getState().dialog;
    if (current?.dismissible !== false) {
      if (isIos) {
        showBlockingIosDialog(activePolicy);
      } else {
        showBlockingGithubDialog(activePolicy, options.onStartGithubUpdate);
      }
    }
    return true;
  }

  const installedVersion =
    Application.nativeApplicationVersion || getAppConfigVersion() || '';
  const build = isIos ? 'ios' : getStartupNoticeBuild();
  const rawPolicy = await fetchRemotePolicyPayload(options?.signal);
  if (options?.signal?.aborted) {
    return false;
  }

  const policy = getMatchingMandatoryUpdate(rawPolicy, installedVersion, build);
  if (!policy) {
    return false;
  }

  activePolicy = policy;
  if (isIos) {
    showBlockingIosDialog(policy);
  } else {
    showBlockingGithubDialog(policy, options?.onStartGithubUpdate);
  }
  return true;
}

export function checkAndEnforceMandatoryUpdate(options?: {
  signal?: AbortSignal;
  resumeOnly?: boolean;
  onStartGithubUpdate?: (fallbackUrl: string, minVersion: string) => Promise<void>;
}): Promise<boolean> {
  if (options?.signal?.aborted) {
    return Promise.resolve(false);
  }
  if (inFlightCheck) {
    return inFlightCheck;
  }
  const task = runMandatoryUpdateCheck(options).finally(() => {
    if (inFlightCheck === task) {
      inFlightCheck = null;
    }
  });
  inFlightCheck = task;
  return task;
}
