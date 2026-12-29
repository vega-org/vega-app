import {mainStorage} from '../storage/StorageService';

export const playerUiDefaults = {
  extraDim: true,
  outline: false,
};

export type PlayerUiOption = keyof typeof playerUiDefaults;

export function readPlayerUiOptions(): typeof playerUiDefaults {
  try {
    const raw = mainStorage.getString('player-options');
    if (!raw) return {...playerUiDefaults};
    const parsed = JSON.parse(raw);
    return {...playerUiDefaults, ...(parsed && typeof parsed === 'object' ? parsed : {})};
  } catch {
    return {...playerUiDefaults};
  }
}

export function savePlayerUiOption(key: PlayerUiOption, value: boolean): typeof playerUiDefaults {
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
