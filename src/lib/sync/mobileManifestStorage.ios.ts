import * as RNFS from '@dr.pogodin/react-native-fs';
import {ensureIOSDownloadPath, iosFiles} from '../../platform/iosFiles';
import type {
  DownloadLocationConfig,
  PathDownloadLocation,
} from '../downloadLocation';
import {
  createMobileManifestStorage,
  type CanOverwriteSyncManifest,
  type DirectoryEntry,
} from './manifestStorageCore';

export type {CanOverwriteSyncManifest};

export type MobileSyncLocation = PathDownloadLocation;

export const isSupportedSyncLocation = (
  location: DownloadLocationConfig | null | undefined,
): location is MobileSyncLocation =>
  Boolean(location && location.type === 'path');

const listDirectory = async (path: string): Promise<DirectoryEntry[]> =>
  (await RNFS.readDir(path)).map(entry => ({
    uri: entry.path,
    name: entry.name,
    isDirectory: entry.isDirectory(),
  }));

const createDocument = async (
  parent: string,
  name: string,
  directory: boolean,
): Promise<string> => {
  if (!name || /[\\/]/.test(name) || name === '.' || name === '..') {
    throw new Error('Invalid sync filename');
  }
  const path = `${parent}/${name}`;
  if (directory) {
    await RNFS.mkdir(path);
  } else if (!(await RNFS.exists(path))) {
    await RNFS.writeFile(path, '', 'utf8');
  }
  return path;
};

const {
  readMobileSyncManifests,
  writeMobileSyncManifest,
  resolveMobileSyncFile,
  resolveMobileSyncFileWithLegacyFallback,
} = createMobileManifestStorage<PathDownloadLocation>({
  getRoot: location => ensureIOSDownloadPath(location.path),
  listDirectory,
  createDocument,
  readFile: uri => RNFS.readFile(uri),
  // Native coordinated atomic replacement also supports existing files on iOS.
  writeFile: async (uri, content) => {
    await iosFiles().writeText(uri, content);
  },
});

export {
  readMobileSyncManifests,
  writeMobileSyncManifest,
  resolveMobileSyncFile,
  resolveMobileSyncFileWithLegacyFallback,
};
