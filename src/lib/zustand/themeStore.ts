import {create} from 'zustand';
import {persist, createJSONStorage} from 'zustand/middleware';
import {MMKVLoader} from 'react-native-mmkv-storage';
import {settingsStorage, type ThemeMode} from '../storage';
import {
  type AmbientFluidMode,
  type BackgroundPresetId,
  type BaseBackgroundPresetId,
  isAmbientBackground,
  isValidAmbientFluidMode,
  isValidBackgroundPresetId,
  normalizeBaseBackgroundStyle,
  resolveLegacyAmbientFluidMode,
} from '../../theme/backgrounds';

const storage = new MMKVLoader().initialize();

export type AccentSource = 'wallpaper' | 'custom';

export interface Theme {
  primary: string;
  isCustom: boolean;
  /** Where the Material 3 palette comes from: the device wallpaper or a curated seed. */
  source: AccentSource;
  mode: ThemeMode;
  backgroundStyle: BaseBackgroundPresetId;
  ambientFluidMode: AmbientFluidMode;
  setPrimary: (type: Theme['primary']) => void;
  setCustom: (isCustom: boolean) => void;
  setSource: (source: AccentSource) => void;
  setMode: (mode: ThemeMode) => void;
  setBackgroundStyle: (style: BackgroundPresetId) => void;
  setAmbientFluidMode: (mode: AmbientFluidMode) => void;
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
      ambientFluidMode: settingsStorage.getAmbientFluidMode(),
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
      setBackgroundStyle: (style: BackgroundPresetId) => {
        if (isAmbientBackground(style)) {
          set({ambientFluidMode: 'all'});
          settingsStorage.setAmbientFluidMode('all');
          return;
        }
        set({backgroundStyle: style});
        settingsStorage.setBackgroundStyle(style);
      },
      setAmbientFluidMode: (ambientFluidMode: AmbientFluidMode) => {
        set({ambientFluidMode});
        settingsStorage.setAmbientFluidMode(ambientFluidMode);
      },
    }),
    {
      name: 'theme-storage',
      //@ts-expect-error
      storage: createJSONStorage(() => storage),
      merge: (persistedState, currentState) => {
        const persisted = (persistedState ?? {}) as Partial<Theme> & {
          backgroundStyle?: BackgroundPresetId;
          ambientFluidInfoOnly?: boolean;
        };
        const {ambientFluidInfoOnly: legacyInfoOnly, ...restPersisted} =
          persisted;
        const ambientFluidMode = isValidAmbientFluidMode(
          persisted.ambientFluidMode,
        )
          ? persisted.ambientFluidMode
          : persisted.backgroundStyle !== undefined ||
              legacyInfoOnly !== undefined
            ? resolveLegacyAmbientFluidMode(
                persisted.backgroundStyle,
                legacyInfoOnly,
              )
            : currentState.ambientFluidMode;
        const backgroundStyle = isValidBackgroundPresetId(
          persisted.backgroundStyle,
        )
          ? normalizeBaseBackgroundStyle(persisted.backgroundStyle)
          : currentState.backgroundStyle;
        return {
          ...currentState,
          ...restPersisted,
          backgroundStyle,
          ambientFluidMode,
        };
      },
    },
  ),
);

export default useThemeStore;
