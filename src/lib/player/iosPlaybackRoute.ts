type Source = {uri?: string; type?: string; headers?: Record<string, string>; drm?: unknown; startPosition?: number; textTracks?: unknown[]};

function sourceObject(source: unknown): Source | undefined {
  return source && typeof source === 'object' ? source as Source : undefined;
}

// A new URL, credentials, DRM or explicit restart is a new playback session.
// Metadata, subtitle and buffer-setting updates must not reset fallback state.
export function iosPlaybackSessionKey(source: unknown, drm?: unknown): string {
  const s = sourceObject(source);
  if (!s) return JSON.stringify(source) ?? 'empty';
  return JSON.stringify([s.uri, s.type, Object.entries(s.headers ?? {}).sort(([a], [b]) => a.localeCompare(b)), s.drm ?? drm, s.startPosition]);
}

export function needsContainerCompatibility(source: unknown, drm?: unknown): boolean {
  const s = sourceObject(source);
  if (!s?.uri || s.drm || drm) return false;
  // AVPlayer's RN adapter cannot sideload subtitles into HLS, and only accepts VTT.
  // Keep external subtitle handling on the container path for consistent selection.
  if (s.textTracks?.length) return true;
  const type = s.type?.toLowerCase();
  if (['mkv', 'matroska', 'video/x-matroska', 'webm', 'video/webm', 'avi', 'flv', 'mpd', 'application/dash+xml'].includes(type ?? '')) return true;
  if (['m3u8', 'mp4', 'mov', 'm4v'].includes(type ?? '')) return false;
  return /\.(mkv|webm|avi|flv|mpd)$/i.test(s.uri.split(/[?#]/, 1)[0]);
}

export function canTryContainerCompatibility(source: unknown, drm: unknown, event: unknown): boolean {
  const s = sourceObject(source);
  if (!s?.uri || s.drm || drm || !/^(https?:\/\/|file:\/\/|\/)/i.test(s.uri)) return false;
  const error = (event as {error?: {domain?: string; code?: number}})?.error;
  // Never reinterpret TLS, HTTP, DRM or generic resource errors as codec errors.
  return error?.domain === 'AVFoundationErrorDomain' && [-11828, -11833].includes(error.code ?? 0);
}
