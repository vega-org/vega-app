import type {SyncBackgroundScheduler} from './fileIo';
import {resolveFileTransferSettings, type LanSyncSettings} from './lanSettings';
import type {AutomaticTransferCycleReport, LanTransferEngine} from './transferEngine';
import {
  evaluateTransferPolicy,
  type DevicePowerState,
  type NetworkTransportState,
} from './transferPolicy';
import type {SyncLibraryRepository, TransferRecord} from './types';

export interface LifecycleCycleResult {
  skipped: boolean;
  reconciledCount: number;
  syncedPeers: number;
  resumedCount: number;
  autoReports: AutomaticTransferCycleReport[];
  errors: string[];
}

export interface BackgroundSyncSummary {
  timestampMs: number;
  outcome: 'ok' | 'retry' | 'skipped' | 'error';
  error: string | null;
}

export interface SyncLifecycleControllerDeps {
  repo: SyncLibraryRepository;
  getSettings: () => LanSyncSettings;
  runLibrarySync: (peerDeviceId: string) => Promise<unknown>;
  transferEngine: LanTransferEngine;
  getNetworkState: () => Promise<NetworkTransportState>;
  getPowerState: () => Promise<DevicePowerState>;
  backgroundScheduler: SyncBackgroundScheduler;
  platformOs: 'android' | 'ios' | 'other';
  isTV?: boolean;
  foregroundCooldownMs?: number;
  onBackgroundSummary?: (summary: BackgroundSyncSummary) => void;
  now?: () => number;
}

export interface SyncLifecycleController {
  reconcileInterruptedTransfers(): Promise<number>;
  syncBackgroundSchedule(): Promise<boolean>;
  onForeground(options?: {force?: boolean}): Promise<LifecycleCycleResult>;
  onBackground(): Promise<{pausedCount: number; scheduledRetry: boolean}>;
  onEnvironmentChanged(
    network: NetworkTransportState,
    power: DevicePowerState,
  ): Promise<{pausedCount: number}>;
  runBackgroundSyncCycle(): Promise<LifecycleCycleResult>;
}

const STALE_ACTIVE_STATES = new Set(['transferring', 'verifying', 'finalizing']);
const ENVIRONMENT_PAUSE_REASONS = new Set([
  'waiting_network',
  'waiting_wifi',
  'waiting_unmetered',
  'waiting_roaming',
  'waiting_charging',
  'waiting_battery_saver',
  'waiting_space',
  'waiting_storage_budget',
  'connection_lost',
  'app_backgrounded',
  'app_restarted',
]);

export function createSyncLifecycleController(
  deps: SyncLifecycleControllerDeps,
): SyncLifecycleController {
  const now = deps.now ?? (() => Date.now());
  const foregroundCooldownMs = deps.foregroundCooldownMs ?? 60_000;
  let reconciledBoot = false;
  let lastForegroundRunMs = 0;
  let runningCycle: Promise<LifecycleCycleResult> | null = null;

  const canScheduleAndroidWork = (): boolean =>
    deps.platformOs === 'android' && !deps.isTV;

  const reconcileInterruptedTransfers = async (): Promise<number> => {
    await (deps.transferEngine as {reconcileFinalizingTransfers?: () => Promise<number>}).reconcileFinalizingTransfers?.();
    if (!deps.repo.listTransfers || !deps.repo.upsertTransfer) return 0;
    const all = await deps.repo.listTransfers();
    let count = 0;
    const ts = now();
    for (const rec of all) {
      if (!STALE_ACTIVE_STATES.has(rec.state)) continue;
      await deps.repo.upsertTransfer({
        ...rec,
        state: 'paused',
        pauseReason: 'app_restarted',
        updatedAtMs: ts,
      });
      count += 1;
    }
    reconciledBoot = true;
    return count;
  };

  const computeRequireUnmetered = (transfer: ReturnType<typeof resolveFileTransferSettings>) =>
    transfer.selectionMode !== 'off' &&
    (transfer.videoNetwork === 'wifi_only' || transfer.subtitleNetwork === 'wifi_only') &&
    !transfer.allowMeteredWifi;

  const syncBackgroundSchedule = async (): Promise<boolean> => {
    const settings = deps.getSettings();
    const transfer = resolveFileTransferSettings(settings.fileTransfer);
    if (
      !canScheduleAndroidWork() ||
      settings.mode === 'off' ||
      !transfer.backgroundSyncEnabled
    ) {
      return deps.backgroundScheduler.cancelBackgroundSync();
    }
    return deps.backgroundScheduler.scheduleBackgroundSync(
      transfer.backgroundIntervalMinutes,
      computeRequireUnmetered(transfer),
      transfer.selectionMode === 'automatic' && transfer.requireChargingForAuto,
    );
  };

  const shouldAutoResume = (rec: TransferRecord): boolean =>
    rec.state === 'paused' &&
    rec.pauseReason !== 'user_paused' &&
    rec.userIntent !== 'user_paused' &&
    rec.userIntent !== 'user_cancelled' &&
    (rec.pauseReason == null || ENVIRONMENT_PAUSE_REASONS.has(rec.pauseReason));

  const executeCycle = async (isBackground: boolean): Promise<LifecycleCycleResult> => {
    const result: LifecycleCycleResult = {
      skipped: false,
      reconciledCount: 0,
      syncedPeers: 0,
      resumedCount: 0,
      autoReports: [],
      errors: [],
    };
    if (deps.isTV) {
      result.skipped = true;
      return result;
    }
    if (!reconciledBoot) {
      result.reconciledCount = await reconcileInterruptedTransfers();
    }
    const settings = deps.getSettings();
    const transferSettings = resolveFileTransferSettings(settings.fileTransfer);
    if (settings.mode === 'off' || (isBackground && !transferSettings.backgroundSyncEnabled)) {
      result.skipped = true;
      return result;
    }

    const devices = await deps.repo.listDevices();
    const trusted = devices.filter(d => d.pairingState === 'trusted');
    if (trusted.length === 0) {
      result.skipped = true;
      return result;
    }

    for (const device of trusted) {
      try {
        await deps.runLibrarySync(device.deviceId);
        result.syncedPeers += 1;
      } catch (err) {
        result.errors.push(err instanceof Error ? err.message : String(err));
        continue;
      }

      if (!settings.categories.assets || !device.allowedCategories.includes('assets')) continue;
      if (transferSettings.selectionMode !== 'off' && deps.repo.listTransfers) {
        const peerTransfers = await deps.repo.listTransfers(device.deviceId, ['paused']);
        for (const rec of peerTransfers) {
          if (!shouldAutoResume(rec)) continue;
          const jobMode = rec.initiationMode === 'automatic' ? 'automatic' : 'manual';
          if (jobMode === 'automatic' && transferSettings.selectionMode !== 'automatic') continue;
          try {
            const resumed = await deps.transferEngine.resumeTransfer(rec.transferId, {
              mode: jobMode,
              isBackground,
            });
            if (resumed.transfer.state === 'completed') {
              result.resumedCount += 1;
            }
          } catch (err) {
            result.errors.push(err instanceof Error ? err.message : String(err));
          }
        }
      }

      if (transferSettings.selectionMode === 'automatic') {
        try {
          const auto = await deps.transferEngine.runAutomaticTransferCycle(device.deviceId, {
            isBackground,
          });
          result.autoReports.push(auto);
          if (Array.isArray(auto.errors) && auto.errors.length > 0) {
            result.errors.push(...auto.errors);
          }
        } catch (err) {
          result.errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }

    if (isBackground && canScheduleAndroidWork() && deps.repo.listTransfers) {
      const pending = await deps.repo.listTransfers(undefined, ['paused']);
      const needsRetry = pending.some(shouldAutoResume);
      if (needsRetry) {
        await deps.backgroundScheduler.scheduleDeferredRetry(
          300,
          computeRequireUnmetered(transferSettings),
          transferSettings.requireChargingForAuto,
        );
      }
    }

    if (isBackground) {
      const outcome = result.skipped
        ? 'skipped'
        : result.errors.length > 0
          ? 'retry'
          : 'ok';
      deps.onBackgroundSummary?.({
        timestampMs: now(),
        outcome,
        error: result.errors[0] ?? null,
      });
    }

    return result;
  };

  const runExclusive = (isBackground: boolean): Promise<LifecycleCycleResult> => {
    if (runningCycle) return runningCycle;
    runningCycle = executeCycle(isBackground).finally(() => {
      runningCycle = null;
    });
    return runningCycle;
  };

  const onForeground: SyncLifecycleController['onForeground'] = async options => {
    if (deps.isTV) {
      return {
        skipped: true,
        reconciledCount: 0,
        syncedPeers: 0,
        resumedCount: 0,
        autoReports: [],
        errors: [],
      };
    }
    const ts = now();
    if (!options?.force && lastForegroundRunMs > 0 && ts - lastForegroundRunMs < foregroundCooldownMs) {
      return {
        skipped: true,
        reconciledCount: 0,
        syncedPeers: 0,
        resumedCount: 0,
        autoReports: [],
        errors: [],
      };
    }
    lastForegroundRunMs = ts;
    const out = await runExclusive(false);
    await syncBackgroundSchedule();
    return out;
  };

  const onBackground: SyncLifecycleController['onBackground'] = async () => {
    if (deps.isTV) {
      return {pausedCount: 0, scheduledRetry: false};
    }
    const pausedCount = await deps.transferEngine.pauseAllActive('app_backgrounded');
    const settings = deps.getSettings();
    const transferSettings = resolveFileTransferSettings(settings.fileTransfer);
    if (deps.platformOs === 'ios' || !transferSettings.backgroundSyncEnabled) {
      return {pausedCount, scheduledRetry: false};
    }
    let scheduledRetry = false;
    if (canScheduleAndroidWork() && settings.mode !== 'off') {
      await syncBackgroundSchedule();
      if (deps.repo.listTransfers) {
        const pending = await deps.repo.listTransfers(undefined, ['paused', 'transferring']);
        if (pending.some(rec => rec.pauseReason !== 'user_paused' && rec.userIntent !== 'user_paused' && rec.userIntent !== 'user_cancelled')) {
          scheduledRetry = await deps.backgroundScheduler.scheduleDeferredRetry(
            300,
            computeRequireUnmetered(transferSettings),
            transferSettings.requireChargingForAuto,
          );
        }
      }
    }
    return {pausedCount, scheduledRetry};
  };

  const onEnvironmentChanged: SyncLifecycleController['onEnvironmentChanged'] = async (
    network,
    power,
  ) => {
    const settings = deps.getSettings();
    const transferSettings = resolveFileTransferSettings(settings.fileTransfer);
    if (!deps.repo.listTransfers) {
      const mode = transferSettings.selectionMode === 'automatic' ? 'automatic' : 'manual';
      const decision = evaluateTransferPolicy(transferSettings, network, power, {
        isSubtitle: false,
        incomingBytes: 0,
        currentManagedBytes: 0,
        availableDiskBytes: null,
        isSafDestination: false,
        mode,
      });
      if (!decision.allowed) {
        return {pausedCount: await deps.transferEngine.pauseAllActive(decision.pauseReason)};
      }
      return {pausedCount: 0};
    }
    const active = await deps.repo.listTransfers(undefined, ['transferring', 'verifying']);
    let pausedCount = 0;
    for (const rec of active) {
      const entry = deps.repo.getAssetWithLocalFile
        ? await deps.repo.getAssetWithLocalFile(rec.mediaKey)
        : null;
      const isSubtitle = Boolean(entry?.asset.isSubtitle);
      const jobMode = rec.initiationMode === 'automatic' ? 'automatic' : 'manual';
      const decision = evaluateTransferPolicy(transferSettings, network, power, {
        isSubtitle,
        incomingBytes: 0,
        currentManagedBytes: 0,
        availableDiskBytes: null,
        isSafDestination: false,
        mode: jobMode,
      });
      if (!decision.allowed) {
        await deps.transferEngine.pauseTransfer(rec.transferId, decision.pauseReason);
        pausedCount += 1;
      }
    }
    return {pausedCount};
  };

  const runBackgroundSyncCycle = () => runExclusive(true);

  return {
    reconcileInterruptedTransfers,
    syncBackgroundSchedule,
    onForeground,
    onBackground,
    onEnvironmentChanged,
    runBackgroundSyncCycle,
  };
}
