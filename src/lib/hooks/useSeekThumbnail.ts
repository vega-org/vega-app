import {NativeModules, Platform} from 'react-native';
import type {PreviewNativeModule} from '../player/seekThumbnail';
import {useSeekThumbnailSession} from './useSeekThumbnailSession';

export function useSeekThumbnail(
  source: string | null,
  headers: Record<string, string>,
  timestampMs: number,
  enabled: boolean,
  intervalMs = 0,
) {
  const native = Platform.OS === 'android'
    ? NativeModules.VideoThumbnailModule as PreviewNativeModule | undefined
    : undefined;
  return useSeekThumbnailSession(native, source, headers, timestampMs, enabled, intervalMs);
}
