import {bytesToHex, hkdfSha256, sha256, utf8ToBytes} from './lanCrypto';

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface P2pChunkFrame {
  streamId: string;
  kind: 'rpc' | 'file';
  seq: number;
  index: number;
  total: number;
  payload: string;
}

export const P2P_CONTROL_CHANNEL_LABEL = 'vega-sync-control-v2';
export const P2P_FILES_CHANNEL_LABEL = 'vega-sync-files-v2';
export const P2P_MAX_FRAME_PAYLOAD_CHARS = 16 * 1024;
export const P2P_HIGH_WATERMARK_BYTES = 256 * 1024;

export function deriveSignalKey(
  pairKey: Uint8Array,
  deviceIdA: string,
  deviceIdB: string,
): Uint8Array {
  const ordered = [deviceIdA.trim(), deviceIdB.trim()].sort();
  return hkdfSha256(
    utf8ToBytes('vega-sync-v2-signal'),
    pairKey,
    utf8ToBytes(`room:${ordered[0]}|${ordered[1]}`),
    32,
  );
}

export function deriveRoomId(signalKey: Uint8Array): string {
  return bytesToHex(sha256(utf8ToBytes(`vega-sync-v2-room:${bytesToHex(signalKey)}`)));
}

export function deriveSignalToken(signalKey: Uint8Array): string {
  return bytesToHex(sha256(utf8ToBytes(`vega-sync-v2-join:${bytesToHex(signalKey)}`)));
}

export function isRelayIceCandidate(candidate: string | null | undefined): boolean {
  return typeof candidate === 'string' && /\btyp\s+relay\b/i.test(candidate);
}

export function filterDirectOnlyIceServers(iceServers: readonly IceServerEntry[]): IceServerEntry[] {
  const out: IceServerEntry[] = [];
  for (const entry of iceServers) {
    const list = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
    const stunOnly = list
      .map(u => u.trim())
      .filter(u => /^stuns?:/i.test(u));
    if (stunOnly.length > 0) {
      out.push({urls: stunOnly.length === 1 ? stunOnly[0] : stunOnly});
    }
  }
  return out;
}

export function validateSignalingUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Signaling server URL is required');
  }
  const match = /^(wss|ws|https):\/\/([^/?#]+)(\/[^?#]*)?$/i.exec(trimmed);
  if (!match) {
    throw new Error('Signaling URL must start with wss:// (or https://)');
  }
  const [, rawScheme, authority, rawPath] = match;
  if (authority.includes('@')) {
    throw new Error('Signaling URL must not include credentials');
  }
  const scheme = rawScheme.toLowerCase() === 'https' ? 'wss' : rawScheme.toLowerCase();
  const hostPart = authority.startsWith('[')
    ? authority.slice(0, authority.indexOf(']') + 1).toLowerCase()
    : authority.split(':')[0].toLowerCase();
  if (scheme === 'ws' && hostPart !== '127.0.0.1' && hostPart !== '[::1]' && hostPart !== 'localhost') {
    throw new Error('Insecure ws:// signaling is only permitted on loopback');
  }
  const path = (rawPath || '').replace(/\/+$/, '');
  return `${scheme}://${authority.toLowerCase()}${path}`;
}

export function splitPayloadIntoFrames(
  streamId: string,
  kind: 'rpc' | 'file',
  seq: number,
  payload: string,
  maxChars = P2P_MAX_FRAME_PAYLOAD_CHARS,
): P2pChunkFrame[] {
  const step = Math.max(256, maxChars);
  const total = Math.max(1, Math.ceil(payload.length / step));
  const frames: P2pChunkFrame[] = [];
  for (let index = 0; index < total; index += 1) {
    frames.push({
      streamId,
      kind,
      seq,
      index,
      total,
      payload: payload.slice(index * step, (index + 1) * step),
    });
  }
  return frames;
}

export function encodeP2pFrame(frame: P2pChunkFrame): string {
  return JSON.stringify(frame);
}

export function decodeP2pFrame(raw: string): P2pChunkFrame | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > P2P_MAX_FRAME_PAYLOAD_CHARS + 1024) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<P2pChunkFrame>;
    if (
      typeof parsed.streamId !== 'string' ||
      (parsed.kind !== 'rpc' && parsed.kind !== 'file') ||
      typeof parsed.seq !== 'number' ||
      !Number.isInteger(parsed.seq) ||
      parsed.seq < 0 ||
      !Number.isInteger(parsed.index) ||
      !Number.isInteger(parsed.total) ||
      parsed.total! < 1 ||
      parsed.total! > 4096 ||
      parsed.index! < 0 ||
      parsed.index! >= parsed.total! ||
      typeof parsed.payload !== 'string'
    ) {
      return null;
    }
    return parsed as P2pChunkFrame;
  } catch {
    return null;
  }
}

export class P2pFrameReassembler {
  private readonly buckets = new Map<
    string,
    {kind: 'rpc' | 'file'; seq: number; total: number; parts: string[]; count: number; bytes: number; createdAtMs: number}
  >();
  private readonly maxStreams: number;
  private readonly maxTotalBytes: number;
  private readonly ttlMs: number;
  private totalBytes = 0;

  constructor(maxStreams = 16, maxTotalBytes = 8 * 1024 * 1024, ttlMs = 30_000) {
    this.maxStreams = maxStreams;
    this.maxTotalBytes = maxTotalBytes;
    this.ttlMs = ttlMs;
  }

  private removeBucket(streamId: string): void {
    const existing = this.buckets.get(streamId);
    if (!existing) return;
    this.totalBytes = Math.max(0, this.totalBytes - existing.bytes);
    this.buckets.delete(streamId);
  }

  private pruneExpired(nowMs: number): void {
    for (const [id, bucket] of this.buckets) {
      if (nowMs - bucket.createdAtMs > this.ttlMs) {
        this.removeBucket(id);
      }
    }
  }

  push(frame: P2pChunkFrame, nowMs = Date.now()): {kind: 'rpc' | 'file'; seq: number; payload: string} | null {
    this.pruneExpired(nowMs);
    let bucket = this.buckets.get(frame.streamId);
    if (!bucket) {
      if (this.buckets.size >= this.maxStreams) {
        const oldest = this.buckets.keys().next().value;
        if (oldest !== undefined) this.removeBucket(oldest);
      }
      bucket = {
        kind: frame.kind,
        seq: frame.seq,
        total: frame.total,
        parts: new Array<string>(frame.total),
        count: 0,
        bytes: 0,
        createdAtMs: nowMs,
      };
      this.buckets.set(frame.streamId, bucket);
    }
    if (bucket.total !== frame.total || bucket.kind !== frame.kind || bucket.seq !== frame.seq) {
      this.removeBucket(frame.streamId);
      return null;
    }
    if (bucket.parts[frame.index] === undefined) {
      const addBytes = frame.payload.length;
      if (this.totalBytes + addBytes > this.maxTotalBytes) {
        this.removeBucket(frame.streamId);
        return null;
      }
      bucket.parts[frame.index] = frame.payload;
      bucket.count += 1;
      bucket.bytes += addBytes;
      this.totalBytes += addBytes;
    }
    if (bucket.count === bucket.total) {
      const result = {kind: bucket.kind, seq: bucket.seq, payload: bucket.parts.join('')};
      this.removeBucket(frame.streamId);
      return result;
    }
    return null;
  }

  clear(): void {
    this.buckets.clear();
    this.totalBytes = 0;
  }
}
