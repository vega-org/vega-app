import {SettingsSearchAnchor} from '../../../components/ui/SettingsSearchTarget';
import React, {useState} from 'react';
import {Platform, StyleSheet, View} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import {Toast} from '../../../platform/feedback';
import {isDynamicColorAvailable} from '../../../platform/materialColors';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import useThemeStore from '../../../lib/zustand/themeStore';
import {M3_SEEDS} from '../../../theme/seeds';
import {THEME_BACKGROUND_PRESETS} from '../../../theme/backgrounds';
import {useM3Colors, useM3HostTheme} from '../../../theme/M3PaletteContext';
import AppText from '../../../components/ui/Text';
import Surface from '../../../components/ui/Surface';
import SettingsSwitchRow from '../../../components/ui/SettingsSwitchRow';
import {setLauncherIcon, type LauncherIcon} from '../../../lib/launcherIcon';
import {settingsStorage, type ThemeMode} from '../../../lib/storage';
import {TVFocusable} from '../../../components/tv/TVFocusable';
import {isTV} from '../../../lib/tv';

const LAUNCHER_ICONS: Array<{id: LauncherIcon; label: string; color: string}> =
  [
    {id: 'white', label: 'White', color: '#FFFFFF'},
    {id: 'tomato', label: 'Tomato', color: '#FF6347'},
    {id: 'gray', label: 'Gray', color: '#9E9E9E'},
    {id: 'blue', label: 'Blue', color: '#2196F3'},
    {id: 'lavender', label: 'Lavender', color: '#B2A4D4'},
  ];

const THEME_MODES: Array<{
  value: ThemeMode;
  label: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
}> = [
  {value: 'system', label: 'Auto', icon: 'theme-light-dark'},
  {value: 'dark', label: 'Dark', icon: 'weather-night'},
  {value: 'light', label: 'Light', icon: 'white-balance-sunny'},
];

const SOLID_BACKGROUNDS = THEME_BACKGROUND_PRESETS.filter(
  preset => preset.kind === 'color',
);
const GRADIENT_BACKGROUNDS = THEME_BACKGROUND_PRESETS.filter(
  preset => preset.kind === 'gradient',
);

const AppearancePreference = () => {
  const source = useThemeStore(state => state.source);
  const setSource = useThemeStore(state => state.setSource);
  const primary = useThemeStore(state => state.primary);
  const setPrimary = useThemeStore(state => state.setPrimary);
  const mode = useThemeStore(state => state.mode);
  const setMode = useThemeStore(state => state.setMode);
  const backgroundStyle = useThemeStore(state => state.backgroundStyle);
  const setBackgroundStyle = useThemeStore(state => state.setBackgroundStyle);
  const colors = useM3Colors();
  const hostTheme = useM3HostTheme();
  const isLight = hostTheme.colorScheme === 'light';

  const [launcherIcon, setSelectedLauncherIcon] = useState<LauncherIcon>(() =>
    settingsStorage.getLauncherIcon(),
  );
  const [dynamicInfoAccentEnabled, setDynamicInfoAccentEnabled] = useState(() =>
    settingsStorage.isDynamicInfoAccentEnabled(),
  );

  const wallpaperActive = source === 'wallpaper';

  const renderBackgroundOption = (
    preset: (typeof THEME_BACKGROUND_PRESETS)[number],
  ) => {
    const selected = backgroundStyle === preset.id;
    const variant = isLight ? preset.light : preset.dark;
    return (
      <TVFocusable
        key={preset.id}
        testID={`background-style-${preset.id}`}
        accessibilityRole="button"
        accessibilityLabel={`${preset.label} background`}
        accessibilityState={{selected}}
        borderRadius={16}
        onPress={() => setBackgroundStyle(preset.id)}
        style={{
          minWidth: 74,
          flexGrow: 1,
          alignItems: 'center',
          paddingVertical: 8,
          paddingHorizontal: 6,
          borderRadius: 16,
          backgroundColor: selected
            ? colors.surfaceContainerHighest
            : colors.surfaceContainer,
          borderWidth: selected ? 1.5 : 1,
          borderColor: selected ? colors.primary : colors.outlineVariant,
        }}>
        <View
          style={{
            width: 36,
            height: 24,
            borderRadius: 10,
            overflow: 'hidden',
            backgroundColor: variant.base,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: colors.outlineVariant,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: 6,
          }}>
          {variant.gradient ? (
            <LinearGradient
              colors={[...variant.gradient]}
              locations={[0, 0.5, 1]}
              style={StyleSheet.absoluteFill}
            />
          ) : null}
          {selected ? (
            <MaterialCommunityIcons
              name="check"
              size={14}
              color={isLight ? '#141418' : '#FFFFFF'}
            />
          ) : null}
        </View>
        <AppText
          role="labelSmall"
          numberOfLines={1}
          style={{
            color: selected ? colors.onSurface : colors.onSurfaceVariant,
            fontWeight: selected ? '600' : '500',
          }}>
          {preset.label}
        </AppText>
      </TVFocusable>
    );
  };

  return (
    <View className="mb-6">
      <AppText role="labelLarge" className="mb-3 text-m3-on-surface-variant">
        Appearance
      </AppText>
      <Surface level="low" className="overflow-hidden">
        <View className="p-4">
          <SettingsSearchAnchor label="Theme mode">
            <AppText role="bodyLargeEmphasized" className="text-m3-on-surface">
              Theme mode
            </AppText>
          </SettingsSearchAnchor>
          <AppText role="bodySmall" className="mt-1 text-m3-on-surface-variant">
            Use dark, light, or match your device setting
          </AppText>
          <View className="mt-4 flex-row gap-2">
            {THEME_MODES.map(option => {
              const selected = mode === option.value;
              return (
                <TVFocusable
                  key={option.value}
                  testID={`theme-mode-${option.value}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${option.label} theme mode`}
                  accessibilityState={{selected}}
                  borderRadius={16}
                  onPress={() => setMode(option.value)}
                  style={{
                    flex: 1,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    minHeight: 42,
                    paddingHorizontal: 10,
                    borderRadius: 16,
                    backgroundColor: selected
                      ? colors.secondaryContainer
                      : colors.surfaceContainer,
                    borderWidth: selected ? 1.5 : 1,
                    borderColor: selected ? colors.primary : colors.outlineVariant,
                  }}>
                  <MaterialCommunityIcons
                    name={option.icon}
                    size={16}
                    color={
                      selected
                        ? colors.onSecondaryContainer
                        : colors.onSurfaceVariant
                    }
                  />
                  <AppText
                    role="labelMediumEmphasized"
                    numberOfLines={1}
                    style={{
                      color: selected
                        ? colors.onSecondaryContainer
                        : colors.onSurface,
                    }}>
                    {option.label}
                  </AppText>
                </TVFocusable>
              );
            })}
          </View>
        </View>

        <View className="h-px bg-m3-outline-variant" />

        <View className="p-4">
          <SettingsSearchAnchor label="Background style">
            <AppText role="bodyLargeEmphasized" className="text-m3-on-surface">
              Background style
            </AppText>
          </SettingsSearchAnchor>
          <AppText role="bodySmall" className="mt-1 text-m3-on-surface-variant">
            Minimal neutral tones or subtle ambient gradients
          </AppText>

          <AppText
            role="labelMedium"
            style={{color: colors.onSurfaceVariant, marginTop: 14, marginBottom: 8}}>
            Colors
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            {SOLID_BACKGROUNDS.map(renderBackgroundOption)}
          </View>

          <AppText
            role="labelMedium"
            style={{color: colors.onSurfaceVariant, marginTop: 14, marginBottom: 8}}>
            Gradients
          </AppText>
          <View className="flex-row flex-wrap gap-2">
            {GRADIENT_BACKGROUNDS.map(renderBackgroundOption)}
          </View>
        </View>

        <View className="h-px bg-m3-outline-variant" />

        {Platform.OS === 'android' ? (
          <>
            <TVFocusable
              testID="accent-source-wallpaper"
              disabled={!isDynamicColorAvailable}
              onPress={() => setSource('wallpaper')}
              borderRadius={12}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                padding: 16,
              }}>
              <View
                className="mr-4 h-11 w-11 items-center justify-center rounded-2xl"
                style={{backgroundColor: colors.tertiaryContainer}}>
                <MaterialCommunityIcons
                  name="wallpaper"
                  size={22}
                  color={colors.onTertiaryContainer}
                />
              </View>
              <View className="mr-4 flex-1 shrink">
                <AppText
                  role="bodyLargeEmphasized"
                  numberOfLines={1}
                  className="text-m3-on-surface">
                  Wallpaper colors
                </AppText>
                <AppText
                  role="bodySmall"
                  numberOfLines={2}
                  className="mt-1 text-m3-on-surface-variant">
                  {isDynamicColorAvailable
                    ? 'Match the system Material You palette'
                    : 'Requires Android 12 or newer'}
                </AppText>
              </View>
              {wallpaperActive && isDynamicColorAvailable ? (
                <MaterialCommunityIcons
                  name="check-circle"
                  size={22}
                  color={colors.primary}
                />
              ) : null}
            </TVFocusable>

            <View className="h-px bg-m3-outline-variant" />
          </>
        ) : null}

        <View className="p-4">
          <SettingsSearchAnchor label="Accent color">
            <AppText role="bodyLargeEmphasized" className="text-m3-on-surface">
              Accent color
            </AppText>
          </SettingsSearchAnchor>
          <AppText role="bodySmall" className="mt-1 text-m3-on-surface-variant">
            Choose a curated accent for buttons and highlights
          </AppText>
          <View className="mt-4 flex-row flex-wrap gap-3">
            {M3_SEEDS.map(seed => {
              const isSelected =
                source === 'custom' &&
                primary.toLowerCase() === seed.color.toLowerCase();
              return (
                <TVFocusable
                  key={seed.color}
                  testID={`accent-seed-${seed.name}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${seed.name} accent color`}
                  accessibilityState={{selected: isSelected}}
                  borderRadius={18}
                  onPress={() => {
                    setSource('custom');
                    setPrimary(seed.color);
                  }}
                  style={{
                    backgroundColor: seed.color,
                    borderColor: isSelected
                      ? colors.onSurface
                      : colors.outlineVariant,
                    borderRadius: 18,
                    borderWidth: isSelected ? 3 : 1,
                    height: 52,
                    width: 52,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <MaterialCommunityIcons
                    name={isSelected ? 'check' : 'palette'}
                    size={22}
                    color={isSelected ? colors.onSurface : '#17100F'}
                  />
                </TVFocusable>
              );
            })}
          </View>
        </View>

        <View className="h-px bg-m3-outline-variant" />

        {Platform.OS === 'android' ? (
          <View className="p-4">
            <SettingsSearchAnchor label="Launcher icon">
              <AppText role="bodyLargeEmphasized" className="text-m3-on-surface">
                Launcher icon
              </AppText>
            </SettingsSearchAnchor>
            <AppText
              role="bodySmall"
              className="mt-1 text-m3-on-surface-variant">
              {isTV
                ? 'Choose the icon color shown on your home screen. It applies after you leave Vega.'
                : 'Choose the icon color shown on your home screen'}
            </AppText>
            <View className="mt-4 flex-row gap-3">
              {LAUNCHER_ICONS.map(icon => {
                const isSelected = launcherIcon === icon.id;
                return (
                  <TVFocusable
                    key={icon.id}
                    accessibilityRole="button"
                    accessibilityLabel={`${icon.label} launcher icon`}
                    accessibilityState={{selected: isSelected}}
                    borderRadius={18}
                    onPress={async () => {
                      try {
                        await setLauncherIcon(icon.id);
                        settingsStorage.setLauncherIcon(icon.id);
                        setSelectedLauncherIcon(icon.id);
                      } catch {
                        Toast.show('Could not change the launcher icon', Toast.LONG);
                      }
                    }}
                    style={{
                      alignItems: 'center',
                      backgroundColor: icon.color,
                      borderColor: isSelected
                        ? colors.onSurface
                        : colors.outlineVariant,
                      borderRadius: 18,
                      borderWidth: isSelected ? 3 : 1,
                      height: 52,
                      justifyContent: 'center',
                      width: 52,
                    }}>
                    <MaterialCommunityIcons
                      name={isSelected ? 'check' : 'rocket-launch-outline'}
                      size={22}
                      color={
                        isSelected
                          ? icon.id === 'white'
                            ? '#211F1E'
                            : colors.scrim
                          : icon.id === 'white'
                            ? '#211F1E'
                            : '#17100F'
                      }
                    />
                  </TVFocusable>
                );
              })}
            </View>
          </View>
        ) : null}

        <SettingsSwitchRow
          title="Dynamic info accent"
          description="Match the info page accent to each title's artwork"
          value={dynamicInfoAccentEnabled}
          onValueChange={enabled => {
            setDynamicInfoAccentEnabled(enabled);
            settingsStorage.setDynamicInfoAccentEnabled(enabled);
          }}
          divider={false}
        />
      </Surface>
    </View>
  );
};

export default AppearancePreference;
