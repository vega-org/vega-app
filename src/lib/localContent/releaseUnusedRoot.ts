import {settingsStorage} from '../storage/SettingsStorage';
import {releasePersistableUriPermission} from '../uriPermission';
import useLocalContentStore from '../zustand/localContentStore';

export function releaseUnusedRoot(root?: string) {
  if (
    !root ||
    useLocalContentStore.getState().titles.some(title => title.rootUri === root)
  )
    return;
  const downloads = settingsStorage.getDownloadLocationConfig();
  if (downloads?.type === 'saf' && downloads.uri === root) return;
  releasePersistableUriPermission(root);
}
