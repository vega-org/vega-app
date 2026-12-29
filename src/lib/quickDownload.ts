import {defaultDownload} from './downloadOptions';
import {downloadManager} from './downloader';
import {createSubtitleFileName} from './downloadId';
import {Stream} from './providers/types';

type DownloadRequest = Parameters<typeof downloadManager>[0];

// Batch selection deliberately uses provider order, regardless of quickDownload.
export const queueQuickDownload = async (
  request: Omit<DownloadRequest, 'url' | 'fileType'>,
  source: Stream,
  signal?: AbortSignal,
) => {
  if (signal?.aborted) return;
  const stream = defaultDownload(source);
  if (stream.drm) throw new Error('DRM streams do not support offline downloads');
  await downloadManager({
    ...request,
    url: stream.link,
    fileType: stream.type,
    server: stream.server,
    quality: stream.quality,
    downloadOption: stream.downloadOption,
    headers: stream.headers,
    skip: stream.skip?.length
      ? stream.skip
      : (stream as Stream & {skips?: Stream['skip']}).skips?.length
        ? (stream as Stream & {skips?: Stream['skip']}).skips
        : request.skip,
    subtitles: stream.subtitles?.map(sub => ({
      url: sub.uri,
      language: sub.language || 'Unknown',
      format: sub.type === 'text/vtt' ? 'vtt' : 'srt',
    })),
  });
  const sub = stream.subtitles?.[0];
  if (!sub || signal?.aborted) return;
  await downloadManager({
    ...request,
    downloadId: `${request.downloadId}_subtitle_${sub.title}`,
    title: `${request.title} ${sub.title} Subtitle `,
    isSubtitle: true,
    url: sub.uri,
    fileName: createSubtitleFileName(request.fileName, sub.title),
    fileType: sub.type === 'text/vtt' ? 'vtt' : 'srt',
  });
};
