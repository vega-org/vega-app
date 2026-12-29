import {useEffect, useState} from 'react';
import {NativeModules} from 'react-native';
import type {Chapter} from '../player/chapters';
import type {Stream} from '../providers/types';

const ONLINE_PROBE_DELAY_MS = 800;
const directVideoTypes = new Set(['mp4', 'm4v', 'mov', 'mkv', 'webm']);
const playlistTypes = new Set(['hls', 'm3u8', 'm3u', 'dash', 'mpd', 'ism']);
let nextRequestId = 0;

function probeKind(stream?: Stream): 'local' | 'online' | undefined {
  if (!stream?.link) return undefined;
  if (/^(?:file:\/\/|content:\/\/|\/)/i.test(stream.link)) return 'local';
  if (!/^https?:\/\//i.test(stream.link)) return undefined;
  const type = stream.type?.toLowerCase();
  const path = stream.link.split(/[?#]/, 1)[0];
  if (playlistTypes.has(type) || /\.(?:m3u8?|mpd|ism)(?:\/|$)/i.test(path)) {
    return undefined;
  }
  if (directVideoTypes.has(type) || /\.(?:mp4|m4v|mov|mkv|webm)$/i.test(path)) {
    return 'online';
  }
}

export function useEmbeddedChapters(stream: Stream | undefined, allowOnline: boolean) {
  const kind = probeKind(stream);
  const enabled = kind === 'local' || (kind === 'online' && allowOnline);
  const [result, setResult] = useState<{stream: Stream; chapters: Chapter[]}>();

  useEffect(() => {
    const native = NativeModules.VegaRemoteDelivery;
    if (!stream || !enabled || result?.stream === stream ||
        !native?.probeChapters || !native?.cancelChapterProbe) {
      return;
    }
    const requestId = String(++nextRequestId);
    let active = true;
    let pending = false;
    const start = async () => {
      pending = true;
      let chapters: Chapter[] = [];
      try {
        const items = await native.probeChapters(requestId, stream.link, stream.headers ?? {});
        if (Array.isArray(items)) chapters = items;
      } catch {
        // Embedded chapters are optional.
      } finally {
        pending = false;
      }
      if (active) setResult({stream, chapters});
    };

    let delay: ReturnType<typeof setTimeout> | undefined;
    if (kind === 'online') delay = setTimeout(start, ONLINE_PROBE_DELAY_MS);
    else void start();

    return () => {
      active = false;
      if (delay !== undefined) clearTimeout(delay);
      if (pending) native.cancelChapterProbe(requestId);
    };
  }, [enabled, kind, result, stream]);

  return enabled && result?.stream === stream ? result?.chapters : undefined;
}
