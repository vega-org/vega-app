import {useEffect, useRef, useState} from 'react';
import {SeekThumbnailSession, type PreviewNativeModule} from '../player/seekThumbnail';

export function useSeekThumbnailSession(
  native: PreviewNativeModule | undefined,
  source: string | null,
  headers: Record<string, string>,
  timestampMs: number,
  enabled: boolean,
  intervalMs: number,
) {
  const headersKey = JSON.stringify(Object.entries(headers).sort(([a], [b]) => a.localeCompare(b)));
  const sourceKey = JSON.stringify([source, headersKey, intervalMs]);
  const [preview, setPreview] = useState<{sourceKey: string; uri: string | null; loading: boolean}>();
  const session = useRef<SeekThumbnailSession | null>(null);
  useEffect(() => {
    if (!source || !native) return;

    const current = new SeekThumbnailSession(
      native,
      source,
      Object.fromEntries(JSON.parse(headersKey)),
      (uri, loading) => {
        setPreview(previous => {
          // Keep the last successful frame while the new position decodes.
          const nextUri = uri ?? (previous?.sourceKey === sourceKey ? previous.uri : null);
          if (previous?.sourceKey === sourceKey && previous.uri === nextUri && previous.loading === loading) {
            return previous;
          }
          return {sourceKey, uri: nextUri, loading};
        });
      },
      intervalMs,
    );
    session.current = current;
    return () => {
      current.dispose();
      session.current = null;
    };
  }, [native, source, sourceKey, headersKey, intervalMs]);
  useEffect(() => {
    if (enabled) {
      session.current?.request(timestampMs);
    } else {
      session.current?.pause();
      setPreview(undefined);
    }
  }, [enabled, native, sourceKey, timestampMs]);

  const current = preview?.sourceKey === sourceKey ? preview : undefined;
  return {
    uri: current?.uri ?? null,
    loading: Boolean(enabled && current?.loading),
  };
}
