import React from 'react';
import {Linking} from 'react-native';
import SettingsRow from '../../../components/ui/SettingsRow';
import SettingsSection from '../../../components/ui/SettingsSection';
import {Toast} from '../../../platform/feedback';
export default function DnsPreference() {
  return <SettingsSection title="Network"><SettingsRow title="iOS network settings" description="Vega uses the iPhone’s network and configured VPN. The bundled Android WARP, ByeDPI and DNS engines are not included in this port." icon="earth" divider={false}
    onPress={() => Linking.openSettings().catch(() => Toast.show('Could not open Settings'))} /></SettingsSection>;
}
