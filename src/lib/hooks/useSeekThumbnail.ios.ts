import {useEffect, useRef, useState} from 'react';
import {getVideoThumbnail} from '../videoThumbnail';
import * as RNFS from '@dr.pogodin/react-native-fs';
export function useSeekThumbnail(source: string | null, headers: Record<string, string>, timestampMs: number, enabled: boolean) {
  const [preview, setPreview] = useState<{uri: string | null; loading: boolean}>({uri: null, loading: false});
  const lastFile = useRef<string | null>(null);
  const headersKey = JSON.stringify(headers);
  useEffect(() => {
    if (!enabled || !source) {setPreview({uri: null, loading: false}); return;}
    let cancelled = false;
    const timer = setTimeout(() => {
      setPreview(previous => ({...previous, loading: true}));
      void getVideoThumbnail(source, timestampMs, JSON.parse(headersKey)).then(result => {
        if (cancelled) {void RNFS.unlink(result.path).catch(() => undefined); return;}
        const old = lastFile.current; lastFile.current = result.path;
        setPreview({uri: result.uri, loading: false});
        if (old) void RNFS.unlink(old).catch(() => undefined);
      }).catch(() => {if (!cancelled) setPreview(previous => ({...previous, loading: false}));});
    }, 180);
    return () => {cancelled = true; clearTimeout(timer);};
  }, [source, timestampMs, enabled, headersKey]);
  useEffect(() => () => {if (lastFile.current) void RNFS.unlink(lastFile.current).catch(() => undefined);}, []);
  return preview;
}
