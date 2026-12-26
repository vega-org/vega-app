import base64 from 'base64-js';
import {Linking, Platform} from 'react-native';
import {isTV} from '../tv/constants';
import {
  AccountApiError,
  exchangeAuthCode,
  getDefaultAccountUrls,
  nativeSignIn,
  nativeSignUp,
  nativeVerifyTwoFactor,
  normalizeServerUrl,
  pollDeviceGrant,
  startDeviceGrant,
  verifyAccountServer,
} from './apiClient';
import {profileNamespaceKey, saveAccountSession} from './secureStore';
import {cacheProfileForScope} from './syncStateStore';
import type {
  AuthSessionResponse,
  DeviceGrantStartResponse,
  PlatformKind,
  ProfileSummary,
  ServerMeta,
  StoredAccountSession,
} from './types';

export const DEFAULT_MOBILE_REDIRECT_URI = 'vega://auth/callback';

function toBase64Url(bytes: Uint8Array): string {
  return base64
    .fromByteArray(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function getCryptoModule() {
  return require('expo-crypto') as typeof import('expo-crypto');
}

export async function generateRandomHex(byteLength = 16): Promise<string> {
  const bytes = await getCryptoModule().getRandomBytesAsync(byteLength);
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export async function generateCodeVerifier(): Promise<string> {
  const bytes = await getCryptoModule().getRandomBytesAsync(32);
  return toBase64Url(bytes);
}

export async function computeS256Challenge(verifier: string): Promise<string> {
  const Crypto = getCryptoModule();
  const encoder = new TextEncoder();
  const digestBuffer = await Crypto.digest(
    Crypto.CryptoDigestAlgorithm.SHA256,
    encoder.encode(verifier),
  );
  return toBase64Url(new Uint8Array(digestBuffer));
}

export function currentClientPlatform(): Exclude<PlatformKind, 'web'> {
  if (isTV) return 'tv';
  return Platform.OS === 'ios' ? 'ios' : 'android';
}

export function defaultDeviceName(): string {
  if (isTV) return 'Vega TV';
  return Platform.OS === 'ios' ? 'Vega iPhone' : 'Vega Android';
}

export function parsePkceCallbackUrl(
  rawUrl: string,
  expectedRedirectUri: string,
  expectedState: string,
): {code: string} | {error: string} | null {
  if (!rawUrl.startsWith(expectedRedirectUri)) return null;
  const rest = rawUrl.slice(expectedRedirectUri.length);
  if (rest && !rest.startsWith('?') && !rest.startsWith('#')) return null;
  const queryStart = rawUrl.indexOf('?');
  if (queryStart === -1) return null;
  const hashIdx = rawUrl.indexOf('#', queryStart);
  const queryString =
    hashIdx === -1 ? rawUrl.slice(queryStart + 1) : rawUrl.slice(queryStart + 1, hashIdx);
  const params = new URLSearchParams(queryString);
  if (params.get('state') !== expectedState) return null;
  const error = params.get('error');
  if (error) {
    return {error};
  }
  const code = params.get('code');
  if (!code) {
    return {error: 'missing_code'};
  }
  return {code};
}

function buildStoredSession(
  apiUrl: string,
  webOrigin: string,
  serverId: string,
  platform: Exclude<PlatformKind, 'web'>,
  fallbackDeviceName: string,
  res: AuthSessionResponse,
): StoredAccountSession {
  if (!res.account || !res.primaryProfile) {
    throw new AccountApiError(500, 'invalid_session', 'Server returned an incomplete session');
  }
  return {
    serverUrl: apiUrl,
    serverId,
    webOrigin,
    accountId: res.account.id,
    username: res.account.username,
    primaryProfileId: res.primaryProfile.id,
    deviceId: res.device.id,
    deviceName: res.device.name || fallbackDeviceName,
    platform,
    accessToken: res.accessToken,
    accessTokenExpiresAtMs: res.accessTokenExpiresAtMs,
    refreshToken: res.refreshToken,
    refreshTokenExpiresAtMs: res.refreshTokenExpiresAtMs,
  };
}

function persistSignedInSession(
  session: StoredAccountSession,
  primaryProfile: ProfileSummary | null,
): string {
  const scopeKey = saveAccountSession(session);
  if (primaryProfile) {
    cacheProfileForScope(
      profileNamespaceKey(session.serverId, session.accountId, session.primaryProfileId),
      primaryProfile,
    );
  }
  return scopeKey;
}

export function resolveSignInOrigin(apiUrl: string, advertised: string | undefined, fallback: string): string {
  const defaults = getDefaultAccountUrls();
  const custom = apiUrl !== defaults.apiUrl;
  const site = normalizeServerUrl(advertised || (custom ? '' : fallback));
  if (!site.ok || new URL(site.url).origin !== site.url ||
      (custom && site.url === new URL(defaults.webUrl).origin)) {
    throw new AccountApiError(400, 'invalid_web_origin',
      'This server needs its own sign-in website. Check its web origin or use QR sign-in.');
  }
  return site.url;
}

export async function signInWithBrowser(params: {
  apiUrl: string;
  webOrigin: string;
  deviceName?: string;
  redirectUri?: string;
  signal?: AbortSignal;
}): Promise<{scopeKey: string; session: StoredAccountSession; serverMeta: ServerMeta; response: AuthSessionResponse}> {
  const verified = await verifyAccountServer(params.apiUrl);
  if (!verified.compatible) {
    throw new AccountApiError(426, 'incompatible_server', verified.reason || 'Server is incompatible');
  }

  const redirectUri = params.redirectUri ?? DEFAULT_MOBILE_REDIRECT_URI;
  const deviceName = (params.deviceName || defaultDeviceName()).trim().slice(0, 100);
  const platform = currentClientPlatform();
  const webOrigin = resolveSignInOrigin(verified.url, verified.meta.webOrigin, params.webOrigin);
  const state = await generateRandomHex(16);
  const nonce = await generateRandomHex(16);
  const codeVerifier = await generateCodeVerifier();
  const codeChallenge = await computeS256Challenge(codeVerifier);

  const authUrl = new URL('/login', webOrigin);
  authUrl.searchParams.set('redirectUri', redirectUri);
  authUrl.searchParams.set('codeChallenge', codeChallenge);
  authUrl.searchParams.set('codeChallengeMethod', 'S256');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('nonce', nonce);
  authUrl.searchParams.set('deviceName', deviceName);
  authUrl.searchParams.set('platform', platform);

  const code = await new Promise<string>((resolve, reject) => {
    let settled = false;
    const cancel = () => {
      finish(new AccountApiError(0, 'cancelled', 'Sign-in cancelled or timed out'));
    };
    const timer = setTimeout(cancel, 300_000);
    const subscription = Linking.addEventListener('url', event => {
      const parsed = parsePkceCallbackUrl(event.url, redirectUri, state);
      if (!parsed) return;
      if ('error' in parsed) {
        finish(new AccountApiError(400, parsed.error, 'Sign-in was declined'));
        return;
      }
      finish(parsed.code);
    });

    function finish(result: string | Error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      subscription.remove();
      params.signal?.removeEventListener('abort', cancel);
      if (result instanceof Error) reject(result);
      else resolve(result);
    }

    if (params.signal?.aborted) {
      cancel();
      return;
    }
    params.signal?.addEventListener('abort', cancel, {once: true});
    Linking.openURL(authUrl.toString()).catch(() => {
      finish(new AccountApiError(0, 'open_browser_failed', 'Unable to open the sign-in page'));
    });
  });

  const exchanged = await exchangeAuthCode(verified.url, {
    code,
    codeVerifier,
    redirectUri,
  });
  const session = buildStoredSession(
    verified.url,
    webOrigin,
    verified.meta.serverId,
    platform,
    deviceName,
    exchanged,
  );
  const scopeKey = persistSignedInSession(session, exchanged.primaryProfile);
  return {scopeKey, session, serverMeta: verified.meta, response: exchanged};
}

export type NativeAuthResult =
  | {
      status: 'signed_in';
      scopeKey: string;
      session: StoredAccountSession;
      serverMeta: ServerMeta;
      response: AuthSessionResponse;
    }
  | {
      status: 'two_factor_required';
      apiUrl: string;
      webOrigin: string;
      serverMeta: ServerMeta;
      twoFactorToken: string;
    };

function resolveNativeWebOrigin(apiUrl: string, advertised: string | undefined, fallback: string): string {
  const normalized = normalizeServerUrl(advertised || fallback);
  if (normalized.ok) {
    return new URL(normalized.url).origin;
  }
  return new URL(apiUrl).origin;
}

export async function signInWithCredentials(params: {
  apiUrl: string;
  webOrigin: string;
  email: string;
  password: string;
  deviceName?: string;
  signal?: AbortSignal;
}): Promise<NativeAuthResult> {
  const verified = await verifyAccountServer(params.apiUrl);
  if (!verified.compatible) {
    throw new AccountApiError(426, 'incompatible_server', verified.reason || 'Server is incompatible');
  }
  const deviceName = (params.deviceName || defaultDeviceName()).trim().slice(0, 100);
  const platform = currentClientPlatform();
  const webOrigin = resolveNativeWebOrigin(verified.url, verified.meta.webOrigin, params.webOrigin);

  const res = await nativeSignIn(
    verified.url,
    {
      email: params.email.trim(),
      password: params.password,
      deviceName,
      platform,
    },
    params.signal,
  );

  if ('twoFactorRequired' in res && res.twoFactorRequired) {
    return {
      status: 'two_factor_required',
      apiUrl: verified.url,
      webOrigin,
      serverMeta: verified.meta,
      twoFactorToken: res.twoFactorToken,
    };
  }

  const session = buildStoredSession(
    verified.url,
    webOrigin,
    verified.meta.serverId,
    platform,
    deviceName,
    res as AuthSessionResponse,
  );
  const scopeKey = persistSignedInSession(session, (res as AuthSessionResponse).primaryProfile);
  return {
    status: 'signed_in',
    scopeKey,
    session,
    serverMeta: verified.meta,
    response: res as AuthSessionResponse,
  };
}

export async function signUpWithCredentials(params: {
  apiUrl: string;
  webOrigin: string;
  name: string;
  email: string;
  password: string;
  deviceName?: string;
  signal?: AbortSignal;
}): Promise<{
  scopeKey: string;
  session: StoredAccountSession;
  serverMeta: ServerMeta;
  response: AuthSessionResponse;
}> {
  const verified = await verifyAccountServer(params.apiUrl);
  if (!verified.compatible) {
    throw new AccountApiError(426, 'incompatible_server', verified.reason || 'Server is incompatible');
  }
  const deviceName = (params.deviceName || defaultDeviceName()).trim().slice(0, 100);
  const platform = currentClientPlatform();
  const webOrigin = resolveNativeWebOrigin(verified.url, verified.meta.webOrigin, params.webOrigin);

  const res = await nativeSignUp(
    verified.url,
    {
      name: params.name.trim(),
      email: params.email.trim(),
      password: params.password,
      deviceName,
      platform,
    },
    params.signal,
  );

  const session = buildStoredSession(
    verified.url,
    webOrigin,
    verified.meta.serverId,
    platform,
    deviceName,
    res,
  );
  const scopeKey = persistSignedInSession(session, res.primaryProfile);
  return {scopeKey, session, serverMeta: verified.meta, response: res};
}

export async function verifyTwoFactorSignIn(params: {
  apiUrl: string;
  webOrigin: string;
  serverMeta: ServerMeta;
  twoFactorToken: string;
  code: string;
  useBackup?: boolean;
  deviceName?: string;
  signal?: AbortSignal;
}): Promise<{
  scopeKey: string;
  session: StoredAccountSession;
  serverMeta: ServerMeta;
  response: AuthSessionResponse;
}> {
  const deviceName = (params.deviceName || defaultDeviceName()).trim().slice(0, 100);
  const platform = currentClientPlatform();

  const res = await nativeVerifyTwoFactor(
    params.apiUrl,
    {
      twoFactorToken: params.twoFactorToken,
      code: params.code.trim(),
      useBackup: params.useBackup,
      deviceName,
      platform,
    },
    params.signal,
  );

  const session = buildStoredSession(
    params.apiUrl,
    params.webOrigin,
    params.serverMeta.serverId,
    platform,
    deviceName,
    res,
  );
  const scopeKey = persistSignedInSession(session, res.primaryProfile);
  return {scopeKey, session, serverMeta: params.serverMeta, response: res};
}

function waitMs(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AccountApiError(0, 'cancelled', 'QR sign-in cancelled'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AccountApiError(0, 'cancelled', 'QR sign-in cancelled'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

export async function startQrDeviceLogin(params: {
  apiUrl: string;
  webOrigin: string;
  deviceName?: string;
  onCode: (grant: DeviceGrantStartResponse) => void;
  signal?: AbortSignal;
}): Promise<{scopeKey: string; session: StoredAccountSession; serverMeta: ServerMeta; response: AuthSessionResponse}> {
  const verified = await verifyAccountServer(params.apiUrl);
  if (!verified.compatible) {
    throw new AccountApiError(426, 'incompatible_server', verified.reason || 'Server is incompatible');
  }
  const deviceName = (params.deviceName || defaultDeviceName()).trim().slice(0, 100);
  const platform = currentClientPlatform();
  const grant = await startDeviceGrant(verified.url, {deviceName, platform}, params.signal);
  params.onCode(grant);

  const deadline = Date.now() + grant.expiresIn * 1000;
  let intervalMs = Math.max(2, grant.interval || 5) * 1000;

  while (Date.now() < deadline) {
    await waitMs(Math.min(intervalMs, Math.max(500, deadline - Date.now())), params.signal);
    if (Date.now() >= deadline) break;
    try {
      const exchanged = await pollDeviceGrant(verified.url, grant.deviceCode, params.signal);
      if (params.signal?.aborted) throw new AccountApiError(0, 'cancelled', 'QR sign-in cancelled');
      const session = buildStoredSession(
        verified.url,
        new URL(grant.verificationUri).origin,
        verified.meta.serverId,
        platform,
        deviceName,
        exchanged,
      );
      const scopeKey = persistSignedInSession(session, exchanged.primaryProfile);
      return {scopeKey, session, serverMeta: verified.meta, response: exchanged};
    } catch (err) {
      if (err instanceof AccountApiError) {
        if (err.code === 'authorization_pending') {
          continue;
        }
        if (err.code === 'slow_down') {
          intervalMs = Math.min(intervalMs + 5000, 30_000);
          continue;
        }
        if (err.code === 'access_denied') {
          throw new AccountApiError(403, 'access_denied', 'Sign-in was denied on the approving device');
        }
        if (err.code === 'expired_token') {
          break;
        }
      }
      throw err;
    }
  }
  throw new AccountApiError(400, 'expired_token', 'QR login code expired. Generate a new code.');
}

export function parseQrActivationPayload(
  raw: string,
): {userCode: string; origin: string | null} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.pathname.replace(/\/+$/, '') !== '/activate' || url.username || url.password) return null;
      const rawCode =
        url.searchParams.get('code') ||
        url.searchParams.get('user_code') ||
        url.searchParams.get('userCode');
      if (!rawCode) return null;
      const cleaned = rawCode.trim().toUpperCase();
      if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(cleaned)) return null;
      const normalized = cleaned.includes('-')
        ? cleaned
        : `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
      return {userCode: normalized, origin: url.origin};
    } catch {
      return null;
    }
  }

  const cleaned = trimmed.toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(cleaned)) return null;
  const normalized = cleaned.includes('-')
    ? cleaned
    : `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
  return {userCode: normalized, origin: null};
}
