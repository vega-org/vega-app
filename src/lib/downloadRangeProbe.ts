import {fetch} from 'expo/fetch';

export type RangeInfo = {size?: number; ranges?: boolean; etag?: string};
export const multipartMinimum = 16 * 1024 * 1024;

export async function probeDownload(url: string, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<RangeInfo> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return {};
  signal?.addEventListener('abort', abort);
  const timer = setTimeout(abort, 6000);
  try {
    const response = await fetch(url, {headers: {...headers, Range: 'bytes=0-0', 'Accept-Encoding': 'identity'}, signal: controller.signal});
    if (response.status === 200) {
      const size = Number(response.headers.get('content-length'));
      return {size: Number.isSafeInteger(size) && size > 0 ? size : undefined, ranges: false};
    }
    const match = /^bytes 0-0\/(\d+)$/i.exec(response.headers.get('content-range') || '');
    if (response.status !== 206 || !match) return {};
    const size = Number(match[1]);
    const validator = response.headers.get('etag') || '';
    if (!Number.isSafeInteger(size) || size < 1) return {};
    return {size, ranges: true, etag: /^"[^"]*"$/.test(validator) ? validator : undefined};
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
    controller.abort();
    signal?.removeEventListener('abort', abort);
  }
}
