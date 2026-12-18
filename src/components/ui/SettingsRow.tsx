import CupertinoSettingsRow from './SettingsRow.ios';
import {SettingsSearchAnchor} from './SettingsSearchTarget';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {ReactNode} from 'react';
import {findNodeHandle, Platform, Pressable, View} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isTV} from '../../lib/tv';
import {TVFocusable} from '../tv';
import AppText from './Text';
import {rippleColor} from './rippleColor';

import useTVNavigationStore from '../../lib/zustand/tvNavigationStore';
import {useSafeIsNavFocused} from '../../lib/tv/useTVNavFocusMemory';

interface SettingsRowProps {
  title: string;
  description?: string;
  icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  onPress?: () => void;
  onFocus?: () => void;
  trailing?: ReactNode;
  divider?: boolean;
  hasTVPreferredFocus?: boolean;
}

interface SettingsRowContentProps {
  title: string;
  description?: string;
  icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  trailing?: ReactNode;
  divider: boolean;
  isFocused: boolean;
  showChevron: boolean;
  colors: ReturnType<typeof useM3Colors>;
}

const SettingsRowContent = ({
  title,
  description,
  icon,
  trailing,
  divider,
  isFocused,
  showChevron,
  colors,
}: SettingsRowContentProps) => (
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
        borderBottomWidth: isTV && divider ? 1 : 0,
      }}>
      {!isTV && divider && (
        <View
          style={{
            position: 'absolute',
            start: icon ? 52 : 16,
            end: 0,
            bottom: 0,
            height: 0.5,
            backgroundColor: colors.outlineVariant,
          }}
        />
      )}
      {icon ? (
        <View
          className="items-center justify-center"
          style={
            isTV
              ? {
                  backgroundColor: colors.secondaryContainer,
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  marginRight: 16,
                }
              : {width: 22, marginRight: 14}
          }>
          <MaterialCommunityIcons
            name={icon}
            size={isTV ? 21 : 22}
            color={isTV ? colors.onSecondaryContainer : colors.onBackground}
            pointerEvents="none"
          />
        </View>
      ) : null}
      <View className="mr-3 flex-1">
        <AppText role="bodyLarge" className="text-m3-on-surface">
          {title}
        </AppText>
        {description ? (
          <AppText role="bodySmall" className="mt-1 text-m3-on-surface-variant">
            {description}
          </AppText>
        ) : null}
      </View>
      {trailing ??
        (showChevron ? (
          <MaterialCommunityIcons
            name="chevron-right"
            size={22}
            color={colors.onSurfaceVariant}
            pointerEvents="none"
          />
        ) : null)}
    </View>
  </SettingsSearchAnchor>
);

const TVSettingsRow = React.forwardRef<View, SettingsRowProps>(
  (
    {
      title,
      description,
      icon,
      onPress,
      onFocus,
      trailing,
      divider = true,
      hasTVPreferredFocus,
    }: SettingsRowProps,
    ref,
  ) => {
    const colors = useM3Colors();
    const internalRowRef = React.useRef<View>(null);
    const rowRef = (ref as React.RefObject<View>) || internalRowRef;
    const [rowHandle, setRowHandle] = React.useState<number | null>(null);
    const isNavFocused = useSafeIsNavFocused();

    const onLayout = React.useCallback(() => {
      if (rowRef.current) {
        const handle = findNodeHandle(rowRef.current);
        setRowHandle(handle);
        if (hasTVPreferredFocus && handle && isNavFocused) {
          useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
        }
      }
    }, [rowRef, hasTVPreferredFocus, isNavFocused]);

    const handleFocus = React.useCallback(() => {
      if (rowRef.current) {
        const handle = findNodeHandle(rowRef.current);
        if (handle) {
          useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
        }
      }
      onFocus?.();
    }, [onFocus, rowRef]);

    if (!onPress) {
      return (
        <SettingsRowContent
          title={title}
          description={description}
          icon={icon}
          trailing={trailing}
          divider={divider}
          isFocused={false}
          showChevron={false}
          colors={colors}
        />
      );
    }

    return (
      <TVFocusable
        ref={rowRef}
        onLayout={onLayout}
        onPress={onPress}
        onFocus={handleFocus}
        hasTVPreferredFocus={hasTVPreferredFocus}
        nextFocusRight={rowHandle}
        focusScale={1.02}
        borderRadius={12}
        accessibilityRole="button"
        accessibilityLabel={title}
        style={{width: '100%'}}>
        {({focused}) => (
          <SettingsRowContent
            title={title}
            description={description}
            icon={icon}
            trailing={trailing}
            divider={divider}
            isFocused={focused}
            showChevron={true}
            colors={colors}
          />
        )}
      </TVFocusable>
    );
  },
);

const MobileSettingsRow = React.forwardRef<View, SettingsRowProps>(
  (
    {
      title,
      description,
      icon,
      onPress,
      trailing,
      divider = true,
    }: SettingsRowProps,
    ref,
  ) => {
    const colors = useM3Colors();

    if (!onPress) {
      return (
        <SettingsRowContent
          title={title}
          description={description}
          icon={icon}
          trailing={trailing}
          divider={divider}
          isFocused={false}
          showChevron={false}
          colors={colors}
        />
      );
    }

    return (
      <Pressable
        ref={ref as any}
        accessibilityRole="button"
        onPress={onPress}
        // Ripple keeps playing after a quick tap, unlike a pressed-state
        // opacity change that flips back before it can be seen.
        android_ripple={{color: rippleColor(colors.onSurface)}}
        style={({pressed}) => ({
          backgroundColor:
            pressed && Platform.OS !== 'android'
              ? colors.surfaceContainerHighest
              : 'transparent',
        })}>
        <SettingsRowContent
          title={title}
          description={description}
          icon={icon}
          trailing={trailing}
          divider={divider}
          isFocused={false}
          showChevron={true}
          colors={colors}
        />
      </Pressable>
    );
  },
);

const SettingsRow = React.memo(isTV ? TVSettingsRow : MobileSettingsRow);

export default isTV ? SettingsRow : CupertinoSettingsRow;
