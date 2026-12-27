import {ifExists} from './file/ifExists';
import {
  ensureDownloadLocationAccess,
  getDownloadFileName,
} from './downloadLocation';
import {scheduleQueuedDownloads} from './downloadManager';
import {settingsStorage} from './storage';
import {isTorrentUrl} from './torrentStream';
import useDownloadsStore, {
  DownloadMediaInput,
  DownloadSubtitle,
  DownloadSourceType,
} from './zustand/downloadsStore';

import type {DownloadOption, SkipInterval} from './providers/types';

const getSourceType = (url: string, fileType: string): DownloadSourceType => {
  if (fileType === 'torrent' || isTorrentUrl(url)) {
    return 'torrent';
  }
  if (fileType === 'm3u8') {
    return 'hls';
  }
  return 'http';
};

export const downloadManager = async ({
  downloadConnections,
  downloadId,
  title,
  showName,
  episodeName,
  seasonTitle,
  episodeIndex,
  mediaType,
  isAnime,
  imdbId,
  tmdbId,
  seasonNumber,
  episodeNumber,
  poster,
  background,
  synopsis,
  provider,
  server,
  quality,
  downloadOption,
  isSubtitle,
  infoUrl,
  sourceLink,
  url,
  fileName,
  fileType,
  headers,
  subtitles,
  skip,
}: {
  downloadConnections?: number;
  downloadId: string;
  title: string;
  showName?: string;
  episodeName?: string;
  seasonTitle?: string;
  episodeIndex?: number;
  mediaType: 'movie' | 'series';
  isAnime?: boolean;
  imdbId?: string;
  tmdbId?: number | string;
  seasonNumber?: number;
  episodeNumber?: number;
  poster?: string;
  background?: string;
  synopsis?: string;
  provider?: string;
  server?: string;
  quality?: string;
  downloadOption?: DownloadOption;
  isSubtitle?: boolean;
  infoUrl?: string;
  sourceLink?: string;
  url: string;
  fileName: string;
  fileType: string;
  headers?: Record<string, string>;
  subtitles?: DownloadSubtitle[];
  skip?: SkipInterval[];
  deleteDownload: () => void;
}): Promise<void> => {
  if (/^(dash|mpd)$/i.test(fileType) || (fileType !== 'm3u8' && /\.mpd(?:[?#]|$)/i.test(url))) {
    throw new Error('This DASH stream needs a downloadable file or resolved tracks.');
  }
  const store = useDownloadsStore.getState();
  if (store.downloads[downloadId]?.status === 'completed') {
    return;
  }

  const downloadLocation = await ensureDownloadLocationAccess(
    settingsStorage.getDownloadLocationConfig(),
  );
  if (!downloadLocation) {
    return;
  }
  settingsStorage.setDownloadLocation(downloadLocation);

  // Torrent downloads save the video inside the torrent, not a .torrent file.
  // MKV covers most torrent releases, and players read the real container.
  const outputFileType =
    fileType === 'm3u8'
      ? 'mp4'
      : getSourceType(url, fileType) === 'torrent'
        ? 'mkv'
        : fileType;
  const media: DownloadMediaInput = {
    id: downloadId,
    title,
    showName,
    episodeName,
    seasonTitle,
    episodeIndex,
    type: mediaType,
    isAnime,
    imdbId,
    tmdbId,
    seasonNumber,
    episodeNumber,
    poster,
    background,
    synopsis,
    provider,
    server,
    quality,
    downloadOption,
    isSubtitle,
    infoUrl,
    sourceLink,
    subtitles,
    skip,
    displayFileName: getDownloadFileName(fileName, outputFileType),
  };
  const existingFile = await ifExists(fileName);
  if (existingFile) {
    store.enqueueDownload({
      ...media,
      url,
      headers,
      videoType: outputFileType,
      sourceType: getSourceType(url, fileType),
      filePath: String(existingFile),
      status: 'completed',
      legacy: true,
    });
    return;
  }

  store.enqueueDownload({
    ...media,
    url,
    headers,
    videoType: outputFileType,
    sourceType: getSourceType(url, fileType),
    downloadLocation,
    filePath: '',
    downloadConnections,
    status: 'queued',
  });

  await scheduleQueuedDownloads();
};
