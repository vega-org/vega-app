import {DeviceEventEmitter, Platform, ToastAndroid} from 'react-native';
import {settingsStorage} from '../storage';

const HINT_COOLDOWN_MS = 30_000;
let lastHintAt = 0;

export interface NetworkBlockHintPayload {
  host?: string;
  reason?: string;
}

export const formatNetworkBlockHint = (
  host: string,
  dohEnabled: boolean,
): string => {
  if (!dohEnabled) {
    return `Connection to ${host} failed. Try enabling DoH, WARP, or ByeDPI in Settings > DNS.`;
  }
  return `${host} may be blocked by your ISP. Try enabling WARP or ByeDPI in Settings > DNS.`;
};

export const subscribeNetworkBlockHints = (): (() => void) => {
  if (Platform.OS !== 'android') {
    return () => {};
  }
  const sub = DeviceEventEmitter.addListener(
    'providerNetworkBlockHint',
    (payload?: NetworkBlockHintPayload) => {
      const host = payload?.host?.trim();
      if (!host) return;
      if (settingsStorage.isWarpEnabled() || settingsStorage.isByeDpiEnabled()) {
        return;
      }
      const now = Date.now();
      if (now - lastHintAt < HINT_COOLDOWN_MS) {
        return;
      }
      lastHintAt = now;
      const dohEnabled =
        settingsStorage.isDohEnabled() &&
        settingsStorage.getDohProvider() !== 'off';
      ToastAndroid.show(
        formatNetworkBlockHint(host, dohEnabled),
        ToastAndroid.LONG,
      );
    },
  );
  return () => sub.remove();
};
