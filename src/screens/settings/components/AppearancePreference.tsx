import {SettingsSearchAnchor} from '../../../components/ui/SettingsSearchTarget';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState} from 'react';
import {Image, Platform, Pressable, StyleSheet, View} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {TVFocusable} from '../../../components/tv';
import SettingsSection from '../../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../../components/ui/SettingsSwitchRow';
import SettingsSliderRow from '../../../components/ui/SettingsSliderRow';
import AppText from '../../../components/ui/Text';
import {rippleColor} from '../../../components/ui/rippleColor';
import {setLauncherIcon, type LauncherIcon} from '../../../lib/launcherIcon';
import {settingsStorage} from '../../../lib/storage';
import {isTV} from '../../../lib/tv';
import useThemeStore from '../../../lib/zustand/themeStore';
import useNavigationPreferencesStore from '../../../lib/zustand/navigationPreferencesStore';
import {Toast} from '../../../platform/feedback';
import {isDynamicColorAvailable} from '../../../platform/materialColors';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {
  normalizeBaseBackgroundStyle,
  resolveAmbientFluidMode,
  type BaseBackgroundPresetId,
} from '../../../theme/backgrounds';
import {isLightHex, M3_SEEDS, readableOnColor} from '../../../theme/seeds';
import BackgroundStylePicker from './BackgroundStylePicker';
import ThemeModeSelector from './ThemeModeSelector';

const HEX6_REGEX = /^#[0-9a-f]{6}$/i;

const safeReadableOnColor = (color: string): string =>
  HEX6_REGEX.test(color) ? readableOnColor(color) : '#FFFFFF';

const LAUNCHER_ICONS: Array<{id: LauncherIcon; label: string; color: string}> =
  [
    {id: 'white', label: 'VEGA', color: '#000000'},
    {id: 'tomato', label: 'Tomato', color: '#FF6347'},
    {id: 'gray', label: 'Gray', color: '#9E9E9E'},
    {id: 'blue', label: 'Blue', color: '#2196F3'},
    {id: 'lavender', label: 'Lavender', color: '#B2A4D4'},
  ];

const triggerSelectionTick = () => {
  if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
    ReactNativeHapticFeedback.trigger('effectTick', {
      enableVibrateFallback: true,
      ignoreAndroidSystemSettings: false,
    });
  }
};

const AppearancePreference = () => {
  const source = useThemeStore(state => state.source);
  const setSource = useThemeStore(state => state.setSource);
  const primary = useThemeStore(state => state.primary);
  const setPrimary = useThemeStore(state => state.setPrimary);
  const mode = useThemeStore(state => state.mode);
  const glassTabBar = useNavigationPreferencesStore(state => state.glassTabBar);
  const showBlurSettings = !isTV && glassTabBar;
  const setMode = useThemeStore(state => state.setMode);
  const backgroundStyle =
    useThemeStore(state => state.backgroundStyle) ?? 'default';
  const setBackgroundStyle = useThemeStore(state => state.setBackgroundStyle);
  const rawAmbientFluidMode = useThemeStore(state => state.ambientFluidMode);
  const setAmbientFluidMode = useThemeStore(state => state.setAmbientFluidMode);
  const ambientFluidMode = resolveAmbientFluidMode(
    rawAmbientFluidMode,
    backgroundStyle,
  );
  const baseBackgroundStyle = normalizeBaseBackgroundStyle(backgroundStyle);
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);

  const [launcherIcon, setSelectedLauncherIcon] = useState<LauncherIcon>(() =>
    settingsStorage.getLauncherIcon(),
  );
  const [dynamicInfoAccentEnabled, setDynamicInfoAccentEnabled] = useState(() =>
    settingsStorage.isDynamicInfoAccentEnabled(),
  );

  const wallpaperActive = source === 'wallpaper';
  const handleBackgroundStyleSelect = (nextStyle: BaseBackgroundPresetId) => {
    setBackgroundStyle(nextStyle);
    if (ambientFluidMode === 'all') {
      setAmbientFluidMode('off');
    }
  };
  const dividerStyle = {
    height: 1,
    backgroundColor: colors.outlineVariant,
    opacity: isLight ? 0.8 : 0.6,
  } as const;
  const rowPressedBg = colors.surfaceContainerHighest;

  const renderWallpaperRow = () => {
    const rowContent = (
      <View
        style={[
          styles.wallpaperInner,
          !isDynamicColorAvailable ? styles.disabledOpacity : undefined,
        ]}>
        <View
          style={[
            styles.rowIconBadge,
            {backgroundColor: colors.secondaryContainer},
          ]}>
          <MaterialCommunityIcons
            name="wallpaper"
            size={21}
            color={colors.onSecondaryContainer}
          />
        </View>
        <View style={styles.rowTextBlock}>
          <AppText
            role="bodyLargeEmphasized"
            numberOfLines={1}
            style={{color: colors.onSurface}}>
            Wallpaper colors
          </AppText>
          <AppText
            role="bodySmall"
            numberOfLines={2}
            style={{color: colors.onSurfaceVariant, marginTop: 2}}>
            {isDynamicColorAvailable
              ? 'Match the system Material You palette'
              : 'Requires Android 12 or newer'}
          </AppText>
        </View>
        {isDynamicColorAvailable ? (
          <MaterialCommunityIcons
            name={wallpaperActive ? 'check-circle' : 'radiobox-blank'}
            size={22}
            color={wallpaperActive ? colors.primary : colors.outline}
          />
        ) : null}
      </View>
    );

    const handlePress = () => {
      triggerSelectionTick();
      setSource('wallpaper');
    };

    if (isTV) {
      return (
        <TVFocusable
          testID="accent-source-wallpaper"
          accessibilityRole="button"
          accessibilityLabel="Wallpaper colors"
          accessibilityState={{
            selected: wallpaperActive && isDynamicColorAvailable,
            disabled: !isDynamicColorAvailable,
          }}
          disabled={!isDynamicColorAvailable}
          onPress={handlePress}
          borderRadius={12}>
          {rowContent}
        </TVFocusable>
      );
    }

    return (
      <Pressable
        testID="accent-source-wallpaper"
        accessibilityRole="button"
        accessibilityLabel="Wallpaper colors"
        accessibilityState={{
          selected: wallpaperActive && isDynamicColorAvailable,
          disabled: !isDynamicColorAvailable,
        }}
        disabled={!isDynamicColorAvailable}
        android_ripple={{
          color: rippleColor(colors.onSurface),
          borderless: false,
          foreground: true,
        }}
        onPress={handlePress}>
        {({pressed}) => (
          <View
            style={
              pressed ? {backgroundColor: rowPressedBg} : undefined
            }>
            {rowContent}
          </View>
        )}
      </Pressable>
    );
  };

  return (
    <SettingsSection title="Theme">
      <View style={styles.sectionBlock}>
        <SettingsSearchAnchor label="Theme mode">
          <AppText role="bodyLargeEmphasized" style={{color: colors.onSurface}}>
            Theme mode
          </AppText>
        </SettingsSearchAnchor>
        <AppText
          role="bodySmall"
          style={[styles.blockDescription, {color: colors.onSurfaceVariant}]}>
          Use dark, light, or match your device setting
        </AppText>
        <ThemeModeSelector mode={mode} onSelect={setMode} />
      </View>

      <View style={dividerStyle} />

      <View style={styles.sectionBlock}>
        <SettingsSearchAnchor label="Background style">
          <AppText role="bodyLargeEmphasized" style={{color: colors.onSurface}}>
            Background style
          </AppText>
        </SettingsSearchAnchor>
        <AppText
          role="bodySmall"
          style={[styles.blockDescription, {color: colors.onSurfaceVariant}]}>
          Minimal neutral tones, subtle gradients, or dynamic ambient lighting
        </AppText>
        <BackgroundStylePicker
          backgroundStyle={baseBackgroundStyle}
          ambientFluidMode={ambientFluidMode}
          onSelectBackgroundStyle={handleBackgroundStyleSelect}
          onSelectAmbientFluidMode={setAmbientFluidMode}
        />
      </View>

      <View style={dividerStyle} />

      {Platform.OS === 'android' ? (
        <>
          {renderWallpaperRow()}
          <View style={dividerStyle} />
        </>
      ) : null}

      <View style={styles.sectionBlock}>
        <SettingsSearchAnchor label="Accent color">
          <AppText role="bodyLargeEmphasized" style={{color: colors.onSurface}}>
            Accent color
          </AppText>
        </SettingsSearchAnchor>
        <AppText
          role="bodySmall"
          style={[styles.blockDescription, {color: colors.onSurfaceVariant}]}>
          Choose a curated accent for buttons and highlights
        </AppText>
        <View style={styles.swatchRow}>
          {M3_SEEDS.map(seed => {
            const isSelected =
              source === 'custom' &&
              primary.toLowerCase() === seed.color.toLowerCase();
            const contrastColor = safeReadableOnColor(seed.color);
            const swatchCircle = (
              <View
                style={[
                  styles.accentCircle,
                  {
                    backgroundColor: seed.color,
                    borderColor: isSelected
                      ? colors.onSurface
                      : colors.outlineVariant,
                    borderWidth: isSelected ? 2.5 : 1,
                  },
                ]}>
                {isSelected ? (
                  <MaterialCommunityIcons
                    name="check"
                    size={20}
                    color={contrastColor}
                  />
                ) : null}
              </View>
            );

            const swatchLabel = (
              <AppText
                role="labelSmall"
                numberOfLines={1}
                style={[
                  styles.swatchLabel,
                  {
                    color: isSelected
                      ? colors.onSurface
                      : colors.onSurfaceVariant,
                    fontWeight: isSelected ? '700' : '500',
                  },
                ]}>
                {seed.name}
              </AppText>
            );

            const onSelectSeed = () => {
              triggerSelectionTick();
              setSource('custom');
              setPrimary(seed.color);
            };

            if (isTV) {
              return (
                <View key={seed.color} style={styles.swatchCol}>
                  <TVFocusable
                    testID={`accent-seed-${seed.name}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${seed.name} accent color`}
                    accessibilityState={{selected: isSelected}}
                    borderRadius={22}
                    focusScale={1.08}
                    onPress={onSelectSeed}>
                    {swatchCircle}
                  </TVFocusable>
                  {swatchLabel}
                </View>
              );
            }

            return (
              <View key={seed.color} style={styles.swatchCol}>
                <View style={styles.circleClip}>
                  <Pressable
                    testID={`accent-seed-${seed.name}`}
                    accessibilityRole="button"
                    accessibilityLabel={`${seed.name} accent color`}
                    accessibilityState={{selected: isSelected}}
                    hitSlop={{top: 4, left: 6, right: 6, bottom: 22}}
                    android_ripple={{
                      color: rippleColor(contrastColor),
                      borderless: false,
                      foreground: true,
                    }}
                    onPress={onSelectSeed}>
                    {({pressed}) => (
                      <View style={pressed ? styles.pressed : undefined}>
                        {swatchCircle}
                      </View>
                    )}
                  </Pressable>
                </View>
                {swatchLabel}
              </View>
            );
          })}
        </View>
      </View>

      <View style={dividerStyle} />

      {Platform.OS === 'android' ? (
        <>
          <View style={styles.sectionBlock}>
            <SettingsSearchAnchor label="Launcher icon">
              <AppText
                role="bodyLargeEmphasized"
                style={{color: colors.onSurface}}>
                Launcher icon
              </AppText>
            </SettingsSearchAnchor>
            <AppText
              role="bodySmall"
              style={[styles.blockDescription, {color: colors.onSurfaceVariant}]}>
              {isTV
                ? 'Choose the icon color shown on your home screen. It applies after you leave Vega.'
                : 'Choose the icon color shown on your home screen'}
            </AppText>
            <View style={styles.swatchRow}>
              {LAUNCHER_ICONS.map(icon => {
                const isSelected = launcherIcon === icon.id;
                const contrastColor = safeReadableOnColor(icon.color);
                const iconBox = (
                  <View
                    style={[
                      styles.launcherSquircle,
                      {
                        backgroundColor: icon.color,
                        borderColor: isSelected
                          ? colors.onSurface
                          : colors.outlineVariant,
                        borderWidth: isSelected ? 2.5 : 1,
                      },
                    ]}>
                    {icon.id === 'white' ? (
                      <Image
                        source={require('../../../../assets/vega.png')}
                        style={{width: '100%', height: '100%', borderRadius: 14}}
                        resizeMode="contain"
                      />
                    ) : (
                      <MaterialCommunityIcons
                        name={isSelected ? 'check' : 'rocket-launch-outline'}
                        size={20}
                        color={contrastColor}
                      />
                    )}
                  </View>
                );

                const iconLabel = (
                  <AppText
                    role="labelSmall"
                    numberOfLines={1}
                    style={[
                      styles.swatchLabel,
                      {
                        color: isSelected
                          ? colors.onSurface
                          : colors.onSurfaceVariant,
                        fontWeight: isSelected ? '700' : '500',
                      },
                    ]}>
                    {icon.label}
                  </AppText>
                );

                const onSelectIcon = async () => {
                  triggerSelectionTick();
                  try {
                    await setLauncherIcon(icon.id);
                    settingsStorage.setLauncherIcon(icon.id);
                    setSelectedLauncherIcon(icon.id);
                  } catch {
                    Toast.show('Could not change the launcher icon', Toast.LONG);
                  }
                };

                if (isTV) {
                  return (
                    <View key={icon.id} style={styles.swatchCol}>
                      <TVFocusable
                        accessibilityRole="button"
                        accessibilityLabel={`${icon.label} launcher icon`}
                        accessibilityState={{selected: isSelected}}
                        borderRadius={14}
                        focusScale={1.08}
                        onPress={onSelectIcon}>
                        {iconBox}
                      </TVFocusable>
                      {iconLabel}
                    </View>
                  );
                }

                return (
                  <View key={icon.id} style={styles.swatchCol}>
                    <View style={styles.squircleClip}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`${icon.label} launcher icon`}
                        accessibilityState={{selected: isSelected}}
                        hitSlop={{top: 4, left: 6, right: 6, bottom: 22}}
                        android_ripple={{
                          color: rippleColor(contrastColor),
                          borderless: false,
                          foreground: true,
                        }}
                        onPress={onSelectIcon}>
                        {({pressed}) => (
                          <View style={pressed ? styles.pressed : undefined}>
                            {iconBox}
                          </View>
                        )}
                      </Pressable>
                    </View>
                    {iconLabel}
                  </View>
                );
              })}
            </View>
          </View>

          <View style={dividerStyle} />
        </>
      ) : null}

      <SettingsSwitchRow
        title="Dynamic info accent"
        description="Match the info page accent to each title's artwork"
        value={dynamicInfoAccentEnabled}
        onValueChange={enabled => {
          setDynamicInfoAccentEnabled(enabled);
          settingsStorage.setDynamicInfoAccentEnabled(enabled);
        }}
        divider={showBlurSettings}
      />
      <BlurSettings />
    </SettingsSection>
  );
};

const BlurSettings = () => {
  const colors = useM3Colors();
  const blurEnabled = useThemeStore(state => state.blurEnabled);
  const blurStrength = useThemeStore(state => state.blurStrength);
  const setBlurEnabled = useThemeStore(state => state.setBlurEnabled);
  const setBlurStrength = useThemeStore(state => state.setBlurStrength);
  const [draft, setDraft] = useState(blurStrength);
  const lightMode = isLightHex(colors.background);
  // Blur only applies to the glass tab bar; the Material bar has nothing behind it to blur.
  const glassTabBar = useNavigationPreferencesStore(state => state.glassTabBar);
  if (isTV || !glassTabBar) return null;
  return (
    <>
      <SettingsSwitchRow
        title="Blur effects"
        description={
          lightMode
            ? 'Blurs the glass tab bar and provider drawer. Not used in light mode. May reduce performance on slower devices.'
            : 'Blurs the glass tab bar and provider drawer. May reduce performance on slower devices.'
        }
        value={blurEnabled}
        onValueChange={setBlurEnabled}
        divider={blurEnabled}
      />
      {blurEnabled ? (
        <SettingsSliderRow
          title="Transparency vs blur"
          description="Left keeps plain see-through glass, right blurs more"
          value={draft}
          min={0}
          max={100}
          step={5}
          valueDisplay={`${draft}%`}
          widestValue="100%"
          onValueChange={setDraft}
          onValueChangeFinished={value => setBlurStrength(value)}
          divider={false}
        />
      ) : null}
    </>
  );
};

const styles = StyleSheet.create({
  sectionBlock: {
    padding: 16,
  },
  blockDescription: {
    marginTop: 4,
  },
  wallpaperInner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  rowIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginRight: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTextBlock: {
    flex: 1,
    flexShrink: 1,
    marginRight: 16,
  },
  disabledOpacity: {
    opacity: 0.55,
  },
  swatchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  swatchCol: {
    flex: 1,
    alignItems: 'center',
  },
  circleClip: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  accentCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  squircleClip: {
    width: 44,
    height: 44,
    borderRadius: 14,
    overflow: 'hidden',
  },
  launcherSquircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchLabel: {
    marginTop: 6,
    fontSize: 11,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
});

export default AppearancePreference;
