import type {DownloadConnectionDetails} from '../zustand/downloadConnectionsStore';
import {fetch} from 'expo/fetch';
import * as FS from '@dr.pogodin/react-native-fs';
import {fromByteArray} from 'base64-js';
import {digestStringAsync, CryptoDigestAlgorithm} from 'expo-crypto';
import {hashDownloadId} from '../downloadId';
import {multipartMinimum, probeDownload} from '../downloadRangeProbe';
import type {DownloadBackendContext} from './types';

const blockSize = 4 * 1024 * 1024;
const writeBufferSize = 512 * 1024;
const chunkIdleTimeoutMs = 15000;
const maxBlockRetries = 2;
const publishIntervalMs = 400;

const directory = (id: string) => FS.LibraryDirectoryPath + '/Application Support/VegaTransfers/' + hashDownloadId(id) + '.ranges';
export async function clearRanges(id: string) {
  const path = directory(id);
  if (await FS.exists(path)) await FS.unlink(path);
}

class RangeMismatchError extends Error {}

function concatChunks(chunks: Uint8Array[], totalLength: number): Uint8Array {
  if (chunks.length === 1) return chunks[0];
  const merged = new Uint8Array(totalLength);
  let position = 0;
  for (const chunk of chunks) {
    merged.set(chunk, position);
    position += chunk.length;
  }
  return merged;
}

function waitBeforeRetry(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new Error('Aborted'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      reject(new Error('Aborted'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort);
  });
}

// A marker is committed only after every byte of its block is on disk.
export async function downloadRanges({record, destination}: DownloadBackendContext, controller: AbortController,
  progress: (bytes: number, total: number) => void,
  reportParts?: (details: DownloadConnectionDetails) => void): Promise<boolean> {
  const {url, headers, id} = record;
  const {size, etag, lastModified} = await probeDownload(url, headers, controller.signal);
  const validator = etag || lastModified;
  if (!validator || !size || size < multipartMinimum || controller.signal.aborted) return false;
  const total = size;
  const path = destination.stagingPath.replace(/^file:\/\//, '');
  const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([url, headers, validator, size, path]));
  const checkpoint = directory(id) + '/' + identity;
  if (!(await FS.exists(path)) || !(await FS.exists(checkpoint))) {
    await clearRanges(id);
    await FS.mkdir(checkpoint);
    await FS.writeFile(path, '', 'base64');
  }
  const completed = new Set(await FS.readdir(checkpoint));
  const blockCount = Math.ceil(total / blockSize);
  const limit = Math.min(blockCount, [2, 4, 6].includes(record.downloadConnections || 0) ? record.downloadConnections! : 4);
  const parts = Array.from({length: limit}, (_, index) => {
    const first = Math.floor(index * blockCount / limit);
    const stop = Math.floor((index + 1) * blockCount / limit);
    const remaining: number[] = [];
    let bytes = 0;
    for (let block = first; block < stop; block++) {
      if (completed.has(String(block))) bytes += Math.min(blockSize, total - block * blockSize);
      else remaining.push(block);
    }
    return {remaining, bytes, total: Math.min(total, stop * blockSize) - first * blockSize};
  });
  const activeParts = parts.map(() => false);
  const lastPartBytes = parts.map(part => part.bytes);
  const partSpeeds = parts.map(() => 0);
  let bytes = parts.reduce((sum, part) => sum + part.bytes, 0);
  let lastSampleTime = Date.now();
  let lastUpdate = -Infinity;
  function publish(force = false) {
    const now = Date.now();
    if (!force && now - lastUpdate < publishIntervalMs && bytes !== total) return;
    const elapsedSec = (now - lastSampleTime) / 1000;
    if (elapsedSec >= 0.05) {
      for (let i = 0; i < parts.length; i++) {
        partSpeeds[i] = Math.max(0, (parts[i].bytes - lastPartBytes[i]) / elapsedSec);
        lastPartBytes[i] = parts[i].bytes;
      }
      lastSampleTime = now;
    }
    lastUpdate = now;
    progress(bytes, total);
    reportParts?.({
      ranges: [],
      connectionLimit: limit,
      connections: parts.filter((part, i) => activeParts[i] && part.bytes < part.total).length,
      parts: parts.map((part, i) => ({
        bytes: part.bytes,
        total: part.total,
        speed: activeParts[i] && part.bytes < part.total ? partSpeeds[i] : 0,
        active: activeParts[i] && part.bytes < part.total,
      })),
    });
  }
  publish(true);
  const requests = new AbortController();
  const stop = () => requests.abort();
  controller.signal.addEventListener('abort', stop);
  const preconditionHeaders: Record<string, string> = etag && !etag.startsWith('W/')
    ? {'If-Match': etag}
    : lastModified ? {'If-Unmodified-Since': lastModified} : {};

  async function fetchBlock(index: number, part: typeof parts[number]) {
    const start = index * blockSize;
    const end = Math.min(total, start + blockSize) - 1;
    const range = start + '-' + end;
    for (let attempt = 0; attempt <= maxBlockRetries; attempt++) {
      if (controller.signal.aborted || requests.signal.aborted) return;
      let attemptBytes = 0;
      const attemptController = new AbortController();
      const abortAttempt = () => attemptController.abort();
      requests.signal.addEventListener('abort', abortAttempt);
      let idleTimer: ReturnType<typeof setTimeout> | undefined;
      const resetIdleTimer = () => {
        if (idleTimer !== undefined) clearTimeout(idleTimer);
        idleTimer = setTimeout(abortAttempt, chunkIdleTimeoutMs);
      };
      resetIdleTimer();
      try {
        const response = await fetch(url, {
          headers: {...headers, Range: 'bytes=' + range, ...preconditionHeaders, 'Accept-Encoding': 'identity'},
          signal: attemptController.signal,
        });
        if (response.status === 200 || response.status === 412) {
          throw new RangeMismatchError('Server changed or rejected range request');
        }
        if (response.status !== 206) {
          throw new Error(`Unexpected HTTP ${response.status} for byte range`);
        }
        const contentRange = /^bytes\s+(\d+)-(\d+)\/(\d+)$/i.exec((response.headers.get('content-range') || '').trim());
        const responseEtag = (response.headers.get('etag') || '').trim();
        const responseLastModified = (response.headers.get('last-modified') || '').trim();
        const encoding = (response.headers.get('content-encoding') || '').trim().toLowerCase();
        if (!contentRange || Number(contentRange[1]) !== start || Number(contentRange[2]) !== end || Number(contentRange[3]) !== total ||
            (etag && responseEtag && responseEtag !== etag) ||
            (!etag && lastModified && responseLastModified && responseLastModified !== lastModified) ||
            (encoding && encoding !== 'identity')) {
          throw new RangeMismatchError('Server changed its range response');
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error('Missing download body');
        let writeOffset = start;
        let chunks: Uint8Array[] = [];
        let buffered = 0;
        const flush = async () => {
          if (buffered === 0) return;
          const merged = concatChunks(chunks, buffered);
          chunks = [];
          buffered = 0;
          await FS.write(path, fromByteArray(merged), writeOffset, 'base64');
          writeOffset += merged.length;
        };
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          resetIdleTimer();
          if (writeOffset + buffered + result.value.length > end + 1) {
            throw new RangeMismatchError('Oversized range');
          }
          chunks.push(result.value);
          buffered += result.value.length;
          attemptBytes += result.value.length;
          bytes += result.value.length;
          part.bytes += result.value.length;
          if (buffered >= writeBufferSize) await flush();
          publish();
        }
        await flush();
        if (writeOffset !== end + 1) throw new Error('Incomplete range');
        await FS.writeFile(checkpoint + '/' + index, '', 'utf8');
        return;
      } catch (error) {
        bytes -= attemptBytes;
        part.bytes -= attemptBytes;
        if (controller.signal.aborted || requests.signal.aborted || error instanceof RangeMismatchError || attempt === maxBlockRetries) {
          throw error;
        }
        await waitBeforeRetry(400 * (attempt + 1), requests.signal);
      } finally {
        if (idleTimer !== undefined) clearTimeout(idleTimer);
        requests.signal.removeEventListener('abort', abortAttempt);
      }
    }
  }

  async function worker(part: typeof parts[number], partIndex: number) {
    if (part.remaining.length === 0) return;
    activeParts[partIndex] = true;
    try {
      for (const index of part.remaining) {
        if (controller.signal.aborted || requests.signal.aborted) break;
        await fetchBlock(index, part);
      }
    } catch (error) {
      stop();
      throw error;
    } finally {
      activeParts[partIndex] = false;
    }
  }
  try {
    const results = await Promise.allSettled(parts.map((part, index) => worker(part, index)));
    const succeeded = !controller.signal.aborted && results.every(result => result.status === 'fulfilled') && Number((await FS.stat(path)).size) === total;
    if (succeeded) publish(true);
    return succeeded;
  } finally {
    stop();
    controller.signal.removeEventListener('abort', stop);
  }
}
