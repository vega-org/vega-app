import React from 'react';
import SettingsRow from '../../../components/ui/SettingsRow';

const DnsPreference = () => (
  <SettingsRow
    title="Managed by iOS"
    description="DNS and network preferences are controlled by iOS and cannot be changed inside the app."
    icon="shield-lock-outline"
    divider={false}
  />
);

export default DnsPreference;
