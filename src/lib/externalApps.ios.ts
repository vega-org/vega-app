import {ActionSheetIOS, Linking, Share} from 'react-native';
import {mainStorage, settingsStorage} from './storage';
import {iosFiles} from '../platform/iosFiles';
export type ExternalAppKind = 'player' | 'downloader';
export type ExternalApp = {packageName: string; name: string; icon?: string};
export const externalAppKey = (kind: ExternalAppKind) => kind === 'player' ? 'externalPlayerApp' : 'externalDownloaderApp';
export const getExternalApp = (kind: ExternalAppKind) => mainStorage.getString(externalAppKey(kind)) || 'ask';
export const usesExternalApp = (kind: ExternalAppKind) => settingsStorage.getBool(kind === 'player' ? 'useExternalPlayer' : 'alwaysExternalDownloader', false);
const players = [{packageName: 'vlc-x-callback', name: 'VLC'}, {packageName: 'infuse', name: 'Infuse'}, {packageName: 'movento', name: 'Movento'}];
export async function listExternalApps(kind: ExternalAppKind): Promise<ExternalApp[]> {
  if (kind === 'downloader') return [{packageName: 'share', name: 'iOS share sheet'}, {packageName: 'safari', name: 'Default browser'}];
  const availability = await Promise.all(players.map(app => Linking.canOpenURL(`${app.packageName}://`).catch(() => false)));
  return [...players.filter((_, i) => availability[i]), {packageName: 'share', name: 'iOS share sheet'}];
}
export async function openExternalApp(kind: ExternalAppKind, url: string, _mime: string | null, headers?: Record<string, string>, title?: string) {
  if (/^(file:\/\/|\/)/.test(url)) return iosFiles().shareFile(url);
  if (!/^https?:\/\//i.test(url)) throw new Error('This iOS external-player action requires an HTTP or HTTPS video link.');
  // URL schemes cannot carry arbitrary authentication headers. Never report
  // success for a stream that is known to depend on them.
  if (headers && Object.keys(headers).some(key => ['cookie', 'authorization', 'referer', 'origin'].includes(key.toLowerCase()))) {
    throw new Error('This link needs request headers. Use Vega’s built-in player or download the file and share it.');
  }
  const apps = await listExternalApps(kind);
  let selected = getExternalApp(kind);
  if (selected === 'ask' || !apps.some(app => app.packageName === selected)) {
    const index = await new Promise<number>(resolve => ActionSheetIOS.showActionSheetWithOptions({title: title || 'Open with', options: [...apps.map(app => app.name), 'Cancel'], cancelButtonIndex: apps.length}, resolve));
    if (index === apps.length) return false;
    selected = apps[index].packageName;
  }
  if (selected === 'share') { const result = await Share.share({url, title}); return result.action !== Share.dismissedAction; }
  const target = selected === 'vlc-x-callback' ? `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(url)}` : selected === 'infuse' ? `infuse://x-callback-url/play?url=${encodeURIComponent(url)}` : selected === 'movento' ? `movento://x-callback-url/play?url=${encodeURIComponent(url)}` : url;
  await Linking.openURL(target); return true;
}
