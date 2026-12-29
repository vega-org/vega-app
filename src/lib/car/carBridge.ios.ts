import {NativeEventEmitter, NativeModules} from 'react-native';
import type {CarCatalogItem, CarCatalogSnapshot} from './carCatalog';

const native = NativeModules.VegaCarPlay;

export const supportsCarPlayback = Boolean(
  native &&
    (native.carPlayEnabled === true ||
      native.getConstants?.()?.carPlayEnabled === true),
);

export async function syncNativeCarCatalog(
  snapshot: CarCatalogSnapshot,
): Promise<number> {
  if (!supportsCarPlayback) {
    return 0;
  }
  return Number(await native.syncCatalog(JSON.stringify(snapshot))) || 0;
}

export async function drainNativeCarProgress(): Promise<string> {
  if (!supportsCarPlayback) {
    return '[]';
  }
  const raw = await native.drainProgressUpdates();
  return typeof raw === 'string' ? raw : '[]';
}

export async function setNativeCarAudioContinueWhileDriving(
  enabled: boolean,
): Promise<void> {
  if (!supportsCarPlayback) {
    return;
  }
  await native.setContinueAudioWhileDriving(enabled);
}

export async function notifyPhonePlaybackStarted(): Promise<void> {
  if (!supportsCarPlayback) {
    return;
  }
  await native.notifyPhonePlaybackStarted();
}

export async function handoffPlaybackToCarAudio(
  item: CarCatalogItem,
): Promise<boolean> {
  if (!supportsCarPlayback) {
    return false;
  }
  return Boolean(await native.handoffActivePlayback(JSON.stringify(item)));
}

export function subscribeCarPausePhonePlayer(
  listener: (source?: string) => void,
): () => void {
  if (!supportsCarPlayback) {
    return () => {};
  }
  const subscription = new NativeEventEmitter(native).addListener(
    'onVegaCarPausePhonePlayer',
    (source?: unknown) =>
      listener(typeof source === 'string' ? source : undefined),
  );
  return () => subscription.remove();
}
