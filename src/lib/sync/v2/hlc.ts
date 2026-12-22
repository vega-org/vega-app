export const MAX_PHYSICAL_MS = 999_999_999_999_999;
export const MAX_LOGICAL = 0xffff;
export const MAX_CLOCK_DRIFT_MS = 300_000;

export interface Hlc {
  physicalMs: number;
  logical: number;
  deviceId: string;
}

export interface HlcState {
  physicalMs: number;
  logical: number;
}

const PHYSICAL_RE = /^\d{15}$/;
const LOGICAL_RE = /^[0-9a-f]{4}$/;
const DEVICE_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function sanitizeDeviceId(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const ch = raw[i];
    out += /[A-Za-z0-9_-]/.test(ch) ? ch : '-';
  }
  return out || 'device';
}

export function formatHlc(physicalMs: number, logical: number, deviceId: string): string {
  const clamped = Math.min(Math.max(Math.trunc(physicalMs), 0), MAX_PHYSICAL_MS);
  const clampedLogical = Math.min(Math.max(Math.trunc(logical), 0), MAX_LOGICAL);
  return `${String(clamped).padStart(15, '0')}:${clampedLogical.toString(16).padStart(4, '0')}:${sanitizeDeviceId(deviceId)}`;
}

export function parseHlc(raw: string): Hlc {
  const first = raw.indexOf(':');
  const second = first === -1 ? -1 : raw.indexOf(':', first + 1);
  if (first === -1 || second === -1) {
    throw new Error('invalid_hlc: missing delimiter');
  }
  const physicalPart = raw.slice(0, first);
  const logicalPart = raw.slice(first + 1, second);
  const devicePart = raw.slice(second + 1);
  if (!PHYSICAL_RE.test(physicalPart)) {
    throw new Error('invalid_hlc: physical part must be 15 ASCII digits');
  }
  if (!LOGICAL_RE.test(logicalPart)) {
    throw new Error('invalid_hlc: logical part must be 4 lowercase hex digits');
  }
  if (!DEVICE_RE.test(devicePart)) {
    throw new Error('invalid_hlc: invalid device id');
  }
  return {
    physicalMs: Number(physicalPart),
    logical: parseInt(logicalPart, 16),
    deviceId: devicePart,
  };
}

export function compareHlc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function hlcFromLegacyTimestamp(updatedAtMs: number, deviceId: string): string {
  return formatHlc(Math.max(0, Number.isFinite(updatedAtMs) ? updatedAtMs : 0), 0, deviceId);
}

export function hlcTick(state: HlcState, nowMs: number, deviceId: string): string {
  const physical = Math.min(Math.max(Math.trunc(nowMs), 0), MAX_PHYSICAL_MS);
  if (physical > state.physicalMs) {
    state.physicalMs = physical;
    state.logical = 0;
  } else {
    if (state.logical >= MAX_LOGICAL) {
      throw new Error('hlc_logical_overflow');
    }
    state.logical += 1;
  }
  return formatHlc(state.physicalMs, state.logical, deviceId);
}

export function hlcReceive(
  state: HlcState,
  remoteRaw: string,
  nowMs: number,
  maxDriftMs = MAX_CLOCK_DRIFT_MS,
): Hlc {
  const remote = parseHlc(remoteRaw);
  const clampedNow = Math.min(Math.max(Math.trunc(nowMs), 0), MAX_PHYSICAL_MS);
  const drift = Math.max(0, Math.trunc(maxDriftMs));
  if (remote.physicalMs > clampedNow + drift) {
    throw new Error(`clock_skew: remote_ms=${remote.physicalMs} exceeds now_ms=${clampedNow} + ${drift}`);
  }
  const maxPhysical = Math.max(state.physicalMs, remote.physicalMs, clampedNow);
  if (maxPhysical === state.physicalMs && maxPhysical === remote.physicalMs) {
    const next = Math.max(state.logical, remote.logical);
    if (next >= MAX_LOGICAL) throw new Error('hlc_logical_overflow');
    state.logical = next + 1;
  } else if (maxPhysical === state.physicalMs) {
    if (state.logical >= MAX_LOGICAL) throw new Error('hlc_logical_overflow');
    state.logical += 1;
  } else if (maxPhysical === remote.physicalMs) {
    if (remote.logical >= MAX_LOGICAL) throw new Error('hlc_logical_overflow');
    state.logical = remote.logical + 1;
  } else {
    state.logical = 0;
  }
  state.physicalMs = maxPhysical;
  return remote;
}
