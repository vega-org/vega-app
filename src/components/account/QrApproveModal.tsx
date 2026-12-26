import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {CameraView, useCameraPermissions} from 'expo-camera';
import qrcode from 'qrcode-generator';
import React, {useEffect, useMemo, useState} from 'react';
import {Clipboard, Linking, Modal, ScrollView, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import Svg, {Path, Rect} from 'react-native-svg';
import {approveDeviceGrant, denyDeviceGrant} from '../../lib/account/apiClient';
import {parseQrActivationPayload} from '../../lib/account/authFlow';
import type {DeviceGrantStartResponse} from '../../lib/account/types';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

function QrSvg({value, size = 190}: {value: string; size?: number}) {
  const {path, count} = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const modules = qr.getModuleCount();
    let d = '';
    for (let r = 0; r < modules; r += 1) {
      for (let c = 0; c < modules; c += 1) {
        if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
    }
    return {path: d, count: modules};
  }, [value]);

  return (
    <Svg width={size} height={size} viewBox={`-4 -4 ${count + 8} ${count + 8}`}>
      <Rect x={-4} y={-4} width={count + 8} height={count + 8} fill="#FFFFFF" />
      <Path d={path} fill="#000000" />
    </Svg>
  );
}

export function QrLoginDisplayModal({
  visible,
  grant,
  statusText,
  onCancel,
}: {
  visible: boolean;
  grant: DeviceGrantStartResponse | null;
  statusText: string | null;
  onCancel: () => void;
}) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [copied, setCopied] = useState(false);
  const qrValue = grant ? `${grant.verificationUri}?code=${encodeURIComponent(grant.userCode)}` : '';

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);

  const copyCode = () => {
    if (!grant) return;
    Clipboard.setString(grant.userCode);
    setCopied(true);
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'center', padding: 20}}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderRadius: 28,
            padding: 22,
            paddingBottom: Math.max(22, insets.bottom + 8),
            alignItems: 'center',
            gap: 14,
          }}>
          <View style={{width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
            <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
              Sign in with QR code
            </AppText>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              borderRadius={20}
              onPress={onCancel}
              style={{width: 40, height: 40, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialCommunityIcons name="close" size={22} color={colors.onSurfaceVariant} />
            </TVFocusable>
          </View>
          {grant ? (
            <>
              <View style={{borderRadius: 20, overflow: 'hidden', backgroundColor: '#FFFFFF', padding: 10}}>
                <QrSvg value={qrValue} size={180} />
              </View>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Copy code ${grant.userCode}`}
                borderRadius={16}
                onPress={copyCode}
                style={{
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 16,
                  paddingHorizontal: 22,
                  paddingVertical: 12,
                  alignItems: 'center',
                  width: '100%',
                }}>
                <AppText role="headlineSmallEmphasized" selectable style={{color: colors.onSurface, letterSpacing: 3}}>
                  {grant.userCode}
                </AppText>
                <AppText
                  role="labelSmall"
                  style={{color: copied ? colors.primary : colors.onSurfaceVariant, marginTop: 2}}>
                  {copied ? 'Copied to clipboard' : 'Tap to copy code'}
                </AppText>
              </TVFocusable>
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
                {`Scan with a signed-in Vega phone or visit ${grant.verificationUri}`}
              </AppText>
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2}}>
                <LoadingIndicator size={22} />
                <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                  {statusText || 'Waiting for approval…'}
                </AppText>
              </View>
              {!isTV ? (
                <AccountActionButton
                  label="Copy & open page"
                  icon="open-in-new"
                  onPress={() => {
                    copyCode();
                    void Linking.openURL(qrValue).catch(() => {});
                  }}
                />
              ) : null}
            </>
          ) : (
            <View style={{alignItems: 'center', gap: 12, paddingVertical: 24}}>
              <LoadingIndicator size={36} />
              <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
                Generating sign-in code…
              </AppText>
            </View>
          )}
          <AccountActionButton label="Cancel" variant="tonal" onPress={onCancel} />
        </TVFocusGuide>
      </View>
    </Modal>
  );
}

export function QrApproveDeviceModal({
  visible,
  expectedWebOrigin,
  scopeKey,
  onClose,
}: {
  visible: boolean;
  expectedWebOrigin: string | null;
  scopeKey: string | null;
  onClose: () => void;
}) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [codeInput, setCodeInput] = useState('');
  const [scannedOrigin, setScannedOrigin] = useState<string | null>(null);
  const [pendingCode, setPendingCode] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCodeInput('');
    setScannedOrigin(null);
    setPendingCode(null);
    setScanning(false);
    setStatus(null);
  }, [visible]);

  const handleParsed = (raw: string) => {
    const parsed = parseQrActivationPayload(raw);
    if (!parsed) {
      setStatus('Invalid code format. Expected XXXX-XXXX.');
      return;
    }
    setPendingCode(parsed.userCode);
    setScannedOrigin(parsed.origin);
    setCodeInput(parsed.userCode);
    setScanning(false);
    setStatus(null);
  };

  const entered = parseQrActivationPayload(codeInput);
  const codeOrigin = scannedOrigin || entered?.origin;
  const originMismatch = Boolean(codeOrigin && codeOrigin !== expectedWebOrigin);

  const submitDecision = async (approve: boolean) => {
    if (originMismatch) return;
    const target = pendingCode || entered?.userCode;
    if (!target || !scopeKey) {
      setStatus('Enter a valid 8-character device code.');
      return;
    }
    setBusy(true);
    const fn = approve ? approveDeviceGrant : denyDeviceGrant;
    const ok = await fn(target, scopeKey)
      .then(() => true)
      .catch(err => {
        setStatus(err instanceof Error ? err.message : 'Request failed.');
        return false;
      });
    setBusy(false);
    if (ok) {
      setStatus(approve ? 'Device approved.' : 'Device request denied.');
      setPendingCode(null);
      setCodeInput('');
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end'}}>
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
            <AppText role="titleLarge" style={{color: colors.onSurface, marginBottom: 6}}>
              Approve a device
            </AppText>
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginBottom: 14}}>
              Scan the QR code shown on your desktop or TV, or enter its 8-character code.
            </AppText>

            {!isTV && scanning ? (
              <View style={{height: 240, borderRadius: 16, overflow: 'hidden', marginBottom: 14}}>
                {permission?.granted ? (
                  <CameraView
                    style={{flex: 1}}
                    barcodeScannerSettings={{barcodeTypes: ['qr']}}
                    onBarcodeScanned={({data}) => handleParsed(data)}
                  />
                ) : (
                  <View style={{flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 10}}>
                    <AppText role="bodyMedium" style={{color: colors.onSurface, textAlign: 'center'}}>
                      Camera permission is needed to scan QR codes.
                    </AppText>
                    <AccountActionButton
                      label="Allow camera"
                      icon="camera-outline"
                      compact
                      fullWidth={false}
                      onPress={() => void requestPermission()}
                    />
                  </View>
                )}
              </View>
            ) : null}

            <TextInput
              value={codeInput}
              onChangeText={val => {
                setCodeInput(val);
                setPendingCode(null);
                setScannedOrigin(null);
              }}
              placeholder="XXXX-XXXX"
              placeholderTextColor={colors.onSurfaceVariant}
              autoCapitalize="characters"
              autoCorrect={false}
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.outlineVariant,
                backgroundColor: colors.surfaceContainer,
                color: colors.onSurface,
                paddingHorizontal: 14,
                paddingVertical: 10,
                letterSpacing: 2,
                marginBottom: 10,
              }}
            />

            {!isTV ? (
              <View style={{marginBottom: 14}}>
                <AccountActionButton
                  label={scanning ? 'Hide scanner' : 'Scan QR code'}
                  icon={scanning ? 'camera-off-outline' : 'qrcode-scan'}
                  variant="tonal"
                  onPress={() => setScanning(prev => !prev)}
                />
              </View>
            ) : null}

            {originMismatch ? (
              <AppText role="bodySmall" style={{color: colors.error, marginBottom: 10}}>
                {`Warning: QR code points to ${codeOrigin}, which differs from your signed-in server (${expectedWebOrigin}).`}
              </AppText>
            ) : null}

            {status ? (
              <AppText role="bodySmall" style={{color: colors.primary, marginBottom: 10}}>
                {status}
              </AppText>
            ) : null}

            <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
              <View style={{flex: 1}}>
                <AccountActionButton
                  label="Deny"
                  variant="outlined"
                  compact
                  disabled={busy || originMismatch}
                  onPress={() => void submitDecision(false)}
                />
              </View>
              <View style={{flex: 1}}>
                <AccountActionButton
                  label="Approve"
                  icon="check"
                  compact
                  loading={busy}
                  disabled={originMismatch}
                  onPress={() => void submitDecision(true)}
                />
              </View>
            </View>
            <View style={{marginTop: 8}}>
              <AccountActionButton label="Close" variant="text" compact disabled={busy} onPress={onClose} />
            </View>
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
