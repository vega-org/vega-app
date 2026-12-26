import {getEmbeddedAppExtra} from '../appBuildConfig';

export function normalizeServerUrl(
  raw: string,
  options?: {allowLoopbackHttp?: boolean},
): {ok: true; url: string} | {ok: false; reason: string} {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return {ok: false, reason: 'Server URL cannot be empty'};
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {ok: false, reason: 'Enter a valid server URL'};
  }
  if (parsed.username || parsed.password) {
    return {ok: false, reason: 'Server URL must not include credentials'};
  }
  const allowHttp = options?.allowLoopbackHttp ?? Boolean(typeof __DEV__ !== 'undefined' && __DEV__);
  const isLoopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '10.0.2.2';
  if (parsed.protocol === 'https:') {
    return {ok: true, url: parsed.origin + parsed.pathname.replace(/\/+$/, '')};
  }
  if (parsed.protocol === 'http:' && allowHttp && isLoopback) {
    return {ok: true, url: parsed.origin + parsed.pathname.replace(/\/+$/, '')};
  }
  return {ok: false, reason: 'Sync server URL must use https://'};
}

// Resolve once, before any profile-scoped storage or stores hydrate.
const extra = getEmbeddedAppExtra() ?? {};
const server = normalizeServerUrl(
  typeof extra.vegaAccountApiUrl === 'string' ? extra.vegaAccountApiUrl : '',
);
export const accountBackendEnabled = server.ok;

export function getDefaultAccountUrls(): {apiUrl: string; webUrl: string} {
  if (!server.ok) return {apiUrl: '', webUrl: ''};
  const webUrl = extra.vegaAccountWebUrl?.trim().replace(/\/+$/, '');
  return {apiUrl: server.url, webUrl: webUrl || 'https://vega-app.in'};
}
