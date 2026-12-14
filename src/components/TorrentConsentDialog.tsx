import React from 'react';
import {ScrollView, View, useWindowDimensions} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useTorrentConsentStore, type TorrentConsentRequest} from '../lib/zustand/torrentConsentStore';
import {settingsStorage} from '../lib/storage';
import {useM3Colors} from '../theme/M3PaletteContext';
import MaterialDialogSurface from './ui/MaterialDialogSurface';
import AppText from './ui/Text';
import {TVFocusable} from './tv';

const TorrentConsentContent = ({request}: {request: TorrentConsentRequest}) => {
  const colors = useM3Colors();
  const {height} = useWindowDimensions();
  const warpRouted =
    settingsStorage.isWarpEnabled() && settingsStorage.isTorrentRouteViaWarp();
  const killSwitchEnabled = settingsStorage.isTorrentWarpKillSwitchEnabled();
  const actionLabel = request.action === 'download' ? 'download' : 'stream';

  return (
    <MaterialDialogSurface visible onDismiss={() => request.finish(false)}>
      <ScrollView style={{maxHeight: height * 0.55}}>
        <MaterialIcons name="warning" size={26} color={colors.primary} />
        <AppText role="titleLarge" style={{color: colors.onSurface, marginTop: 12}}>
          Enable P2P Torrenting?
        </AppText>
        <AppText
          role="bodyMedium"
          style={{color: colors.onSurfaceVariant, marginTop: 12}}>
          This {actionLabel} uses P2P torrenting. Your IP address will be
          exposed to other peers unless you use a VPN.
        </AppText>
        {warpRouted ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            Cloudflare WARP is enabled and will tunnel torrent traffic to hide
            it from your ISP, though WARP is not a replacement for a no-logs
            VPN.
          </AppText>
        ) : null}
        {killSwitchEnabled ? (
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, marginTop: 10}}>
            Torrent WARP kill switch is active: torrents will only connect while
            Cloudflare WARP is running.
          </AppText>
        ) : null}
        <AppText
          role="bodySmall"
          style={{color: colors.onSurfaceVariant, marginTop: 10}}>
          You can change torrent and seeding options anytime in Settings →
          Player settings.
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
          accessibilityLabel="Enable Torrent"
          borderRadius={20}
          onPress={() => request.finish(true)}
          style={{
            paddingHorizontal: 20,
            paddingVertical: 12,
            borderRadius: 20,
            backgroundColor: colors.primary,
          }}>
          <AppText role="labelLarge" style={{color: colors.onPrimary}}>
            Enable Torrent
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
