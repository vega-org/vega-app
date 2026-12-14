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
  ambientFluidInfoOnly: boolean;
  setPrimary: (type: Theme['primary']) => void;
  setCustom: (isCustom: boolean) => void;
  setSource: (source: AccentSource) => void;
  setMode: (mode: ThemeMode) => void;
  setBackgroundStyle: (style: BackgroundPresetId) => void;
  setAmbientFluidInfoOnly: (enabled: boolean) => void;
  /** Real blur behind the glass tab bar and provider drawer. Dark mode only; off by default for performance. */
  blurEnabled: boolean;
  /** 0 = plain translucent glass, 100 = strongest blur. */
  blurStrength: number;
  setBlurEnabled: (enabled: boolean) => void;
  setBlurStrength: (strength: number) => void;
}

const useThemeStore = create<Theme>()(
  persist(
    set => ({
      primary: settingsStorage.getPrimaryColor(),
      isCustom: settingsStorage.isCustomTheme(),
      source: settingsStorage.getAccentSource(),
      mode: settingsStorage.getThemeMode(),
      backgroundStyle: settingsStorage.getBackgroundStyle(),
      ambientFluidInfoOnly: settingsStorage.isAmbientFluidInfoOnly(),
      blurEnabled: false,
      blurStrength: 60,
      setBlurEnabled: (blurEnabled: boolean) => set({blurEnabled}),
      setBlurStrength: (blurStrength: number) =>
        set({blurStrength: Math.min(100, Math.max(0, Math.round(blurStrength)))}),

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
      setAmbientFluidInfoOnly: (ambientFluidInfoOnly: boolean) => {
        set({ambientFluidInfoOnly});
        settingsStorage.setAmbientFluidInfoOnly(ambientFluidInfoOnly);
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
