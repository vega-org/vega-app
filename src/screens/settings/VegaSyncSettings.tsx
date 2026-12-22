import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {useCallback, useRef, useState} from 'react';
import {ActivityIndicator, BackHandler, View} from 'react-native';
import type {SettingsStackParamList} from '../../App';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import Button from '../../components/ui/Button';
import SettingsPage from '../../components/ui/SettingsPage';
import SettingsRow from '../../components/ui/SettingsRow';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import AppText from '../../components/ui/Text';
import {
  ensureSyncV2Initialized,
  getSyncV2InitError,
  retrySyncV2Migration,
} from '../../lib/sync/syncService';
import {
  enforceInternetSyncModeChange,
  getEnabledCategories,
  getMobileLanCoordinator,
  getMobileSyncRepository,
  getMobileTransferEngine,
  isMobileLanHostSupported,
  readLanSyncSettings,
  readLastBackgroundSyncSummary,
  readMobileNetworkTransportState,
  runMobileLanSyncWithPeer,
  stopMobileLanHost,
  SYNC_CATEGORY_META,
  syncMobileP2pHosts,
  writeLanSyncSettings,
  type DeviceRecord,
  type LanSyncSettings,
  type PairingAttempt,
  type SyncCategory,
} from '../../lib/sync/v2';
import {isTV} from '../../lib/tv';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import {Toast} from '../../platform/feedback';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {MobilePairHostModal} from './components/MobilePairHostModal';
import {SyncQrScannerModal} from './components/SyncQrScannerModal';
import {VegaSyncAutomationSection} from './components/VegaSyncAutomationSection';
import {VegaSyncDiagnosticsSection} from './components/VegaSyncDiagnosticsSection';
import {VegaSyncEndpointRepairModal} from './components/VegaSyncEndpointRepairModal';
import {VegaSyncInternetSection} from './components/VegaSyncInternetSection';
import {VegaSyncMergePreviewModal} from './components/VegaSyncMergePreviewModal';
import {VegaSyncProviderMetadataSection} from './components/VegaSyncProviderMetadataSection';
import {VegaSyncTransfersSection} from './components/VegaSyncTransfersSection';

type Props = NativeStackScreenProps<SettingsStackParamList, 'VegaSync'>;

const fmtTime = (ms: number | null | undefined, empty: string): string => {
  if (!ms || !Number.isFinite(ms)) return empty;
  try { return new Date(ms).toLocaleString(); } catch { return 'Recently'; }
};

export default function VegaSyncSettings({navigation}: Props) {
  const colors = useM3Colors();
  const [settings, setSettings] = useState<LanSyncSettings>(() => readLanSyncSettings());
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [scannerVisible, setScannerVisible] = useState(false);
  const [hostQrVisible, setHostQrVisible] = useState(false);
  const [pendingAttempt, setPendingAttempt] = useState<PairingAttempt | null>(null);
  const localConfirmRef = useRef<((ok: boolean) => void) | null>(null);
  const [syncingPeerId, setSyncingPeerId] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);
  const [pendingChanges, setPendingChanges] = useState(0);
  const [rejectedCount, setRejectedCount] = useState(0);
  const [connBadge, setConnBadge] = useState('');
  const [repairPeer, setRepairPeer] = useState<DeviceRecord | null>(null);
  const [previewPeer, setPreviewPeer] = useState<DeviceRecord | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [migrationError, setMigrationError] = useState<string | null>(() => getSyncV2InitError());

  const loadState = useCallback(async () => {
    setSettings(readLanSyncSettings());
    setMigrationError(getSyncV2InitError());
    try {
      const repo = getMobileSyncRepository();
      const [list, pend, rej, net] = await Promise.all([
        repo.listDevices(),
        repo.countPendingChanges ? repo.countPendingChanges() : Promise.resolve(0),
        repo.listRejectedOps ? repo.listRejectedOps() : Promise.resolve([]),
        readMobileNetworkTransportState().catch(() => null),
      ]);
      setDevices(list);
      setPendingChanges(pend);
      setRejectedCount(rej.length);
      if (net) {
        setConnBadge(!net.connected ? 'Offline' : `${net.interfaceKind}${net.isMetered ? ' (metered)' : ''}${net.isVpn ? ' · VPN' : ''}`);
      }
      setRefreshTick(t => t + 1);
    } catch {
      setDevices([]);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadState();
      if (!isTV) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (navigation.canGoBack()) { navigation.goBack(); return true; }
        return false;
      });
      return () => sub.remove();
    }, [loadState, navigation]),
  );

  const updateSettings = useCallback((next: LanSyncSettings) => {
    const current = readLanSyncSettings();
    const merged = {...next, endpointHints: current.endpointHints};
    writeLanSyncSettings(merged);
    setSettings(merged);
    void enforceInternetSyncModeChange(merged.mode).catch(() => undefined);
    if (merged.mode === 'lan_and_internet') {
      void syncMobileP2pHosts().catch(() => undefined);
    }
    if (merged.mode === 'off') {
      void stopMobileLanHost().catch(() => undefined);
    }
    if (merged.mode === 'off' || !merged.categories.assets || merged.fileTransfer?.selectionMode === 'off') {
      void getMobileTransferEngine().pauseAllActive('transfers_disabled').catch(() =>
        Toast.show('Could not pause all transfers', Toast.SHORT),
      );
    }
  }, []);

  const handleModeToggle = async (enabled: boolean) => {
    if (enabled) {
      await ensureSyncV2Initialized();
      const initErr = getSyncV2InitError();
      if (initErr) {
        setMigrationError(initErr);
        Toast.show('Sync blocked until library migration succeeds', Toast.LONG);
        return;
      }
      setMigrationError(null);
    }
    updateSettings({...settings, mode: enabled ? (settings.mode === 'lan_and_internet' ? 'lan_and_internet' : 'lan_only') : 'off', syncWriterMode: enabled ? 'builtin_lan' : 'legacy_folder'});
  };

  const handleRetryMigration = async () => {
    try {
      await retrySyncV2Migration();
      setMigrationError(null);
      Toast.show('Library migration verified', Toast.SHORT);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Migration validation failed';
      setMigrationError(msg);
      Toast.show(msg, Toast.LONG);
    }
  };

  const handleCategoryToggle = (category: SyncCategory, enabled: boolean) => {
    const next: LanSyncSettings = {...settings, categories: {...settings.categories, [category]: enabled}};
    if (getEnabledCategories(next).length === 0) {
      Toast.show('Keep at least one sync category enabled', Toast.SHORT);
      return;
    }
    updateSettings(next);
  };

  const handleScanPairingUri = async (uri: string) => {
    setScannerVisible(false);
    setPairingBusy(true);
    try {
      const attempt = await getMobileLanCoordinator().startPairing(uri, getEnabledCategories(settings));
      const localConfirm = new Promise<boolean>(resolve => { localConfirmRef.current = resolve; });
      setPendingAttempt(attempt);
      const result = await attempt.waitForApproval({pollIntervalMs: 1000, maxWaitMs: 120_000, localConfirm});
      localConfirmRef.current = null;
      setPendingAttempt(null);
      if (result.status === 'approved') {
        const current = readLanSyncSettings();
        updateSettings({...current, mode: 'lan_only', syncWriterMode: 'builtin_lan'});
        await loadState();
        Toast.show(`Paired with ${result.device.displayName}`, Toast.SHORT);
      } else {
        Toast.show(result.status === 'rejected' ? 'Pairing cancelled or rejected' : 'Pairing invite expired', Toast.SHORT);
      }
    } catch (err) {
      localConfirmRef.current = null;
      setPendingAttempt(null);
      showAppDialog({
        title: 'Could not pair',
        message: err instanceof Error ? err.message : 'Pairing failed. Check Wi-Fi and try again.',
        variant: 'error',
        actions: [{label: 'OK'}],
      });
    } finally {
      setPairingBusy(false);
    }
  };

  const handleSyncNow = async (device: DeviceRecord) => {
    if (syncingPeerId) return;
    setSyncingPeerId(device.deviceId);
    try {
      const {syncReport} = await runMobileLanSyncWithPeer(device.deviceId);
      await loadState();
      const pulled = syncReport.categories.reduce((sum, c) => sum + c.pulledApplied, 0);
      const pushed = syncReport.categories.reduce((sum, c) => sum + c.pushedApplied, 0);
      const rejected = syncReport.categories.reduce((sum, c) => sum + c.pulledRejected + c.pushedRejected, 0);
      Toast.show(`Synced ${device.displayName}: ${pulled} in, ${pushed} out${rejected ? ` (${rejected} rejected)` : ''}`, Toast.LONG);
    } catch (err) {
      showAppDialog({
        title: 'Sync failed',
        message: err instanceof Error ? err.message : 'Unable to reach desktop on your local network.',
        variant: 'error',
        actions: [{label: 'OK'}],
      });
    } finally {
      setSyncingPeerId(null);
    }
  };

  const confirmUnpair = (device: DeviceRecord) => {
    showAppDialog({
      title: `Unpair ${device.displayName}?`,
      message: 'Removes the pairing key and cancels active transfers. Local library and providers stay intact.',
      actions: [
        {label: 'Cancel'},
        {
          label: 'Unpair',
          variant: 'destructive',
          onPress: async () => {
            try {
              await getMobileLanCoordinator().unpairPeer(device.deviceId);
              await loadState();
              Toast.show(`Unpaired ${device.displayName}`, Toast.SHORT);
            } catch (err) {
              Toast.show(err instanceof Error ? err.message : 'Could not unpair device', Toast.LONG);
            }
          },
        },
      ],
    });
  };

  const lastBg = readLastBackgroundSyncSummary();
  const writerLabel = settings.syncWriterMode === 'builtin_lan' ? 'Built-in LAN' : 'Legacy folder';

  return (
    <TVFocusGuide autoFocus trapFocusRight trapFocusDown style={{flex: 1}}>
      <SettingsPage>
        <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 12}}>
          <TVFocusable
            hasTVPreferredFocus={isTV}
            accessibilityLabel="Go back"
            accessibilityRole="button"
            onPress={() => navigation.goBack()}
            borderRadius={22}
            style={{alignItems: 'center', height: 44, justifyContent: 'center', marginRight: 10, width: 44}}>
            <MaterialCommunityIcons name="arrow-left" size={28} color={colors.onBackground} />
          </TVFocusable>
          <AppText role="headlineLargeEmphasized" className="text-m3-on-background">Vega Sync (LAN)</AppText>
        </View>
        <AppText role="bodyLarge" className="mb-7 mt-1 text-m3-on-surface-variant">
          {`Mode: ${writerLabel}${connBadge ? ` · ${connBadge}` : ''} · Queued: ${pendingChanges}${rejectedCount ? ` · Rejected: ${rejectedCount}` : ''}`}
        </AppText>
        <SettingsSection title="Direct LAN Sync">
          {migrationError && <SettingsRow title="Migration validation required" description={migrationError} icon="alert-outline" onPress={() => void handleRetryMigration()} />}
          <SettingsSwitchRow
            title="Enable LAN sync"
            description={lastBg ? `Last background sync: ${lastBg.outcome} (${fmtTime(lastBg.timestampMs, 'Never')})` : 'Direct encrypted sync with paired Vega devices'}
            value={settings.mode !== 'off'}
            onValueChange={val => void handleModeToggle(val)}
          />
          <SettingsRow
            title="Pair with device (Scan QR)"
            description={pairingBusy ? 'Confirm code on both devices...' : 'Scan QR from Vega Desktop or another Vega phone'}
            icon="qrcode-scan"
            divider={isMobileLanHostSupported() || rejectedCount > 0}
            onPress={() => { if (!pairingBusy) setScannerVisible(true); }}
          />
          {isMobileLanHostSupported() && <SettingsRow title="Show pairing QR (Phone host)" description="Pair another Vega phone directly over Wi-Fi (no hub)" icon="qrcode" divider={rejectedCount > 0} onPress={() => setHostQrVisible(true)} />}
          {rejectedCount > 0 && <SettingsRow title={`Clear ${rejectedCount} rejected sync record${rejectedCount === 1 ? '' : 's'}`} description="Permanent validation errors that will not retry" icon="alert-circle-outline" divider={false} onPress={() => void getMobileSyncRepository().clearRejectedOps?.().then(loadState)} />}
        </SettingsSection>

        {pendingAttempt && (
          <SettingsSection title="Verify pairing code">
            <View style={{padding: 16, gap: 10}}>
              <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                {`Confirm this code matches ${pendingAttempt.desktopName}, and approve on desktop too:`}
              </AppText>
              <AppText role="headlineLargeEmphasized" style={{color: colors.primary, letterSpacing: 4, textAlign: 'center'}}>
                {pendingAttempt.confirmationCode}
              </AppText>
              <View style={{flexDirection: 'row', justifyContent: 'center', gap: 10}}>
                <Button variant="outlined" onPress={() => { localConfirmRef.current?.(false); void pendingAttempt.cancel(); }}>Reject</Button>
                <Button onPress={() => localConfirmRef.current?.(true)}>Confirm</Button>
              </View>
            </View>
          </SettingsSection>
        )}

        <SettingsSection title="What to sync">
          {SYNC_CATEGORY_META.map((item, idx) => (
            <SettingsSwitchRow
              key={item.id}
              title={item.label}
              description={item.description}
              value={settings.categories[item.id]}
              divider={idx < SYNC_CATEGORY_META.length - 1}
              onValueChange={val => handleCategoryToggle(item.id, val)}
            />
          ))}
        </SettingsSection>

        <SettingsSection title="Paired devices">
          {devices.length === 0 ? (
            <View style={{padding: 16}}>
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
                No paired desktops yet. Tap Pair with Desktop above.
              </AppText>
            </View>
          ) : (
            devices.map((device, idx) => {
              const isSyncing = syncingPeerId === device.deviceId;
              const endpoint = (settings.endpointHints[device.deviceId] ?? [])[0] || '';
              return (
                <View key={device.deviceId} style={{padding: 16, gap: 8, borderBottomWidth: idx < devices.length - 1 ? 1 : 0, borderBottomColor: colors.outlineVariant}}>
                  <AppText role="titleMedium" style={{color: colors.onSurface}}>{device.displayName}</AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    {`Last synced: ${fmtTime(device.lastSyncMs, 'Never')} · Last seen: ${fmtTime(device.lastContactMs, 'Never')}`}
                  </AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    {`${endpoint || 'No address'} · Allowed: ${device.allowedCategories.join(', ')}`}
                  </AppText>
                  <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center'}}>
                    <Button disabled={settings.mode === 'off' || Boolean(syncingPeerId)} onPress={() => void handleSyncNow(device)}>
                      {isSyncing ? 'Syncing...' : 'Sync now'}
                    </Button>
                    {isSyncing && <ActivityIndicator size="small" color={colors.primary} />}
                    <Button variant="outlined" onPress={() => setPreviewPeer(device)}>Preview</Button>
                    <Button variant="text" onPress={() => setRepairPeer(device)}>Update address</Button>
                    <Button variant="text" onPress={() => confirmUnpair(device)}>Unpair</Button>
                  </View>
                </View>
              );
            })
          )}
        </SettingsSection>

        <VegaSyncProviderMetadataSection enabled={settings.categories.providers} refreshKey={refreshTick} />
        <VegaSyncInternetSection settings={settings} refreshKey={refreshTick} onUpdateSettings={updateSettings} />
        <VegaSyncAutomationSection settings={settings} devices={devices} onUpdateSettings={updateSettings} />
        <VegaSyncTransfersSection settings={settings} devices={devices} onUpdateSettings={updateSettings} />
        <VegaSyncDiagnosticsSection settings={settings} devices={devices} />
      </SettingsPage>

      <SyncQrScannerModal visible={scannerVisible} onScan={uri => void handleScanPairingUri(uri)} onClose={() => setScannerVisible(false)} />
      <MobilePairHostModal
        visible={hostQrVisible}
        allowedCategories={getEnabledCategories(settings)}
        onPaired={() => void loadState()}
        onClose={() => setHostQrVisible(false)}
      />
      <VegaSyncEndpointRepairModal
        visible={Boolean(repairPeer)}
        peerDeviceId={repairPeer?.deviceId ?? null}
        peerName={repairPeer?.displayName ?? ''}
        currentEndpoint={repairPeer ? (settings.endpointHints[repairPeer.deviceId] ?? [])[0] || '' : ''}
        onUpdated={() => void loadState()}
        onClose={() => setRepairPeer(null)}
      />
      <VegaSyncMergePreviewModal
        visible={Boolean(previewPeer)}
        peerDeviceId={previewPeer?.deviceId ?? null}
        peerName={previewPeer?.displayName ?? ''}
        settings={settings}
        onConfirmSync={() => previewPeer && void handleSyncNow(previewPeer)}
        onClose={() => setPreviewPeer(null)}
      />
    </TVFocusGuide>
  );
}
