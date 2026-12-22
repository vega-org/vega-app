import type {ByteRange} from './lanClient';
import {
  resolveFileTransferSettings,
  resolveInternetSyncSettings,
  type FileTransferSettings,
  type InternetSyncSettings,
  type SyncCategory,
} from './lanSettings';
import type {NetworkUsageRecord, TransferRecord} from './types';

export type NetworkInterfaceKind = 'wifi' | 'ethernet' | 'cellular' | 'other' | 'none';
export type ConnectionRoute = 'lan' | 'p2p_direct' | 'p2p_relayed' | 'none';

export interface NetworkTransportState {
  connected: boolean;
  interfaceKind: NetworkInterfaceKind;
  isMetered: boolean;
  isRoaming: boolean;
  hasInternet?: boolean;
  isVpn?: boolean;
  isRoamingUnknown?: boolean;
}

export interface DevicePowerState {
  isCharging: boolean;
  batteryLevel: number | null;
  isPowerSaveMode: boolean;
}

export interface AutomaticPolicyContext {
  isSubtitle: boolean;
  incomingBytes: number;
  currentManagedBytes: number;
  availableDiskBytes: number | null;
  isSafDestination: boolean;
  mode: 'manual' | 'automatic';
  isBackground?: boolean;
  route?: ConnectionRoute;
  budgetBytesLimit?: number | null;
  budgetBytesUsed?: number;
  budgetBytesReserved?: number;
}

export type TransferPolicyDecision =
  | {allowed: true; usageInterfaceKind: 'lan' | 'wifi' | 'cellular'}
  | {allowed: false; pauseReason: string; message: string};

export interface MissingChunkSlice {
  start: number;
  length: number;
}

export function evaluateTransferNetworkPolicy(
  rawSettings: Partial<FileTransferSettings> | null | undefined,
  network: NetworkTransportState,
  isSubtitle: boolean,
): TransferPolicyDecision {
  const settings = resolveFileTransferSettings(rawSettings);
  if (!network.connected || network.interfaceKind === 'none') {
    return {
      allowed: false,
      pauseReason: 'waiting_network',
      message: 'Waiting for a network connection',
    };
  }
  if (
    (network.isRoaming || (network.interfaceKind === 'cellular' && network.isRoamingUnknown)) &&
    !settings.allowRoaming
  ) {
    return {
      allowed: false,
      pauseReason: 'waiting_roaming',
      message: network.isRoaming ? 'Paused while roaming' : 'Roaming status unavailable',
    };
  }
  // File transfers run strictly over Wi-Fi/Ethernet/LAN — never over cellular data.
  if (network.interfaceKind === 'cellular') {
    return {
      allowed: false,
      pauseReason: 'waiting_wifi',
      message: network.isVpn
        ? 'File transfers require Wi-Fi (cellular VPN paused)'
        : 'File transfers require Wi-Fi',
    };
  }
  if (network.interfaceKind === 'other') {
    return {
      allowed: false,
      pauseReason: 'waiting_wifi',
      message: 'Waiting for a direct Wi-Fi or Ethernet connection',
    };
  }
  if (network.interfaceKind === 'wifi' || network.interfaceKind === 'ethernet') {
    if (network.isMetered && !settings.allowMeteredWifi) {
      return {
        allowed: false,
        pauseReason: 'waiting_unmetered',
        message: network.isVpn ? 'Paused on metered VPN connection' : 'Paused on metered Wi-Fi or hotspot',
      };
    }
    return {
      allowed: true,
      usageInterfaceKind: network.isMetered ? 'wifi' : 'lan',
    };
  }
  return {
    allowed: false,
    pauseReason: 'waiting_wifi',
    message: 'Waiting for a trusted Wi-Fi or Ethernet connection',
  };
}

export function mergeByteRanges(ranges: readonly ByteRange[]): ByteRange[] {
  const valid = ranges
    .filter(r => r.endByte > r.startByte && r.startByte >= 0)
    .map(r => ({startByte: Math.trunc(r.startByte), endByte: Math.trunc(r.endByte)}))
    .sort((a, b) => a.startByte - b.startByte || a.endByte - b.endByte);

  const merged: ByteRange[] = [];
  for (const current of valid) {
    const prev = merged[merged.length - 1];
    if (!prev || current.startByte > prev.endByte) {
      merged.push(current);
    } else if (current.endByte > prev.endByte) {
      prev.endByte = current.endByte;
    }
  }
  return merged;
}

export function computeMissingChunks(
  totalBytes: number,
  verifiedRanges: readonly ByteRange[],
  chunkSize: number,
): MissingChunkSlice[] {
  const total = Math.max(0, Math.trunc(totalBytes));
  const step = Math.max(1, Math.trunc(chunkSize));
  if (total === 0) return [];

  const merged = mergeByteRanges(verifiedRanges);
  const slices: MissingChunkSlice[] = [];
  let cursor = 0;

  for (const range of merged) {
    if (range.startByte > cursor) {
      const gapEnd = Math.min(range.startByte, total);
      let pos = cursor;
      while (pos < gapEnd) {
        const len = Math.min(step, gapEnd - pos);
        slices.push({start: pos, length: len});
        pos += len;
      }
    }
    if (range.endByte > cursor) {
      cursor = Math.min(range.endByte, total);
    }
    if (cursor >= total) break;
  }

  while (cursor < total) {
    const len = Math.min(step, total - cursor);
    slices.push({start: cursor, length: len});
    cursor += len;
  }
  return slices;
}

export function formatUsagePeriodKey(nowMs = Date.now()): string {
  const date = new Date(nowMs);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function formatByteCount(bytes: number): string {
  const safe = Math.max(0, Number.isFinite(bytes) ? bytes : 0);
  if (safe < 1024) return `${Math.round(safe)} B`;
  const kb = safe / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function nextUtcMonthResetMs(nowMs = Date.now()): number {
  const date = new Date(nowMs);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1, 0, 0, 0, 0);
}

export function formatResetDateUtc(nowMs = Date.now()): string {
  return new Date(nextUtcMonthResetMs(nowMs)).toISOString().slice(0, 10);
}

export interface MonthlyUsageSummary {
  periodKey: string;
  resetDateUtc: string;
  totalBytes: number;
  mobileBytes: number;
  librarySent: number;
  libraryReceived: number;
  videoSent: number;
  videoReceived: number;
  subtitleSent: number;
  subtitleReceived: number;
}

export function summarizeMonthlyUsage(
  records: readonly NetworkUsageRecord[],
  nowMs = Date.now(),
): MonthlyUsageSummary {
  const periodKey = formatUsagePeriodKey(nowMs);
  const out: MonthlyUsageSummary = {
    periodKey,
    resetDateUtc: formatResetDateUtc(nowMs),
    totalBytes: 0,
    mobileBytes: 0,
    librarySent: 0,
    libraryReceived: 0,
    videoSent: 0,
    videoReceived: 0,
    subtitleSent: 0,
    subtitleReceived: 0,
  };
  for (const row of records) {
    if (row.periodKey !== periodKey) continue;
    const bytes = Math.max(0, row.bytes || 0);
    out.totalBytes += bytes;
    if (row.interfaceKind === 'cellular') {
      out.mobileBytes += bytes;
    }
    const isSend = row.direction === 'send';
    if (row.category === 'library') {
      if (isSend) out.librarySent += bytes;
      else out.libraryReceived += bytes;
    } else if (row.category === 'subtitle') {
      if (isSend) out.subtitleSent += bytes;
      else out.subtitleReceived += bytes;
    } else {
      if (isSend) out.videoSent += bytes;
      else out.videoReceived += bytes;
    }
  }
  return out;
}

export class MobileDataBudgetTracker {
  private readonly reservations = new Map<string, number>();

  totalReserved(): number {
    let sum = 0;
    for (const v of this.reservations.values()) sum += v;
    return sum;
  }

  reserve(jobId: string, bytes: number, usedBytes: number, limitBytes: number | null): boolean {
    const safeBytes = Math.max(0, Math.trunc(bytes));
    if (limitBytes === null || !Number.isFinite(limitBytes)) {
      this.reservations.set(jobId, safeBytes);
      return true;
    }
    const prior = this.reservations.get(jobId) ?? 0;
    const projected = Math.max(0, usedBytes) + (this.totalReserved() - prior) + safeBytes;
    if (projected > limitBytes) {
      return false;
    }
    this.reservations.set(jobId, safeBytes);
    return true;
  }

  release(jobId: string): void {
    this.reservations.delete(jobId);
  }

  clear(): void {
    this.reservations.clear();
  }
}

export function evaluateLibraryCategoryPolicy(
  rawInternet: Partial<InternetSyncSettings> | null | undefined,
  category: SyncCategory,
  network: NetworkTransportState,
  route: ConnectionRoute,
  options?: {allowRoaming?: boolean; allowMeteredWifi?: boolean; budgetBytesUsed?: number; budgetBytesReserved?: number; incomingBytes?: number},
): TransferPolicyDecision {
  const internet = resolveInternetSyncSettings(rawInternet);
  if (route === 'none' || !network.connected || network.interfaceKind === 'none') {
    return {allowed: false, pauseReason: 'waiting_network', message: 'Waiting for a network connection'};
  }
  if (route === 'lan') {
    return {allowed: true, usageInterfaceKind: 'lan'};
  }
  if (route === 'p2p_relayed' && internet.relayPolicy === 'off') {
    return {allowed: false, pauseReason: 'relay_disabled', message: 'Relay fallback is turned off'};
  }
  if (category === 'assets' && (route === 'p2p_direct' || route === 'p2p_relayed')) {
    return {
      allowed: false,
      pauseReason: 'waiting_wifi',
      message: 'File transfers run over local Wi-Fi only',
    };
  }
  if (
    (network.isRoaming || (network.interfaceKind === 'cellular' && network.isRoamingUnknown)) &&
    !options?.allowRoaming
  ) {
    return {allowed: false, pauseReason: 'waiting_roaming', message: 'Paused while roaming'};
  }
  const catPolicy =
    category === 'history'
      ? internet.historyNetwork
      : category === 'watchlist'
        ? internet.watchlistNetwork
        : 'wifi_and_mobile';
  if (catPolicy === 'off') {
    return {allowed: false, pauseReason: 'internet_disabled', message: 'Category disabled over internet'};
  }
  if (
    (network.interfaceKind === 'cellular' || network.interfaceKind === 'other') &&
    catPolicy !== 'wifi_and_mobile'
  ) {
    return {allowed: false, pauseReason: 'waiting_wifi', message: 'Waiting for Wi-Fi'};
  }
  if ((network.interfaceKind === 'wifi' || network.interfaceKind === 'ethernet') && network.isMetered && !options?.allowMeteredWifi && catPolicy !== 'wifi_and_mobile') {
    return {allowed: false, pauseReason: 'waiting_unmetered', message: 'Paused on metered Wi-Fi'};
  }
  const limitBytes = internet.mobileDataBudgetMb !== null ? internet.mobileDataBudgetMb * 1024 * 1024 : null;
  const isMeteredPath = network.interfaceKind === 'cellular' || network.interfaceKind === 'other';
  if (isMeteredPath && limitBytes !== null) {
    const used = Math.max(0, options?.budgetBytesUsed ?? 0);
    const reserved = Math.max(0, options?.budgetBytesReserved ?? 0);
    const incoming = Math.max(1, options?.incomingBytes ?? 0);
    if (used + reserved + incoming > limitBytes) {
      return {allowed: false, pauseReason: 'budget_exhausted', message: 'Monthly mobile data budget reached'};
    }
  }
  return {allowed: true, usageInterfaceKind: isMeteredPath ? 'cellular' : 'wifi'};
}

export function evaluateTransferPolicy(
  rawSettings: Partial<FileTransferSettings> | null | undefined,
  network: NetworkTransportState,
  power: DevicePowerState,
  ctx: AutomaticPolicyContext,
): TransferPolicyDecision {
  const settings = resolveFileTransferSettings(rawSettings);
  if (settings.selectionMode === 'off') {
    return {
      allowed: false,
      pauseReason: 'transfers_disabled',
      message: 'File transfers are turned off',
    };
  }
  if (ctx.mode === 'automatic' && settings.selectionMode !== 'automatic') {
    return {
      allowed: false,
      pauseReason: 'manual_only',
      message: 'Automatic file transfers are disabled',
    };
  }
  if (ctx.route === 'p2p_direct' || ctx.route === 'p2p_relayed') {
    return {
      allowed: false,
      pauseReason: 'waiting_wifi',
      message: 'File transfers run over local Wi-Fi only',
    };
  }
  const networkDecision = evaluateTransferNetworkPolicy(settings, network, ctx.isSubtitle);
  if (!networkDecision.allowed) {
    return networkDecision;
  }
  if (
    networkDecision.usageInterfaceKind === 'cellular' &&
    ctx.budgetBytesLimit !== undefined &&
    ctx.budgetBytesLimit !== null
  ) {
    const used = Math.max(0, ctx.budgetBytesUsed ?? 0);
    const reserved = Math.max(0, ctx.budgetBytesReserved ?? 0);
    const needed = Math.max(1, ctx.incomingBytes);
    if (used + reserved + needed > ctx.budgetBytesLimit) {
      return {
        allowed: false,
        pauseReason: 'budget_exhausted',
        message: 'Monthly mobile data budget reached',
      };
    }
  }
  if (ctx.mode === 'automatic' && settings.requireChargingForAuto && !power.isCharging) {
    return {
      allowed: false,
      pauseReason: 'waiting_charging',
      message: 'Waiting for device to charge',
    };
  }
  if (
    ctx.mode === 'automatic' &&
    settings.pauseOnBatterySaver &&
    power.isPowerSaveMode &&
    !power.isCharging
  ) {
    return {
      allowed: false,
      pauseReason: 'waiting_battery_saver',
      message: 'Paused while Battery Saver is active',
    };
  }
  if (ctx.incomingBytes > 0 && settings.maxStorageBudgetMb !== null) {
    const budgetBytes = settings.maxStorageBudgetMb * 1024 * 1024;
    if (ctx.currentManagedBytes + ctx.incomingBytes > budgetBytes) {
      return {
        allowed: false,
        pauseReason: 'waiting_storage_budget',
        message: 'Local sync storage budget reached',
      };
    }
  }
  if (ctx.incomingBytes > 0 && ctx.availableDiskBytes !== null) {
    const reserveBytes = Math.max(0, settings.minFreeSpaceMb) * 1024 * 1024;
    const multiplier = ctx.isSafDestination ? 2 : 1;
    const required = ctx.incomingBytes * multiplier + reserveBytes;
    if (ctx.availableDiskBytes < required) {
      return {
        allowed: false,
        pauseReason: 'waiting_space',
        message: 'Not enough free storage space',
      };
    }
  }
  return networkDecision;
}

export function normalizeShowNameForScope(
  showName?: string | null,
  title?: string | null,
): string {
  return (showName || title || '').trim().toLowerCase();
}

export interface AutoTransferCandidate {
  mediaKey?: string;
  title: string;
  showName?: string | null;
  isSubtitle: boolean;
  hasDownloadedParent?: boolean;
  totalBytes: number;
  completedAtMs?: number;
  updatedAtMs: number;
  localStatus?: 'available' | 'downloaded' | 'suppressed';
  suppressedAutoDownload?: boolean;
}

const ACTIVE_TRANSFER_STATES = new Set(['transferring', 'verifying', 'finalizing']);

export function filterAutoTransferCandidates<T extends AutoTransferCandidate>(
  items: readonly T[],
  rawSettings: Partial<FileTransferSettings> | null | undefined,
  existingTransfers?: readonly TransferRecord[],
): {
  eligible: T[];
  skippedSuppressed: number;
  skippedScope: number;
  totalBytes: number;
} {
  const settings = resolveFileTransferSettings(rawSettings);
  const selectedShows = new Set(
    settings.autoSelectedShows.map(s => s.trim().toLowerCase()).filter(Boolean),
  );
  const blockedKeys = new Set<string>();
  if (existingTransfers) {
    for (const tr of existingTransfers) {
      if (
        ACTIVE_TRANSFER_STATES.has(tr.state) ||
        tr.pauseReason === 'user_paused' ||
        tr.userIntent === 'user_paused' ||
        tr.userIntent === 'user_cancelled' ||
        tr.state === 'cancelled'
      ) {
        blockedKeys.add(tr.mediaKey);
      }
    }
  }
  const eligible: T[] = [];
  let skippedSuppressed = 0;
  let skippedScope = 0;
  let totalBytes = 0;

  for (const item of items) {
    if (item.isSubtitle && !(settings.includeSubtitlesWithVideo && item.hasDownloadedParent)) {
      continue;
    }
    if (item.localStatus === 'downloaded') continue;
    if (item.mediaKey && blockedKeys.has(item.mediaKey)) {
      skippedSuppressed += 1;
      continue;
    }
    if (item.localStatus === 'suppressed' || item.suppressedAutoDownload) {
      skippedSuppressed += 1;
      continue;
    }
    if (settings.autoScope === 'future_only') {
      const boundary = item.completedAtMs && item.completedAtMs > 0 ? item.completedAtMs : item.updatedAtMs;
      if (settings.autoEnabledAtMs !== null && boundary < settings.autoEnabledAtMs) {
        skippedScope += 1;
        continue;
      }
    } else if (settings.autoScope === 'selected_shows') {
      const normalized = normalizeShowNameForScope(item.showName, item.title);
      if (!selectedShows.has(normalized)) {
        skippedScope += 1;
        continue;
      }
    }
    eligible.push(item);
    totalBytes += Math.max(0, item.totalBytes);
  }

  return {eligible, skippedSuppressed, skippedScope, totalBytes};
}

export function formatPauseReason(reason: string | null | undefined): string {
  switch (reason) {
    case 'transfers_disabled':
      return 'Transfers off';
    case 'manual_only':
      return 'Manual mode';
    case 'waiting_network':
      return 'Waiting for network';
    case 'waiting_wifi':
      return 'Waiting for Wi-Fi';
    case 'waiting_unmetered':
      return 'Paused on metered Wi-Fi';
    case 'waiting_roaming':
      return 'Paused while roaming';
    case 'waiting_charging':
      return 'Waiting for charger';
    case 'waiting_battery_saver':
      return 'Paused for Battery Saver';
    case 'waiting_storage_budget':
      return 'Storage budget reached';
    case 'waiting_space':
      return 'Not enough free space';
    case 'storage_write_failed':
      return 'Could not write the download';
    case 'app_backgrounded':
      return 'Paused in background';
    case 'app_restarted':
      return 'Paused after restart';
    case 'user_paused':
      return 'Paused';
    case 'connection_lost':
      return 'Connection lost';
    case 'waiting_direct_connection':
      return 'Waiting for a direct connection';
    case 'budget_exhausted':
      return 'Monthly data budget reached';
    case 'relay_disabled':
      return 'Relay fallback disabled';
    case 'internet_disabled':
      return 'Internet sync off';
    case 'signaling_unavailable':
      return 'Signaling server unavailable';
    case 'unpaired':
      return 'Device unpaired';
    default:
      return reason ? reason.replace(/_/g, ' ') : '';
  }
}
