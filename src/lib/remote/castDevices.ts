type CastDeviceLike = {deviceId: string};

export const mergeCastDevices = <T extends CastDeviceLike>(
  connected: T | null | undefined,
  library: T[],
  scanned: T[],
): T[] => {
  const seen = new Set<string>();
  return [...(connected ? [connected] : []), ...library, ...scanned].filter(device => {
    if (seen.has(device.deviceId)) return false;
    seen.add(device.deviceId);
    return true;
  });
};
