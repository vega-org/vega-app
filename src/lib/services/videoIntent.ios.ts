import {Linking, NativeModules} from 'react-native';
import {settingsStorage} from '../storage';
import {Toast} from '../../platform/feedback';
import type {RootStackParamList} from '../../App';
import type {Stream} from '../providers/types';

export interface VideoIntentPayload {
  uri: string;
  title: string;
  mimeType: string;
}

export const supportsVideoIntents = true;

export const parseVideoIntent = (value: unknown): VideoIntentPayload | null => {
  if (!value || typeof value !== 'object') return null;
  const payload = value as Partial<VideoIntentPayload>;
  if (
    typeof payload.uri !== 'string' ||
    !/^(content|file|https?):\/\//i.test(payload.uri)
  )
    return null;
  return {
    uri: payload.uri,
    title:
      typeof payload.title === 'string' && payload.title.trim()
        ? payload.title
        : 'Video',
    mimeType: typeof payload.mimeType === 'string' ? payload.mimeType : '',
  };
};

export const setVideoIntentsEnabled = async (enabled: boolean): Promise<void> => {settingsStorage.setOpenVideosFromOtherAppsEnabled(enabled);};
const fromURL = async (value: string | null): Promise<VideoIntentPayload | null> => {
  if (!value || !settingsStorage.isOpenVideosFromOtherAppsEnabled()) return null;
  let uri = value;
  if (/^(com\.vega|vegaapp|vega):\/\//.test(value)) {
    const link = new URL(value);
    if (link.hostname !== 'play') return null;
    uri = link.searchParams.get('url') || '';
    if (!/^https?:\/\//i.test(uri)) return null;
  } else if (!value.startsWith('file://')) return null;
  if (uri.startsWith('file://')) uri = await NativeModules.VegaIOS.importFile(uri);
  let title = uri.split('/').pop()?.split('?')[0] || 'Video';
  try {title = decodeURIComponent(title);} catch {}
  return parseVideoIntent({uri, title, mimeType: ''});
};
export const getInitialVideoIntent = async (): Promise<VideoIntentPayload | null> => fromURL(await Linking.getInitialURL());
export const subscribeVideoIntent = (listener: (payload: VideoIntentPayload) => void): (() => void) => {
  const subscription = Linking.addEventListener('url', event => {void fromURL(event.url).then(payload => {if (payload) listener(payload);}).catch(error => Toast.show(error.message || 'Could not import video'));});
  return () => subscription.remove();
};

export const videoIntentPlayerParams = (
  payload: VideoIntentPayload,
): RootStackParamList['Player'] => ({
  linkIndex: 0,
  episodeList: [{id: payload.uri, link: payload.uri, title: payload.title}],
  directUrl: payload.uri,
  externalVideo: {mimeType: payload.mimeType},
  localContent: true,
  type: 'movie',
  primaryTitle: payload.title,
  poster: {},
  providerValue: 'local',
});

export const externalVideoStream = (params: {
  directUrl?: string;
  externalVideo?: {mimeType: string};
}): Stream | undefined => {
  if (!params.externalVideo || !params.directUrl) return undefined;
  const mime = params.externalVideo.mimeType.toLowerCase();
  const type =
    mime.includes('mpegurl') || /\.m3u8(?:[?#]|$)/i.test(params.directUrl)
      ? 'm3u8'
      : mime.includes('dash') || /\.mpd(?:[?#]|$)/i.test(params.directUrl)
        ? 'mpd'
        : '';
  return {server: 'Opened video', link: params.directUrl, type};
};
