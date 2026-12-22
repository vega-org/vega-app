import React, {useState} from 'react';
import {ActivityIndicator, NativeModules, TextInput, useWindowDimensions, View} from 'react-native';
import Button from '../../../components/ui/Button';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {getMobileLanCoordinator} from '../../../lib/sync/v2';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface VegaSyncEndpointRepairModalProps {
  visible: boolean;
  peerDeviceId: string | null;
  peerName: string;
  currentEndpoint: string;
  onUpdated: (endpoint: string) => void;
  onClose: () => void;
}

export function VegaSyncEndpointRepairModal({
  visible,
  peerDeviceId,
  peerName,
  currentEndpoint,
  onUpdated,
  onClose,
}: VegaSyncEndpointRepairModalProps) {
  const colors = useM3Colors();
  const {width} = useWindowDimensions();
  const [endpointInput, setEndpointInput] = useState(currentEndpoint);
  const [busy, setBusy] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [error, setError] = useState('');

  React.useEffect(() => {
    if (visible) {
      setEndpointInput(currentEndpoint);
      setError('');
    }
  }, [currentEndpoint, visible]);

  if (!visible || !peerDeviceId) return null;

  const handleDiscover = async () => {
    setDiscovering(true);
    setError('');
    try {
      const mod = NativeModules?.VegaSyncStorage;
      if (typeof mod?.discoverLanSyncPeers !== 'function') {
        throw new Error('LAN discovery is not available on this platform');
      }
      const peers = (await mod.discoverLanSyncPeers(2000)) as Array<{
        deviceId?: string;
        endpoints?: string[];
      }>;
      const match = Array.isArray(peers) ? peers.find(p => p.deviceId === peerDeviceId) : undefined;
      const found = match?.endpoints?.[0];
      if (!found) {
        throw new Error(`Could not find ${peerName} on this Wi-Fi network`);
      }
      setEndpointInput(found);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Discovery failed');
    } finally {
      setDiscovering(false);
    }
  };

  const handleSave = async () => {
    const trimmed = endpointInput.trim();
    if (!trimmed) {
      setError('Enter the desktop LAN address (e.g. https://192.168.1.5:47832)');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await getMobileLanCoordinator().repairPeerEndpoint(peerDeviceId, trimmed);
      onUpdated(result.endpoint);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify desktop at that address');
    } finally {
      setBusy(false);
    }
  };

  return (
    <MaterialDialogSurface visible={visible} onDismiss={onClose} style={{width: Math.min(360, width - 40)}}>
      <View style={{gap: 12}}>
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          {`Update address for ${peerName}`}
        </AppText>
        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
          Verify the new local Wi-Fi address when your desktop IP address changes.
        </AppText>
        <TextInput
          value={endpointInput}
          onChangeText={val => {
            setEndpointInput(val);
            if (error) setError('');
          }}
          placeholder="https://192.168.1.5:47832"
          placeholderTextColor={colors.onSurfaceVariant}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: 12,
            paddingHorizontal: 12,
            paddingVertical: 10,
            color: colors.onSurface,
            backgroundColor: colors.surfaceContainerLow,
          }}
        />
        {Boolean(error) && (
          <AppText role="bodySmall" style={{color: colors.error}}>
            {error}
          </AppText>
        )}
        <View style={{flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'}}>
          <Button variant="text" disabled={discovering || busy} onPress={() => void handleDiscover()}>
            {discovering ? 'Searching...' : 'Auto-find'}
          </Button>
          {(discovering || busy) && <ActivityIndicator size="small" color={colors.primary} />}
          <View style={{flexDirection: 'row', gap: 8}}>
            <Button variant="text" onPress={onClose}>
              Cancel
            </Button>
            <Button disabled={busy || !endpointInput.trim()} onPress={() => void handleSave()}>
              Verify & Save
            </Button>
          </View>
        </View>
      </View>
    </MaterialDialogSurface>
  );
}
