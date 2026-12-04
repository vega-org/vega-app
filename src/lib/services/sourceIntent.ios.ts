import {Linking} from 'react-native';

// iOS repository links: vega://source?url=<encoded HTTP(S) URL>.
// Private repository tokens are entered in-app, never embedded in URLs.
export interface SourceIntentPayload {
  url: string;
  token?: string;
}

const toPayload = (value: unknown): SourceIntentPayload | null => {
  const payload = value as SourceIntentPayload | null;
  if (!payload || typeof payload.url !== 'string' || !payload.url) {
    return null;
  }
  return {
    url: payload.url,
    token: typeof payload.token === 'string' ? payload.token : undefined,
  };
};

const fromURL = (value: string | null): SourceIntentPayload | null => {
  if (!value) return null;
  try {
    const link = new URL(value);
    if (!['vega:', 'com.vega:', 'vegaapp:'].includes(link.protocol) || link.hostname !== 'source') return null;
    const url = link.searchParams.get('url');
    return url && /^https?:\/\//.test(url) ? toPayload({url}) : null;
  } catch { return null; }
};
export const getInitialSourceIntent = async (): Promise<SourceIntentPayload | null> => fromURL(await Linking.getInitialURL());
export const subscribeSourceIntent = (listener: (payload: SourceIntentPayload) => void): (() => void) => {
  const subscription = Linking.addEventListener('url', event => {const payload = fromURL(event.url); if (payload) listener(payload);});
  return () => subscription.remove();
};

// The token goes from the intent to the add source dialog through this
// in-memory slot, not through navigation params, so it never appears in
// navigation state.
let pendingToken: {requestId: number; token: string} | undefined;

export const setPendingSourceToken = (
  requestId: number,
  token: string | undefined,
): void => {
  pendingToken = token ? {requestId, token} : undefined;
};

export const getPendingSourceToken = (
  requestId: number | undefined,
): string | undefined =>
  pendingToken && pendingToken.requestId === requestId
    ? pendingToken.token
    : undefined;

export const clearPendingSourceToken = (): void => {
  pendingToken = undefined;
};
