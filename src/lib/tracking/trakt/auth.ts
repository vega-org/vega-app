import {getEmbeddedAppExtra} from '../../appBuildConfig';
import {read, subscribeTrackingStorage, write} from '../storage';
import type {Tracker, TrackerCredentials} from '../types';

type Tokens = {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  created_at: number;
};
type Session = Tokens & {username: string};
type Device = {
  device_code: string;
  user_code: string;
  verification_url?: string;
  expires_in: number;
  interval: number;
};
type StoredCredentials = {clientId: string; clientSecret?: string};

const credentialsKey = 'trakt:credentials';
const sessionKey = 'trakt:session';
let current: Session | null | undefined;
let refreshing: Promise<Session> | undefined;

subscribeTrackingStorage(() => {
  current = undefined;
});

function readSavedCredentials(): StoredCredentials | undefined {
  const saved = read<Partial<StoredCredentials>>(credentialsKey);
  const clientId = saved?.clientId?.trim();
  const clientSecret = saved?.clientSecret?.trim() || undefined;
  return clientId ? (clientSecret ? {clientId, clientSecret} : {clientId}) : undefined;
}

function getCredentials(): StoredCredentials | undefined {
  const custom = readSavedCredentials();
  if (custom) return custom;
  const extra = getEmbeddedAppExtra();
  const clientId = typeof extra.traktClientId === 'string' ? extra.traktClientId.trim() : '';
  return clientId ? {clientId} : undefined;
}

export const credentials: TrackerCredentials = {
  requiresSecret: false,
  configured: () => Boolean(getCredentials()),
  hasCustom: () => Boolean(readSavedCredentials()),
  save(clientId: string, clientSecret?: string) {
    const id = clientId.trim();
    const secret = clientSecret?.trim() || undefined;
    if (!id) {
      throw new Error('Enter a Trakt client ID.');
    }
    write(credentialsKey, secret ? {clientId: id, clientSecret: secret} : {clientId: id});
  },
  clear() {
    write(credentialsKey, undefined);
  },
  helpUrl: 'https://trakt.tv/oauth/applications',
};

function session() {
  if (current === undefined) current = read<Session>(sessionKey) ?? null;
  return current;
}

function save(value: Session | null) {
  write(sessionKey, value ?? undefined);
  current = value;
}

export function __resetTraktAuthForTests() {
  current = undefined;
  refreshing = undefined;
}

export class TraktError extends Error {
  constructor(public status: number) {
    super(status === 401 ? 'Reconnect Trakt in Social & Tracking.' :
      status === 404 ? 'Title or episode not found on Trakt.' :
      status === 429 ? 'Trakt is busy. Try again shortly.' :
      'Trakt request failed (' + status + ').');
  }
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise(resolve => {
    const onAbort = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', onAbort);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort);
  });
}

async function send<T>(path: string, body?: object, token?: string, signal?: AbortSignal, method?: 'PUT' | 'DELETE'): Promise<T> {
  const creds = getCredentials();
  if (!creds) {
    throw new Error('This build needs a Trakt client ID to connect.');
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort);
  const timeout = setTimeout(abort, 20000);
  try {
    const baseUrl = path.startsWith('oauth/') ? 'https://auth.trakt.tv/' : 'https://api.trakt.tv/';
    const response = await fetch(baseUrl + path, {
      method: method ?? (body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        'trakt-api-key': creds.clientId,
        'trakt-api-version': '2',
        ...(token ? {Authorization: 'Bearer ' + token} : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) throw new TraktError(response.status);
    const text = await response.text();
    return text ? JSON.parse(text) : (undefined as T);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

async function renew(previous: Session) {
  const creds = getCredentials();
  if (!creds) {
    throw new Error('This build needs a Trakt client ID to connect.');
  }
  let tokens: Tokens;
  try {
    tokens = await send<Tokens>('oauth/token', {
      client_id: creds.clientId,
      ...(creds.clientSecret ? {client_secret: creds.clientSecret, redirect_uri: 'vega://trakt/callback'} : {}),
      grant_type: 'refresh_token',
      refresh_token: previous.refresh_token,
    });
  } catch (error) {
    if (error instanceof TraktError && (error.status === 400 || error.status === 401)) {
      throw new TraktError(401);
    }
    throw error;
  }
  if (session()?.refresh_token !== previous.refresh_token) throw new Error('Trakt account changed.');
  const updated = {...tokens, username: previous.username};
  save(updated);
  return updated;
}

function refresh(previous: Session) {
  refreshing ??= renew(previous).finally(() => { refreshing = undefined; });
  return refreshing;
}

export function publicApi<T>(path: string): Promise<T> {
  return send<T>(path);
}

export async function api<T>(path: string, body?: object, method?: 'PUT' | 'DELETE'): Promise<T> {
  let auth = session();
  if (!auth) throw new TraktError(401);
  if (Date.now() / 1000 + 60 >= auth.created_at + auth.expires_in) auth = await refresh(auth);
  try {
    return await send<T>(path, body, auth.access_token, undefined, method);
  } catch (error) {
    if (!(error instanceof TraktError) || error.status !== 401) throw error;
    const latest = session();
    if (!latest || latest.username !== auth.username) throw error;
    const next = latest === auth ? await refresh(auth) : latest;
    return send<T>(path, body, next.access_token, undefined, method);
  }
}

export const account = () => session()?.username;

export const connect: Tracker['connect'] = async (showCode, signal) => {
  const creds = getCredentials();
  if (!creds) {
    throw new Error('This build needs a Trakt client ID to connect.');
  }
  const device = await send<Device>('oauth/device/code', {client_id: creds.clientId}, undefined, signal);
  const expires = Date.now() + device.expires_in * 1000;
  let delay = Math.max(1, device.interval) * 1000;
  if (signal.aborted) return;
  showCode(device.user_code, device.verification_url || 'https://auth.trakt.tv/activate');
  while (Date.now() < expires) {
    await wait(delay, signal);
    if (signal.aborted) return;
    let tokens: Tokens;
    try {
      tokens = await send<Tokens>('oauth/device/token', {
        client_id: creds.clientId,
        ...(creds.clientSecret ? {client_secret: creds.clientSecret} : {}),
        code: device.device_code,
      }, undefined, signal);
    } catch (error) {
      if (!(error instanceof TraktError)) throw error;
      if (error.status === 400) continue;
      if (error.status === 429) {
        delay += 5000;
        continue;
      }
      if (error.status === 418 || error.status === 403) throw new Error('Authorization declined.');
      if (error.status === 410) break;
      throw error;
    }
    const profile = await send<{user?: {username?: string; ids?: {slug?: string}}}>(
      'users/settings',
      undefined,
      tokens.access_token,
      signal,
    );
    const username = profile.user?.username || profile.user?.ids?.slug || 'trakt';
    if (!signal.aborted) save({...tokens, username});
    return;
  }
  throw new Error('Code expired. Connect again for a new code.');
};

export async function disconnect() {
  const auth = session();
  const creds = getCredentials();
  save(null);
  if (auth && creds) {
    await send('oauth/revoke', {
      client_id: creds.clientId,
      ...(creds.clientSecret ? {client_secret: creds.clientSecret} : {}),
      token: auth.access_token,
    });
  }
}
