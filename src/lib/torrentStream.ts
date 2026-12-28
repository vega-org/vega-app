// Hashes of empty payloads that providers return in place of a real torrent.
const DUMMY_TORRENT_HASHES = [
  'd41d0cfbf8baa3ce04a7074b0c486243dd5fbd00',
  'd41d8cd98f00b204e9800998ecf8427e',
];

// Some provider labels and older Android error messages still use the old wording.
export const formatP2pText = (text: string): string =>
  text.replace(
    /((?:https?:\/\/|magnet:)\S+|\.torrent\b)|\b(?:P2P[ \t]+)?(?:BitTorrent|torrent(?:s|ing)?)\b/gi,
    (_match, linkOrExtension?: string) => linkOrExtension ?? 'P2P',
  );

export class TorrentDisabledError extends Error {
  constructor(message = 'P2P is disabled in Settings.') {
    super(message);
    this.name = 'TorrentDisabledError';
  }
}

export class TorrentWarpKillSwitchError extends Error {
  constructor(
    message = 'P2P blocked by WARP kill switch. Connect Cloudflare WARP in Settings → Network or turn off the kill switch.',
  ) {
    super(message);
    this.name = 'TorrentWarpKillSwitchError';
  }
}

export const isTorrentWarpKillSwitchError = (error: unknown): boolean =>
  error instanceof TorrentWarpKillSwitchError ||
  (typeof error === 'object' &&
    error !== null &&
    (error as {code?: unknown}).code === 'WARP_KILL_SWITCH');

export const isTorrentUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const trimmed = url.trim().toLowerCase();
  if (trimmed.startsWith('magnet:')) return true;
  // Older torrent downloads were saved as video files named `.torrent`.
  // A local file is never a torrent source, so play it directly.
  if (/^(file|content):|^\//.test(trimmed)) return false;
  return /\.torrent(?:[?#]|$)/.test(trimmed);
};

export const isTorrentStream = (stream?: {link?: string | null; type?: string | null}) =>
  stream?.type === 'torrent' || isTorrentUrl(stream?.link);

export const isDummyTorrentLink = (link: string) =>
  !link || DUMMY_TORRENT_HASHES.some(hash => link.includes(hash));

const VIDEO_EXTENSIONS = [
  '.mp4',
  '.mkv',
  '.avi',
  '.webm',
  '.mov',
  '.ts',
  '.flv',
  '.wmv',
  '.m4v',
];

// Picks the largest video file in a torrent, or the first file when none
// looks like a video.
export const pickVideoFileIndex = (
  files: {index: number; name: string; size: number}[],
): number => {
  if (!files || files.length === 0) {
    throw new Error('No files found in the P2P source');
  }
  let bestIndex = 0;
  let bestSize = 0;
  for (const f of files) {
    const name = f.name.toLowerCase();
    if (VIDEO_EXTENSIONS.some(ext => name.endsWith(ext)) && f.size > bestSize) {
      bestIndex = f.index;
      bestSize = f.size;
    }
  }
  return bestIndex;
};

export interface ResolveTorrentStreamOptions {
  addTorrent: (link: string) => Promise<{infoHash: string}>;
  deleteTorrent: (infoHash: string) => Promise<unknown>;
  findVideoFileIndex: (infoHash: string) => Promise<number>;
  prepareVideoFile: (infoHash: string, fileIndex: number) => Promise<unknown>;
  getStreamUrl: (infoHash: string, fileIndex: number) => Promise<string>;
  // Called once the torrent exists, so the caller can track and clean it up.
  onAdded: (infoHash: string) => void;
  isCancelled: () => boolean;
}

// Resolves a torrent link to its local stream URL, or null when the caller
// moved on while a step was pending, so a stale stream is never applied.
export const resolveTorrentStream = async (
  link: string,
  options: ResolveTorrentStreamOptions,
): Promise<{streamUrl: string; preparation: Promise<unknown>} | null> => {
  const {infoHash} = await options.addTorrent(link);
  if (options.isCancelled()) {
    options.deleteTorrent(infoHash).catch(() => {});
    return null;
  }
  options.onAdded(infoHash);

  const fileIndex = await options.findVideoFileIndex(infoHash);
  if (options.isCancelled()) {
    options.deleteTorrent(infoHash).catch(() => {});
    return null;
  }

  const preparation = options.prepareVideoFile(infoHash, fileIndex);
  const streamUrl = await options.getStreamUrl(infoHash, fileIndex);
  if (options.isCancelled()) {
    options.deleteTorrent(infoHash).catch(() => {});
    preparation.catch(() => {});
    return null;
  }
  return {streamUrl, preparation};
};
