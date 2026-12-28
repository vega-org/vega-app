import type {Stream} from '../providers/types';
import {formatP2pText} from '../torrentStream';

export function serverLabels(streams: readonly Stream[]) {
  const counts = new Map<string, number>();
  const seen = new Map<string, number>();
  const titles = streams.map(({server}) => formatP2pText(server || ''));
  for (const title of titles) counts.set(title, (counts.get(title) ?? 0) + 1);
  return streams.map(({link}, index) => {
    const server = titles[index];
    if (!server || counts.get(server) === 1) {
      return {title: server || `Server ${index + 1}`, detail: undefined};
    }
    const ordinal = (seen.get(server) ?? 0) + 1;
    seen.set(server, ordinal);
    let detail: string | undefined;
    try {
      const url = new URL(link);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        const suffix = url.pathname.match(/\.(?:mkv\.zip|zip|mkv|mp4|webm|m3u8|mov)$/i)?.[0];
        detail = [url.hostname, suffix].filter(Boolean).join(' · ');
      }
    } catch {
      // Opaque provider links can still be distinguished by ordinal.
    }
    return {title: `${server} ${ordinal}`, detail};
  });
}
