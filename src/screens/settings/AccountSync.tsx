import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useFocusEffect, useIsFocused} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {BackHandler, Linking, View} from 'react-native';
import type {SettingsStackParamList} from '../../App';
import AccountAuthModal, {type AccountAuthMode} from '../../components/account/AccountAuthModal';
import AccountProfileHeader from '../../components/account/AccountProfileHeader';
import AccountServerModal from '../../components/account/AccountServerModal';
import AccountSignedOutHero from '../../components/account/AccountSignedOutHero';
import DevicesSessionsModal from '../../components/account/DevicesSessionsModal';
import ProfileIconPickerModal from '../../components/account/ProfileIconPickerModal';
import ProviderRestoreReviewModal from '../../components/account/ProviderRestoreReviewModal';
import {QrApproveDeviceModal, QrLoginDisplayModal} from '../../components/account/QrApproveModal';
import SyncDiagnosticsModal from '../../components/account/SyncDiagnosticsModal';
import SyncOnboardingModal, {
  CATEGORY_LABELS,
  VISIBLE_SYNC_CATEGORIES,
} from '../../components/account/SyncOnboardingModal';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import SettingsPage from '../../components/ui/SettingsPage';
import SettingsRow from '../../components/ui/SettingsRow';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import AppText from '../../components/ui/Text';
import {getDefaultAccountUrls, updateProfile} from '../../lib/account/apiClient';
import {signInWithBrowser, startQrDeviceLogin} from '../../lib/account/authFlow';
import {pickAndImportBackupIntoAccount} from '../../lib/account/backupImport';
import usePersonalTrackingStore from '../../lib/account/personalTrackingStore';
import {accountSyncEngine} from '../../lib/account/syncEngine';
import useSyncStateStore from '../../lib/account/syncStateStore';
import {
  SYNC_CATEGORIES,
  type DeviceGrantStartResponse,
  type ProfileIconSelection,
  type SyncCategory,
  type SyncSummaryResponse,
} from '../../lib/account/types';
import {isTV} from '../../lib/tv';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import {Toast} from '../../platform/feedback';
import {useM3Colors} from '../../theme/M3PaletteContext';

type Props = NativeStackScreenProps<SettingsStackParamList, 'AccountSync'>;

function formatLastSync(timestamp: number | null): string {
  if (!timestamp) return 'Not yet synced';
  const diffSec = Math.max(0, Math.round((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(timestamp).toLocaleDateString();
}

export default function AccountSync({navigation}: Props) {
  const colors = useM3Colors();
  const isFocused = useIsFocused();
  const defaults = getDefaultAccountUrls();
  const signedIn = useSyncStateStore(s => s.signedIn);
  const onboardingComplete = useSyncStateStore(s => s.onboardingComplete);
  const scopeKey = useSyncStateStore(s => s.scopeKey);
  const account = useSyncStateStore(s => s.account);
  const primaryProfile = useSyncStateStore(s => s.primaryProfile);
  const verifiedEmail = useSyncStateStore(s => s.verifiedEmail);
  const webOrigin = useSyncStateStore(s => s.webOrigin);
  const savedAccounts = useSyncStateStore(s => s.savedAccounts);
  const enabledCategories = useSyncStateStore(s => s.enabledCategories);
  const lastSuccessAt = useSyncStateStore(s => s.lastSuccessAt);
  const lastFullSyncAt = useSyncStateStore(s => s.lastFullSyncAt);
  const outbox = useSyncStateStore(s => s.outbox);
  const paused = useSyncStateStore(s => s.paused);
  const isSyncing = useSyncStateStore(s => s.isSyncing);
  const liveConnected = useSyncStateStore(s => s.liveConnected);
  const lastSyncError = useSyncStateStore(s => s.lastSyncError);
  const quotas = useSyncStateStore(s => s.quotas);
  const usage = useSyncStateStore(s => s.usage);
  const pendingInventory = useSyncStateStore(s => s.pendingProviderInventory);
  const conflictCount = useSyncStateStore(s => s.conflicts.length);
  const incognitoMode = usePersonalTrackingStore(s => s.incognitoMode);

  const [apiUrl, setApiUrl] = useState(defaults.apiUrl);
  const [verifiedServerId, setVerifiedServerId] = useState<string | null>(null);
  const [serverModalOpen, setServerModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AccountAuthMode | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [categoriesExpanded, setCategoriesExpanded] = useState(false);
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [qrApproveOpen, setQrApproveOpen] = useState(false);
  const [qrGrant, setQrGrant] = useState<DeviceGrantStartResponse | null>(null);
  const [qrVisible, setQrVisible] = useState(false);
  const [onboardingData, setOnboardingData] = useState<{
    summary: SyncSummaryResponse | null;
    localCounts: Record<SyncCategory, number>;
  } | null>(null);
  const qrAbortRef = useRef<AbortController | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!isTV) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation.canGoBack()) {
          navigation.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [navigation]),
  );

  useEffect(() => {
    return () => {
      qrAbortRef.current?.abort();
    };
  }, []);

  const enabledCount = VISIBLE_SYNC_CATEGORIES.filter(cat => enabledCategories[cat]).length;
  const allEnabled = enabledCount === VISIBLE_SYNC_CATEGORIES.length;
  const pendingCount =
    pendingInventory.sources.filter(s => !s.alreadyConfigured).length +
    pendingInventory.providers.filter(p => !p.alreadyInstalled).length;

  const finishSignIn = async (result: Awaited<ReturnType<typeof accountSyncEngine.onSignedIn>>) => {
    if (!useSyncStateStore.getState().onboardingComplete) {
      setOnboardingData({summary: result.summary, localCounts: result.localCounts});
    }
  };

  const handleBrowserSignIn = async () => {
    setAuthBusy(true);
    const res = await signInWithBrowser({
      apiUrl,
      webOrigin: defaults.webUrl,
    }).catch(err => {
      Toast.show(err instanceof Error ? err.message : 'Sign-in failed', Toast.LONG);
      return null;
    });
    setAuthBusy(false);
    if (res) {
      await finishSignIn(await accountSyncEngine.onSignedIn());
    }
  };

  const handleQrSignIn = async () => {
    const controller = new AbortController();
    qrAbortRef.current = controller;
    setQrGrant(null);
    setQrVisible(true);
    const res = await startQrDeviceLogin({
      apiUrl,
      webOrigin: defaults.webUrl,
      onCode: grant => setQrGrant(grant),
      signal: controller.signal,
    }).catch(err => {
      if (err?.code !== 'cancelled') {
        Toast.show(err instanceof Error ? err.message : 'QR sign-in failed', Toast.LONG);
      }
      return null;
    });
    setQrVisible(false);
    setQrGrant(null);
    if (res) {
      await finishSignIn(await accountSyncEngine.onSignedIn());
    }
  };

  const handleSaveProfile = async (payload: {displayName: string; icon: ProfileIconSelection}) => {
    if (!scopeKey || !primaryProfile) return;
    setSavingProfile(true);
    const updated = await updateProfile(primaryProfile.id, payload, scopeKey).catch(err => {
      Toast.show(err instanceof Error ? err.message : 'Failed to update profile', Toast.LONG);
      return null;
    });
    setSavingProfile(false);
    if (updated && useSyncStateStore.getState().scopeKey === scopeKey) {
      useSyncStateStore.getState().setSessionSlice({primaryProfile: updated.profile});
      setIconPickerOpen(false);
      Toast.show('Profile updated', Toast.SHORT);
    }
  };

  const handleBackupImport = async () => {
    const report = await pickAndImportBackupIntoAccount().catch(err => {
      Toast.show(err instanceof Error ? err.message : 'Backup import failed', Toast.LONG);
      return null;
    });
    if (!report) return;
    Toast.show(
      report.stagedSources || report.stagedProviders
        ? `Imported ${report.importedSections.join(', ')}. Review staged providers before installing.`
        : `Imported: ${report.importedSections.join(', ') || 'nothing new'}`,
      Toast.LONG,
    );
    if (report.stagedSources > 0 || report.stagedProviders > 0) {
      setRestoreOpen(true);
    }
  };

  const handleSignOut = () => {
    showAppDialog({
      title: 'Sign out of Vega Account?',
      message:
        'Your installed providers, sources, and local data will stay on this device. Cloud sync will pause until you sign in again.',
      actions: [
        {label: 'Cancel'},
        {
          label: 'Sign out',
          variant: 'destructive',
          onPress: () => {
            void accountSyncEngine.signOutCurrentAccount();
          },
        },
      ],
    });
  };

  const openOnboarding = () => {
    void accountSyncEngine.prepareFirstSignInPreview().then(preview => {
      setOnboardingData({
        summary: preview.summary,
        localCounts: preview.localCounts,
      });
    });
  };

  return (
    <>
      <TVFocusGuide autoFocus={false} style={{flex: 1}}>
        <SettingsPage>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginBottom: 18,
            }}>
            <TVFocusable
              hasTVPreferredFocus={isTV}
              onPress={() => navigation.goBack()}
              borderRadius={22}
              accessibilityRole="button"
              accessibilityLabel="Back"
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
            <AppText role="headlineLargeEmphasized" className="text-m3-on-background">
              Account & Sync
            </AppText>
          </View>

          {!signedIn ? (
            <AccountSignedOutHero
              apiUrl={apiUrl}
              defaultApiUrl={defaults.apiUrl}
              verifiedServerId={verifiedServerId}
              authBusy={authBusy}
              onInAppSignIn={() => setAuthModalMode('signin')}
              onInAppSignUp={() => setAuthModalMode('signup')}
              onBrowserSignIn={() => void handleBrowserSignIn()}
              onQrSignIn={() => void handleQrSignIn()}
              onOpenServerModal={() => setServerModalOpen(true)}
            />
          ) : (
            <>
              <AccountProfileHeader
                profile={primaryProfile}
                username={account?.username ?? null}
                verifiedEmail={verifiedEmail}
                onboardingComplete={onboardingComplete}
                isSyncing={isSyncing}
                paused={paused}
                liveConnected={liveConnected}
                incognitoMode={incognitoMode}
                outboxCount={outbox.length}
                lastSyncLabel={formatLastSync(lastFullSyncAt)}
                lastSyncError={lastSyncError}
                onEditProfile={() => setIconPickerOpen(true)}
                onSyncNow={() => void accountSyncEngine.syncNow({reason: 'manual'})}
                onFinishOnboarding={openOnboarding}
                animateAvatar={isFocused && !iconPickerOpen}
              />

              {((quotas && usage && quotas.maxBytes > 0 && usage.bytes >= quotas.maxBytes) ||
                lastSyncError?.toLowerCase().includes('storage limit')) && (
                <SettingsSection title="Storage">
                  <SettingsRow
                    title="Sync storage is full"
                    description="Clear old synced data in your Vega dashboard to keep syncing."
                    icon="alert-outline"
                    divider={false}
                    onPress={() =>
                      void Linking.openURL(
                        `${(webOrigin || defaults.webUrl).replace(/\/+$/, '')}/dashboard/data`,
                      )
                    }
                  />
                </SettingsSection>
              )}

              {onboardingComplete ? (
                <SettingsSection title="What to sync">
                  <SettingsSwitchRow
                    title="Sync all categories"
                    description="Backs up data without auto-installing providers"
                    value={allEnabled}
                    onValueChange={val => void accountSyncEngine.setAllCategoriesToggle(val)}
                  />
                  <SettingsRow
                    title="Choose categories"
                    description={`${enabledCount} of ${VISIBLE_SYNC_CATEGORIES.length} enabled`}
                    icon="tune-variant"
                    divider={categoriesExpanded}
                    trailing={
                      <MaterialCommunityIcons
                        name={categoriesExpanded ? 'chevron-up' : 'chevron-down'}
                        size={22}
                        color={colors.onSurfaceVariant}
                      />
                    }
                    onPress={() => setCategoriesExpanded(prev => !prev)}
                  />
                  {categoriesExpanded
                    ? VISIBLE_SYNC_CATEGORIES.map((category, idx) => (
                        <SettingsSwitchRow
                          key={category}
                          title={CATEGORY_LABELS[category]}
                          description={
                            lastSuccessAt[category]
                              ? `Synced ${formatLastSync(lastSuccessAt[category]).toLowerCase()}`
                              : undefined
                          }
                          value={enabledCategories[category]}
                          divider={idx < VISIBLE_SYNC_CATEGORIES.length - 1}
                          onValueChange={val =>
                            void accountSyncEngine.setCategoryToggle(category, val)
                          }
                        />
                      ))
                    : null}
                </SettingsSection>
              ) : null}

              <SettingsSection title="Privacy & controls">
                <SettingsSwitchRow
                  title="Incognito watching"
                  description="Pause history, progress, stats, and tracker updates for this session"
                  value={incognitoMode}
                  onValueChange={val => usePersonalTrackingStore.getState().setIncognitoMode(val)}
                />
                <SettingsSwitchRow
                  title="Pause cloud sync"
                  description="Keep category selections. Folder sync for downloads continues separately."
                  value={paused}
                  divider={false}
                  onValueChange={val => accountSyncEngine.setPaused(val)}
                />
              </SettingsSection>

              <SettingsSection title="Devices & tools">
                <SettingsRow
                  title="Restore sources & providers"
                  description={
                    pendingCount > 0
                      ? `${pendingCount} cloud ${pendingCount === 1 ? 'item' : 'items'} ready to review`
                      : 'No pending items to review'
                  }
                  icon="puzzle-outline"
                  onPress={() => setRestoreOpen(true)}
                />
                {!isTV ? (
                  <SettingsRow
                    title="Approve a device (QR)"
                    description="Sign in a desktop or TV app using this phone"
                    icon="qrcode-scan"
                    onPress={() => setQrApproveOpen(true)}
                  />
                ) : null}
                <SettingsRow
                  title="Devices & sessions"
                  description="Rename this device or revoke active sessions"
                  icon="devices"
                  onPress={() => setDevicesOpen(true)}
                />
                <SettingsRow
                  title="Import Vega backup"
                  description="Merge local backup data and review staged providers"
                  icon="backup-restore"
                  onPress={() => void handleBackupImport()}
                />
                <SettingsRow
                  title="Sync diagnostics"
                  description={
                    conflictCount > 0
                      ? `${conflictCount} conflict${conflictCount === 1 ? '' : 's'} need review`
                      : 'View redacted sync status and retry'
                  }
                  icon="alert-circle-outline"
                  divider={false}
                  onPress={() => setDiagnosticsOpen(true)}
                />
              </SettingsSection>

              <SettingsSection title="Account">
                {savedAccounts.length > 1
                  ? savedAccounts.map(acc => (
                      <SettingsRow
                        key={acc.scopeKey}
                        title={`Switch to @${acc.username}`}
                        description={acc.serverUrl}
                        icon="account-switch-outline"
                        onPress={() => void accountSyncEngine.switchAccount(acc.scopeKey)}
                      />
                    ))
                  : null}
                <SettingsRow
                  title="Sign out"
                  description="Keep providers and local data on this device"
                  icon="logout"
                  divider={false}
                  onPress={handleSignOut}
                />
              </SettingsSection>
            </>
          )}
        </SettingsPage>
      </TVFocusGuide>

      {authModalMode !== null ? (
        <AccountAuthModal
          visible
          initialMode={authModalMode}
          apiUrl={apiUrl}
          webOrigin={defaults.webUrl}
          onClose={() => setAuthModalMode(null)}
          onSuccess={() => {
            setAuthModalMode(null);
            void accountSyncEngine.onSignedIn().then(finishSignIn);
          }}
        />
      ) : null}

      {serverModalOpen ? (
        <AccountServerModal
          visible
          currentUrl={apiUrl}
          defaultUrl={defaults.apiUrl}
          onSave={(verifiedUrl, serverId) => {
            setApiUrl(verifiedUrl);
            setVerifiedServerId(serverId);
            Toast.show(`Server ready (${serverId ?? 'verified'})`, Toast.SHORT);
          }}
          onClose={() => setServerModalOpen(false)}
        />
      ) : null}

      {iconPickerOpen ? (
        <ProfileIconPickerModal
          visible
          initialDisplayName={primaryProfile?.displayName || account?.username || ''}
          initialIcon={primaryProfile?.icon}
          verifiedEmail={verifiedEmail}
          saving={savingProfile}
          onCancel={() => setIconPickerOpen(false)}
          onSave={payload => void handleSaveProfile(payload)}
        />
      ) : null}

      {restoreOpen ? (
        <ProviderRestoreReviewModal visible onClose={() => setRestoreOpen(false)} />
      ) : null}
      {devicesOpen ? (
        <DevicesSessionsModal visible onClose={() => setDevicesOpen(false)} />
      ) : null}
      {diagnosticsOpen ? (
        <SyncDiagnosticsModal visible onClose={() => setDiagnosticsOpen(false)} />
      ) : null}
      {qrApproveOpen ? (
        <QrApproveDeviceModal
          visible
          expectedWebOrigin={webOrigin}
          scopeKey={scopeKey}
          onClose={() => setQrApproveOpen(false)}
        />
      ) : null}
      {qrVisible ? (
        <QrLoginDisplayModal
          visible
          grant={qrGrant}
          statusText="Waiting for approval…"
          onCancel={() => {
            qrAbortRef.current?.abort();
            setQrVisible(false);
          }}
        />
      ) : null}
      {onboardingData ? (
        <SyncOnboardingModal
          visible
          summary={onboardingData.summary}
          localCounts={onboardingData.localCounts}
          onComplete={openRestore => {
            setOnboardingData(null);
            if (openRestore) setRestoreOpen(true);
          }}
        />
      ) : null}
    </>
  );
}
