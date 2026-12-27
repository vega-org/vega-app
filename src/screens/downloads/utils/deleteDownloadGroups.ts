import type {DownloadedMediaGroup} from '../../../lib/downloadLibrary';
import {deleteDownloadedItemAndSubtitles} from './deleteDownloadedItem';

export const deleteDownloadedMediaGroups = async (
  targetGroups: DownloadedMediaGroup[],
): Promise<void> => {
  let failed = false;
  for (const group of targetGroups) {
    for (const item of group.items) {
      try {
        await deleteDownloadedItemAndSubtitles(item);
      } catch {
        failed = true;
      }
    }
  }

  if (failed) {
    throw new Error(
      'Some downloaded files could not be deleted. Check storage permissions and try again.',
    );
  }
};
