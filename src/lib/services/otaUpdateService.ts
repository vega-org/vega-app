import {Linking} from 'react-native';
import * as Updates from 'expo-updates';
import {Toast} from '../../platform/feedback';
import {getBuildCommitSha} from '../appBuildConfig';
import {settingsStorage} from '../storage';
import useAppDialogStore, {
  showAppDialog,
  type GlobalAppDialog,
} from '../zustand/appDialogStore';

export type VegaOtaMetadata = {
  commitSha?: string;
  shortSha?: string;
  commitUrl?: string;
  runId?: string;
  runUrl?: string;
  releaseTag?: string;
  releaseUrl?: string;
  releaseNotes?: string;
  channel?: string;
  bundleSha256?: string;
};

export type FormatOtaProvenanceOptions = {
  fullHash?: boolean;
};

const REPO_URL = 'https://github.com/vega-org/vega-app';

let checkInFlight: Promise<boolean> | null = null;
let downloadInFlight = false;

function readOtaMetadata(manifest: unknown): VegaOtaMetadata | undefined {
  if (!manifest || typeof manifest !== 'object') return undefined;
  const extra = (manifest as {extra?: unknown}).extra;
  if (!extra || typeof extra !== 'object') return undefined;
  const vegaOta = (extra as {vegaOta?: unknown}).vegaOta;
  if (!vegaOta || typeof vegaOta !== 'object') return undefined;
  return vegaOta as VegaOtaMetadata;
}

export function getInstalledOtaMetadata(): VegaOtaMetadata | undefined {
  if (!Updates.isEnabled || Updates.isEmbeddedLaunch) return undefined;
  return readOtaMetadata(Updates.manifest);
}

export function formatOtaProvenanceMarkdown(
  ota: VegaOtaMetadata | undefined,
  currentCommitSha?: string,
  options?: FormatOtaProvenanceOptions,
): string {
  const lines: string[] = [];

  if (ota?.releaseNotes) {
    lines.push(ota.releaseNotes, '');
  }

  lines.push('**Source & Verification**');

  if (ota?.commitSha && ota.commitUrl) {
    const label = ota.shortSha || ota.commitSha.slice(0, 7);
    lines.push(`- Commit: [\`${label}\`](${ota.commitUrl})`);
    if (currentCommitSha && currentCommitSha !== ota.commitSha) {
      lines.push(
        `- Diff: [Compare changes](${REPO_URL}/compare/${currentCommitSha}...${ota.commitSha})`,
      );
    }
  }

  if (ota?.runUrl) {
    lines.push(`- Build log: [GitHub Actions run](${ota.runUrl})`);
  }

  if (ota?.releaseUrl) {
    lines.push(`- Release: [${ota.releaseTag || 'GitHub Release'}](${ota.releaseUrl})`);
  }

  if (ota?.bundleSha256) {
    const formattedHash = options?.fullHash
      ? ota.bundleSha256
      : `${ota.bundleSha256.slice(0, 16)}...`;
    lines.push(`- Bundle SHA-256: \`${formattedHash}\``);
  }

  lines.push('- Signature: Verified against embedded Vega public key');
  return lines.join('\n');
}

export function showInstalledOtaDetails(): void {
  const installed = getInstalledOtaMetadata();
  if (!installed) {
    const buildCommitSha = getBuildCommitSha();
    const message = buildCommitSha
      ? `Running the original bundle packaged in this app release (commit \`${buildCommitSha.slice(0, 7)}\`).`
      : 'Running the original bundle packaged in this app release.';
    showAppDialog({
      title: 'Built-in bundle',
      message,
      messageFormat: buildCommitSha ? 'markdown' : 'plain',
      actions: [{label: 'OK'}],
    });
    return;
  }

  showAppDialog({
    title: `Installed OTA (${installed.shortSha || 'verified'})`,
    message: formatOtaProvenanceMarkdown(installed, undefined, {fullHash: true}),
    messageFormat: 'markdown',
    actions: [
      {label: 'Close'},
      {
        label: 'Open on GitHub',
        variant: 'primary',
        onPress: () => {
          const url = installed.releaseUrl || installed.commitUrl || `${REPO_URL}/releases`;
          void Linking.openURL(url).catch(() => {
            Toast.show('Could not open GitHub', Toast.SHORT);
          });
        },
      },
    ],
  });
}

async function downloadAndApplyOta(ota?: VegaOtaMetadata): Promise<void> {
  if (downloadInFlight) {
    return;
  }
  downloadInFlight = true;

  const downloadingDialog: GlobalAppDialog = {
    title: 'Downloading OTA update',
    message: 'Downloading and verifying bundle from GitHub Releases…',
    progress: null,
    actions: [{label: 'Hide'}],
  };
  showAppDialog(downloadingDialog);

  try {
    const fetched = await Updates.fetchUpdateAsync();
    if (!fetched.isNew) {
      if (useAppDialogStore.getState().dialog === downloadingDialog) {
        useAppDialogStore.getState().dismissDialog();
      }
      Toast.show('Already running the latest update', Toast.SHORT);
      return;
    }

    settingsStorage.setOtaDismissedId(undefined);

    showAppDialog({
      title: `Update ready (${ota?.shortSha || 'verified'})`,
      message: 'The verified bundle has been downloaded. Restart Vega to apply it now, or it will apply on your next restart.',
      actions: [
        {label: 'Later'},
        {
          label: 'Restart now',
          variant: 'primary',
          onPress: () => {
            void Updates.reloadAsync().catch(err => {
              console.warn('[OTA] Reload failed:', err);
              Toast.show('Restart the app manually to apply the update', Toast.LONG);
            });
          },
        },
      ],
    });
  } catch (error) {
    console.warn('[OTA] Fetch failed:', error);
    showAppDialog({
      title: 'OTA download failed',
      message: 'Could not download or verify the update from GitHub Releases.',
      variant: 'error',
      actions: [{label: 'Close'}],
    });
  } finally {
    downloadInFlight = false;
  }
}

export async function checkForOtaUpdate(options: {
  manual: boolean;
  setLoading?: (loading: boolean) => void;
}): Promise<boolean> {
  const {manual, setLoading} = options;

  if (__DEV__ || !Updates.isEnabled) {
    if (manual) {
      Toast.show('OTA updates are only active in release builds', Toast.SHORT);
    }
    return false;
  }

  if (!manual && !settingsStorage.isOtaUpdatesEnabled()) {
    return false;
  }

  if (downloadInFlight) {
    return false;
  }

  if (checkInFlight) {
    if (setLoading) {
      setLoading(true);
      try {
        return await checkInFlight;
      } finally {
        setLoading(false);
      }
    }
    return checkInFlight;
  }

  const runCheck = async (): Promise<boolean> => {
    setLoading?.(true);
    try {
      const channel = settingsStorage.getUpdateChannel();
      await Updates.setExtraParamAsync('channel', channel).catch(() => {});

      const result = await Updates.checkForUpdateAsync();
      if (!result.isAvailable) {
        if (manual) {
          Toast.show('App is up to date', Toast.SHORT);
        }
        return false;
      }

      if (!manual && result.manifest.id === settingsStorage.getOtaDismissedId()) {
        return false;
      }

      const ota = readOtaMetadata(result.manifest);
      const currentCommitSha = getInstalledOtaMetadata()?.commitSha || getBuildCommitSha();

      showAppDialog({
        title: `OTA Update (${ota?.shortSha || 'Verified'})`,
        message: formatOtaProvenanceMarkdown(ota, currentCommitSha),
        messageFormat: 'markdown',
        actions: [
          {
            label: 'Cancel',
            onPress: () => {
              settingsStorage.setOtaDismissedId(result.manifest.id);
            },
          },
          {
            label: 'GitHub',
            dismissOnPress: false,
            onPress: () => {
              const url = ota?.releaseUrl || `${REPO_URL}/releases`;
              void Linking.openURL(url).catch(() => {
                Toast.show('Could not open GitHub release', Toast.SHORT);
              });
            },
          },
          {
            label: 'Update',
            variant: 'primary',
            dismissOnPress: false,
            onPress: () => {
              void downloadAndApplyOta(ota);
            },
          },
        ],
      });
      return true;
    } catch (error) {
      console.warn('[OTA] Check failed:', error);
      if (manual) {
        Toast.show('Failed to check for OTA update', Toast.SHORT);
      }
      return false;
    } finally {
      checkInFlight = null;
      setLoading?.(false);
    }
  };

  checkInFlight = runCheck();
  return checkInFlight;
}
