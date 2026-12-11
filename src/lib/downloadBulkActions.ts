import type {DownloadItem} from './zustand/downloadsStore';

/**
 * Which current downloads a bulk pause or resume applies to.
 *
 * These mirror the per-download guards in `downloadManager`: a download can be
 * paused while it is starting or downloading and the backend allows it, and
 * can be resumed when it is paused and the backend allows it. Skipping the
 * rest keeps a bulk action from writing store state for downloads that would
 * be ignored anyway.
 */

export const pausableDownloadIds = (items: DownloadItem[]): string[] =>
  items
    .filter(
      item =>
        item.canPause &&
        (item.status === 'downloading' || item.status === 'starting'),
    )
    .map(item => item.id);

export const resumableDownloadIds = (items: DownloadItem[]): string[] =>
  items
    .filter(item => item.canResume && item.status === 'paused')
    .map(item => item.id);
