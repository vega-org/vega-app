import React, {useEffect, useRef, useState} from 'react';
import {
  AppState,
  Linking,
  ScrollView,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {CameraView, useCameraPermissions} from 'expo-camera';
import Button from '../../../components/ui/Button';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {buildPairingUri} from '../../../lib/sync/v2/lanCrypto';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface SyncQrScannerModalProps {
  visible: boolean;
  onScan: (uri: string) => void;
  onClose: () => void;
}

type PairInputMode = 'scan' | 'manual';

export function SyncQrScannerModal({
  visible,
  onScan,
  onClose,
}: SyncQrScannerModalProps) {
  const colors = useM3Colors();
  const {width, height} = useWindowDimensions();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const scanned = useRef(false);
  const [mode, setMode] = useState<PairInputMode>('scan');
  const [cameraError, setCameraError] = useState(false);
  const [permissionBlocked, setPermissionBlocked] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [manualUri, setManualUri] = useState('');
  const [manualAddress, setManualAddress] = useState('');
  const [manualInviteId, setManualInviteId] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [manualDesktopId, setManualDesktopId] = useState('');
  const [manualFingerprint, setManualFingerprint] = useState('');
  const [manualTlsPin, setManualTlsPin] = useState('');
  const [manualError, setManualError] = useState('');

  useEffect(() => {
    if (visible) {
      scanned.current = false;
      setMode('scan');
      setManualUri('');
      setManualAddress('');
      setManualInviteId('');
      setManualSecret('');
      setManualDesktopId('');
      setManualFingerprint('');
      setManualTlsPin('');
      setManualError('');
    }
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') {
        setPermissionBlocked(false);
        void getPermission();
      }
    });
    return () => subscription.remove();
  }, [getPermission, visible]);

  if (!visible) return null;

  const inputStyle = {
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.onSurface,
    backgroundColor: colors.surfaceContainerLow,
  };

  const askForCamera = async () => {
    if (requesting) return;
    setRequesting(true);
    try {
      const result = await requestPermission();
      setPermissionBlocked(!result.granted && !result.canAskAgain);
    } catch {
      setCameraError(true);
    } finally {
      setRequesting(false);
    }
  };

  const submitManual = () => {
    if (mode === 'scan') {
      const trimmed = manualUri.trim();
      if (!/^vega-sync:\/\/pair\?/i.test(trimmed)) {
        setManualError('Paste a valid vega-sync://pair?... code from Desktop.');
        return;
      }
      setManualError('');
      onScan(trimmed);
      return;
    }

    const address = manualAddress.trim().replace(/\/+$/, '');
    const inviteId = manualInviteId.trim();
    const inviteSecret = manualSecret.trim();
    const desktopDeviceId = manualDesktopId.trim();
    const desktopFingerprint = manualFingerprint.trim();
    const tlsFingerprint = manualTlsPin.trim().toLowerCase();
    if (!address || !inviteId || !inviteSecret || !desktopDeviceId || !desktopFingerprint || !tlsFingerprint) {
      setManualError('Fill in all six fields from Vega Desktop.');
      return;
    }
    if (!/^https:\/\//i.test(address)) {
      setManualError('Address must start with https://.');
      return;
    }
    if (!/^[0-9a-f]{64}$/.test(tlsFingerprint)) {
      setManualError('TLS Pin must be 64 hexadecimal characters.');
      return;
    }
    setManualError('');
    const uri = buildPairingUri({
      inviteId,
      inviteSecret,
      desktopDeviceId,
      desktopFingerprint,
      desktopName: 'Vega Desktop',
      endpoints: [address],
      expiresAtMs: Date.now() + 120_000,
      tlsFingerprint,
    });
    onScan(uri);
  };

  const canSubmit =
    mode === 'scan'
      ? Boolean(manualUri.trim())
      : Boolean(
          manualAddress.trim() &&
            manualInviteId.trim() &&
            manualSecret.trim() &&
            manualDesktopId.trim() &&
            manualFingerprint.trim() &&
            manualTlsPin.trim(),
        );

  return (
    <MaterialDialogSurface
      visible={visible}
      onDismiss={onClose}
      style={{width: Math.min(360, width - 40), maxHeight: height - 48}}>
      <ScrollView contentContainerStyle={{gap: 14}} keyboardShouldPersistTaps="handled">
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          Pair with Desktop
        </AppText>

        <View style={{flexDirection: 'row', gap: 8}}>
          <Button
            variant={mode === 'scan' ? 'filled' : 'outlined'}
            style={{flex: 1}}
            onPress={() => {
              setMode('scan');
              setManualError('');
            }}>
            Scan / Paste
          </Button>
          <Button
            variant={mode === 'manual' ? 'filled' : 'outlined'}
            style={{flex: 1}}
            onPress={() => {
              setMode('manual');
              setManualError('');
            }}>
            Manual entry
          </Button>
        </View>

        {mode === 'scan' ? (
          <>
            {cameraError ? (
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
                Camera unavailable. Paste the pairing code copied from Vega Desktop below.
              </AppText>
            ) : permission?.granted ? (
              <CameraView
                style={{
                  height: Math.min(240, height * 0.34),
                  width: '100%',
                  borderRadius: 16,
                  overflow: 'hidden',
                }}
                facing="back"
                onMountError={() => setCameraError(true)}
                barcodeScannerSettings={{barcodeTypes: ['qr']}}
                onBarcodeScanned={({data}) => {
                  if (!scanned.current && /^vega-sync:\/\/pair\?/i.test(data)) {
                    scanned.current = true;
                    onScan(data);
                  }
                }}
              />
            ) : (
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
                {!permission
                  ? 'Checking camera access...'
                  : permissionBlocked
                    ? 'Camera permission is blocked. Enable it in Settings or paste the pairing code below.'
                    : 'Allow camera access to scan the Desktop QR code, or paste the pairing code below.'}
              </AppText>
            )}

            <TextInput
              value={manualUri}
              onChangeText={val => {
                setManualUri(val);
                if (manualError) setManualError('');
              }}
              placeholder="vega-sync://pair?..."
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
          </>
        ) : (
          <View style={{gap: 8}}>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
              Enter the pairing details displayed beneath the QR code on Vega Desktop.
            </AppText>
            <TextInput
              value={manualAddress}
              onChangeText={val => {
                setManualAddress(val);
                if (manualError) setManualError('');
              }}
              placeholder="Address (e.g. https://192.168.1.10:47832)"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
            <TextInput
              value={manualInviteId}
              onChangeText={val => {
                setManualInviteId(val);
                if (manualError) setManualError('');
              }}
              placeholder="Invite ID"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
            <TextInput
              value={manualSecret}
              onChangeText={val => {
                setManualSecret(val);
                if (manualError) setManualError('');
              }}
              placeholder="Secret"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
            <TextInput
              value={manualDesktopId}
              onChangeText={val => {
                setManualDesktopId(val);
                if (manualError) setManualError('');
              }}
              placeholder="Desktop ID"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
            <TextInput
              value={manualFingerprint}
              onChangeText={val => {
                setManualFingerprint(val);
                if (manualError) setManualError('');
              }}
              placeholder="Fingerprint"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
            <TextInput
              value={manualTlsPin}
              onChangeText={val => {
                setManualTlsPin(val);
                if (manualError) setManualError('');
              }}
              placeholder="TLS Pin (64 hex chars)"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
          </View>
        )}

        {Boolean(manualError) && (
          <AppText role="bodySmall" style={{color: colors.error}}>
            {manualError}
          </AppText>
        )}

        <View style={{flexDirection: 'row', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap'}}>
          <Button variant="text" onPress={onClose}>
            Cancel
          </Button>
          {mode === 'scan' && !cameraError && permission && !permission.granted && (
            <Button
              variant="text"
              disabled={requesting}
              onPress={() => {
                if (permissionBlocked) void Linking.openSettings();
                else void askForCamera();
              }}>
              {permissionBlocked ? 'Open settings' : 'Allow camera'}
            </Button>
          )}
          <Button onPress={submitManual} disabled={!canSubmit}>
            Pair
          </Button>
        </View>
      </ScrollView>
    </MaterialDialogSurface>
  );
}
