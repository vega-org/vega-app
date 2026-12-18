import {describe, expect, it} from '@jest/globals';
import {searchSettings} from '../src/screens/settings/settingsSearch';

describe('settingsSearch', () => {
  const androidOnlyLabels = [
    'DNS',
    'Discord Presence',
    'Discord activity',
    "Show what I'm watching",
    'Custom schedule',
    'Check on Wi-Fi only',
    'Last background check',
    'Background battery',
    'Launcher icon',
    'Connections per download',
    'Open videos from other apps',
    'Ambient lighting',
    'Ambient intensity',
    'Ambient spread',
    'Ambient responsiveness',
    'Volume boost',
    'Enable P2P torrents',
    'Allow torrent seeding',
    'Download full torrent',
    'Route torrents via WARP',
    'Torrent WARP kill switch',
    'Forward buffer',
    'Back buffer',
    'Faster playback on slow servers',
    'Subtitle style',
    'Font size',
  ];

  it.each(androidOnlyLabels)(
    'hides Android-only setting "%s" on iOS and keeps it on Android',
    label => {
      expect(
        searchSettings(label, {isTV: false, isPlayStore: true, isIOS: true}),
      ).not.toContainEqual(expect.objectContaining({label}));
      expect(
        searchSettings(label, {isTV: false, isPlayStore: false, isIOS: false}),
      ).toContainEqual(expect.objectContaining({label}));
    },
  );
});
