import {settingsStorage} from '../storage';
import {
  parseSyncManifest,
  VEGA_SYNC_DIRECTORY,
  type VegaSyncManifest,
} from './manifest';

export type DirectoryEntry = {uri: string; name: string; isDirectory: boolean};

/**
 * Decides whether the manifest already in the folder under this device id may
 * be replaced. Returning false means another install wrote it.
 */
export type CanOverwriteSyncManifest = (current: VegaSyncManifest) => boolean;

export type ManifestStorageDriver<TLocation> = {
  getRoot: (location: TLocation) => Promise<string> | string;
  listDirectory: (directoryUri: string) => Promise<DirectoryEntry[]>;
  createDocument: (
    parentUri: string,
    name: string,
    directory: boolean,
  ) => Promise<string>;
  readFile: (uri: string) => Promise<string>;
  writeFile: (uri: string, content: string) => Promise<void>;
};

const isSyncActive = () =>
  typeof settingsStorage?.isSyncEnabled === 'function'
    ? settingsStorage.isSyncEnabled()
    : true;

const normalizeName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/gi, ' ')
    .trim();

export const createMobileManifestStorage = <TLocation>(
  driver: ManifestStorageDriver<TLocation>,
) => {
  let manifestWriteQueue: Promise<void> = Promise.resolve();

  const findChild = async (
    directoryUri: string,
    name: string,
    kind?: 'directory' | 'file',
  ) => {
    const entries = (await driver.listDirectory(directoryUri)).filter(
      entry => !kind || entry.isDirectory === (kind === 'directory'),
    );
    // 1. Exact match
    const exact = entries.find(entry => entry.name === name);
    if (exact) {
      return exact.uri;
    }
    // 2. Normalized match (ignores case, underscores, spaces, dashes)
    const targetNorm = normalizeName(name);
    const normalized = entries.find(
      entry => normalizeName(entry.name) === targetNorm,
    );
    if (normalized) {
      return normalized.uri;
    }
    // Sync directories and device manifests must never adopt a different
    // filename just because its stem happens to match.
    if (kind) return undefined;
    // 3. Stem match without extension
    const nameStem = name.includes('.')
      ? name.slice(0, name.lastIndexOf('.'))
      : name;
    const stemNorm = normalizeName(nameStem);
    return entries.find(entry => {
      const entryName = entry.name;
      const entryStem = entryName.includes('.')
        ? entryName.slice(0, entryName.lastIndexOf('.'))
        : entryName;
      return normalizeName(entryStem) === stemNorm;
    })?.uri;
  };

  const getSyncDirectory = async (
    location: TLocation,
    create: boolean,
  ): Promise<string | null> => {
    const root = await driver.getRoot(location);
    const existing = await findChild(root, VEGA_SYNC_DIRECTORY, 'directory');
    if (existing) {
      return existing;
    }
    if (!create || !isSyncActive()) {
      return null;
    }
    return driver.createDocument(root, VEGA_SYNC_DIRECTORY, true);
  };

  const readMobileSyncManifests = async (
    location: TLocation,
  ): Promise<VegaSyncManifest[]> => {
    if (!isSyncActive()) {
      return [];
    }
    const directory = await getSyncDirectory(location, false);
    if (!directory) {
      return [];
    }
    const entries = await driver.listDirectory(directory);
    const manifests = await Promise.all(
      entries
        .filter(
          entry =>
            !entry.isDirectory && entry.name.toLowerCase().endsWith('.json'),
        )
        .map(async entry => {
          const content = await driver.readFile(entry.uri);
          return parseSyncManifest(content);
        }),
    );
    return manifests.filter(
      (manifest): manifest is VegaSyncManifest => manifest !== null,
    );
  };

  const readManifestFile = async (
    fileUri: string,
  ): Promise<VegaSyncManifest | null> => {
    try {
      return parseSyncManifest(await driver.readFile(fileUri));
    } catch {
      return null;
    }
  };

  const writeMobileSyncManifestNow = async (
    location: TLocation,
    manifest: VegaSyncManifest,
    canOverwrite?: CanOverwriteSyncManifest,
  ): Promise<boolean> => {
    if (!isSyncActive()) {
      return false;
    }
    const directory = await getSyncDirectory(location, true);
    if (!directory) {
      throw new Error('Unable to create Vega sync directory');
    }
    const fileName = `vega-${manifest.deviceId}.json`;
    const existing = await findChild(directory, fileName, 'file');
    if (existing && canOverwrite) {
      const current = await readManifestFile(existing);
      if (current?.deviceId === manifest.deviceId && !canOverwrite(current)) {
        return false;
      }
    }
    const fileUri =
      existing || (await driver.createDocument(directory, fileName, false));
    const content = JSON.stringify(manifest);
    await driver.writeFile(fileUri, content);
    const written = await driver.readFile(fileUri);
    if (written !== content || !parseSyncManifest(written)) {
      throw new Error('Vega sync manifest verification failed');
    }
    return true;
  };

  /**
   * Writes the manifest of this device. Resolves false, without writing, when
   * canOverwrite rejects the manifest already stored under the same device id.
   * The check runs inside the write queue, after earlier writes finished.
   */
  const writeMobileSyncManifest = (
    location: TLocation,
    manifest: VegaSyncManifest,
    canOverwrite?: CanOverwriteSyncManifest,
  ): Promise<boolean> => {
    if (!isSyncActive()) {
      return Promise.resolve(false);
    }
    const write = manifestWriteQueue.then(() =>
      writeMobileSyncManifestNow(location, manifest, canOverwrite),
    );
    manifestWriteQueue = write.then(
      () => undefined,
      () => undefined,
    );
    return write;
  };

  const resolveMobileSyncFile = async (
    location: TLocation,
    relativePath: string,
  ): Promise<string | null> => {
    const segments = relativePath
      .replace(/\\/g, '/')
      .split('/')
      .filter(segment => segment && segment !== '.' && segment !== '..');
    const root = await driver.getRoot(location);
    let current = root;
    for (const segment of segments) {
      const child = await findChild(current, segment);
      if (!child) {
        return null;
      }
      current = child;
    }
    if (current !== root) {
      return current;
    }
    return null;
  };

  const resolveMobileSyncFileWithLegacyFallback = async (
    location: TLocation,
    relativePath: string,
  ): Promise<string | null> => {
    const resolved = await resolveMobileSyncFile(location, relativePath);
    if (resolved) {
      return resolved;
    }
    const segments = relativePath.replace(/\\/g, '/').split('/').filter(Boolean);
    const fileName = segments.pop();
    if (!fileName) {
      return null;
    }
    if (segments.length > 1) {
      const legacyShowPath = [...segments.slice(0, 1), fileName].join('/');
      const legacyShowFile = await resolveMobileSyncFile(
        location,
        legacyShowPath,
      );
      if (legacyShowFile) {
        return legacyShowFile;
      }
    }
    return (await findChild(await driver.getRoot(location), fileName)) || null;
  };

  return {
    readMobileSyncManifests,
    writeMobileSyncManifest,
    resolveMobileSyncFile,
    resolveMobileSyncFileWithLegacyFallback,
  };
};
