import {LAN_PROTOCOL_VERSION} from './lanCrypto';
import {
  resolveFileTransferSettings,
  resolveInternetSyncSettings,
  type LanSyncSettings,
} from './lanSettings';
import {summarizeMonthlyUsage, type MonthlyUsageSummary} from './transferPolicy';
import type {
  DeviceRecord,
  HistoryRecord,
  LibraryCounts,
  NetworkUsageRecord,
  RejectedOpRecord,
  SyncLibraryRepository,
  TransferRecord,
} from './types';

export interface RedactedSyncDiagnostics {
  format: 'vega-sync-diagnostics-v2';
  generatedAtMs: number;
  platform: 'android' | 'ios' | 'desktop';
  protocolVersion: number;
  schemaVersion: number;
  mode: string;
  syncWriterMode: string;
  categories: Record<string, boolean>;
  fileTransferPolicy: {
    selectionMode: string;
    videoNetwork: string;
    subtitleNetwork: string;
    allowMeteredWifi: boolean;
    allowRoaming: boolean;
    minFreeSpaceMb: number;
    autoDirection: string;
    autoScope: string;
    requireChargingForAuto: boolean;
    pauseOnBatterySaver: boolean;
    maxStorageBudgetMb: number | null;
    backgroundSyncEnabled: boolean;
  };
  internetPolicy: {
    enabled: boolean;
    signalingConfigured: boolean;
    stunCount: number;
    relayPolicy: string;
    historyNetwork: string;
    watchlistNetwork: string;
    hasMobileBudget: boolean;
  };
  pairedPeers: Array<{
    peerIndex: number;
    pairingState: string;
    allowedCategories: string[];
    assetShareMode: string;
    lastContactMs: number | null;
    lastSyncMs: number | null;
  }>;
  counts: {
    historyTotal: number;
    progress: number;
    watchlist: number;
    collections: number;
    assets: number;
    localFiles: number;
    pendingChanges: number;
    rejectedOps: number;
  };
  transfersByState: Record<string, number>;
  pauseReasonCounts: Record<string, number>;
  rejectedSummary: Array<{category: string; reason: string; retryable: boolean; count: number}>;
  monthlyUsage: MonthlyUsageSummary;
  lastBackgroundSync: {
    outcome: string;
    timestampMs: number;
    syncedPeers?: number;
    resumedCount?: number;
  } | null;
  lastSuccessfulStage: string | null;
}

export function buildRedactedSyncDiagnostics(params: {
  platform: 'android' | 'ios' | 'desktop';
  settings: LanSyncSettings;
  devices: readonly DeviceRecord[];
  counts: LibraryCounts;
  pendingChanges: number;
  rejectedOps: readonly RejectedOpRecord[];
  transfers: readonly TransferRecord[];
  usageRecords: readonly NetworkUsageRecord[];
  lastBackgroundSync?: {
    outcome: string;
    timestampMs: number;
    syncedPeers?: number;
    resumedCount?: number;
  } | null;
  lastSuccessfulStage?: string | null;
  nowMs?: number;
}): RedactedSyncDiagnostics {
  const nowMs = params.nowMs ?? Date.now();
  const ft = resolveFileTransferSettings(params.settings.fileTransfer);
  const internet = resolveInternetSyncSettings(params.settings.internet);

  const transfersByState: Record<string, number> = {};
  const pauseReasonCounts: Record<string, number> = {};
  for (const t of params.transfers) {
    transfersByState[t.state] = (transfersByState[t.state] ?? 0) + 1;
    if (t.pauseReason) {
      pauseReasonCounts[t.pauseReason] = (pauseReasonCounts[t.pauseReason] ?? 0) + 1;
    }
  }

  const rejMap = new Map<string, {category: string; reason: string; retryable: boolean; count: number}>();
  for (const r of params.rejectedOps) {
    const key = `${r.category}|${r.reason}|${r.retryable ? '1' : '0'}`;
    const existing = rejMap.get(key);
    if (existing) existing.count += 1;
    else rejMap.set(key, {category: r.category, reason: r.reason, retryable: Boolean(r.retryable), count: 1});
  }

  return {
    format: 'vega-sync-diagnostics-v2',
    generatedAtMs: nowMs,
    platform: params.platform,
    protocolVersion: LAN_PROTOCOL_VERSION,
    schemaVersion: 3,
    mode: params.settings.mode,
    syncWriterMode: params.settings.syncWriterMode ?? 'legacy_folder',
    categories: {...params.settings.categories},
    fileTransferPolicy: {
      selectionMode: ft.selectionMode,
      videoNetwork: ft.videoNetwork,
      subtitleNetwork: ft.subtitleNetwork,
      allowMeteredWifi: ft.allowMeteredWifi,
      allowRoaming: ft.allowRoaming,
      minFreeSpaceMb: ft.minFreeSpaceMb,
      autoDirection: ft.autoDirection,
      autoScope: ft.autoScope,
      requireChargingForAuto: ft.requireChargingForAuto,
      pauseOnBatterySaver: ft.pauseOnBatterySaver,
      maxStorageBudgetMb: ft.maxStorageBudgetMb,
      backgroundSyncEnabled: ft.backgroundSyncEnabled,
    },
    internetPolicy: {
      enabled: params.settings.mode === 'lan_and_internet',
      signalingConfigured: Boolean(internet.signalingUrl),
      stunCount: internet.stunUrls.length,
      relayPolicy: internet.relayPolicy,
      historyNetwork: internet.historyNetwork,
      watchlistNetwork: internet.watchlistNetwork,
      hasMobileBudget: internet.mobileDataBudgetMb !== null,
    },
    pairedPeers: params.devices.map((d, idx) => ({
      peerIndex: idx + 1,
      pairingState: d.pairingState,
      allowedCategories: [...d.allowedCategories],
      assetShareMode: d.assetShareMode ?? 'selected',
      lastContactMs: d.lastContactMs ?? null,
      lastSyncMs: d.lastSyncMs ?? null,
    })),
    counts: {
      historyTotal: params.counts.historyTotal,
      progress: params.counts.progress,
      watchlist: params.counts.watchlist,
      collections: params.counts.collections,
      assets: params.counts.assets,
      localFiles: params.counts.localFiles,
      pendingChanges: params.pendingChanges,
      rejectedOps: params.rejectedOps.length,
    },
    transfersByState,
    pauseReasonCounts,
    rejectedSummary: [...rejMap.values()],
    monthlyUsage: summarizeMonthlyUsage(params.usageRecords, nowMs),
    lastBackgroundSync: params.lastBackgroundSync
      ? {
          outcome: params.lastBackgroundSync.outcome,
          timestampMs: params.lastBackgroundSync.timestampMs,
          syncedPeers: params.lastBackgroundSync.syncedPeers,
          resumedCount: params.lastBackgroundSync.resumedCount,
        }
      : null,
    lastSuccessfulStage: params.lastSuccessfulStage ?? null,
  };
}

export interface V1CompatHistoryExport {
  format: 'vega-sync-v1-compat';
  exportedAtMs: number;
  maxLegacyEntries: 50;
  warning: string;
  totalHistoryInV2: number;
  exportedCount: number;
  omittedCount: number;
  items: Array<{
    title: string;
    provider: string;
    link: string;
    lastPlayedMs: number;
    positionMs: number | null;
    durationMs: number | null;
    isSeries: boolean;
  }>;
}

export function buildV1CompatHistoryExport(
  historyItems: readonly HistoryRecord[],
  totalHistoryInV2: number,
  nowMs = Date.now(),
): V1CompatHistoryExport {
  const capped = historyItems
    .filter(item => item.visible && !item.progressOnly)
    .slice(0, 50);
  const total = Math.max(totalHistoryInV2, capped.length);
  return {
    format: 'vega-sync-v1-compat',
    exportedAtMs: nowMs,
    maxLegacyEntries: 50,
    warning:
      'Legacy V1 format retains only the newest 50 history entries. Your local V2 SQLite database was not modified or truncated.',
    totalHistoryInV2: total,
    exportedCount: capped.length,
    omittedCount: Math.max(0, total - capped.length),
    items: capped.map(item => ({
      title: item.title,
      provider: item.provider,
      link: item.link,
      lastPlayedMs: item.lastPlayedMs,
      positionMs: item.positionMs,
      durationMs: item.durationMs,
      isSeries: item.isSeries,
    })),
  };
}

export async function exportV1CompatibilityHistory(
  repo: SyncLibraryRepository,
  nowMs = Date.now(),
): Promise<V1CompatHistoryExport> {
  const [counts, page] = await Promise.all([
    repo.getLibraryCounts(),
    repo.readHistoryPage({limit: 50}),
  ]);
  return buildV1CompatHistoryExport(page.items, counts.historyTotal, nowMs);
}
