import React, {useEffect, useState} from 'react';
import {ScrollView, View, useWindowDimensions} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useTorrentConsentStore, type TorrentConsentRequest} from '../lib/zustand/torrentConsentStore';
import {getWarpStatus} from '../lib/services/warpService';
import {isPlayStoreBuild} from '../lib/appBuildConfig';
import {settingsStorage} from '../lib/storage';
import {useM3Colors} from '../theme/M3PaletteContext';
import MaterialDialogSurface from './ui/MaterialDialogSurface';
import AppText from './ui/Text';
import {TVFocusable} from './tv';

const TorrentConsentContent = ({request}: {request: TorrentConsentRequest}) => {
  const colors = useM3Colors();
  const isPlayStore = isPlayStoreBuild();
  const confirmLabel = isPlayStore ? 'Enable P2P and play' : 'Enable P2P';
  const {height} = useWindowDimensions();
  const warpPrefEnabled =
    settingsStorage.isWarpEnabled() && settingsStorage.isTorrentRouteViaWarp();
  const killSwitchEnabled = settingsStorage.isTorrentWarpKillSwitchEnabled();
  const actionLabel = request.action === 'download' ? 'download' : 'stream';
  const [warpRunning, setWarpRunning] = useState<boolean | null>(null);

  useEffect(() => {
    if (request.external || !warpPrefEnabled) {
      setWarpRunning(false);
      return;
    }
    let cancelled = false;
    setWarpRunning(null);
    getWarpStatus()
      .then(status => {
        if (!cancelled) {
          setWarpRunning(Boolean(status?.running && status?.port));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWarpRunning(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [request.external, warpPrefEnabled]);

  const showWarpActiveNote = !request.external && warpPrefEnabled && warpRunning === true;
  const showWarpInactiveNote =
    !request.external && warpPrefEnabled && warpRunning === false && !killSwitchEnabled;

  return (
    <MaterialDialogSurface visible onDismiss={() => request.finish(false)}>
      <ScrollView style={{maxHeight: height * 0.55}}>
        <MaterialIcons name="warning" size={26} color={colors.primary} />
        <AppText role="titleLarge" style={{color: colors.onSurface, marginTop: 12}}>
          {isPlayStore ? 'Play using P2P?' : 'Enable P2P?'}
        </AppText>
        <AppText
          role="bodyMedium"
          style={{color: colors.onSurfaceVariant, marginTop: 12}}>
          This {actionLabel} uses P2P. Your IP address will be
          exposed to other peers unless you use a VPN.
        </AppText>
        {request.external ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            This link opens in an external app outside Vega and will bypass
            Vega&apos;s Cloudflare WARP proxy.
          </AppText>
        ) : null}
        {showWarpActiveNote ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            Cloudflare WARP is running and will tunnel P2P traffic to hide
            it from your ISP, though WARP is not a replacement for a no-logs
            VPN.
          </AppText>
        ) : null}
        {showWarpInactiveNote ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            Cloudflare WARP is enabled in settings but is not currently running.
            {isPlayStore
              ? 'P2P traffic may connect directly.'
              : 'P2P traffic may connect directly unless the kill switch is on.'}
          </AppText>
        ) : null}
        {!request.external && killSwitchEnabled ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            The P2P WARP kill switch is active. P2P connections require
            Cloudflare WARP to be running.
          </AppText>
        ) : null}
        <AppText
          role="bodySmall"
          style={{color: colors.onSurfaceVariant, marginTop: 10}}>
          {isPlayStore
            ? 'After enabling P2P, you can turn it off under Settings → Player settings → P2P.'
            : 'Change P2P and seeding options under Settings → Player settings → P2P.'}
        </AppText>
      </ScrollView>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'flex-end',
          gap: 12,
          marginTop: 18,
        }}>
        <TVFocusable
          hasTVPreferredFocus
          registerScreenFocus={false}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          borderRadius={20}
          onPress={() => request.finish(false)}
          style={{
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 20,
            backgroundColor: colors.surfaceContainerHighest,
          }}>
          <AppText role="labelLarge" style={{color: colors.onSurface}}>
            Cancel
          </AppText>
        </TVFocusable>
        <TVFocusable
          registerScreenFocus={false}
          accessibilityRole="button"
          accessibilityLabel={confirmLabel}
          borderRadius={20}
          onPress={() => request.finish(true)}
          style={{
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 20,
            backgroundColor: colors.primary,
          }}>
          <AppText role="labelLarge" style={{color: colors.onPrimary}}>
            {confirmLabel}
          </AppText>
        </TVFocusable>
      </View>
    </MaterialDialogSurface>
  );
};

export default function TorrentConsentDialog() {
  const request = useTorrentConsentStore(state => state.requests[0]);
  return request ? <TorrentConsentContent key={request.id} request={request} /> : null;
}
