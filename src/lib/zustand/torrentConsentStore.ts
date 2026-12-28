import {Platform} from 'react-native';
import {create} from 'zustand';
import {Toast} from '../../platform/feedback';
import {isPlayStoreBuild} from '../appBuildConfig';
import {settingsStorage} from '../storage';
import {torrentManager} from '../torrentManager';
export {TorrentDisabledError} from '../torrentStream';

export type TorrentConsentAction = 'play' | 'download';

export interface TorrentConsentRequest {
  id: number;
  action: TorrentConsentAction;
  external?: boolean;
  finish: (allow: boolean) => void;
}

export const useTorrentConsentStore = create<{
  requests: TorrentConsentRequest[];
}>(() => ({requests: []}));

let sequence = 0;
const waiters = new Map<number, (allow: boolean) => void>();

/**
 * Prompts before starting a P2P stream or download when P2P is disabled.
 * Play Store builds only offer the opt-in during playback, before consent.
 */
export async function ensureTorrentEnabled(
  action: TorrentConsentAction,
  options?: {signal?: AbortSignal; external?: boolean},
): Promise<boolean> {
  const signal = options?.signal;
  if (signal?.aborted || Platform.OS === 'ios') {
    return false;
  }
  if (settingsStorage.isTorrentEnabled()) {
    return true;
  }
  if (isPlayStoreBuild()) {
    const hasConsent = settingsStorage.hasPlayStoreP2pConsent();
    if (hasConsent || action === 'download') {
      Toast.show(
        hasConsent
          ? 'Enable P2P in Player settings.'
          : 'Play a P2P video to enable P2P downloads.',
        Toast.LONG,
      );
      return false;
    }
  }

  return new Promise<boolean>(resolve => {
    const id = ++sequence;
    let settled = false;

    const resolveWaiter = (allow: boolean) => {
      if (settled) return;
      settled = true;
      waiters.delete(id);
      signal?.removeEventListener('abort', onAbort);
      resolve(allow);
    };

    const onAbort = () => {
      useTorrentConsentStore.setState(state => ({
        requests: state.requests.filter(request => request.id !== id),
      }));
      resolveWaiter(false);
    };

    const finish = (allow: boolean) => {
      if (settled) return;
      if (allow) {
        settingsStorage.setTorrentEnabled(true);
        torrentManager.syncConfig().catch(() => {});
      }
      const pending = [...useTorrentConsentStore.getState().requests];
      useTorrentConsentStore.setState({requests: []});
      for (const request of pending) {
        waiters.get(request.id)?.(allow);
      }
      resolveWaiter(allow);
    };

    waiters.set(id, resolveWaiter);
    useTorrentConsentStore.setState(state => ({
      requests: [...state.requests, {id, action, external: options?.external, finish}],
    }));
    signal?.addEventListener('abort', onAbort, {once: true});
    if (signal?.aborted) {
      onAbort();
    }
  });
}
