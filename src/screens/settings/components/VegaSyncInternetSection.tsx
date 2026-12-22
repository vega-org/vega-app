import React, {useEffect, useState} from 'react';
import {TextInput, View} from 'react-native';
import Button from '../../../components/ui/Button';
import SettingsSection from '../../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../../components/ui/SettingsSwitchRow';
import AppText from '../../../components/ui/Text';
import {
  formatByteCount,
  formatUsagePeriodKey,
  getMobileSyncRepository,
  resolveInternetSyncSettings,
  summarizeMonthlyUsage,
  type CategoryNetworkPolicy,
  type LanSyncSettings,
  type MonthlyUsageSummary,
} from '../../../lib/sync/v2';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface VegaSyncInternetSectionProps {
  settings: LanSyncSettings;
  refreshKey: number;
  onUpdateSettings: (next: LanSyncSettings) => void;
}

const NET_CYCLE: readonly CategoryNetworkPolicy[] = ['off', 'wifi_only', 'wifi_and_mobile'];
const NET_LABEL: Record<CategoryNetworkPolicy, string> = {
  off: 'Off',
  wifi_only: 'Wi-Fi only',
  wifi_and_mobile: 'Wi-Fi + mobile',
};

export function VegaSyncInternetSection({
  settings,
  refreshKey,
  onUpdateSettings,
}: VegaSyncInternetSectionProps) {
  const colors = useM3Colors();
  const internet = resolveInternetSyncSettings(settings.internet);
  const internetEnabled = settings.mode === 'lan_and_internet';
  const [signalInput, setSignalInput] = useState(internet.signalingUrl);
  const [stunInput, setStunInput] = useState(internet.stunUrls.join(', '));
  const [budgetInput, setBudgetInput] = useState(
    internet.mobileDataBudgetMb !== null ? String(internet.mobileDataBudgetMb) : '',
  );
  const [usageSummary, setUsageSummary] = useState<MonthlyUsageSummary | null>(null);

  useEffect(() => {
    setSignalInput(internet.signalingUrl);
    setStunInput(internet.stunUrls.join(', '));
    setBudgetInput(internet.mobileDataBudgetMb !== null ? String(internet.mobileDataBudgetMb) : '');
  }, [internet.mobileDataBudgetMb, internet.signalingUrl, internet.stunUrls.join(',')]);

  useEffect(() => {
    const repo = getMobileSyncRepository();
    if (!repo.listNetworkUsage) return;
    let active = true;
    void repo
      .listNetworkUsage(formatUsagePeriodKey())
      .then(rows => {
        if (active) setUsageSummary(summarizeMonthlyUsage(rows));
      })
      .catch(() => {
        if (active) setUsageSummary(null);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const inputStyle = {
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.onSurface,
    backgroundColor: colors.surfaceContainerLow,
  };

  const patchInternet = (patch: Partial<typeof internet>) => {
    onUpdateSettings({
      ...settings,
      internet: resolveInternetSyncSettings({...internet, ...patch}),
    });
  };

  const saveEndpoints = () => {
    const stunUrls = stunInput
      .split(',')
      .map(s => s.trim())
      .filter(s => /^stuns?:/i.test(s));
    const parsedBudget = budgetInput.trim() ? Number(budgetInput.trim()) : null;
    patchInternet({
      signalingUrl: signalInput.trim(),
      stunUrls,
      mobileDataBudgetMb:
        parsedBudget !== null && Number.isFinite(parsedBudget) && parsedBudget > 0
          ? Math.trunc(parsedBudget)
          : null,
    });
  };

  const cyclePolicy = (current: CategoryNetworkPolicy): CategoryNetworkPolicy => {
    const idx = NET_CYCLE.indexOf(current);
    return NET_CYCLE[(idx + 1) % NET_CYCLE.length];
  };

  return (
    <SettingsSection title="Optional Internet P2P Sync">
      <SettingsSwitchRow
        title="Allow internet P2P fallback"
        description="Syncs library metadata across Desktop ↔ Mobile and Mobile ↔ Mobile when away from home. File transfers stay on local Wi-Fi only."
        value={internetEnabled}
        onValueChange={enabled =>
          onUpdateSettings({
            ...settings,
            mode: enabled ? 'lan_and_internet' : settings.mode === 'off' ? 'off' : 'lan_only',
            syncWriterMode: 'builtin_lan',
          })
        }
      />
      <SettingsSwitchRow
        title="Allow relay for library only"
        description="When direct P2P fails, sync library metadata through TURN. File transfers never use internet P2P or mobile data."
        value={internet.relayPolicy === 'library_only'}
        divider
        onValueChange={enabled =>
          patchInternet({relayPolicy: enabled ? 'library_only' : 'off'})
        }
      />
      <View style={{padding: 16, gap: 10}}>
        <View style={{flexDirection: 'row', gap: 8, flexWrap: 'wrap'}}>
          <Button
            variant="outlined"
            onPress={() => patchInternet({historyNetwork: cyclePolicy(internet.historyNetwork)})}>
            {`History: ${NET_LABEL[internet.historyNetwork]}`}
          </Button>
          <Button
            variant="outlined"
            onPress={() => patchInternet({watchlistNetwork: cyclePolicy(internet.watchlistNetwork)})}>
            {`Library: ${NET_LABEL[internet.watchlistNetwork]}`}
          </Button>
        </View>
        <TextInput
          value={signalInput}
          onChangeText={setSignalInput}
          placeholder="Signaling URL (wss://your-worker.example)"
          placeholderTextColor={colors.onSurfaceVariant}
          autoCapitalize="none"
          autoCorrect={false}
          style={inputStyle}
        />
        <TextInput
          value={stunInput}
          onChangeText={setStunInput}
          placeholder="STUN URLs (comma-separated stun:...)"
          placeholderTextColor={colors.onSurfaceVariant}
          autoCapitalize="none"
          autoCorrect={false}
          style={inputStyle}
        />
        <TextInput
          value={budgetInput}
          onChangeText={setBudgetInput}
          placeholder="Monthly mobile data budget in MB (blank = unlimited)"
          placeholderTextColor={colors.onSurfaceVariant}
          keyboardType="numeric"
          style={inputStyle}
        />
        <View style={{flexDirection: 'row', justifyContent: 'flex-end'}}>
          <Button variant="filled" onPress={saveEndpoints}>
            Save P2P settings
          </Button>
        </View>
        {usageSummary && (
          <View style={{gap: 2, paddingTop: 4}}>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              {`This month (${usageSummary.periodKey}, resets ${usageSummary.resetDateUtc} UTC): ${formatByteCount(usageSummary.mobileBytes)} cellular / ${formatByteCount(usageSummary.totalBytes)} total`}
            </AppText>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              {`Library ↑${formatByteCount(usageSummary.librarySent)} ↓${formatByteCount(usageSummary.libraryReceived)} · Video ↑${formatByteCount(usageSummary.videoSent)} ↓${formatByteCount(usageSummary.videoReceived)} · Subtitles ↑${formatByteCount(usageSummary.subtitleSent)} ↓${formatByteCount(usageSummary.subtitleReceived)}`}
            </AppText>
          </View>
        )}
      </View>
    </SettingsSection>
  );
}
