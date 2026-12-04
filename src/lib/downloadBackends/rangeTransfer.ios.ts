import type {DownloadConnectionDetails} from '../zustand/downloadConnectionsStore';
import {fetch} from 'expo/fetch';
import * as FS from '@dr.pogodin/react-native-fs';
import {fromByteArray} from 'base64-js';
import {digestStringAsync, CryptoDigestAlgorithm} from 'expo-crypto';
import {hashDownloadId} from '../downloadId';
import {multipartMinimum, probeDownload} from '../downloadRangeProbe';
import type {DownloadBackendContext} from './types';

const blockSize = 4 * 1024 * 1024;
const directory = (id: string) => FS.LibraryDirectoryPath + '/Application Support/VegaTransfers/' + hashDownloadId(id) + '.ranges';
export async function clearRanges(id: string) {
  const path = directory(id);
  if (await FS.exists(path)) await FS.unlink(path);
}

// A marker is committed only after every byte of its block is on disk.
export async function downloadRanges({record, destination}: DownloadBackendContext, controller: AbortController,
  progress: (bytes: number, total: number) => void,
  reportParts?: (details: DownloadConnectionDetails) => void): Promise<boolean> {
  const {url, headers, id} = record;
  const {size, etag} = await probeDownload(url, headers, controller.signal);
  if (!etag || !size || size < multipartMinimum || controller.signal.aborted) return false;
  const total = size;
  const path = destination.stagingPath.replace(/^file:\/\//, '');
  const identity = await digestStringAsync(CryptoDigestAlgorithm.SHA256, JSON.stringify([url, headers, etag, size, path]));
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
  let bytes = parts.reduce((sum, part) => sum + part.bytes, 0);
  let lastUpdate = -Infinity;
  function publish() {
    progress(bytes, total);
    const now = Date.now();
    if (now - lastUpdate < 400 && bytes !== total) return;
    lastUpdate = now;
    reportParts?.({ranges: [], connectionLimit: limit,
      connections: parts.filter(part => part.bytes < part.total).length,
      parts: parts.map(part => ({bytes: part.bytes, total: part.total}))});
  }
  publish();
  const requests = new AbortController();
  const stop = () => requests.abort();
  controller.signal.addEventListener('abort', stop);
  async function worker(part: typeof parts[number]) {
    try {
      for (const index of part.remaining) {
        if (controller.signal.aborted || requests.signal.aborted) break;
        const start = index * blockSize;
        const end = Math.min(total, start + blockSize) - 1;
        const range = start + '-' + end;
        const response = await fetch(url, {headers: {...headers, Range: 'bytes=' + range, 'If-Match': etag!, 'Accept-Encoding': 'identity'}, signal: requests.signal});
        if (response.status !== 206 || response.headers.get('content-range') !== 'bytes ' + range + '/' + total ||
            response.headers.get('etag') !== etag || ![null, 'identity'].includes(response.headers.get('content-encoding'))) {
          throw new Error('Server changed its range response');
        }
        const reader = response.body?.getReader();
        if (!reader) throw new Error('Missing download body');
        let offset = start;
        for (;;) {
          const result = await reader.read();
          if (result.done) break;
          if (offset + result.value.length > end + 1) throw new Error('Oversized range');
          await FS.write(path, fromByteArray(result.value), offset, 'base64');
          offset += result.value.length;
          bytes += result.value.length;
          part.bytes += result.value.length;
          publish();
        }
        if (offset !== end + 1) throw new Error('Incomplete range');
        await FS.writeFile(checkpoint + '/' + index, '', 'utf8');
      }
    } catch (error) {
      stop();
      throw error;
    }
  }
  try {
    const results = await Promise.allSettled(parts.map(worker));
    return !controller.signal.aborted && results.every(result => result.status === 'fulfilled') && Number((await FS.stat(path)).size) === total;
  } finally {
    stop();
    controller.signal.removeEventListener('abort', stop);
  }
}
