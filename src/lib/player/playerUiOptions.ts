import {mainStorage} from '../storage/StorageService';

export const playerUiDefaults = {
  extraDim: true,
  outlineOpacity: 0,
};

export type PlayerUiOption = keyof typeof playerUiDefaults;

export function readPlayerUiOptions(): typeof playerUiDefaults {
  try {
    const raw = mainStorage.getString('player-options');
    if (!raw) return {...playerUiDefaults};
    const parsed = JSON.parse(raw);
    return {
      extraDim: typeof parsed?.extraDim === 'boolean' ? parsed.extraDim : playerUiDefaults.extraDim,
      outlineOpacity: Number.isFinite(parsed?.outlineOpacity)
        ? Math.min(1, Math.max(0, parsed.outlineOpacity))
        : parsed?.outline === true ? 1 : playerUiDefaults.outlineOpacity,
    };
  } catch {
    return {...playerUiDefaults};
  }
}

export function savePlayerUiOption<K extends PlayerUiOption>(
  key: K,
  value: (typeof playerUiDefaults)[K],
): typeof playerUiDefaults {
  const next = {...readPlayerUiOptions(), [key]: value};
  try {
    const raw = mainStorage.getString('player-options');
    const existing = raw ? JSON.parse(raw) : {};
    mainStorage.setString(
      'player-options',
      JSON.stringify({...(existing && typeof existing === 'object' ? existing : {}), [key]: value}),
    );
  } catch {
    mainStorage.setString('player-options', JSON.stringify(next));
  }
  return next;
}
