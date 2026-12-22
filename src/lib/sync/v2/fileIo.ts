import {base64ToBytes, bytesToBase64, Sha256Hasher} from './lanCrypto';
import type {DevicePowerState, NetworkTransportState} from './transferPolicy';

export interface FileStatResult {
  exists: boolean;
  size: number;
  modifiedMs: number;
}

export interface FileHashResult {
  sha256: string;
  size: number;
}

export interface FinalizeStagedFileRequest {
  stagingPath: string;
  relativeDirs: string[];
  fileName: string;
  mimeType: string;
  expectedSha256: string;
  expectedSize: number;
}

export interface FinalizeStagedFileResult {
  uri: string;
  displayFileName: string;
  size: number;
  sha256: string;
}

export interface SyncFileIO {
  getStagingDir(): Promise<string>;
  statFile(uriOrPath: string): Promise<FileStatResult>;
  sha256File(uriOrPath: string): Promise<FileHashResult>;
  readChunk(uriOrPath: string, offset: number, length: number): Promise<Uint8Array>;
  writeStagingChunk(stagingPath: string, offset: number, bytes: Uint8Array): Promise<void>;
  finalizeStagedFile(req: FinalizeStagedFileRequest): Promise<FinalizeStagedFileResult>;
  deleteStagingFile(stagingPath: string): Promise<void>;
  getAvailableStorageBytes(): Promise<number | null>;
  isSafDestination(): boolean;
}

interface NativeSyncStorageBridge {
  getStagingDirectory?: () => Promise<string>;
  statFile?: (uriOrPath: string) => Promise<FileStatResult>;
  sha256File?: (uriOrPath: string) => Promise<FileHashResult>;
  readFileChunk?: (uriOrPath: string, offset: number, length: number) => Promise<string>;
  writeStagingChunk?: (stagingPath: string, offset: number, base64Data: string) => Promise<number>;
  finalizeStagedFile?: (
    stagingPath: string,
    destinationKind: 'saf' | 'path',
    destinationParent: string,
    relativeDirs: string[],
    fileName: string,
    mimeType: string,
    expectedSha256: string,
    expectedSize: number,
  ) => Promise<FinalizeStagedFileResult>;
  deleteStagingFile?: (stagingPath: string) => Promise<void>;
  getAvailableStorageBytes?: (destPathOrUri?: string | null) => Promise<number>;
  getNetworkTransportState?: () => Promise<NetworkTransportState>;
  getBatteryState?: () => Promise<DevicePowerState>;
  scheduleBackgroundSync?: (
    intervalMinutes: number,
    requireUnmetered: boolean,
    requireCharging: boolean,
  ) => Promise<boolean>;
  scheduleDeferredRetry?: (
    delaySeconds: number,
    requireUnmetered: boolean,
    requireCharging: boolean,
  ) => Promise<boolean>;
  cancelBackgroundSync?: () => Promise<boolean>;
}

interface NativeIosBridge {
  getNetworkTransportState?: () => Promise<NetworkTransportState>;
  getBatteryState?: () => Promise<DevicePowerState>;
  getAvailableStorageBytes?: (path: string) => Promise<number>;
  sha256File?: (path: string) => Promise<FileHashResult>;
}

function getNativeBridge(): NativeSyncStorageBridge | undefined {
  try {
    const {NativeModules} = require('react-native') as typeof import('react-native');
    return NativeModules.VegaSyncStorage as NativeSyncStorageBridge | undefined;
  } catch {
    return undefined;
  }
}

function getIosNativeBridge(): NativeIosBridge | undefined {
  try {
    const {NativeModules, Platform} = require('react-native') as typeof import('react-native');
    if (Platform.OS !== 'ios') return undefined;
    return NativeModules.VegaIOS as NativeIosBridge | undefined;
  } catch {
    return undefined;
  }
}

async function restoreIosPathIfNeeded(path: string): Promise<string> {
  try {
    const {Platform} = require('react-native') as typeof import('react-native');
    if (Platform.OS !== 'ios') return path;
    const {ensureIOSDownloadPath} = require('../../../platform/iosFiles') as typeof import('../../../platform/iosFiles');
    return await ensureIOSDownloadPath(path);
  } catch {
    return path;
  }
}

function getConfiguredDestination(): {kind: 'saf' | 'path'; root: string} {
  const {settingsStorage} = require('../../storage/SettingsStorage') as typeof import('../../storage/SettingsStorage');
  const loc = settingsStorage.getDownloadLocationConfig();
  if (!loc) {
    throw new Error('Choose a download folder in Settings before transferring files');
  }
  return loc.type === 'saf' ? {kind: 'saf', root: loc.uri} : {kind: 'path', root: loc.path};
}

function stripFileScheme(value: string): string {
  return value.startsWith('file://') ? value.slice('file://'.length) : value;
}

export function createMobileSyncFileIO(options?: {
  getDestination?: () => {kind: 'saf' | 'path'; root: string};
}): SyncFileIO {
  const getDestination = options?.getDestination ?? getConfiguredDestination;

  const loadRnfs = () =>
    require('@dr.pogodin/react-native-fs') as typeof import('@dr.pogodin/react-native-fs');

  const isAndroidNativeReady = (): boolean => {
    const bridge = getNativeBridge();
    return Boolean(bridge?.getStagingDirectory && bridge?.writeStagingChunk && bridge?.finalizeStagedFile);
  };

  return {
    async getStagingDir() {
      const bridge = getNativeBridge();
      if (bridge?.getStagingDirectory) {
        return bridge.getStagingDirectory();
      }
      const fs = loadRnfs();
      const dir = `${fs.LibraryDirectoryPath || fs.DocumentDirectoryPath}/vega-sync-staging`;
      if (!(await fs.exists(dir))) {
        await fs.mkdir(dir);
      }
      return dir;
    },

    async statFile(uriOrPath) {
      const bridge = getNativeBridge();
      if (bridge?.statFile) {
        return bridge.statFile(uriOrPath);
      }
      const fs = loadRnfs();
      const clean = stripFileScheme(uriOrPath);
      if (!(await fs.exists(clean))) {
        return {exists: false, size: 0, modifiedMs: 0};
      }
      const st = await fs.stat(clean);
      const modified = st.mtime ? new Date(st.mtime).getTime() : 0;
      return {
        exists: st.isFile(),
        size: Number(st.size || 0),
        modifiedMs: Number.isFinite(modified) ? modified : 0,
      };
    },

    async sha256File(uriOrPath) {
      const bridge = getNativeBridge();
      if (bridge?.sha256File) {
        return bridge.sha256File(uriOrPath);
      }
      const iosBridge = getIosNativeBridge();
      if (iosBridge?.sha256File) {
        return iosBridge.sha256File(uriOrPath);
      }
      const fs = loadRnfs();
      const clean = stripFileScheme(uriOrPath);
      const st = await fs.stat(clean);
      const size = Number(st.size || 0);
      const hasher = new Sha256Hasher();
      const chunkSize = 512 * 1024;
      for (let pos = 0; pos < size; pos += chunkSize) {
        const len = Math.min(chunkSize, size - pos);
        const b64 = await fs.read(clean, len, pos, 'base64');
        hasher.update(base64ToBytes(b64));
      }
      return {sha256: hasher.digestHex(), size};
    },

    async readChunk(uriOrPath, offset, length) {
      const bridge = getNativeBridge();
      if (bridge?.readFileChunk) {
        const b64 = await bridge.readFileChunk(uriOrPath, offset, length);
        return base64ToBytes(b64);
      }
      const fs = loadRnfs();
      const clean = stripFileScheme(uriOrPath);
      const b64 = await fs.read(clean, length, offset, 'base64');
      return base64ToBytes(b64);
    },

    async writeStagingChunk(stagingPath, offset, bytes) {
      const bridge = getNativeBridge();
      if (bridge?.writeStagingChunk) {
        await bridge.writeStagingChunk(stagingPath, offset, bytesToBase64(bytes));
        return;
      }
      const fs = loadRnfs();
      const clean = stripFileScheme(stagingPath);
      if (!(await fs.exists(clean))) {
        await fs.writeFile(clean, '', 'base64');
      }
      await fs.write(clean, bytesToBase64(bytes), offset, 'base64');
    },

    async finalizeStagedFile(req) {
      const dest = getDestination();
      const bridge = getNativeBridge();
      if (bridge?.finalizeStagedFile) {
        return bridge.finalizeStagedFile(
          req.stagingPath,
          dest.kind,
          dest.root,
          req.relativeDirs,
          req.fileName,
          req.mimeType,
          req.expectedSha256,
          req.expectedSize,
        );
      }
      if (dest.kind === 'saf') {
        throw new Error('Native Android storage bridge is required for SAF transfers');
      }
      const fs = loadRnfs();
      const cleanPart = stripFileScheme(req.stagingPath);
      const hashResult = await this.sha256File(cleanPart);
      if (hashResult.size !== req.expectedSize || hashResult.sha256 !== req.expectedSha256.toLowerCase()) {
        throw new Error('Staged file verification failed');
      }
      let targetDir = stripFileScheme(await restoreIosPathIfNeeded(dest.root));
      for (const seg of req.relativeDirs) {
        targetDir = `${targetDir}/${seg.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Vega'}`;
      }
      if (!(await fs.exists(targetDir))) {
        await fs.mkdir(targetDir);
      }
      const safeName = req.fileName.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'media.mp4';
      let displayName = safeName;
      let targetPath = `${targetDir}/${displayName}`;
      if (await fs.exists(targetPath)) {
        const dot = safeName.lastIndexOf('.');
        const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
        const ext = dot > 0 ? safeName.slice(dot + 1) : '';
        for (let i = 1; i <= 999; i += 1) {
          displayName = ext ? `${stem}_${i}.${ext}` : `${stem}_${i}`;
          targetPath = `${targetDir}/${displayName}`;
          if (!(await fs.exists(targetPath))) break;
        }
      }
      await fs.moveFile(cleanPart, targetPath);
      return {
        uri: targetPath,
        displayFileName: displayName,
        size: hashResult.size,
        sha256: hashResult.sha256,
      };
    },

    async deleteStagingFile(stagingPath) {
      const bridge = getNativeBridge();
      if (bridge?.deleteStagingFile) {
        await bridge.deleteStagingFile(stagingPath);
        return;
      }
      const fs = loadRnfs();
      const clean = stripFileScheme(stagingPath);
      if (await fs.exists(clean)) {
        await fs.unlink(clean);
      }
    },

    async getAvailableStorageBytes() {
      let destRoot: string | null = null;
      try {
        destRoot = getDestination().root;
      } catch {
        destRoot = null;
      }
      const bridge = getNativeBridge();
      if (bridge?.getAvailableStorageBytes) {
        try {
          return await bridge.getAvailableStorageBytes(destRoot);
        } catch {
          return null;
        }
      }
      const iosBridge = getIosNativeBridge();
      if (iosBridge?.getAvailableStorageBytes && destRoot) {
        try {
          const restored = await restoreIosPathIfNeeded(destRoot);
          return await iosBridge.getAvailableStorageBytes(stripFileScheme(restored));
        } catch {
          // Fall back to RNFS.
        }
      }
      try {
        const fs = loadRnfs();
        const info = await fs.getFSInfo();
        return Number.isFinite(info.freeSpace) ? info.freeSpace : null;
      } catch {
        return null;
      }
    },

    isSafDestination() {
      try {
        return isAndroidNativeReady() ? getDestination().kind === 'saf' : false;
      } catch {
        return false;
      }
    },
  };
}

export async function readMobileNetworkTransportState(): Promise<NetworkTransportState> {
  const bridge = getNativeBridge();
  if (bridge?.getNetworkTransportState) {
    try {
      return await bridge.getNetworkTransportState();
    } catch {
      return {connected: false, interfaceKind: 'none', isMetered: true, isRoaming: false};
    }
  }
  const iosBridge = getIosNativeBridge();
  if (iosBridge?.getNetworkTransportState) {
    try {
      return await iosBridge.getNetworkTransportState();
    } catch {
      return {connected: false, interfaceKind: 'none', isMetered: true, isRoaming: false};
    }
  }
  return {connected: false, interfaceKind: 'none', isMetered: true, isRoaming: false};
}

export async function readMobileDevicePowerState(): Promise<DevicePowerState> {
  const bridge = getNativeBridge();
  if (bridge?.getBatteryState) {
    try {
      return await bridge.getBatteryState();
    } catch {
      return {isCharging: false, batteryLevel: null, isPowerSaveMode: false};
    }
  }
  const iosBridge = getIosNativeBridge();
  if (iosBridge?.getBatteryState) {
    try {
      return await iosBridge.getBatteryState();
    } catch {
      return {isCharging: false, batteryLevel: null, isPowerSaveMode: false};
    }
  }
  return {isCharging: false, batteryLevel: null, isPowerSaveMode: false};
}

export interface SyncBackgroundScheduler {
  scheduleBackgroundSync(
    intervalMinutes: number,
    requireUnmetered: boolean,
    requireCharging: boolean,
  ): Promise<boolean>;
  scheduleDeferredRetry(
    delaySeconds: number,
    requireUnmetered: boolean,
    requireCharging: boolean,
  ): Promise<boolean>;
  cancelBackgroundSync(): Promise<boolean>;
}

export const mobileBackgroundScheduler: SyncBackgroundScheduler = {
  async scheduleBackgroundSync(intervalMinutes, requireUnmetered, requireCharging) {
    const bridge = getNativeBridge();
    if (!bridge?.scheduleBackgroundSync) return false;
    try {
      return await bridge.scheduleBackgroundSync(
        intervalMinutes,
        requireUnmetered,
        requireCharging,
      );
    } catch {
      return false;
    }
  },
  async scheduleDeferredRetry(delaySeconds, requireUnmetered, requireCharging) {
    const bridge = getNativeBridge();
    if (!bridge?.scheduleDeferredRetry) return false;
    try {
      return await bridge.scheduleDeferredRetry(delaySeconds, requireUnmetered, requireCharging);
    } catch {
      return false;
    }
  },
  async cancelBackgroundSync() {
    const bridge = getNativeBridge();
    if (!bridge?.cancelBackgroundSync) return false;
    try {
      return await bridge.cancelBackgroundSync();
    } catch {
      return false;
    }
  },
};
