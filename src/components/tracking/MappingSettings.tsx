import React, {useEffect, useState} from 'react';
import {Linking} from 'react-native';
import {clearMappings, mappingCache, mappingEnabled, mappingUpdates, refreshMappings} from '../../lib/tracking/mappings';
import {subscribeTrackingStorage, write} from '../../lib/tracking/storage';
import SettingsSection from '../ui/SettingsSection';
import SettingsRow from '../ui/SettingsRow';
import SettingsSwitchRow from '../ui/SettingsSwitchRow';

export function MappingSettings() {
  const [, redraw] = useState(0);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const cached = mappingCache();
  const enabled = mappingEnabled();
  const automatic = mappingUpdates();
  useEffect(() => subscribeTrackingStorage(() => redraw(n => n + 1)), []);
  useEffect(() => {
    if (enabled) refreshMappings().catch(() => {});
  }, [enabled, automatic]);
  const check = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await refreshMappings(true);
      setMessage('Checked for updates');
    } catch {
      setMessage('Update failed. Try again later.');
    } finally {
      setBusy(false);
    }
  };
  return <SettingsSection title="Anime episode mapping">
    <SettingsSwitchRow title="Automatic mapping" value={enabled}
      description="Convert seasons and episodes for MAL and AniList. IMDb-only shows use TMDB to identify the series."
      onValueChange={value => write('anime-mapping', value)}/>
    {enabled && <>
      <SettingsSwitchRow title="Automatic mapping updates" value={automatic}
        description="Check daily and download changed mappings for offline use."
        onValueChange={value => write('anime-mapping-updates', value)}/>
      <SettingsRow title="Check for updates" onPress={check}
        description={busy ? 'Checking…' : message || (cached ? 'Last checked ' + new Date(cached.checked).toLocaleString() : 'No offline mappings')}/>
    </>}
    {cached && <SettingsRow title="Clear mapping cache"
      description={cached.sha256.slice(0, 8) + ' · ' + Math.round(cached.bytes / 1024) + ' KB · ' + cached.rows + ' mappings'}
      onPress={() => {clearMappings(); setMessage('');}}/>}
    <SettingsRow title="Powered by AniBridge" icon="open-in-new" divider={false}
      onPress={() => Linking.openURL('https://github.com/anibridge/anibridge-mappings').catch(() => {})}/>
  </SettingsSection>;
}
