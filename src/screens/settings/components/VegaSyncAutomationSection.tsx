import React, {useMemo, useState} from 'react';
import {Platform, View} from 'react-native';
import Button from '../../../components/ui/Button';
import SettingsSection from '../../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../../components/ui/SettingsSwitchRow';
import AppText from '../../../components/ui/Text';
import {
  filterAutoTransferCandidates,
  formatByteCount,
  getMobileSyncLifecycleController,
  getMobileSyncRepository,
  getMobileTransferEngine,
  resolveFileTransferSettings,
  type AutoTransferDirection,
  type AutoTransferScope,
  type DeviceRecord,
  type FileTransferSettings,
  type LanSyncSettings,
  type TransferSelectionMode,
} from '../../../lib/sync/v2';
import {isTV} from '../../../lib/tv';
import {showAppDialog} from '../../../lib/zustand/appDialogStore';
import {Toast} from '../../../platform/feedback';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {VegaSyncShowPickerModal} from './VegaSyncShowPickerModal';

interface Props {
  settings: LanSyncSettings;
  devices: DeviceRecord[];
  onUpdateSettings: (next: LanSyncSettings) => void;
}

const SELECTION_OPTIONS: Array<{value: TransferSelectionMode; label: string}> = [
  {value: 'off', label: 'Off'},
  {value: 'manual', label: 'Manual'},
  {value: 'automatic', label: 'Automatic'},
];

const DIRECTION_OPTIONS: Array<{value: AutoTransferDirection; label: string}> = [
  {value: 'to_phone', label: 'To phone'},
  {value: 'to_desktop', label: 'To desktop'},
  {value: 'both', label: 'Both'},
];

const BUDGET_OPTIONS: Array<{value: number | null; label: string}> = [
  {value: null, label: 'Unlimited'},
  {value: 5 * 1024, label: '5 GB'},
  {value: 10 * 1024, label: '10 GB'},
  {value: 25 * 1024, label: '25 GB'},
  {value: 50 * 1024, label: '50 GB'},
];

export const VegaSyncAutomationSection: React.FC<Props> = ({
  settings,
  devices,
  onUpdateSettings,
}) => {
  const colors = useM3Colors();
  const transfer = resolveFileTransferSettings(settings.fileTransfer);
  const [checkingScope, setCheckingScope] = useState(false);
  const [selectedPeerId, setSelectedPeerId] = useState<string | null>(null);
  const [showPickerOpen, setShowPickerOpen] = useState(false);
  const [availableShows, setAvailableShows] = useState<string[]>([]);

  const trustedPeers = useMemo(
    () => devices.filter(d => d.pairingState === 'trusted'),
    [devices],
  );
  const activePeer =
    trustedPeers.find(d => d.deviceId === selectedPeerId) ?? trustedPeers[0] ?? null;

  const updatePolicy = (patch: Partial<FileTransferSettings>) => {
    const next: LanSyncSettings = {
      ...settings,
      fileTransfer: {...transfer, ...patch},
    };
    onUpdateSettings(next);
    void getMobileSyncLifecycleController()
      .syncBackgroundSchedule()
      .catch(err => Toast.show(err instanceof Error ? err.message : 'Could not update background schedule', Toast.SHORT));
  };

  const handleSelectionMode = (mode: TransferSelectionMode) => {
    if (mode === 'automatic' && transfer.selectionMode !== 'automatic') {
      updatePolicy({
        selectionMode: 'automatic',
        autoEnabledAtMs: transfer.autoEnabledAtMs ?? Date.now(),
      });
      return;
    }
    updatePolicy({selectionMode: mode});
  };

  const openShowPicker = async () => {
    const names = new Set<string>(transfer.autoSelectedShows);
    try {
      const local = await getMobileSyncRepository().listAvailableLocalAssets();
      for (const entry of local) {
        if (!entry.asset.isSubtitle) names.add(entry.asset.showName || entry.asset.title);
      }
      if (activePeer && (transfer.autoDirection === 'to_phone' || transfer.autoDirection === 'both')) {
        const remote = await getMobileTransferEngine().listRemoteFiles(activePeer.deviceId).catch(() => []);
        for (const r of remote) {
          if (!r.isSubtitle) names.add(r.showName || r.title);
        }
      }
    } catch {
      // Allow manual entry even if peer is offline.
    }
    setAvailableShows([...names]);
    setShowPickerOpen(true);
  };

  const handleScopeChange = async (scope: AutoTransferScope) => {
    if (scope === 'future_only') {
      updatePolicy({autoScope: 'future_only', autoEnabledAtMs: Date.now()});
      return;
    }
    if (scope === 'selected_shows') {
      await openShowPicker();
      return;
    }
    if (checkingScope) return;
    setCheckingScope(true);
    try {
      let pendingCount = 0;
      let pendingBytes = 0;
      const previewSettings = {...transfer, autoScope: 'all_existing' as const};
      if (activePeer && (transfer.autoDirection === 'to_phone' || transfer.autoDirection === 'both')) {
        const remote = await getMobileTransferEngine().listRemoteFiles(activePeer.deviceId);
        const filtered = filterAutoTransferCandidates(remote, previewSettings);
        pendingCount += filtered.eligible.length;
        pendingBytes += filtered.totalBytes;
      }
      if (transfer.autoDirection === 'to_desktop' || transfer.autoDirection === 'both') {
        const local = await getMobileSyncRepository().listAvailableLocalAssets();
        const filtered = filterAutoTransferCandidates(
          local.map(item => ({
            ...item.asset,
            localStatus: 'available' as const,
            suppressedAutoDownload: Boolean(item.localFile?.suppressedAutoDownload),
          })),
          previewSettings,
        );
        pendingCount += filtered.eligible.length;
        pendingBytes += filtered.totalBytes;
      }
      showAppDialog({
        title: 'Include all existing downloads?',
        message: `Up to ${pendingCount} video${pendingCount === 1 ? '' : 's'} (${formatByteCount(pendingBytes)}) will be queued according to your rules.`,
        actions: [
          {label: 'Cancel'},
          {label: 'Enable', onPress: () => updatePolicy({autoScope: 'all_existing', autoEnabledAtMs: null})},
        ],
      });
    } catch (err) {
      Toast.show(err instanceof Error ? err.message : 'Could not calculate pending download size', Toast.LONG);
    } finally {
      setCheckingScope(false);
    }
  };

  const renderPills = <T extends string | number | null>(
    options: Array<{value: T; label: string}>,
    selected: T,
    onSelect: (value: T) => void,
    disabled = false,
  ) => (
    <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8}}>
      {options.map(opt => (
        <Button
          key={String(opt.value)}
          variant={opt.value === selected ? 'filled' : 'outlined'}
          disabled={disabled}
          onPress={() => onSelect(opt.value)}>
          {opt.label}
        </Button>
      ))}
    </View>
  );

  return (
    <>
      <SettingsSection title="Automation & power">
        {trustedPeers.length > 1 && (
          <View style={{padding: 16, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant}}>
            <AppText role="titleSmall" style={{color: colors.onSurface}}>Preview desktop</AppText>
            {renderPills(
              trustedPeers.map(d => ({value: d.deviceId, label: d.displayName})),
              activePeer?.deviceId ?? null,
              id => setSelectedPeerId(id),
            )}
          </View>
        )}
        <View style={{padding: 16, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant}}>
          <AppText role="titleSmall" style={{color: colors.onSurface}}>Download transfer mode</AppText>
          {renderPills(SELECTION_OPTIONS, transfer.selectionMode, handleSelectionMode)}
        </View>
        {transfer.selectionMode === 'automatic' && (
          <>
            <View style={{padding: 16, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant}}>
              <AppText role="titleSmall" style={{color: colors.onSurface}}>Automatic direction</AppText>
              {renderPills(DIRECTION_OPTIONS, transfer.autoDirection, val => updatePolicy({autoDirection: val}))}
            </View>
            <View style={{padding: 16, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant}}>
              <AppText role="titleSmall" style={{color: colors.onSurface}}>Automatic scope</AppText>
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 2}}>
                {transfer.autoScope === 'selected_shows'
                  ? `Selected shows (${transfer.autoSelectedShows.length})`
                  : 'Deleted local copies stay suppressed automatically.'}
              </AppText>
              {renderPills<AutoTransferScope>(
                [
                  {value: 'future_only', label: 'Future only'},
                  {value: 'selected_shows', label: 'Selected shows'},
                  {value: 'all_existing', label: checkingScope ? 'Checking...' : 'All existing'},
                ],
                transfer.autoScope,
                scope => void handleScopeChange(scope),
                checkingScope,
              )}
            </View>
            <SettingsSwitchRow title="Require charging" description="Only run automatic file transfers while plugged in" value={transfer.requireChargingForAuto} onValueChange={val => updatePolicy({requireChargingForAuto: val})} />
            <SettingsSwitchRow title="Pause in Battery Saver" description="Hold automatic transfers when Low Power mode is active" value={transfer.pauseOnBatterySaver} onValueChange={val => updatePolicy({pauseOnBatterySaver: val})} />
          </>
        )}
        <View style={{padding: 16, borderBottomWidth: 1, borderBottomColor: colors.outlineVariant}}>
          <AppText role="titleSmall" style={{color: colors.onSurface}}>Local storage budget</AppText>
          {renderPills(BUDGET_OPTIONS, transfer.maxStorageBudgetMb, val => updatePolicy({maxStorageBudgetMb: val}))}
        </View>
        <SettingsSwitchRow
          title="Background sync"
          description={Platform.OS === 'ios' ? 'iOS resumes when the app is opened' : isTV ? 'Runs while Vega TV is active' : `WorkManager every ${transfer.backgroundIntervalMinutes} min on Android`}
          value={transfer.backgroundSyncEnabled}
          divider={false}
          onValueChange={val => updatePolicy({backgroundSyncEnabled: val})}
        />
      </SettingsSection>
      <VegaSyncShowPickerModal
        visible={showPickerOpen}
        availableShows={availableShows}
        selectedShows={transfer.autoSelectedShows}
        onSave={selected => {
          setShowPickerOpen(false);
          updatePolicy({autoScope: 'selected_shows', autoSelectedShows: selected});
        }}
        onClose={() => setShowPickerOpen(false)}
      />
    </>
  );
};
