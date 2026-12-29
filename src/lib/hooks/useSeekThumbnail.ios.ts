import {getVideoThumbnail, releaseVideoThumbnail} from '../videoThumbnail.ios';
import type {PreviewNativeModule} from '../player/seekThumbnail';
import {useSeekThumbnailSession} from './useSeekThumbnailSession';

const thumbnailAdapter: PreviewNativeModule = {
  getThumbnail: (source, timestampMs, headers) =>
    getVideoThumbnail(source, timestampMs, headers, {quality: 72}),
  releaseThumbnail: uri => {
    void releaseVideoThumbnail(uri);
  },
};

export function useSeekThumbnail(
  source: string | null,
  headers: Record<string, string>,
  timestampMs: number,
  enabled: boolean,
  intervalMs = 180,
) {
  return useSeekThumbnailSession(thumbnailAdapter, source, headers, timestampMs, enabled, intervalMs);
}
