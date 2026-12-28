import {Platform} from 'react-native';
import {SettingsSearchScrollView} from '../../components/ui/SettingsSearchTarget';
import {useFocusEffect} from '@react-navigation/native';
import {View, Linking, BackHandler, findNodeHandle} from 'react-native';
import {Toast} from '../../platform/feedback';
// import pkg from '../../../package.json';
import React, {useState, useEffect, useRef, useCallback} from 'react';
import {settingsStorage} from '../../lib/storage';
import * as RNFS from '@dr.pogodin/react-native-fs';
import * as Application from 'expo-application';
import {isPlayStoreBuild} from '../../lib/appBuildConfig';
import {notificationService} from '../../lib/services/Notification';
import SettingsChoiceDialog from '../../components/ui/SettingsChoiceDialog';
import SettingsRow from '../../components/ui/SettingsRow';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import {useSettingsTopBlur} from '../../components/ui/SettingsTopBlur';
import AppText from '../../components/ui/Text';
import LoadingIndicator from '../../components/ui/LoadingIndicator';
import useAppDialogStore, {
  showAppDialog,
  type GlobalAppDialog,
} from '../../lib/zustand/appDialogStore';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import {isTV} from '../../lib/tv';
import {
  isDetailedLoggingEnabled,
  setDetailedLogging,
  shareLogs,
  clearLogs,
} from '../../lib/logging/vegaLog';
import {compareAppVersions, selectUpdate, type AppRelease} from '../../lib/services/appUpdateReleases';
import {
  checkForOtaUpdate,
  getInstalledOtaMetadata,
  showInstalledOtaDetails,
} from '../../lib/services/otaUpdateService';
import {useRemoteStore} from '../../lib/remote/remoteStore';
import {formatP2pText} from '../../lib/torrentStream';

const deletePartialFile = async (filePath: string) => {
  try {
    if (await RNFS.exists(filePath)) {
      await RNFS.unlink(filePath);
    }
  } catch {}
};

const selectApkAsset = (release?: AppRelease) => {
  const targetKeyword = isTV ? 'tv' : 'mobile';
  const apkAssets = release?.assets?.filter(
    asset => asset.name?.endsWith('.apk') && asset.browser_download_url,
  );
  return (
    apkAssets?.find(asset => asset.name.toLowerCase().includes(targetKeyword)) ??
    apkAssets?.find(asset => asset.name.toLowerCase().includes('universal')) ??
    apkAssets?.[0]
  );
};

interface DownloadUpdateOptions {
  mandatory?: boolean;
  fallbackUrl?: string;
}

const downloadUpdate = async (
  url: string,
  name: string,
  options?: DownloadUpdateOptions,
) => {
  if (Platform.OS === 'ios' || isPlayStoreBuild()) {
    return;
  }
  const mandatory = Boolean(options?.mandatory);
  const openGithubAction = options?.fallbackUrl
    ? {
        label: 'Open GitHub',
        dismissOnPress: false,
        onPress: () => {
          void Linking.openURL(options.fallbackUrl!).catch(() => {
            Toast.show('Could not open the GitHub release', Toast.SHORT);
          });
        },
      }
    : undefined;
  let currentDialog: GlobalAppDialog | undefined;
  let cancelDownload: (() => void) | undefined;

  const show = (dialog: GlobalAppDialog) => {
    if (currentDialog && useAppDialogStore.getState().dialog !== currentDialog) {
      return;
    }
    const nextDialog = mandatory ? {...dialog, dismissible: false} : dialog;
    currentDialog = nextDialog;
    showAppDialog(nextDialog);
  };

  const updateId = `update-${Date.now()}`;
  const filePath = `${RNFS.CachesDirectoryPath}/${updateId}-${name}`;
  const showInstall = (allowed: boolean, error?: string) => {
    let opening = false;
    const secondaryActions = mandatory
      ? openGithubAction
        ? [openGithubAction]
        : []
      : [{label: 'Close'}];
    show({
      title: 'Update downloaded',
      message: error ?? (allowed
        ? 'The update is ready to install.'
        : 'Allow Vega to install unknown apps in Android settings, then return here to install the update.'),
      actions: [
        ...secondaryActions,
        {
          label: allowed ? 'Install' : 'Allow permission',
          variant: 'primary',
          dismissOnPress: false,
          onPress: async () => {
            if (opening || useAppDialogStore.getState().dialog !== currentDialog) {
              return;
            }
            opening = true;
            show({
              title: 'Update downloaded',
              message: allowed ? 'Opening installer…' : 'Opening Android settings…',
              actions: secondaryActions,
            });
            try {
              const hasPermission = await notificationService.hasUnknownAppSourcesPermission();
              if (useAppDialogStore.getState().dialog !== currentDialog) {
                return;
              }
              if (allowed && hasPermission) {
                await notificationService.launchApkInstaller(filePath);
                showInstall(true);
              } else {
                showInstall(hasPermission || (!allowed &&
                  await notificationService.requestUnknownAppSourcesPermission()));
              }
            } catch (error) {
              console.warn('[update] Install action failed:', error);
              showInstall(allowed, allowed
                ? 'Could not open the installer. Try again.'
                : 'Could not open Android settings. Try again.');
            }
          },
        },
      ],
    });
  };

  let expectedSize = 0;
  let cancelled = false;
  let notificationsAllowed = false;
  let lastNotificationAt = 0;
  let progressNotifications = Promise.resolve();

  const showProgress = (written: number, total: number) => {
    if (cancelled) return;

    const progress = total > 0 ? Math.min(written / total, 1) : null;
    const message = progress === null
      ? written > 0 ? `${(written / 1048576).toFixed(1)} MB downloaded` : 'Preparing download…'
      : `${Math.floor(progress * 100)}% downloaded`;
    show({
      title: 'Downloading update',
      message,
      progress,
      ...(mandatory
        ? {}
        : {
            onDismiss: () => {
              cancelled = true;
              cancelDownload?.();
            },
          }),
      actions: mandatory
        ? openGithubAction
          ? [openGithubAction]
          : []
        : [{label: 'Cancel'}],
    });

    const now = Date.now();
    if (!notificationsAllowed || now - lastNotificationAt < 1000) return;
    lastNotificationAt = now;
    progressNotifications = progressNotifications
      .then(() => notificationService.displayUpdateNotification({
        id: updateId,
        title: 'Downloading update',
        body: message,
        onlyAlertOnce: true,
        progress: {current: Math.floor((progress ?? 0) * 100), max: 100, indeterminate: progress === null},
      }))
      .catch(error => console.warn('[update] Progress notification failed:', error));
  };

  showProgress(0, 0);
  try {
    notificationsAllowed = await notificationService.ensureDownloadPermission().catch(() => false);
    if (cancelled || useAppDialogStore.getState().dialog !== currentDialog) return;
    showProgress(0, 0);
    const {jobId, promise} = RNFS.downloadFile({
      fromUrl: url,
      progressInterval: 250,
      toFile: filePath,
      begin: res => {
        expectedSize = res.contentLength;
        showProgress(0, expectedSize);
      },
      progress: res => showProgress(res.bytesWritten, res.contentLength),
    });
    cancelDownload = () => {
      RNFS.stopDownload(jobId);
    };

    const res = await promise;
    if (res.statusCode !== 200 || res.bytesWritten <= 0 ||
        (expectedSize > 0 && res.bytesWritten !== expectedSize)) {
      throw new Error(`Incomplete APK download (HTTP ${res.statusCode})`);
    }
    cancelDownload = undefined;
    if (cancelled || useAppDialogStore.getState().dialog !== currentDialog) {
      await deletePartialFile(filePath);
      return;
    }
  } catch (error) {
    await deletePartialFile(filePath);
    if (!cancelled) {
      console.warn('[update] Download failed:', error);
      const failureActions = mandatory
        ? openGithubAction
          ? [openGithubAction]
          : []
        : [{label: 'Close'}];
      show({
        title: 'Update download failed',
        message: 'Check your connection and try again.',
        variant: 'error',
        actions: [
          ...failureActions,
          {
            label: 'Retry',
            variant: 'primary',
            dismissOnPress: false,
            onPress: () => void downloadUpdate(url, name, options),
          },
        ],
      });
    }
    return;
  } finally {
    if (notificationsAllowed && lastNotificationAt > 0) {
      void progressNotifications
        .then(() => notificationService.cancelNotification(updateId))
        .catch(error => console.warn('[update] Could not clear progress notification:', error));
    }
  }

  if (notificationsAllowed) {
    void notificationService.displayUpdateNotification({
      id: 'downloadComplete',
      title: 'Update downloaded',
      body: 'Tap to install',
      data: {filePath, action: 'install'},
    }).catch(error => console.warn('[update] Completion notification failed:', error));
  }

  const allowed = await notificationService.hasUnknownAppSourcesPermission().catch(error => {
    console.warn('[update] Permission check failed:', error);
    return false;
  });
  showInstall(allowed);
};

export const startMandatoryGithubUpdate = async (
  fallbackUrl: string,
  minVersion: string,
): Promise<void> => {
  if (Platform.OS === 'ios' || isPlayStoreBuild()) {
    return;
  }
  try {
    const res = await fetch(
      'https://api.github.com/repos/vega-org/vega-app/releases/latest',
    );
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const release = (await res.json()) as AppRelease;
    const comparison = compareAppVersions(release.tag_name, minVersion);
    if (comparison === undefined || comparison < 0) {
      await Linking.openURL(fallbackUrl);
      return;
    }
    const apkAsset = selectApkAsset(release);
    if (apkAsset) {
      await downloadUpdate(apkAsset.browser_download_url, apkAsset.name, {
        mandatory: true,
        fallbackUrl: release.html_url || fallbackUrl,
      });
      return;
    }
    await Linking.openURL(release?.html_url || fallbackUrl).catch(() => {});
  } catch {
    await Linking.openURL(fallbackUrl).catch(() => {});
  }
};

// handle check for update
export const checkForUpdate = async (
  setUpdateLoading: React.Dispatch<React.SetStateAction<boolean>>,
  autoDownload: boolean,
  showToast: boolean = true,
): Promise<boolean> => {
  if (Platform.OS === 'ios') {
    if (showToast) showAppDialog({title: 'iOS updates', message: 'Install a newer signed Vega iOS build using the same signing service or TestFlight you used to install this version.', actions: [{label: 'OK'}]});
    setUpdateLoading(false); return false;
  }
  if (isPlayStoreBuild()) {
    setUpdateLoading(false);
    return false;
  }
  setUpdateLoading(true);
  try {
    const beta = settingsStorage.getUpdateChannel() !== 'stable';
    const endpoint = beta ? 'releases?per_page=100' : 'releases/latest';
    const res = await fetch(`https://api.github.com/repos/vega-org/vega-app/${endpoint}`);
    if (res.status === 403 || res.status === 429) {
      Toast.show(
        'GitHub API rate limit exceeded. Please wait a few minutes before trying again.',
        Toast.LONG,
      );
      setUpdateLoading(false);
      return false;
    }
    if (!res.ok) {
      throw new Error(`GitHub release check failed with status ${res.status}`);
    }
    const response = await res.json();
    const localVersion = Application.nativeApplicationVersion;
    const releases: AppRelease[] = beta ? response : [response];
    if (!Array.isArray(releases) || (!beta && !response?.tag_name)) {
      throw new Error('Invalid release data received from GitHub');
    }
    const data = selectUpdate(releases, localVersion ?? '', beta, isTV);
    if (data) {
      Toast.show('New update available', Toast.SHORT);
      const apkAsset = selectApkAsset(data);
      const githubAction = {
        label: 'Open GitHub release',
        onPress: () => {
          void Linking.openURL(data.html_url).catch(() => {
            Toast.show('Could not open the GitHub release', Toast.SHORT);
          });
        },
      };
      showAppDialog({
        title: `Update v${localVersion} -> ${data.tag_name}`,
        message: formatP2pText(data.body ?? ''),
        messageFormat: 'markdown',
        actions: autoDownload && apkAsset
          ? [
              githubAction,
              {
                label: 'Download',
                variant: 'primary',
                dismissOnPress: false,
                onPress: () => void downloadUpdate(apkAsset.browser_download_url, apkAsset.name),
              },
            ]
          : [{label: 'Cancel'}, {...githubAction, variant: 'primary'}],
      });
      setUpdateLoading(false);
      return true;
    } else {
      showToast && Toast.show('App is up to date', Toast.SHORT);
    }
  } catch (error) {
    const isRateLimit =
      error instanceof Error &&
      error.message.toLowerCase().includes('rate limit');
    const msg = isRateLimit
      ? 'GitHub API rate limit exceeded. Please wait a few minutes before trying again.'
      : 'Failed to check for update';
    Toast.show(msg, Toast.SHORT);
    console.log('Update error', error);
  }
  setUpdateLoading(false);
  return false;
};

const PUBLIC_UPDATE_CHANNELS = [
  {value: 'stable', label: 'Stable', description: 'Receive stable releases only.'},
  {value: 'beta', label: 'Beta', description: 'Receive stable releases and prereleases.'},
] as const;

const INTERNAL_UPDATE_CHANNEL = {
  value: 'internal',
  label: 'Internal',
  description: 'Private testing channel for pre-beta OTA updates.',
} as const;

const INTERNAL_UNLOCK_TAPS = 7;
const INTERNAL_UNLOCK_WINDOW_MS = 3000;

const getChannelLabel = (channel: string): string => {
  if (channel === 'internal') return 'Internal';
  if (channel === 'beta') return 'Beta';
  return 'Stable';
};

const About = ({navigation}: any) => {
  const isPlayStore = Platform.OS === 'ios' || isPlayStoreBuild();
  const colors = useM3Colors();
  const {topInset, onScroll: handleTopBlurScroll, blurElement} = useSettingsTopBlur();
  const backRef = useRef<View>(null);
  const autoDownloadRef = useRef<View>(null);
  const [backHandle, setBackHandle] = useState<number | null>(null);
  const [autoDownloadHandle, setAutoDownloadHandle] = useState<number | null>(null);
  const [updateLoading, setUpdateLoading] = useState(false);
  const [otaLoading, setOtaLoading] = useState(false);
  const [otaEnabled, setOtaEnabled] = useState<boolean>(
    settingsStorage.isOtaUpdatesEnabled(),
  );
  const installedOta = getInstalledOtaMetadata();
  const [autoDownload, setAutoDownload] = useState(
    settingsStorage.isAutoDownloadEnabled(),
  );
  const [channelChooserOpen, setChannelChooserOpen] = useState(false);
  const [updateChannel, setUpdateChannel] = useState(() => settingsStorage.getUpdateChannel());
  const [internalUnlocked, setInternalUnlocked] = useState(
    () => settingsStorage.isInternalChannelUnlocked() || settingsStorage.getUpdateChannel() === 'internal',
  );
  const versionTapCountRef = useRef(0);
  const lastVersionTapAtRef = useRef(0);
  const availableChannels = internalUnlocked
    ? [...PUBLIC_UPDATE_CHANNELS, INTERNAL_UPDATE_CHANNEL]
    : [...PUBLIC_UPDATE_CHANNELS];

  const handleVersionPress = () => {
    if (internalUnlocked) {
      return;
    }
    const now = Date.now();
    if (now - lastVersionTapAtRef.current > INTERNAL_UNLOCK_WINDOW_MS) {
      versionTapCountRef.current = 0;
    }
    lastVersionTapAtRef.current = now;
    versionTapCountRef.current += 1;

    const remaining = INTERNAL_UNLOCK_TAPS - versionTapCountRef.current;
    if (remaining <= 0) {
      settingsStorage.setInternalChannelUnlocked(true);
      setInternalUnlocked(true);
      versionTapCountRef.current = 0;
      Toast.show('Internal OTA channel unlocked', Toast.SHORT);
    } else if (remaining <= 3) {
      Toast.show(
        `${remaining} more ${remaining === 1 ? 'tap' : 'taps'} to unlock internal channel`,
        Toast.SHORT,
      );
    }
  };
  const [autoCheckUpdate, setAutoCheckUpdate] = useState<boolean>(
    settingsStorage.isAutoCheckUpdateEnabled(),
  );
  const [detailedLogging, setDetailedLoggingState] = useState(
    isDetailedLoggingEnabled,
  );
  const [exportingLogs, setExportingLogs] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);

  const handleClearLogs = async () => {
    setClearingLogs(true);
    try {
      await clearLogs();
      Toast.show('Logs cleared', Toast.SHORT);
    } catch (error: any) {
      Toast.show(error?.message || 'Could not clear logs', Toast.SHORT);
    } finally {
      setClearingLogs(false);
    }
  };

  const exportLogs = async () => {
    setExportingLogs(true);
    try {
      const device = useRemoteStore.getState().connectedDevice;
      await shareLogs(
        device
          ? `Receiver ${device.type}: ${[device.manufacturer, device.model, device.name]
              .filter(Boolean)
              .join(' ')}`
          : undefined,
      );
    } catch (error: any) {
      Toast.show(
        error?.message || 'Could not export logs',
        Toast.SHORT,
      );
    } finally {
      setExportingLogs(false);
    }
  };

  // Register only while this screen is focused. A hidden screen in a
  // mounted tab or stack must not swallow back presses.
  useFocusEffect(
    useCallback(() => {
      if (!isTV) {
        return;
      }
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation?.canGoBack?.()) {
          navigation.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  return (
    <TVFocusGuide autoFocus={true} trapFocusRight={true} trapFocusDown={true} style={{flex: 1}}>
      <SettingsSearchScrollView
        focusable={false}
        accessible={false}
        style={{flex: 1, backgroundColor: colors.background}}
        onScroll={handleTopBlurScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{paddingHorizontal: 20, paddingTop: 20 + topInset, paddingBottom: 40}}
        showsVerticalScrollIndicator={false}>
        <View className="mb-7">
          <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 12}}>
            <TVFocusable
              ref={backRef}
              onLayout={() => setBackHandle(findNodeHandle(backRef.current))}
              nextFocusDown={autoDownloadHandle}
              hasTVPreferredFocus={isTV}
              accessibilityLabel="Go back"
              accessibilityRole="button"
              onPress={() => navigation.goBack()}
              borderRadius={22}
              style={{
                alignItems: 'center',
                height: 44,
                justifyContent: 'center',
                marginRight: 10,
                width: 44,
              }}>
              <MaterialCommunityIcons
                name="arrow-left"
                size={28}
                color={colors.onBackground}
              />
            </TVFocusable>
            <AppText
              role="headlineLargeEmphasized"
              className="text-m3-on-background">
              {isPlayStore ? 'About Vega' : 'About & updates'}
            </AppText>
          </View>
          <AppText role="bodyLarge" className="mt-1 text-m3-on-surface-variant">
            {isPlayStore ? 'App information' : 'App information and updates'}
          </AppText>
        </View>

        <SettingsSection title="App">
          {Platform.OS === 'ios' && <SettingsRow title="Playback components"
            description="AetherEngine 7.77.0 · LGPL-3.0; FFmpeg · LGPL; libdovi and Anime4K · MIT"
            icon="file-document-outline" onPress={() => Linking.openURL('https://github.com/vega-org/vega-app/tree/main/licenses')} />}

          <SettingsRow
            title="Version"
            description={`Vega ${Application.nativeApplicationVersion || ''}`}
            icon="information-outline"
            divider={isPlayStore}
            trailing={<View />}
            onPress={handleVersionPress}
          />

          {Platform.OS === 'ios' && <SettingsRow title="iOS updates" description="Install through your signing service or TestFlight" icon="update" onPress={() => checkForUpdate(setUpdateLoading, false, true)} />}
          {!isPlayStore && (
            <>
              <SettingsSwitchRow
                ref={autoDownloadRef}
                nextFocusUp={backHandle}
                title="Download updates in Vega"
                description="Download releases in Vega when you select Update"
                value={autoDownload}
                onValueChange={next => {
                  setAutoDownload(next);
                  settingsStorage.setAutoDownloadEnabled(next);
                }}
              />
              <SettingsSwitchRow
                title="Check on startup"
                description="Look for a new release when Vega opens"
                value={autoCheckUpdate}
                onValueChange={next => {
                  setAutoCheckUpdate(next);
                  settingsStorage.setAutoCheckUpdateEnabled(next);
                }}
              />
              <SettingsRow
                title="Update channel"
                description={getChannelLabel(updateChannel)}
                icon="source-branch"
                onPress={() => setChannelChooserOpen(true)}
              />
              <SettingsRow
                title="Check for updates"
                description="Compare this build with the latest release"
                icon="update"
                divider={false}
                trailing={
                  updateLoading ? <LoadingIndicator size={14} /> : undefined
                }
                onPress={
                  updateLoading
                    ? undefined
                    : () => checkForUpdate(setUpdateLoading, autoDownload, true)
                }
              />
            </>
          )}
        </SettingsSection>

        <SettingsSection title="OTA updates">
          <SettingsSwitchRow
            title="OTA updates"
            description="Check for verified JS & UI updates from GitHub Releases on startup"
            value={otaEnabled}
            onValueChange={next => {
              setOtaEnabled(next);
              settingsStorage.setOtaUpdatesEnabled(next);
            }}
          />
          {isPlayStore && internalUnlocked && (
            <SettingsRow
              title="Update channel"
              description={getChannelLabel(updateChannel)}
              icon="source-branch"
              onPress={() => setChannelChooserOpen(true)}
            />
          )}
          <SettingsRow
            title="Check for OTA update"
            description="Fetch and verify the latest signed OTA manifest from GitHub"
            icon="cloud-download-outline"
            trailing={otaLoading ? <LoadingIndicator size={14} /> : undefined}
            onPress={
              otaLoading
                ? undefined
                : () => void checkForOtaUpdate({manual: true, setLoading: setOtaLoading})
            }
          />
          <SettingsRow
            title="Current bundle"
            description={
              installedOta
                ? `OTA ${installedOta.shortSha || 'verified'} · Verified from GitHub`
                : `Built-in (v${Application.nativeApplicationVersion || ''})`
            }
            icon="shield-check-outline"
            divider={false}
            onPress={showInstalledOtaDetails}
          />
        </SettingsSection>

        {!isTV && (
          <SettingsSection title="Troubleshooting">
            <SettingsSwitchRow
              title="Detailed logging"
              description="Records more detail for bug reports. Keeps up to 2 MB of logs. Turns off after 24 hours."
              value={detailedLogging}
              onValueChange={next => {
                setDetailedLoggingState(next);
                setDetailedLogging(next);
              }}
            />
            <SettingsRow
              title="Export logs"
              description="Share recent app logs with the developer. Links and sign-in data are removed."
              icon="file-document-outline"
              trailing={
                exportingLogs ? <LoadingIndicator size={14} /> : undefined
              }
              onPress={exportingLogs || clearingLogs ? undefined : exportLogs}
            />
            <SettingsRow
              title="Clear logs"
              description="Clear old logs before reproducing a problem."
              icon="delete-outline"
              divider={false}
              trailing={clearingLogs ? <LoadingIndicator size={14} /> : undefined}
              onPress={clearingLogs || exportingLogs ? undefined : handleClearLogs}
            />
          </SettingsSection>
        )}

        <AppText
          role="bodySmall"
          style={{
            color: colors.onSurfaceVariant,
            paddingHorizontal: 16,
            paddingVertical: 24,
            textAlign: 'center',
          }}>
          Vega uses TMDB and the TMDB APIs but is not endorsed, certified, or
          otherwise approved by TMDB.
        </AppText>
      </SettingsSearchScrollView>
      {blurElement}
      {(!isPlayStore || internalUnlocked) && channelChooserOpen && (
        <SettingsChoiceDialog
          title="Update channel"
          choices={availableChannels}
          selected={updateChannel}
          onDismiss={() => setChannelChooserOpen(false)}
          onSelect={channel => {
            settingsStorage.setUpdateChannel(channel);
            setUpdateChannel(channel);
            setChannelChooserOpen(false);
          }}
        />
      )}
    </TVFocusGuide>
  );
};

export default About;
