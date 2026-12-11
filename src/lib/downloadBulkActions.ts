import type {DownloadItem} from './zustand/downloadsStore';
import useDownloadsStore from './zustand/downloadsStore';

/**
 * Ids of current downloads that a bulk "Pause all" should pause through
 * `pauseDownload`, i.e. live downloads that can be paused.
 */
export const pausableDownloadIds = (items: DownloadItem[]): string[] =>
  items
    .filter(
      item =>
        item.canPause &&
        (item.status === 'downloading' || item.status === 'starting'),
    )
    .map(item => item.id);

/** Ids of queued downloads. They are paused in place, without starting. */
export const queuedDownloadIds = (items: DownloadItem[]): string[] =>
  items.filter(item => item.status === 'queued').map(item => item.id);

/** Pause a queued download by moving it to the paused state. */
export const pauseQueuedDownload = (id: string): Promise<void> => {
  const record = useDownloadsStore.getState().getDownload(id);
  if (!record || record.status !== 'queued') return Promise.resolve();
  useDownloadsStore.getState().updateDownload(id, {
    status: 'paused',
    speed: 0,
    canPause: false,
    canResume: true,
  });
  return Promise.resolve();
};

export const resumableDownloadIds = (items: DownloadItem[]): string[] =>
  items
    .filter(item => item.canResume && item.status === 'paused')
    .map(item => item.id);
