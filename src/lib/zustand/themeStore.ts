import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import {MMKVLoader} from 'react-native-mmkv-storage';
import {settingsStorage, type ThemeMode} from '../storage';
import type {BackgroundPresetId} from '../../theme/backgrounds';

const storage = new MMKVLoader().initialize();

export type AccentSource = 'wallpaper' | 'custom';

export interface Theme {
  primary: string;
  isCustom: boolean;
  /** Where the Material 3 palette comes from: the device wallpaper or a curated seed. */
  source: AccentSource;
  mode: ThemeMode;
  backgroundStyle: BackgroundPresetId;
  setPrimary: (type: Theme['primary']) => void;
  setCustom: (isCustom: boolean) => void;
  setSource: (source: AccentSource) => void;
  setMode: (mode: ThemeMode) => void;
  setBackgroundStyle: (style: BackgroundPresetId) => void;
}

const useThemeStore = create<Theme>()(
  persist(
    set => ({
      primary: settingsStorage.getPrimaryColor(),
      isCustom: settingsStorage.isCustomTheme(),
      source: settingsStorage.getAccentSource(),
      mode: settingsStorage.getThemeMode(),
      backgroundStyle: settingsStorage.getBackgroundStyle(),

      setPrimary: (primary: Theme['primary']) => {
        set({primary});
        settingsStorage.setPrimaryColor(primary);
      },
      setCustom: (isCustom: Theme['isCustom']) => {
        set({isCustom});
        settingsStorage.setCustomTheme(isCustom);
      },
      setSource: (source: AccentSource) => {
        set({source});
        settingsStorage.setAccentSource(source);
      },
      setMode: (mode: ThemeMode) => {
        set({mode});
        settingsStorage.setThemeMode(mode);
      },
      setBackgroundStyle: (backgroundStyle: BackgroundPresetId) => {
        set({backgroundStyle});
        settingsStorage.setBackgroundStyle(backgroundStyle);
      },
    }),
    {
      name: 'theme-storage',
      //@ts-expect-error
      storage: createJSONStorage(() => storage),
    },
  ),
);

export default useThemeStore;
