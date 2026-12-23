import {NativeEventEmitter, NativeModules, Platform} from 'react-native';
import type {CarCatalogItem, CarCatalogSnapshot} from './carCatalog';

const native = NativeModules.VegaCarCatalog;

export const supportsAndroidAuto =
  Platform.OS === 'android' && Boolean(native);

export async function syncNativeCarCatalog(
  snapshot: CarCatalogSnapshot,
): Promise<number> {
  if (!supportsAndroidAuto) {
    return 0;
  }
  return Number(await native.syncCatalog(JSON.stringify(snapshot))) || 0;
}

export async function drainNativeCarProgress(): Promise<string> {
  if (!supportsAndroidAuto) {
    return '[]';
  }
  const raw = await native.drainProgressUpdates();
  return typeof raw === 'string' ? raw : '[]';
}

export async function setNativeCarAudioContinueWhileDriving(
  enabled: boolean,
): Promise<void> {
  if (!supportsAndroidAuto) {
    return;
  }
  await native.setContinueAudioWhileDriving(enabled);
}

export async function notifyPhonePlaybackStarted(): Promise<void> {
  if (!supportsAndroidAuto) {
    return;
  }
  await native.notifyPhonePlaybackStarted();
}

export async function handoffPlaybackToCarAudio(
  item: CarCatalogItem,
): Promise<boolean> {
  if (!supportsAndroidAuto) {
    return false;
  }
  return Boolean(await native.handoffActivePlayback(JSON.stringify(item)));
}

export function subscribeCarPausePhonePlayer(listener: () => void): () => void {
  if (!supportsAndroidAuto) {
    return () => {};
  }
  const subscription = new NativeEventEmitter(native).addListener(
    'onVegaCarPausePhonePlayer',
    () => listener(),
  );
  return () => subscription.remove();
}
