import {NativeModules, Platform} from 'react-native';
import {settingsStorage} from './storage';
import {waitForWarpReady} from './services/warpService';
import {
  TorrentDisabledError,
  TorrentWarpKillSwitchError,
  isTorrentWarpKillSwitchError,
} from './torrentStream';

const {TorrentModule} = NativeModules;

const normalizeKillSwitchError = (error: unknown): unknown =>
  isTorrentWarpKillSwitchError(error)
    ? new TorrentWarpKillSwitchError(
        error instanceof Error ? error.message : undefined,
      )
    : error;

export interface TorrentFile {
  index: number;
  name: string;
  path: string;
  size: number;
}

export interface TorrentAddResult {
  infoHash: string;
  state: string;
  hasMetadata: boolean;
  name?: string;
  totalSize?: number;
  files?: TorrentFile[];
}

export interface TorrentStats {
  state: string;
  progress: number;
  downloadRate: number;
  uploadRate: number;
  numPeers: number;
  numSeeds: number;
  totalDone: number;
  totalWanted: number;
  hasMetadata: boolean;
}

export interface TorrentCompleteResult {
  success: boolean;
  outputPath: string;
  fileName: string;
  size: number;
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_BTIH = /(xt(?:\.\d+)?=urn:btih:)([a-z2-7]{32})(?=[&#]|$)/gi;

/** Decodes an RFC 4648 base32 string (no padding) to lowercase hex. */
export function base32ToHex(input: string): string {
  let bits = 0;
  let value = 0;
  let hex = '';
  for (const char of input.toUpperCase()) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) {
      throw new Error(`Invalid base32 character: ${char}`);
    }
    value = ((value << 5) | index) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      hex += ((value >>> bits) & 0xff).toString(16).padStart(2, '0');
    }
  }
  return hex;
}

/**
 * The native module only recognizes 40-char hex info hashes, so base32
 * btih magnets are rewritten to hex. Anything else is returned unchanged.
 */
export function normalizeMagnetLink(magnetOrUrl: string): string {
  if (!/^magnet:/i.test(magnetOrUrl)) {
    return magnetOrUrl;
  }
  return magnetOrUrl.replace(
    BASE32_BTIH,
    (_match, prefix: string, hash: string) => prefix + base32ToHex(hash),
  );
}

class TorrentManager {
  private streamPort: number | null = null;
  private isInitialized = false;

  private async ensureWarpReadyIfKillSwitch(): Promise<void> {
    if (!settingsStorage.isTorrentWarpKillSwitchEnabled()) {
      return;
    }
    const ready = await waitForWarpReady();
    if (!ready) {
      throw new TorrentWarpKillSwitchError();
    }
  }

  async init(): Promise<void> {
    if (Platform.OS !== 'android') {
      throw new Error(Platform.OS === 'ios' ? 'Torrent streaming and downloads are not implemented in this iOS port. Choose an HTTP or HLS server.' : 'Torrent streaming is only supported on Android');
    }
    if (!settingsStorage.isTorrentEnabled()) {
      throw new TorrentDisabledError();
    }
    await this.ensureWarpReadyIfKillSwitch();
    if (this.isInitialized) {
      return;
    }

    try {
      await this.syncConfig();
      const result = await TorrentModule.initEngine();
      this.streamPort = result.streamPort;
      this.isInitialized = true;
      console.log('TorrentManager initialized, stream port:', this.streamPort);
    } catch (error) {
      console.error('Failed to init TorrentModule:', error);
      throw normalizeKillSwitchError(error);
    }
  }

  async syncConfig(): Promise<void> {
    if (Platform.OS !== 'android' || !TorrentModule?.setTorrentConfig) {
      return;
    }
    await TorrentModule.setTorrentConfig(
      !settingsStorage.isTorrentSeedingEnabled(),
      settingsStorage.isTorrentRouteViaWarp(),
      settingsStorage.isTorrentWarpKillSwitchEnabled(),
    );
  }

  async stopSession(): Promise<void> {
    this.isInitialized = false;
    this.streamPort = null;
    if (Platform.OS !== 'android' || !TorrentModule?.stopSession) {
      return;
    }
    await TorrentModule.stopSession();
  }

  async addTorrent(
    magnetOrUrl: string,
    options?: {output_folder?: string; file_name?: string},
  ): Promise<TorrentAddResult> {
    await this.init();
    await this.ensureWarpReadyIfKillSwitch();
    try {
      return await TorrentModule.addTorrent(
        normalizeMagnetLink(magnetOrUrl),
        options?.output_folder || null,
        options?.file_name || null,
      );
    } catch (error) {
      throw normalizeKillSwitchError(error);
    }
  }

  async getStats(infoHash: string): Promise<TorrentStats> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      throw new Error('Torrent session is not active');
    }
    return await TorrentModule.getStats(infoHash);
  }

  async getFiles(infoHash: string): Promise<TorrentFile[]> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      throw new Error('Torrent session is not active');
    }
    return await TorrentModule.getFiles(infoHash);
  }

  /**
   * Prioritizes the pieces a player reads first. [resuming] skips the opening
   * minutes, since playback starts mid-file. Without [fullDownload], only about
   * a minute ahead of playback downloads.
   */
  async prepareVideoFile(
    infoHash: string,
    fileIndex = 0,
    resuming = false,
    fullDownload = true,
  ): Promise<boolean> {
    await this.init();
    try {
      return await TorrentModule.prepareVideoFile(
        infoHash,
        fileIndex,
        resuming,
        fullDownload,
      );
    } catch (error) {
      throw normalizeKillSwitchError(error);
    }
  }

  /** Lets the stream server size its one-minute buffer from the video bitrate. */
  async setStreamDuration(
    infoHash: string,
    durationSeconds: number,
  ): Promise<void> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      return;
    }
    await TorrentModule.setStreamDuration(infoHash, durationSeconds);
  }

  async getStreamUrl(infoHash: string, fileIndex = 0): Promise<string> {
    await this.init();
    try {
      return await TorrentModule.getStreamUrl(infoHash, fileIndex);
    } catch (error) {
      throw normalizeKillSwitchError(error);
    }
  }

  async pauseTorrent(infoHash: string): Promise<void> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      return;
    }
    await TorrentModule.pauseTorrent(infoHash);
  }

  async resumeTorrent(infoHash: string): Promise<void> {
    await this.init();
    await this.ensureWarpReadyIfKillSwitch();
    try {
      await TorrentModule.resumeTorrent(infoHash);
    } catch (error) {
      throw normalizeKillSwitchError(error);
    }
  }

  async completeTorrent(infoHash: string): Promise<TorrentCompleteResult> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      throw new Error('Torrent session is not active');
    }
    return await TorrentModule.completeTorrent(infoHash);
  }

  async deleteTorrent(infoHash: string, deleteFiles = true): Promise<void> {
    if (Platform.OS !== 'android' || !this.isInitialized) {
      return;
    }
    await TorrentModule.deleteTorrent(infoHash, deleteFiles);
  }

  async clearStreamCache(): Promise<boolean> {
    if (Platform?.OS !== 'android' || !TorrentModule?.clearStreamCache) {
      return false;
    }
    try {
      return Boolean(await TorrentModule.clearStreamCache());
    } catch {
      return false;
    }
  }
}

export const torrentManager = new TorrentManager();
