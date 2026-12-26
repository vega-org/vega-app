import React, {useCallback, useEffect, useState} from 'react';
import {Modal, ScrollView, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  getDevices,
  getSessions,
  renameDevice,
  revokeDevice,
  revokeOtherSessions,
} from '../../lib/account/apiClient';
import {updateAccountSessionMeta} from '../../lib/account/secureStore';
import useSyncStateStore from '../../lib/account/syncStateStore';
import type {DeviceInfo, SessionInfo} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusGuide} from '../tv';
import Button from '../ui/Button';
import AppText from '../ui/Text';

interface Props {
  visible: boolean;
  onClose: () => void;
}

export default function DevicesSessionsModal({visible, onClose}: Props) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const scopeKey = useSyncStateStore(s => s.scopeKey);
  const currentDevice = useSyncStateStore(s => s.device);

  const [devices, setDevices] = useState<DeviceInfo[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [nameInput, setNameInput] = useState(currentDevice?.name ?? '');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!scopeKey) return;
    setLoading(true);
    setMessage(null);
    const [devRes, sesRes] = await Promise.allSettled([
      getDevices(scopeKey),
      getSessions(scopeKey),
    ]);
    if (devRes.status === 'fulfilled') setDevices(devRes.value.devices ?? []);
    if (sesRes.status === 'fulfilled') setSessions(sesRes.value.sessions ?? []);
    setLoading(false);
  }, [scopeKey]);

  useEffect(() => {
    if (!visible) return;
    setNameInput(currentDevice?.name ?? '');
    void load();
  }, [visible, currentDevice?.name, load]);

  const handleRename = async () => {
    if (!scopeKey || !currentDevice?.id || !nameInput.trim()) return;
    const clean = nameInput.trim();
    const res = await renameDevice(currentDevice.id, clean, scopeKey).catch(() => null);
    if (!res) {
      setMessage('Could not rename device.');
      return;
    }
    updateAccountSessionMeta(scopeKey, {deviceName: clean});
    useSyncStateStore.getState().setSessionSlice({
      device: {...currentDevice, name: clean},
    });
    setMessage('Device renamed.');
    void load();
  };

  const handleRevokeDevice = async (deviceId: string) => {
    if (!scopeKey) return;
    await revokeDevice(deviceId, scopeKey).catch(() => {});
    void load();
  };

  const handleRevokeOthers = async () => {
    if (!scopeKey) return;
    await revokeOtherSessions(scopeKey).catch(() => {});
    setMessage('Signed out of other sessions.');
    void load();
  };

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
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <AppText role="titleLarge" style={{color: colors.onSurface, marginBottom: 14}}>
              Devices & sessions
            </AppText>

            {currentDevice ? (
              <View style={{marginBottom: 16, gap: 8}}>
                <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                  This device name
                </AppText>
                <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
                  <TextInput
                    value={nameInput}
                    onChangeText={setNameInput}
                    maxLength={100}
                    placeholderTextColor={colors.onSurfaceVariant}
                    style={{
                      flex: 1,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: colors.outlineVariant,
                      backgroundColor: colors.surfaceContainer,
                      color: colors.onSurface,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                    }}
                  />
                  <Button variant="tonal" onPress={() => void handleRename()}>
                    Rename
                  </Button>
                </View>
              </View>
            ) : null}

            {message ? (
              <AppText role="bodySmall" style={{color: colors.primary, marginBottom: 10}}>
                {message}
              </AppText>
            ) : null}

            <AppText role="labelLarge" style={{color: colors.onSurfaceVariant, marginBottom: 8}}>
              {loading ? 'Loading devices...' : `Devices (${devices.length})`}
            </AppText>
            <View style={{gap: 8, marginBottom: 16}}>
              {devices.map(dev => (
                <View
                  key={dev.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 12,
                    borderRadius: 12,
                    backgroundColor: colors.surfaceContainer,
                  }}>
                  <View style={{flex: 1, paddingRight: 8}}>
                    <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                      {`${dev.name}${dev.current ? ' (This device)' : ''}`}
                    </AppText>
                    <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                      {dev.platform}
                    </AppText>
                  </View>
                  {!dev.current ? (
                    <Button variant="text" onPress={() => void handleRevokeDevice(dev.id)}>
                      Revoke
                    </Button>
                  ) : null}
                </View>
              ))}
            </View>

            <AppText role="labelLarge" style={{color: colors.onSurfaceVariant, marginBottom: 8}}>
              {`Active sessions (${sessions.length})`}
            </AppText>
            <Button variant="tonal" onPress={() => void handleRevokeOthers()}>
              Sign out other sessions
            </Button>

            <View style={{flexDirection: 'row', justifyContent: 'flex-end', marginTop: 16}}>
              <Button onPress={onClose}>Close</Button>
            </View>
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
