import {accountBackendEnabled} from '../../lib/account/config';
import type {SettingsStackParamList} from '../../App';

type SearchEntry = {
  label: string;
  page: string;
  route: Exclude<keyof SettingsStackParamList, 'DisableProviders' | 'Info'>;
  target?: string;
  keywords?: string;
  standalone?: boolean;
  phoneOnly?: boolean;
  androidOnly?: boolean;
  accountOnly?: boolean;
};

const ANDROID_ONLY_PLAYER_SETTINGS = new Set([
  'Open videos from other apps',
  'Ambient lighting',
  'Ambient intensity',
  'Ambient spread',
  'Ambient responsiveness',
  'Volume boost',
  'Enable P2P torrents',
  'Allow torrent seeding',
  'Download full torrent',
  'Forward buffer',
  'Back buffer',
  'Faster playback on slow servers',
]);

const entries: SearchEntry[] = [
  {label: 'DNS', page: 'Network', route: 'Settings', keywords: 'dns over https doh network', androidOnly: true},
  {label: 'Route torrents via WARP', page: 'Network', route: 'Settings', keywords: 'warp torrent p2p socks5 vpn proxy network', androidOnly: true},
  {label: 'Torrent WARP kill switch', page: 'Network', route: 'Settings', keywords: 'warp torrent kill switch leak ip vpn p2p block pause network', androidOnly: true},
  {label: 'Provider Manager', page: 'Provider tools', route: 'Extensions', keywords: 'extensions install sources repositories'},
  ...[
    'Account & Sync',
    'Vega Account',
    'Cloud sync',
    'Incognito watching',
    'Profile icon',
    'QR login',
    'Approve a device',
    'Devices & sessions',
    'Restore providers',
    'Custom sync server',
    'Sync diagnostics',
  ].map((label): SearchEntry => ({
    label,
    page: 'Account & Sync',
    route: 'AccountSync',
    keywords: 'account login cloud sync gravatar avatar backup incognito qr device',
  })),
  ...['Combine MAL & AniList', 'Automatic tracking', 'Require per-title opt-in', 'Confirm guessed episodes'].map(
    (label): SearchEntry => ({label, page: 'Social & Tracking', route: 'DiscordPresence', keywords: 'trakt anilist myanimelist mal anime tracking'}),
  ),
  {label: 'Social & Tracking', page: 'Social & Tracking', route: 'DiscordPresence', keywords: 'trakt anilist myanimelist mal anime tracking scrobble account login ratings history'},
  {
    label: 'Discord Presence',
    page: 'Social & Tracking',
    route: 'DiscordPresence',
    keywords: 'discord rich presence rpc activity status watching',
    androidOnly: true,
  },
  ...['Discord activity', "Show what I'm watching"].map(
    (label): SearchEntry => ({
      label,
      page: 'Social & Tracking',
      route: 'DiscordPresence',
      keywords: 'discord rich presence rpc activity status watching nsfw',
      androidOnly: true,
    }),
  ),
  {label: 'Followed shows', page: 'Updates', route: 'FollowedShows', keywords: 'subscribe follow episode notifications bell schedule'},
  ...['Automatic updates', 'Custom schedule', 'Check on Wi-Fi only', 'Check now', 'Last background check',
    'Unfollow when removed from Library', 'Unfollow when removed from Continue Watching'].map(
    (label): SearchEntry => ({
      label,
      page: 'Followed shows',
      route: 'FollowedShows',
      keywords: 'episode notifications background updates follow subscribe',
      androidOnly: ['Custom schedule', 'Check on Wi-Fi only', 'Last background check'].includes(label),
    }),
  ),
  {
    label: 'Background battery',
    page: 'Followed shows',
    route: 'FollowedShows',
    keywords: 'battery restriction optimization unrestricted background doze episode notifications follow',
    androidOnly: true,
  },
  {label: 'Downloads', page: 'Downloads', route: 'DownloadsStack', keywords: 'offline saved videos'},
  {label: 'Theme mode', page: 'Appearance', route: 'Appearance', keywords: 'dark light automatic system theme appearance'},
  {label: 'Background style', page: 'Appearance', route: 'Appearance', keywords: 'background color gradient ambient fluid dynamic glass theme slate dusk'},
  {
    label: 'Ambient Fluid',
    page: 'Appearance',
    route: 'Appearance',
    keywords: 'ambient fluid info detail page all pages background dynamic only',
  },
  ...['Appearance', 'Accent color', 'Dynamic info accent', 'Launcher icon'].map(
    (label): SearchEntry => ({
      label,
      page: 'Appearance',
      route: 'Appearance',
      keywords: 'theme wallpaper color icon',
      androidOnly: label === 'Launcher icon',
    }),
  ),
  ...['Tab bar labels', 'Hamburger menu', 'Continue watching'].map(
    (label): SearchEntry => ({label, page: 'Appearance', route: 'Appearance'}),
  ),
  {
    label: 'Profile picture on Settings tab',
    page: 'Appearance',
    route: 'Appearance',
    keywords: 'profile picture avatar icon settings tab bar navigation account',
    accountOnly: true,
  },
  {label: 'Show hero', page: 'Appearance', route: 'Appearance', keywords: 'feed hero banner metadata featured'},
  {label: 'Show search', page: 'Appearance', route: 'Appearance', keywords: 'feed search bar tmdb'},
  {
    label: 'Navigation tabs',
    page: 'Appearance',
    route: 'Appearance',
    keywords: 'rearrange reorder hide downloads tab home feed search library navigation bar',
  },
  {label: 'Bottom bar style', page: 'Appearance', route: 'Appearance', keywords: 'ios glass material navigation style', phoneOnly: true},
  {label: 'Hide glass bar on subpages', page: 'Appearance', route: 'Appearance', keywords: 'glass bottom bar navigation hide subpages detail pages', phoneOnly: true},
  ...['Preferences', 'Auto update providers', 'Hide NSFW providers', 'Hide NSFW from Continue Watching', 'Provider verification windows', 'Haptic feedback',
    'Hold to preview', 'Hero Add to Library', 'Swipe to open drawer', 'External downloader', 'Skip in-app webview', 'Excluded qualities',
    'TMDB API key', 'Download location', 'Reset download location', 'Connections per download',
    'Automatically try next server'].map(
    (label): SearchEntry => ({
      label,
      page: 'Preferences',
      route: 'Preferences',
      target: label === 'TMDB API key' ? 'Custom TMDB API key' : undefined,
      keywords:
        label === 'Hold to preview'
          ? 'preview trailer gif video hold long press'
          : label === 'Swipe to open drawer'
            ? 'disable drawer gesture left edge provider menu'
            : undefined,
      androidOnly: label === 'Connections per download',
    }),
  ),
  {label: 'Only show preview while holding', page: 'Preferences', route: 'Preferences', keywords: 'preview hold release trailer gif video', phoneOnly: true},
  ...['Player settings', 'Open videos from other apps', 'Playback speed', 'Mark as watched at', 'Ambient lighting',
    'Ambient intensity', 'Ambient spread', 'Ambient responsiveness', 'External player',
    'Fallback to external player',
    'Notification media controls', 'Hide seek buttons', 'Seek interval', 'Auto play next episode',
    'Show remaining time', 'Swipe gestures', 'Volume boost',
    'Enable P2P torrents', 'Allow torrent seeding', 'Download full torrent',
    'Forward buffer', 'Back buffer', 'Faster playback on slow servers'].map(
    (label): SearchEntry => ({
      label,
      page: 'Player settings',
      route: 'PlayerSettings',
      keywords:
        label === 'Enable P2P torrents' || label === 'Allow torrent seeding'
          ? 'torrent p2p magnet seed leech upload ip privacy'
          : undefined,
      androidOnly: ANDROID_ONLY_PLAYER_SETTINGS.has(label),
    }),
  ),
  {label: 'Auto-rotate', page: 'Player settings', route: 'PlayerSettings', keywords: 'auto rotate orientation portrait landscape', phoneOnly: true},
  ...['Ask for local file first', 'Always cast mode'].map(
    (label): SearchEntry => ({label, page: 'Player settings', route: 'PlayerSettings', phoneOnly: true}),
  ),
  {label: 'Control layout', page: 'Player settings', route: 'PlayerControlSettings', keywords: 'rearrange buttons player controls'},
  {label: 'Controls opacity', page: 'Player settings', route: 'PlayerSettings', keywords: 'player controls transparency alpha hdr dv buttons'},
  ...['Subtitle style', 'Font size', 'Font style', 'Text color', 'Edge & shadow effect',
    'Outline & shadow color', 'Outline & shadow size', 'Text opacity', 'Background opacity',
    'Bottom elevation', 'Reset to defaults'].map(
    (label): SearchEntry => ({label, page: 'Subtitle style', route: 'SubTitlesPreferences', keywords: 'captions', androidOnly: true}),
  ),
  {label: 'Folder sync', page: 'Data management', route: 'DataManagement', keywords: 'syncthing shared folder downloads'},
  ...['Data management', 'Clear watch progress', 'Clear cache', 'Clear WebView data',
    'Export backup', 'Import backup', 'Erase all local data'].map(
    (label): SearchEntry => ({label, page: 'Data management', route: 'DataManagement'}),
  ),
  {label: 'About & updates', page: 'Vega', route: 'About', keywords: 'app information version'},
  ...['Version', 'Download updates in Vega', 'Check on startup', 'Update channel', 'Check for updates',
    'OTA updates', 'Check for OTA update', 'Current bundle',
    'Detailed logging', 'Export logs', 'Clear logs'].map(
    (label): SearchEntry => ({
      label,
      page: 'About & updates',
      route: 'About',
      standalone: ['Download updates in Vega', 'Check on startup', 'Update channel', 'Check for updates'].includes(label),
      phoneOnly: ['Detailed logging', 'Export logs', 'Clear logs'].includes(label),
      keywords:
        label === 'Update channel'
          ? 'stable beta prerelease nightly'
          : label.includes('OTA') || label === 'Current bundle'
            ? 'ota over the air github verified bundle'
            : undefined,
    }),
  ),
];

export function searchSettings(
  query: string,
  platform: {isTV: boolean; isPlayStore: boolean; isIOS?: boolean},
) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];

  return entries
    .filter(
      entry =>
        (entry.route !== 'AccountSync' || accountBackendEnabled) &&
        !(entry.accountOnly && !accountBackendEnabled) &&
        !(entry.phoneOnly && platform.isTV) &&
        !(entry.standalone && platform.isPlayStore) &&
        !(entry.androidOnly && platform.isIOS),
    )
    .map(entry => {
      if (!platform.isPlayStore || entry.route !== 'About') return entry;
      return {
        ...entry,
        label: entry.label === 'About & updates' ? 'About Vega' : entry.label,
        page: entry.page === 'About & updates' ? 'About Vega' : entry.page,
      };
    })
    .filter(entry => {

      const searchable = `${entry.label} ${entry.keywords ?? ''}`.toLowerCase();
      return terms.every(term => searchable.includes(term));
    });
}
