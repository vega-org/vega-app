import * as Thumbnails from 'expo-video-thumbnails';
import * as RNFS from '@dr.pogodin/react-native-fs';
export type VideoThumbnailHeaders = Record<string, string>;
export type VideoThumbnailOptions = {quality?: number; cropBlackBars?: boolean; maxWidth?: number; maxHeight?: number; cache?: boolean};
export type VideoThumbnailResult = {uri: string; path: string; width: number; height: number; timestampMs: number; cached: boolean};
const files = new Set<string>();
export async function getVideoThumbnail(source: string, timestampMs: number, headers: VideoThumbnailHeaders = {}, options: VideoThumbnailOptions = {}): Promise<VideoThumbnailResult> {
  const uri = source.startsWith('/') ? `file://${source}` : source;
  const result = await Thumbnails.getThumbnailAsync(uri, {time: Math.max(0, timestampMs), quality: Math.min(1, Math.max(0, (options.quality ?? 85) / 100)), headers});
  files.add(result.uri);
  return {...result, path: result.uri.replace(/^file:\/\//, ''), timestampMs, cached: false};
}
export async function releaseVideoThumbnail(uri: string): Promise<void> {
  files.delete(uri);
  await RNFS.unlink(uri.replace(/^file:\/\//, '')).catch(() => undefined);
}

export async function clearVideoThumbnailCache(): Promise<void> {
  await Promise.all([...files].map(releaseVideoThumbnail));
}
