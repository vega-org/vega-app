import {deleteDownloadOutput} from '../../../lib/downloadDestination';
import {
  createDownloadDirectoryName,
  createDownloadSeasonDirectoryName,
} from '../../../lib/downloadId';
import type {DownloadItem} from '../../../lib/zustand/downloadsStore';
import useDownloadsStore from '../../../lib/zustand/downloadsStore';

const getOutput = (item: DownloadItem) =>
  item.filePath || item.finalDocumentUri;

const deleteStoredDownload = async (item: DownloadItem): Promise<void> => {
  const filePath = getOutput(item);
  if (filePath) {
    const season = createDownloadSeasonDirectoryName(item.seasonTitle);
    const deleted = await deleteDownloadOutput(filePath, {
      downloadLocation: item.downloadLocation,
      outputDirectoryNames: [
        createDownloadDirectoryName(item.showName || item.title),
        ...(season ? [season] : []),
      ],
    });
    if (!deleted) {
      throw new Error('The downloaded file could not be deleted.');
    }
  }

  const {downloads, removeDownload} = useDownloadsStore.getState();
  const latest = downloads[item.id];
  if (latest && getOutput(latest) === filePath) {
    removeDownload(item.id);
  }
};

export const deleteDownloadedItemAndSubtitles = async (
  item: DownloadItem,
): Promise<void> => {
  const {downloads} = useDownloadsStore.getState();
  const current = downloads[item.id];
  if (!current || getOutput(current) !== getOutput(item)) {
    return;
  }

  const subItems = Object.values(downloads).filter(
    d =>
      d.id.startsWith(`${item.id}_subtitle_`) ||
      (!!item.sourceLink &&
        d.infoUrl === item.infoUrl &&
        d.sourceLink === item.sourceLink &&
        (d.isSubtitle || d.id.includes('_subtitle_'))),
  );
  for (const subItem of subItems) {
    await deleteStoredDownload(subItem);
  }
  await deleteStoredDownload(current);
};
