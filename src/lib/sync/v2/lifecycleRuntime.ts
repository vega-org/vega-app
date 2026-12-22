import {
  mobileBackgroundScheduler,
  readMobileDevicePowerState,
  readMobileNetworkTransportState,
} from './fileIo';
import {runMobileLanSyncWithPeer} from './lanRuntime';
import {readLanSyncSettings} from './lanSettings';
import {
  createSyncLifecycleController,
  type BackgroundSyncSummary,
  type SyncLifecycleController,
} from './lifecycleController';
import {getMobileSyncRepository} from './sqliteRepository';
import {getMobileTransferEngine} from './transferRuntime';

const LAST_BG_SYNC_KEY = 'vega-sync-v2-last-bg-sync';

let sharedController: SyncLifecycleController | null = null;
let envListenerAttached = false;

export function readLastBackgroundSyncSummary(): BackgroundSyncSummary | null {
  try {
    const {mainStorage} = require('../../storage/StorageService') as typeof import('../../storage/StorageService');
    const raw = mainStorage.getString(LAST_BG_SYNC_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BackgroundSyncSummary;
    if (typeof parsed.timestampMs === 'number' && typeof parsed.outcome === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeLastBackgroundSyncSummary(summary: BackgroundSyncSummary): void {
  try {
    const {mainStorage} = require('../../storage/StorageService') as typeof import('../../storage/StorageService');
    mainStorage.setString(LAST_BG_SYNC_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage write errors during headless shutdown.
  }
}

function detectPlatform(): {platformOs: 'android' | 'ios' | 'other'; isTV: boolean} {
  try {
    const {Platform} = require('react-native') as typeof import('react-native');
    const platformOs =
      Platform.OS === 'android' ? 'android' : Platform.OS === 'ios' ? 'ios' : 'other';
    return {platformOs, isTV: Boolean(Platform.isTV)};
  } catch {
    return {platformOs: 'other', isTV: false};
  }
}

function attachEnvironmentListener(controller: SyncLifecycleController): void {
  if (envListenerAttached) return;
  try {
    const {NativeEventEmitter, NativeModules} = require('react-native') as typeof import('react-native');
    const mod = NativeModules?.VegaSyncStorage;
    if (!mod || typeof mod.addListener !== 'function') return;
    envListenerAttached = true;
    const emitter = new NativeEventEmitter(mod);
    emitter.addListener('vegaSyncEnvironmentChanged', () => {
      void (async () => {
        const [network, power] = await Promise.all([
          readMobileNetworkTransportState(),
          readMobileDevicePowerState(),
        ]);
        await controller.onEnvironmentChanged(network, power);
      })().catch(() => undefined);
    });
  } catch {
    // Native event emitter unavailable in tests or unsupported platforms.
  }
}

export function getMobileSyncLifecycleController(): SyncLifecycleController {
  if (!sharedController) {
    const {platformOs, isTV} = detectPlatform();
    sharedController = createSyncLifecycleController({
      repo: getMobileSyncRepository(),
      getSettings: readLanSyncSettings,
      runLibrarySync: peerDeviceId => runMobileLanSyncWithPeer(peerDeviceId),
      transferEngine: getMobileTransferEngine(),
      getNetworkState: readMobileNetworkTransportState,
      getPowerState: readMobileDevicePowerState,
      backgroundScheduler: mobileBackgroundScheduler,
      onBackgroundSummary: writeLastBackgroundSyncSummary,
      platformOs,
      isTV,
    });
    attachEnvironmentListener(sharedController);
  }
  return sharedController;
}

export async function runHeadlessSyncV2BackgroundTask(taskData?: {runId?: string}): Promise<void> {
  const runId = typeof taskData?.runId === 'string' ? taskData.runId : '';
  let outcome: 'ok' | 'retry' | 'skipped' | 'error' = 'ok';
  let errorMsg: string | null = null;
  try {
    const result = await getMobileSyncLifecycleController().runBackgroundSyncCycle();
    outcome = result.skipped ? 'skipped' : result.errors.length > 0 ? 'retry' : 'ok';
    errorMsg = result.errors[0] ?? null;
  } catch (err) {
    outcome = 'retry';
    errorMsg = err instanceof Error ? err.message : String(err);
    writeLastBackgroundSyncSummary({timestampMs: Date.now(), outcome, error: errorMsg});
  }
  try {
    const {NativeModules} = require('react-native') as typeof import('react-native');
    NativeModules?.VegaSyncStorage?.reportBackgroundSyncResult?.(runId, outcome, errorMsg);
  } catch {
    // Optional bridge method may not exist on older binaries.
  }
}
