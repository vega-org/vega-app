export type ToastNotice = {id: number; message: string; expiresAt: number};
let nextId = 0;
let owner: string | undefined;
let invocation: string | undefined;
type Host = (notice: ToastNotice | null) => void;

// Native modals have their own native window. Only the frontmost host draws
// the notice. Closing a sheet hands the remaining display time back to the app.
const hosts: Host[] = [];
let current: ToastNotice | null = null;
let timeout: ReturnType<typeof setTimeout> | undefined;

function refresh() {
  if (current && current.expiresAt <= Date.now()) current = null;
  hosts.forEach((host, i) => host(i === hosts.length - 1 ? current : null));
}

export function attachToastHost(host: Host, modal: boolean) {
  if (modal) hosts.push(host);
  else hosts.unshift(host);
  refresh();
  return () => {
    const index = hosts.indexOf(host);
    if (index >= 0) hosts.splice(index, 1);
    refresh();
  };
}

function display(notice: ToastNotice) {
  clearTimeout(timeout);
  current = notice;
  refresh();
  timeout = setTimeout(
    dismissCurrent,
    Math.max(0, notice.expiresAt - Date.now()),
  );
}

function dismissCurrent() {
  clearTimeout(timeout);
  current = null;
  owner = undefined;
  invocation = undefined;
  refresh();
}

export function dismissToast() {
  if (current) dismissCurrent();
}

export function dismissProviderToastForToken(token: string) {
  if (current && invocation === token) {
    dismissCurrent();
  }
}

export function postToast(message: string, duration: number) {
  if (!message?.trim()) return;
  owner = undefined;
  invocation = undefined;
  display({
    id: ++nextId,
    message: message.trim(),
    expiresAt: Date.now() + duration,
  });
}

// Only the host supplies the provider identity. An expired or superseded
// countdown must never come back on top of a newer notice.
export function providerToast(
  author: string,
  provider: string,
  args: {
    action?: unknown;
    id?: unknown;
    message?: unknown;
    durationMs?: unknown;
  } = {},
  invocationToken?: string,
) {
  const scope = JSON.stringify([author, provider]);
  const {action, id, message, durationMs} = args;
  if (action !== 'show' && action !== 'update' && action !== 'dismiss') {
    throw new Error('Unknown toast action');
  }
  if (action !== 'show') {
    if (
      !current ||
      owner !== scope ||
      current.id !== id ||
      current.expiresAt <= Date.now()
    )
      return false;
    if (action === 'dismiss') {
      dismissCurrent();
      return true;
    }
  }
  const clean = (text: string) =>
    text.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim();
  const cleanedMessage = typeof message === 'string' ? clean(message) : '';
  if (typeof message !== 'string' || !cleanedMessage || message.length > 240) {
    throw new Error('Toast message must be 1–240 characters');
  }
  const duration =
    typeof durationMs === 'number' && Number.isFinite(durationMs)
      ? Math.max(1000, Math.min(durationMs, 10000))
      : 3000;
  const noticeId = action === 'show' ? ++nextId : current!.id;
  owner = scope;
  invocation = invocationToken;
  display({
    id: noticeId,
    message: clean(provider).slice(0, 40) + ' · ' + cleanedMessage,
    expiresAt: Date.now() + duration,
  });
  return action === 'show' ? noticeId : true;
}
