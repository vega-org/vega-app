import type {CarCatalogItem, CarCatalogSnapshot} from './carCatalog';

export const supportsAndroidAuto = false;

export async function syncNativeCarCatalog(
  _snapshot: CarCatalogSnapshot,
): Promise<number> {
  return 0;
}

export async function drainNativeCarProgress(): Promise<string> {
  return '[]';
}

export async function setNativeCarAudioContinueWhileDriving(
  _enabled: boolean,
): Promise<void> {}

export async function notifyPhonePlaybackStarted(): Promise<void> {}

export async function handoffPlaybackToCarAudio(
  _item: CarCatalogItem,
): Promise<boolean> {
  return false;
}

export function subscribeCarPausePhonePlayer(
  _listener: () => void,
): () => void {
  return () => {};
}
