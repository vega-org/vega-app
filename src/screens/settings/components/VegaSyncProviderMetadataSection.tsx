import React, {useCallback, useEffect, useState} from 'react';
import {View} from 'react-native';
import SettingsSection from '../../../components/ui/SettingsSection';
import AppText from '../../../components/ui/Text';
import {getMobileSyncRepository, type ProviderStateRecord} from '../../../lib/sync/v2';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface Props {
  enabled: boolean;
  refreshKey?: number;
}

export const VegaSyncProviderMetadataSection: React.FC<Props> = ({enabled, refreshKey}) => {
  const colors = useM3Colors();
  const [rows, setRows] = useState<ProviderStateRecord[]>([]);

  const load = useCallback(async () => {
    if (!enabled) {
      setRows([]);
      return;
    }
    try {
      setRows(await getMobileSyncRepository().readProviderStates());
    } catch {
      setRows([]);
    }
  }, [enabled]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  if (!enabled) return null;

  return (
    <SettingsSection title="Synced provider status (read-only)">
      <View style={{padding: 16, gap: 4}}>
        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
          Reference only: author, provider ID, and installed status reported by paired devices.
          Sync never adds sources or installs or removes providers.
        </AppText>
      </View>
      {rows.length === 0 ? (
        <View style={{paddingHorizontal: 16, paddingBottom: 16}}>
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            No provider status metadata synced yet.
          </AppText>
        </View>
      ) : (
        rows.map((row, idx) => (
          <View
            key={`${row.sourceAuthor}::${row.providerValue}`}
            style={{
              paddingHorizontal: 16,
              paddingVertical: 12,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              borderTopWidth: idx === 0 ? 1 : 0,
              borderBottomWidth: idx < rows.length - 1 ? 1 : 0,
              borderColor: colors.outlineVariant,
            }}>
            <View style={{flex: 1, paddingRight: 8}}>
              <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                {row.providerValue}
              </AppText>
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                {row.sourceAuthor}
              </AppText>
            </View>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              {row.installed ? 'Installed' : 'Uninstalled'}
            </AppText>
          </View>
        ))
      )}
    </SettingsSection>
  );
};
