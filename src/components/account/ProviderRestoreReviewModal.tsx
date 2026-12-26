import React, {useEffect, useState} from 'react';
import {Modal, ScrollView, Switch, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {accountSyncEngine} from '../../lib/account/syncEngine';
import useSyncStateStore from '../../lib/account/syncStateStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import {getSwitchColors} from '../ui/switchColors';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function ProviderRestoreReviewModal({visible, onClose}: Props) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const sources = useSyncStateStore(s => s.pendingProviderInventory.sources);
  const providers = useSyncStateStore(s => s.pendingProviderInventory.providers);

  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [selectedProviders, setSelectedProviders] = useState<string[]>([]);
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [resultText, setResultText] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setSelectedSources([]);
    setSelectedProviders([]);
    setConfirmed(false);
    setResultText(null);
  }, [visible, sources, providers]);

  const toggleSource = (id: string) => {
    setSelectedSources(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const toggleProvider = (id: string) => {
    setSelectedProviders(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleRestore = async () => {
    if (!confirmed) return;
    setRunning(true);
    setResultText(null);
    const res = await accountSyncEngine.restoreSelectedProvidersAndSources({
      sourceRecordIds: selectedSources,
      providerRecordIds: selectedProviders,
    });
    setRunning(false);
    setConfirmed(false);
    const parts = [
      `Sources added: ${res.sourcesAdded.length}`,
      `Providers installed: ${res.providersInstalled.length}`,
    ];
    if (res.sourcesFailed.length || res.providersFailed.length) {
      parts.push(`Failed: ${res.sourcesFailed.length + res.providersFailed.length}`);
    }
    setResultText(parts.join(' • '));
  };

  const nothingSelected = selectedSources.length === 0 && selectedProviders.length === 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end'}}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: 20,
            paddingHorizontal: 20,
            paddingBottom: Math.max(20, insets.bottom + 12),
            maxHeight: '88%',
          }}>
          <ScrollView showsVerticalScrollIndicator={false}>
            <AppText role="titleLarge" style={{color: colors.onSurface}}>
              Review cloud sources & providers
            </AppText>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 4, marginBottom: 14}}>
              Syncing never installs providers automatically. Existing sources and providers on this
              device are preserved.
            </AppText>

            {sources.length === 0 && providers.length === 0 ? (
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant, marginVertical: 20}}>
                No pending sources or providers in cloud inventory.
              </AppText>
            ) : null}

            {sources.length > 0 ? (
              <View style={{marginBottom: 16, gap: 8}}>
                <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                  Sources ({sources.length})
                </AppText>
                {sources.map(src => {
                  const checked = selectedSources.includes(src.recordId);
                  return (
                    <TVFocusable
                      key={src.recordId}
                      borderRadius={12}
                      onPress={() => !running && !src.alreadyConfigured && toggleSource(src.recordId)}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        backgroundColor: colors.surfaceContainer,
                        borderWidth: 1,
                        borderColor: checked ? colors.primary : colors.outlineVariant,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}>
                      <Switch
                        disabled={running || src.alreadyConfigured}
                        value={checked}
                        onValueChange={() => toggleSource(src.recordId)}
                        {...getSwitchColors(colors, checked)}
                      />
                      <View style={{flex: 1}}>
                        <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                          {src.displayName} ({src.author})
                        </AppText>
                        <AppText
                          role="bodySmall"
                          numberOfLines={1}
                          style={{color: colors.onSurfaceVariant}}>
                          {src.manifestUrl}
                        </AppText>
                      </View>
                    </TVFocusable>
                  );
                })}
              </View>
            ) : null}

            {providers.length > 0 ? (
              <View style={{marginBottom: 16, gap: 8}}>
                <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                  Providers ({providers.length})
                </AppText>
                {providers.map(prov => {
                  const checked = selectedProviders.includes(prov.recordId);
                  return (
                    <TVFocusable
                      key={prov.recordId}
                      borderRadius={12}
                      onPress={() => !running && !prov.alreadyInstalled && toggleProvider(prov.recordId)}
                      style={{
                        padding: 12,
                        borderRadius: 12,
                        backgroundColor: colors.surfaceContainer,
                        borderWidth: 1,
                        borderColor: checked ? colors.primary : colors.outlineVariant,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}>
                      <Switch
                        disabled={running || prov.alreadyInstalled}
                        value={checked}
                        onValueChange={() => toggleProvider(prov.recordId)}
                        {...getSwitchColors(colors, checked)}
                      />
                      <View style={{flex: 1}}>
                        <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                          {prov.displayName || prov.providerValue}
                        </AppText>
                        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                          {`${prov.sourceRef}${prov.versionHint ? ` • v${prov.versionHint}` : ''}${prov.enabled ? '' : ' • disabled'}`}
                        </AppText>
                      </View>
                    </TVFocusable>
                  );
                })}
              </View>
            ) : null}

            {sources.length > 0 || providers.length > 0 ? (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10,
                  padding: 12,
                  borderRadius: 12,
                  backgroundColor: colors.surfaceContainer,
                  marginBottom: 14,
                }}>
                <Switch
                  value={confirmed}
                  onValueChange={setConfirmed}
                  {...getSwitchColors(colors, confirmed)}
                />
                <AppText role="bodySmall" style={{color: colors.onSurface, flex: 1}}>
                  Restore selected sources and providers on this device
                </AppText>
              </View>
            ) : null}

            {resultText ? (
              <AppText role="bodyMedium" style={{color: colors.primary, marginBottom: 12}}>
                {resultText}
              </AppText>
            ) : null}

            <View style={{flexDirection: 'row', gap: 10}}>
              <View style={{flex: 1}}>
                <AccountActionButton label="Close" variant="tonal" disabled={running} onPress={onClose} />
              </View>
              <View style={{flex: 1}}>
                <AccountActionButton
                  label={running ? 'Restoring…' : 'Restore'}
                  loading={running}
                  disabled={!confirmed || nothingSelected}
                  onPress={() => {
                    void handleRestore();
                  }}
                />
              </View>
            </View>
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
