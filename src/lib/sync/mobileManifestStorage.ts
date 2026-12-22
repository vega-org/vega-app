import * as FileSystem from 'expo-file-system/legacy';
import {NativeModules} from 'react-native';
import type {
  DownloadLocationConfig,
  SafDownloadLocation,
} from '../downloadLocation';
import {
  createMobileManifestStorage,
  type CanOverwriteSyncManifest,
  type DirectoryEntry,
} from './manifestStorageCore';

export type {CanOverwriteSyncManifest};

export type MobileSyncLocation = SafDownloadLocation;

export const isSupportedSyncLocation = (
  location: DownloadLocationConfig | null | undefined,
): location is MobileSyncLocation =>
  Boolean(location && location.type === 'saf');

const listDirectory = (uri: string): Promise<DirectoryEntry[]> => {
  const storage = NativeModules.VegaSyncStorage as
    | {listDirectory?: (directory: string) => Promise<DirectoryEntry[]>}
    | undefined;
  if (!storage?.listDirectory) {
    throw new Error('Update Vega to enable safe sync folder lookup');
  }
  return storage.listDirectory(uri);
};

const createDocument = (uri: string, name: string, directory: boolean) => {
  const storage = NativeModules.VegaSyncStorage as
    | {
        createDocument?: (
          parent: string,
          name: string,
          directory: boolean,
        ) => Promise<string>;
      }
    | undefined;
  if (!storage?.createDocument) {
    throw new Error('Update Vega to enable safe sync document creation');
  }
  return storage.createDocument(uri, name, directory);
};

const readSafManifest = (uri: string): Promise<string> => {
  const storage = NativeModules.VegaSyncStorage as
    | {readManifest?: (document: string) => Promise<string>}
    | undefined;
  if (storage?.readManifest) {
    return storage.readManifest(uri);
  }
  return FileSystem.StorageAccessFramework.readAsStringAsync(uri);
};

const snapshotStorage = () => {
  const storage = NativeModules.VegaSyncStorage as {
    readSnapshot(uri: string): Promise<string>;
    writeSnapshot(uri: string, base64: string): Promise<void>;
  } | undefined;
  if (!storage?.readSnapshot || !storage.writeSnapshot) {
    throw new Error('Update Vega to enable SQLite sync snapshots');
  }
  return storage;
};

const {
  readMobileSyncManifests,
  writeMobileSyncManifest,
  resolveMobileSyncFile,
  resolveMobileSyncFileWithLegacyFallback,
} = createMobileManifestStorage<SafDownloadLocation>({
  getRoot: location => location.uri,
  listDirectory,
  createDocument,
  readFile: (uri, binary) => binary ? snapshotStorage().readSnapshot(uri) : readSafManifest(uri),
  writeSnapshot: (uri, content) => snapshotStorage().writeSnapshot(uri, content),
});

export {
  readMobileSyncManifests,
  writeMobileSyncManifest,
  resolveMobileSyncFile,
  resolveMobileSyncFileWithLegacyFallback,
};
