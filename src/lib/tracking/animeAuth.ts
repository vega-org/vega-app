import {Linking} from 'react-native';

import {getEmbeddedAppExtra} from '../appBuildConfig';
import {read, write} from './storage';
import type {Tracker} from './types';

export type Service = 'anilist' | 'myanimelist';
type Token = {access_token: string; refresh_token?: string; expires_in: number};
type Session = Token & {expires: number; name: string};
export const form = (values: Record<string, string | number>) =>
  Object.entries(values).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
export const encoded = {'Content-Type': 'application/x-www-form-urlencoded'};

async function random() {
  const {getRandomBytesAsync} = require('expo-crypto') as typeof import('expo-crypto');
  return Array.from(await getRandomBytesAsync(32), b => b.toString(16).padStart(2, '0')).join('');
}

async function exchange(fields: Record<string, string>): Promise<Token> {
  const response = await fetch('https://myanimelist.net/v1/oauth2/token', {
    method: 'POST', headers: encoded, body: form(fields),
  });
  if (!response.ok) throw new Error('MyAnimeList authorization failed. Please reconnect.');
  return response.json();
}

function authorize(url: string, redirect: string, state: string, signal: AbortSignal) {
  return new Promise<URLSearchParams>((resolve, reject) => {
    const cancel = () => finish(new Error('Sign-in cancelled or timed out.'));
    const timer = setTimeout(cancel, 300000);
    const listener = Linking.addEventListener('url', event => {
      if (!event.url.startsWith(redirect + '?') && !event.url.startsWith(redirect + '#')) return;
      let params: URLSearchParams;
      try {
        params = new URLSearchParams(event.url.slice(redirect.length + 1).replace('#', '&'));
      } catch {
        return;
      }
      if (params.get('state') !== state) return;
      if (params.has('error')) return finish(new Error('Authorization declined.'));
      finish(params);
    });
    function finish(result: URLSearchParams | Error) {
      clearTimeout(timer);
      listener.remove();
      signal.removeEventListener('abort', cancel);
      if (result instanceof Error) reject(result);
      else resolve(result);
    }
    if (signal.aborted) return cancel();
    signal.addEventListener('abort', cancel);
    Linking.openURL(url).catch(() => finish(new Error('Unable to open the sign-in page.')));
  });
}

const customClientId = (id: Service) => read<string>(id + ':client');

export function getAnimeClientId(id: Service): string | undefined {
  const ani = id === 'anilist';
  return (
    customClientId(id) ||
    getEmbeddedAppExtra()[ani ? 'anilistClientId' : 'malClientId']?.trim() ||
    undefined
  );
}

export function animeAuth(id: Service, profile: (token: string) => Promise<string>) {
  const ani = id === 'anilist';
  const redirect = 'vega://' + id + '/callback';
  const key = id + ':session';
  const custom = () => customClientId(id);
  const client = () => getAnimeClientId(id);
  const session = () => read<Session>(key);
  let refreshing: Promise<string> | undefined;
  const connect: Tracker['connect'] = async (_, signal) => {
    const client_id = client();
    if (!client_id) throw new Error('Enter a client ID first.');
    const state = await random();
    const verifier = await random();
    const url = ani
      ? 'https://anilist.co/api/v2/oauth/authorize?' + form({client_id, state, response_type: 'token'})
      : 'https://myanimelist.net/v1/oauth2/authorize?' + form({client_id, state, response_type: 'code',
        redirect_uri: redirect, code_challenge: verifier, code_challenge_method: 'plain'});
    const params = await authorize(url, redirect, state, signal);
    const code = params.get(ani ? 'access_token' : 'code');
    if (!code) throw new Error('Missing sign-in response.');
    const token: Token = ani ? {access_token: code, expires_in: Number(params.get('expires_in')) || 31536000}
      : await exchange({client_id, code, code_verifier: verifier, redirect_uri: redirect, grant_type: 'authorization_code'});
    const name = await profile(token.access_token);
    if (!name) throw new Error('Unable to load account.');
    if (!signal.aborted) write(key, {...token, name, expires: Date.now() + token.expires_in * 1000});
  };
  return {
    credentials: {
      redirect,
      helpUrl: ani ? 'https://anilist.co/settings/developer' : 'https://myanimelist.net/apiconfig',
      configured: () => !!client(),
      hasCustom: () => !!custom(),
      save(value: string) {
        if (!(ani ? /^\d+$/ : /^[a-zA-Z0-9_-]+$/).test(value.trim())) throw new Error('Invalid client ID.');
        write(id + ':client', value.trim());
      },
      clear: () => write(id + ':client', undefined),
    },
    connect,
    account: () => session()?.name,
    async disconnect() {
      refreshing = undefined;
      write('combine-anime', undefined);
      write(key, undefined);
    },
    async access() {
      const old = session();
      if (!old) throw new Error('Please sign in.');
      if (old.expires > Date.now() + 60000) return old.access_token;
      if (ani || !old.refresh_token) throw new Error('Session expired. Disconnect and reconnect.');
      if (!refreshing) {
        const pending = exchange({client_id: client()!, grant_type: 'refresh_token', refresh_token: old.refresh_token})
          .then(token => {
            if (session()?.access_token !== old.access_token) throw new Error('Account changed.');
            write(key, {...old, ...token, expires: Date.now() + token.expires_in * 1000});
            return token.access_token;
          }).finally(() => {if (refreshing === pending) refreshing = undefined;});
        refreshing = pending;
      }
      return refreshing;
    },
  };
}
