import React, {useState} from 'react';
import {Platform, Share} from 'react-native';
import SettingsRow from '../../../components/ui/SettingsRow';
import SettingsSection from '../../../components/ui/SettingsSection';
import {
  buildRedactedSyncDiagnostics,
  exportV1CompatibilityHistory,
  formatUsagePeriodKey,
  getMobileSyncRepository,
  readLastBackgroundSyncSummary,
  type DeviceRecord,
  type LanSyncSettings,
} from '../../../lib/sync/v2';
import {showAppDialog} from '../../../lib/zustand/appDialogStore';
import {Toast} from '../../../platform/feedback';

interface VegaSyncDiagnosticsSectionProps {
  settings: LanSyncSettings;
  devices: DeviceRecord[];
}

export function VegaSyncDiagnosticsSection({
  settings,
  devices,
}: VegaSyncDiagnosticsSectionProps) {
  const [busy, setBusy] = useState(false);

  const handleShareDiagnostics = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const repo = getMobileSyncRepository();
      const [counts, pendingChanges, rejectedOps, transfers, usageRecords] = await Promise.all([
        repo.getLibraryCounts(),
        repo.countPendingChanges ? repo.countPendingChanges() : Promise.resolve(0),
        repo.listRejectedOps ? repo.listRejectedOps() : Promise.resolve([]),
        repo.listTransfers ? repo.listTransfers() : Promise.resolve([]),
        repo.listNetworkUsage ? repo.listNetworkUsage(formatUsagePeriodKey()) : Promise.resolve([]),
      ]);
      const report = buildRedactedSyncDiagnostics({
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        settings,
        devices,
        counts,
        pendingChanges,
        rejectedOps,
        transfers,
        usageRecords,
        lastBackgroundSync: readLastBackgroundSyncSummary(),
      });
      await Share.share({
        title: 'Vega Sync Diagnostics (Redacted)',
        message: JSON.stringify(report, null, 2),
      });
    } catch (err) {
      Toast.show(err instanceof Error ? err.message : 'Could not export diagnostics', Toast.SHORT);
    } finally {
      setBusy(false);
    }
  };

  const handleV1CompatExport = () => {
    showAppDialog({
      title: 'Export V1 compatibility history?',
      message:
        'Legacy V1 sync keeps only the newest 50 history entries. Your local V2 database will not be modified or truncated.',
      actions: [
        {label: 'Cancel'},
        {
          label: 'Export',
          onPress: async () => {
            if (busy) return;
            setBusy(true);
            try {
              const exported = await exportV1CompatibilityHistory(getMobileSyncRepository());
              await Share.share({
                title: 'Vega Sync V1 Compatibility Export',
                message: JSON.stringify(exported, null, 2),
              });
              Toast.show(
                `Exported ${exported.exportedCount} of ${exported.totalHistoryInV2} history items`,
                Toast.LONG,
              );
            } catch (err) {
              Toast.show(err instanceof Error ? err.message : 'Export failed', Toast.SHORT);
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    });
  };

  return (
    <SettingsSection title="Diagnostics & Rollback">
      <SettingsRow
        title="Share redacted diagnostics"
        description="Protocol version, counts, transfer states, and pause codes. Excludes titles, URLs, paths, keys, and device IDs."
        icon="clipboard-pulse-outline"
        divider
        onPress={() => void handleShareDiagnostics()}
      />
      <SettingsRow
        title="V1 compatibility export (50-item cap)"
        description="Export newest 50 history items before downgrading. Never modifies your V2 database."
        icon="export-variant"
        divider={false}
        onPress={handleV1CompatExport}
      />
    </SettingsSection>
  );
}
