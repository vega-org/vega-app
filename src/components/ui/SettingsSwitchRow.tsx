import {SettingsSearchAnchor} from './SettingsSearchTarget';
import React, {useCallback, useRef, useState} from 'react';
import {findNodeHandle, I18nManager, Platform, Pressable, Switch, View} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isTV} from '../../lib/tv';
import {settingsStorage} from '../../lib/storage/SettingsStorage';
import {TVFocusable} from '../tv';
import AppText from './Text';
import {ChromeNative} from './ChromeNative';
import {isLightHex} from '../../theme/seeds';
import {getSwitchColors} from './switchColors';

interface SettingsSwitchRowProps {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (value: boolean) => void;
  divider?: boolean;
  nextFocusUp?: number | null;
}

const SettingsSwitchRow = React.forwardRef<View, SettingsSwitchRowProps>(({
  title,
  description,
  value,
  onValueChange,
  divider = true,
  nextFocusUp,
}: SettingsSwitchRowProps, forwardedRef) => {
  const colors = useM3Colors();
  const touchStartX = useRef<number | null>(null);
  const rowRef = useRef<View>(null);
  const [rowHandle, setRowHandle] = useState<number | null>(null);
  const setRefs = useCallback((node: View | null) => {
    rowRef.current = node;
    if (typeof forwardedRef === 'function') forwardedRef(node);
    else if (forwardedRef) forwardedRef.current = node;
  }, [forwardedRef]);

  const onLayout = useCallback(() => {
    if (rowRef.current) {
      setRowHandle(findNodeHandle(rowRef.current));
    }
  }, []);

  const handleToggle = useCallback(
    (nextValue: boolean) => {
      onValueChange(nextValue);
      if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
        ReactNativeHapticFeedback.trigger('effectClick', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
    },
    [onValueChange],
  );

  const toggle = !isTV && ChromeNative ? (
    <View pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <ChromeNative
        kind="switch"
        light={isLightHex(colors.background)}
        checked={value}
        style={{width: 52, height: 48}}
      />
    </View>
  ) : (
    <Switch
      accessibilityLabel={title}
      value={value}
      disabled={isTV}
      accessible={Platform.OS !== 'ios'}
      focusable={false}
      pointerEvents={isTV ? 'none' : 'auto'}
      importantForAccessibility={isTV ? 'no' : 'auto'}
      onValueChange={isTV || Platform.OS === 'ios' ? undefined : handleToggle}
      {...getSwitchColors(colors, value)}
    />
  );

  const renderContent = (isFocused: boolean) => (
    <SettingsSearchAnchor label={title}>
      <View
        className="flex-row items-center px-4 py-3"
        style={{
          minHeight: isTV ? 64 : 52,
          backgroundColor: isFocused
            ? colors.surfaceContainerHighest
            : 'transparent',
          borderRadius: isFocused ? 12 : 0,
          borderBottomColor: divider ? colors.outlineVariant : 'transparent',
          borderBottomWidth: divider ? 0.5 : 0,
          width: '100%',
        }}>
        <View className="mr-4 flex-1">
          <AppText role="bodyLarge" style={{color: colors.onSurface}}>
            {title}
          </AppText>
          {description ? (
            <AppText
              role="bodyMedium"
              style={{color: colors.onSurfaceVariant, marginTop: 3}}>
              {description}
            </AppText>
          ) : null}
        </View>
        {Platform.OS === 'ios' ? (
          // The row handles touch and VoiceOver. A directly touched UISwitch
          // can produce its own feedback outside Vega's haptics preference.
          <View pointerEvents="none" accessibilityElementsHidden>
            {toggle}
          </View>
        ) : toggle}
      </View>
    </SettingsSearchAnchor>
  );

  if (isTV) {
    return (
      <TVFocusable
        ref={setRefs}
        onLayout={onLayout}
        onPress={() => handleToggle(!value)}
        nextFocusRight={rowHandle}
        nextFocusUp={nextFocusUp}
        focusScale={1.02}
        borderRadius={12}
        accessibilityRole="switch"
        accessibilityState={{checked: value}}
        accessibilityLabel={title}
        style={{width: '100%'}}>
        {({focused}) => renderContent(focused)}
      </TVFocusable>
    );
  }

  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{checked: value}}
      accessibilityLabel={title}
      onPressIn={event => {
        touchStartX.current = event.nativeEvent.pageX;
      }}
      onPress={event => {
        const startX = touchStartX.current;
        touchStartX.current = null;
        const dx = startX == null ? 0 : event.nativeEvent.pageX - startX;
        const next = Math.abs(dx) > 12 ? (I18nManager.isRTL ? dx < 0 : dx > 0) : !value;
        if (next !== value) handleToggle(next);
      }}
      onAccessibilityTap={Platform.OS === 'ios' ? () => handleToggle(!value) : undefined}
      ref={setRefs}>
      {({pressed}) => (
        <View
          style={{
            backgroundColor:
              pressed
                ? colors.surfaceContainerHighest
                : 'transparent',
          }}>
          {renderContent(false)}
        </View>
      )}
    </Pressable>
  );
});

export default React.memo(SettingsSwitchRow);
