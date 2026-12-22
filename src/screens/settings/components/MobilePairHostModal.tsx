import qrcode from 'qrcode-generator';
import React, {useEffect, useMemo, useState} from 'react';
import {ScrollView, useWindowDimensions, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import Button from '../../../components/ui/Button';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {
  approveMobileHostPairing,
  createMobileHostPairingInvite,
  listPendingMobileHostPairings,
  rejectMobileHostPairing,
  type MobilePairingInviteView,
  type MobilePendingPairingView,
  type SyncCategory,
} from '../../../lib/sync/v2';
import {Toast} from '../../../platform/feedback';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface MobilePairHostModalProps {
  visible: boolean;
  allowedCategories: SyncCategory[];
  onPaired: () => void;
  onClose: () => void;
}

function QrSvg({uri}: {uri: string}) {
  const {path, size} = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    const count = qr.getModuleCount();
    let d = '';
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (qr.isDark(row, col)) {
          d += `M${col} ${row}h1v1h-1z`;
        }
      }
    }
    return {path: d, size: count + 8};
  }, [uri]);

  return (
    <View
      style={{
        backgroundColor: '#ffffff',
        borderRadius: 12,
        padding: 8,
        alignSelf: 'center',
      }}>
      <Svg width={210} height={210} viewBox={`-4 -4 ${size} ${size}`}>
        <Path d={path} fill="#000000" />
      </Svg>
    </View>
  );
}

export function MobilePairHostModal({
  visible,
  allowedCategories,
  onPaired,
  onClose,
}: MobilePairHostModalProps) {
  const colors = useM3Colors();
  const {width, height} = useWindowDimensions();
  const [invite, setInvite] = useState<MobilePairingInviteView | null>(null);
  const [pending, setPending] = useState<MobilePendingPairingView[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const generateInvite = async () => {
    setError('');
    setBusy(true);
    try {
      const next = await createMobileHostPairingInvite();
      setInvite(next);
      setNowMs(Date.now());
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not start Wi-Fi pairing host on this phone.',
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!visible) {
      setInvite(null);
      setPending([]);
      setError('');
      return;
    }
    void generateInvite();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
      setPending(listPendingMobileHostPairings());
    }, 1000);
    return () => clearInterval(timer);
  }, [visible]);

  if (!visible) return null;

  const secondsLeft = invite
    ? Math.max(0, Math.ceil((invite.expiresAtMs - nowMs) / 1000))
    : 0;

  const handleApprove = (req: MobilePendingPairingView) => {
    const shared = req.requestedCategories.filter(cat =>
      allowedCategories.includes(cat),
    );
    if (shared.length === 0) {
      setError('Select at least one shared category on both phones.');
      return;
    }
    try {
      approveMobileHostPairing(req.requestId, shared);
      Toast.show(`Approved ${req.peerName} — confirm on the other phone`, Toast.SHORT);
      onPaired();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not approve pairing.');
    }
  };

  return (
    <MaterialDialogSurface
      visible={visible}
      onDismiss={onClose}
      style={{width: Math.min(360, width - 40), maxHeight: height - 48}}>
      <ScrollView contentContainerStyle={{gap: 12}}>
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          Show pairing QR
        </AppText>
        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
          Scan this QR from another Vega phone on the same Wi-Fi or hotspot. No desktop hub required.
        </AppText>

        {invite ? (
          <>
            <QrSvg uri={invite.qrUri} />
            <AppText
              role="bodySmall"
              style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
              {secondsLeft > 0 ? `Expires in ${secondsLeft}s` : 'Invite expired — tap Refresh'}
            </AppText>
            <AppText
              role="bodySmall"
              style={{color: colors.onSurfaceVariant}}
              selectable>
              {`Address: ${invite.endpoints[0] ?? ''}\nTLS Pin: ${invite.tlsFingerprint.slice(0, 16)}...`}
            </AppText>
          </>
        ) : busy ? (
          <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
            Starting local Wi-Fi TLS server...
          </AppText>
        ) : null}

        {pending.map(req => (
          <View
            key={req.requestId}
            style={{
              padding: 12,
              borderRadius: 12,
              backgroundColor: colors.surfaceContainerLow,
              gap: 8,
            }}>
            <AppText role="titleSmall" style={{color: colors.onSurface}}>
              {`${req.peerName} wants to pair`}
            </AppText>
            <AppText
              role="headlineMedium"
              style={{color: colors.primary, letterSpacing: 4, textAlign: 'center'}}>
              {req.confirmationCode}
            </AppText>
            <View style={{flexDirection: 'row', justifyContent: 'center', gap: 8}}>
              <Button
                variant="outlined"
                onPress={() => {
                  rejectMobileHostPairing(req.requestId);
                  setPending(listPendingMobileHostPairings());
                }}>
                Reject
              </Button>
              <Button onPress={() => handleApprove(req)}>Approve</Button>
            </View>
          </View>
        ))}

        {Boolean(error) && (
          <AppText role="bodySmall" style={{color: colors.error}}>
            {error}
          </AppText>
        )}

        <View style={{flexDirection: 'row', justifyContent: 'flex-end', gap: 8}}>
          <Button variant="text" onPress={onClose}>
            Close
          </Button>
          <Button variant="outlined" disabled={busy} onPress={() => void generateInvite()}>
            Refresh
          </Button>
        </View>
      </ScrollView>
    </MaterialDialogSurface>
  );
}
