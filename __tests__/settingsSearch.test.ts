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
    'Enable P2P',
    'Allow P2P seeding',
    'Full P2P download',
    'Route P2P traffic via WARP',
    'P2P WARP kill switch',
    'Forward buffer',
    'Back buffer',
    'Faster playback on slow servers',
    'Subtitle style',
    'Font size',
  ];

  it('only offers the P2P switch in Play Store settings search after playback consent', () => {
    const playStore = {isTV: false, isIOS: false, isPlayStore: true};

    expect(searchSettings('p2p', playStore)).toEqual([]);
    expect(
      searchSettings('p2p', {...playStore, playStoreP2pUnlocked: true}).map(result => result.label),
    ).toEqual(['Enable P2P']);
    expect(
      searchSettings('p2p', {...playStore, isPlayStore: false}).map(result => result.label),
    ).toEqual([
      'Enable P2P',
      'Allow P2P seeding',
      'Full P2P download',
      'Route P2P traffic via WARP',
      'P2P WARP kill switch',
    ]);
  });

  it('indexes Border opacity instead of Control outlines', () => {
    const mobile = {isTV: false, isIOS: false, isPlayStore: false};
    expect(searchSettings('Border opacity', mobile)).toContainEqual(
      expect.objectContaining({label: 'Border opacity'}),
    );
    expect(searchSettings('Control outlines', mobile)).toEqual([]);
  });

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
