import {getAppConfigVersion} from '../appBuildConfig';
import {accountBackendEnabled, normalizeServerUrl} from './config';
import {
  getAccountSession,
  getActiveAccountKey,
  removeAccountSession,
  updateAccountTokens,
} from './secureStore';
import {
  API_VERSION,
  type AuthSessionResponse,
  type DeviceGrantStartResponse,
  type DeviceInfo,
  type MeResponse,
  type PlatformKind,
  type ProfileIconSelection,
  type ProfileSummary,
  type RefreshTokenResponse,
  type ServerHealth,
  type ServerMeta,
  type SessionInfo,
  type StoredAccountSession,
  type SyncCategory,
  type SyncPullResponse,
  type SyncPushResponse,
  type SyncSummaryResponse,
  type MediaBundle,
  type MediaAliasInput,
  type MediaItemInput,
  type SyncOperation,
} from './types';

export {getDefaultAccountUrls, normalizeServerUrl} from './config';

export class AccountApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'AccountApiError';
  }
}

export function requireAccountBackend(): void {
  if (!accountBackendEnabled) {
    throw new AccountApiError(0, 'accounts_disabled', 'Vega accounts are disabled in this build');
  }
}

export type FetchImpl = (input: string, init?: RequestInit) => Promise<Response>;

let customFetchImpl: FetchImpl | undefined;
let onSessionRevoked: ((scopeKey: string, reason: string) => void) | undefined;
const refreshFlights = new Map<string, Promise<StoredAccountSession>>();

export function setAccountFetchForTests(impl: FetchImpl | undefined): void {
  customFetchImpl = impl;
}

export function setSessionRevokedHandler(
  handler: ((scopeKey: string, reason: string) => void) | undefined,
): void {
  onSessionRevoked = handler;
}

function getFetch(): FetchImpl {
  return customFetchImpl ?? ((url, init) => globalThis.fetch(url, init));
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const pb = b.split('-')[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function parseRetryAfter(value: string | null): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    return Math.max(0, Math.round(Number(trimmed) * 1000));
  }
  const ts = Date.parse(trimmed);
  if (Number.isFinite(ts)) {
    return Math.max(0, ts - Date.now());
  }
  return undefined;
}

async function rawRequestJson<T>(
  url: string,
  init: RequestInit & {timeoutMs?: number} = {},
): Promise<T> {
  requireAccountBackend();
  const timeoutMs = init.timeoutMs ?? 15_000;
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new AccountApiError(0, 'aborted', 'Request cancelled');
    }
    externalSignal.addEventListener('abort', onAbort, {once: true});
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await getFetch()(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new AccountApiError(0, 'aborted', 'Request cancelled');
    }
    if (controller.signal.aborted) {
      throw new AccountApiError(0, 'timeout', 'Request timed out');
    }
    throw new AccountApiError(
      0,
      'network_error',
      err instanceof Error ? err.message : 'Network request failed',
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onAbort);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errObj =
      obj && typeof obj.error === 'object' && obj.error !== null
        ? (obj.error as Record<string, unknown>)
        : null;
    const code =
      (errObj && typeof errObj.code === 'string' && errObj.code) ||
      (obj && typeof obj.error === 'string' && obj.error) ||
      `http_${response.status}`;
    const message =
      (errObj && typeof errObj.message === 'string' && errObj.message) ||
      (obj && typeof obj.message === 'string' && obj.message) ||
      `Request failed (${response.status})`;
    const details = errObj?.details;
    throw new AccountApiError(
      response.status,
      code,
      message,
      details,
      parseRetryAfter(response.headers?.get?.('retry-after') ?? null),
    );
  }

  return parsed as T;
}

export async function verifyAccountServer(
  rawUrl: string,
  clientVersion = getAppConfigVersion() || '6.0.0',
  options?: {allowLoopbackHttp?: boolean},
): Promise<{
  url: string;
  health: ServerHealth;
  meta: ServerMeta;
  compatible: boolean;
  reason?: string;
}> {
  const normalized = normalizeServerUrl(rawUrl, options);
  if (!normalized.ok) {
    throw new AccountApiError(400, 'invalid_server_url', normalized.reason);
  }
  const base = normalized.url;
  const [health, meta] = await Promise.all([
    rawRequestJson<ServerHealth>(`${base}/v1/health`, {method: 'GET', timeoutMs: 8000}),
    rawRequestJson<ServerMeta>(`${base}/v1/meta`, {method: 'GET', timeoutMs: 8000}),
  ]);
  if (!health?.ok) {
    return {url: base, health, meta, compatible: false, reason: 'Server reported unhealthy status'};
  }
  if (meta.apiVersion !== API_VERSION) {
    return {
      url: base,
      health,
      meta,
      compatible: false,
      reason: `Unsupported API version ${meta.apiVersion} (expected ${API_VERSION})`,
    };
  }
  if (meta.minClientVersion && compareSemver(clientVersion, meta.minClientVersion) < 0) {
    return {
      url: base,
      health,
      meta,
      compatible: false,
      reason: `Update Vega to at least ${meta.minClientVersion} to use this server`,
    };
  }
  return {url: base, health, meta, compatible: true};
}

export function exchangeAuthCode(
  apiUrl: string,
  params: {code: string; codeVerifier: string; redirectUri: string},
): Promise<AuthSessionResponse> {
  return rawRequestJson<AuthSessionResponse>(`${apiUrl}/v1/auth/exchange`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(params),
  });
}

export function refreshTokens(
  apiUrl: string,
  refreshToken: string,
): Promise<RefreshTokenResponse> {
  return rawRequestJson<RefreshTokenResponse>(`${apiUrl}/v1/auth/refresh`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({refreshToken}),
  });
}

export function startDeviceGrant(
  apiUrl: string,
  params: {deviceName: string; platform: Exclude<PlatformKind, 'web'>},
  signal?: AbortSignal,
): Promise<DeviceGrantStartResponse> {
  return rawRequestJson<DeviceGrantStartResponse>(`${apiUrl}/v1/auth/device/start`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(params),
    signal,
  });
}

export function pollDeviceGrant(
  apiUrl: string,
  deviceCode: string,
  signal?: AbortSignal,
): Promise<AuthSessionResponse> {
  return rawRequestJson<AuthSessionResponse>(`${apiUrl}/v1/auth/device/token`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({deviceCode}),
    signal,
  });
}

export type NativeSignInApiResponse =
  | AuthSessionResponse
  | {twoFactorRequired: true; twoFactorToken: string};

export function nativeSignIn(
  apiUrl: string,
  params: {
    email: string;
    password: string;
    deviceName: string;
    platform: Exclude<PlatformKind, 'web'>;
  },
  signal?: AbortSignal,
): Promise<NativeSignInApiResponse> {
  return rawRequestJson<NativeSignInApiResponse>(`${apiUrl}/v1/auth/native/sign-in`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(params),
    signal,
  });
}

export function nativeSignUp(
  apiUrl: string,
  params: {
    name: string;
    email: string;
    password: string;
    deviceName: string;
    platform: Exclude<PlatformKind, 'web'>;
  },
  signal?: AbortSignal,
): Promise<AuthSessionResponse> {
  return rawRequestJson<AuthSessionResponse>(`${apiUrl}/v1/auth/native/sign-up`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(params),
    signal,
  });
}

export function nativeVerifyTwoFactor(
  apiUrl: string,
  params: {
    twoFactorToken: string;
    code: string;
    useBackup?: boolean;
    deviceName: string;
    platform: Exclude<PlatformKind, 'web'>;
  },
  signal?: AbortSignal,
): Promise<AuthSessionResponse> {
  return rawRequestJson<AuthSessionResponse>(`${apiUrl}/v1/auth/native/verify-2fa`, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(params),
    signal,
  });
}

async function ensureFreshSession(scopeKey: string, force = false): Promise<StoredAccountSession> {
  const existing = getAccountSession(scopeKey);
  if (!existing) {
    throw new AccountApiError(401, 'not_signed_in', 'Not signed in');
  }
  if (!force && existing.accessTokenExpiresAtMs > Date.now() + 60_000) {
    return existing;
  }
  const flightKey = JSON.stringify([scopeKey, existing.deviceId, existing.refreshToken]);
  const inFlight = refreshFlights.get(flightKey);
  if (inFlight) {
    return inFlight;
  }
  const pending = (async () => {
    try {
      const refreshed = await refreshTokens(existing.serverUrl, existing.refreshToken);
      if (getAccountSession(scopeKey)?.refreshToken !== existing.refreshToken) {
        throw new AccountApiError(401, 'session_changed', 'Session changed during refresh');
      }
      const updated = updateAccountTokens(scopeKey, {
        accessToken: refreshed.accessToken,
        accessTokenExpiresAtMs: refreshed.accessTokenExpiresAtMs,
        refreshToken: refreshed.refreshToken,
        refreshTokenExpiresAtMs: refreshed.refreshTokenExpiresAtMs,
      });
      if (!updated) {
        throw new AccountApiError(401, 'not_signed_in', 'Session removed during refresh');
      }
      return updated;
    } catch (err) {
      if (
        err instanceof AccountApiError &&
        getAccountSession(scopeKey)?.refreshToken === existing.refreshToken &&
        (err.status === 401 ||
          err.code === 'token_reuse_detected' ||
          err.code === 'session_revoked' ||
          err.code === 'invalid_refresh_token')
      ) {
        removeAccountSession(scopeKey);
        onSessionRevoked?.(scopeKey, err.code);
      }
      throw err;
    } finally {
      refreshFlights.delete(flightKey);
    }
  })();
  refreshFlights.set(flightKey, pending);
  return pending;
}

export async function accountFetch<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    scopeKey?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  requireAccountBackend();
  const scopeKey = options.scopeKey ?? getActiveAccountKey();
  if (!scopeKey) {
    throw new AccountApiError(401, 'not_signed_in', 'Sign in to use Vega Account sync');
  }
  const session = await ensureFreshSession(scopeKey, false);
  const url = `${session.serverUrl}/v1${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.accessToken}`,
  };
  const hasBody = options.body !== undefined;
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }
  try {
    return await rawRequestJson<T>(url, {
      method: options.method ?? 'GET',
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
  } catch (err) {
    if (err instanceof AccountApiError && err.status === 401) {
      const active = getAccountSession(scopeKey);
      if (!active || active.deviceId !== session.deviceId || active.serverUrl !== session.serverUrl) {
        throw err;
      }
      if (active.accessToken === session.accessToken &&
          (err.code === 'session_revoked' || err.code === 'token_reuse_detected')) {
        removeAccountSession(scopeKey);
        onSessionRevoked?.(scopeKey, err.code);
        throw err;
      }
      const refreshed = active.accessToken !== session.accessToken
        ? active : await ensureFreshSession(scopeKey, true);
      return rawRequestJson<T>(url, {
        method: options.method ?? 'GET',
        headers: {
          ...headers,
          Authorization: `Bearer ${refreshed.accessToken}`,
        },
        body: hasBody ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
        timeoutMs: options.timeoutMs,
      });
    }
    throw err;
  }
}

export function logoutSession(scopeKey?: string): Promise<void> {
  return accountFetch<void>('/auth/logout', {method: 'POST', scopeKey, timeoutMs: 8000});
}

export function approveDeviceGrant(userCode: string, scopeKey?: string): Promise<{ok: boolean; state: string}> {
  return accountFetch('/auth/device/approve', {method: 'POST', body: {userCode}, scopeKey});
}

export function denyDeviceGrant(userCode: string, scopeKey?: string): Promise<{ok: boolean; state: string}> {
  return accountFetch('/auth/device/deny', {method: 'POST', body: {userCode}, scopeKey});
}

export function getMe(scopeKey?: string): Promise<MeResponse> {
  return accountFetch<MeResponse>('/me', {scopeKey});
}

export function updateUsername(username: string, scopeKey?: string): Promise<{ok: boolean; username: string}> {
  return accountFetch('/me', {method: 'PATCH', body: {username}, scopeKey});
}

export function getDevices(scopeKey?: string): Promise<{devices: DeviceInfo[]}> {
  return accountFetch('/devices', {scopeKey});
}

export function renameDevice(deviceId: string, name: string, scopeKey?: string): Promise<DeviceInfo> {
  return accountFetch(`/devices/${encodeURIComponent(deviceId)}`, {
    method: 'PATCH',
    body: {name},
    scopeKey,
  });
}

export function revokeDevice(deviceId: string, scopeKey?: string): Promise<void> {
  return accountFetch(`/devices/${encodeURIComponent(deviceId)}`, {method: 'DELETE', scopeKey});
}

export function getSessions(scopeKey?: string): Promise<{sessions: SessionInfo[]}> {
  return accountFetch('/sessions', {scopeKey});
}

export function revokeSession(sessionId: string, scopeKey?: string): Promise<void> {
  return accountFetch(`/sessions/${encodeURIComponent(sessionId)}`, {method: 'DELETE', scopeKey});
}

export function revokeOtherSessions(scopeKey?: string): Promise<{ok: boolean}> {
  return accountFetch('/sessions/revoke-others', {method: 'POST', scopeKey});
}

export function updateProfile(
  profileId: string,
  body: {displayName?: string; icon?: ProfileIconSelection},
  scopeKey?: string,
): Promise<{profile: ProfileSummary}> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}`, {
    method: 'PATCH',
    body,
    scopeKey,
  });
}

export function upsertMediaTitleRemote(
  profileId: string,
  body: MediaItemInput & {aliases?: MediaAliasInput[]},
  scopeKey?: string,
): Promise<{title: MediaItemInput & {revision: number}}> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/media/titles`, {
    method: 'POST',
    body,
    scopeKey,
  });
}

export function attachMediaAliasRemote(
  profileId: string,
  titleId: string,
  alias: MediaAliasInput,
  scopeKey?: string,
): Promise<unknown> {
  return accountFetch(
    `/profiles/${encodeURIComponent(profileId)}/media/titles/${encodeURIComponent(titleId)}/aliases`,
    {method: 'POST', body: alias, scopeKey},
  );
}

export function removeImdbAliasRemote(
  profileId: string,
  titleId: string,
  scopeKey?: string,
): Promise<unknown> {
  return accountFetch(
    `/profiles/${encodeURIComponent(profileId)}/media/titles/${encodeURIComponent(titleId)}/aliases/imdb`,
    {method: 'DELETE', scopeKey},
  );
}

export function getSyncSummary(
  profileId: string,
  scopeKey?: string,
  timeoutMs?: number,
): Promise<SyncSummaryResponse> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/summary`, {
    scopeKey,
    timeoutMs,
  });
}

export function updateSyncSelection(
  profileId: string,
  body: {syncAll?: boolean; categories?: Partial<Record<SyncCategory, boolean>>},
  scopeKey?: string,
): Promise<SyncSummaryResponse> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/selection`, {
    method: 'PUT',
    body,
    scopeKey,
  });
}

export function pullSyncSnapshot(
  profileId: string,
  params: {category: SyncCategory; after?: number; limit?: number; generation?: number},
  scopeKey?: string,
): Promise<SyncPullResponse> {
  const qs = new URLSearchParams({
    category: params.category,
    after: String(params.after ?? 0),
    limit: String(params.limit ?? 100),
    ...(params.generation !== undefined ? {generation: String(params.generation)} : {}),
  });
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/snapshot?${qs}`, {scopeKey});
}

export function pullSyncDelta(
  profileId: string,
  params: {category: SyncCategory; since: number; limit?: number; generation?: number},
  scopeKey?: string,
  timeoutMs?: number,
): Promise<SyncPullResponse> {
  const qs = new URLSearchParams({
    category: params.category,
    since: String(params.since),
    limit: String(params.limit ?? 100),
    ...(params.generation !== undefined ? {generation: String(params.generation)} : {}),
  });
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/pull?${qs}`, {
    scopeKey,
    timeoutMs,
  });
}

export function pushSyncOperations(
  profileId: string,
  body: {media?: MediaBundle; operations: SyncOperation[]},
  scopeKey?: string,
): Promise<SyncPushResponse> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/push`, {
    method: 'POST',
    body,
    scopeKey,
  });
}

export function ackSyncCursor(
  profileId: string,
  body: {category: SyncCategory; generation: number; cursor: number},
  scopeKey?: string,
): Promise<{category: SyncCategory; generation: number; cursor: number; lastSuccessAt: number}> {
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/ack`, {
    method: 'POST',
    body,
    scopeKey,
  });
}

export function clearSyncCategory(
  profileId: string,
  category: SyncCategory,
  scopeKey?: string,
): Promise<{generation: number; head: number}> {
  return accountFetch(
    `/profiles/${encodeURIComponent(profileId)}/sync/categories/${encodeURIComponent(category)}`,
    {method: 'DELETE', scopeKey},
  );
}

export function createLiveSyncTicket(
  profileId: string,
  categories: SyncCategory[],
  scopeKey?: string,
): Promise<{ticket: string; expiresAtMs: number; categories: SyncCategory[]}> {
  const qs = categories.length ? `?categories=${encodeURIComponent(categories.join(','))}` : '';
  return accountFetch(`/profiles/${encodeURIComponent(profileId)}/sync/live-ticket${qs}`, {
    method: 'POST',
    scopeKey,
  });
}
