import {NativeModules} from 'react-native';
import * as RNFS from '@dr.pogodin/react-native-fs';

type Folder = {path: string; uri: string; name: string};
type IOSFiles = {
  pickVideo(): Promise<Folder | null>;
  pickFolder(): Promise<Folder | null>;
  restoreAccess(path: string): Promise<string>;
  exportText(name: string, text: string): Promise<boolean>;
  shareFile(path: string): Promise<boolean>;
  writeText(path: string, text: string): Promise<void>;
  writeSnapshot(path: string, base64: string): Promise<void>;
};
export const iosFiles = (): IOSFiles => {
  if (!NativeModules.VegaIOS) throw new Error('The iOS native modules are missing. Install a native Vega build.');
  return NativeModules.VegaIOS as IOSFiles;
};
export const iosDownloadFolder = () => ({type: 'path' as const, path: `${RNFS.DocumentDirectoryPath}/Downloads`, label: 'On My iPhone / Vega / Downloads'});

const normalizeIosPath = (value: string): string =>
  value.replace(/^\/private(?=\/var\/)/, '').replace(/\/+$/, '');

/** Only recreate our own default directory; a missing user-picked folder needs reselection. */
export const ensureIOSDownloadPath = async (path: string): Promise<string> => {
  const restored = await iosFiles().restoreAccess(path);
  if (
    normalizeIosPath(restored) === normalizeIosPath(iosDownloadFolder().path) &&
    !(await RNFS.exists(restored))
  ) {
    await RNFS.mkdir(restored);
  }
  return restored;
};
