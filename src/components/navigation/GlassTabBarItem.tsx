import React, {useCallback} from 'react';
import {StyleSheet, View} from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
} from 'react-native-reanimated';
import {ChromeNative} from '../ui/ChromeNative';
import AppText from '../ui/Text';
import {AnimatedTabIcon, type AnimatedTabIconName} from './AnimatedTabIcon';
import {GLASS_BAR_PADDING} from './FloatingTabBarInsetContext';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';

export interface GlassTabItem {
  key: string;
  label: string;
  icon: AnimatedTabIconName;
  accessibilityLabel?: string;
}

interface GlassTabBarItemProps {
  item: GlassTabItem;
  index: number;
  isFocused: boolean;
  standaloneActive?: boolean;
  showLabels: boolean;
  compactText: boolean;
  position: SharedValue<number>;
  onSelect: (index: number, options?: {skipHaptic?: boolean}) => boolean;
}

export const GlassTabBarItem = React.memo(function GlassTabBarItem({
  item,
  index,
  isFocused,
  standaloneActive,
  showLabels,
  compactText,
  position,
  onSelect,
}: GlassTabBarItemProps) {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const itemColor = isLight ? '#141418' : '#FFFFFF';

  const contentOpacityStyle = useAnimatedStyle(() => {
    const focus = standaloneActive
      ? 0
      : Math.max(0, 1 - Math.abs(position.get() - index));
    return {
      opacity: 0.56 + 0.44 * focus,
    };
  });

  const handleAccessibilityActivate = useCallback(() => {
    onSelect(index);
  }, [index, onSelect]);

  return (
    <View
      accessible
      accessibilityRole="tab"
      accessibilityState={isFocused ? {selected: true} : {}}
      accessibilityLabel={item.accessibilityLabel || item.label}
      accessibilityActions={[{name: 'activate'}]}
      onAccessibilityAction={handleAccessibilityActivate}
      style={[
        styles.tabItem,
        showLabels && styles.tabItemWithLabel,
        showLabels && compactText && styles.tabItemCompact,
      ]}>
      <Animated.View style={[styles.itemContent, contentOpacityStyle]}>
        {ChromeNative ? (
          <ChromeNative
            pointerEvents="none"
            kind={item.icon}
            light={isLight}
            style={{width: 25, height: 25}}
          />
        ) : (
          <AnimatedTabIcon
            name={item.icon}
            active={isFocused}
            color={itemColor}
            size={25}
          />
        )}
        {showLabels ? (
          <AppText
            role={isFocused ? 'labelMediumEmphasized' : 'labelMedium'}
            numberOfLines={1}
            ellipsizeMode="tail"
            maxFontSizeMultiplier={1.15}
            adjustsFontSizeToFit
            minimumFontScale={0.85}
            style={{
              color: itemColor,
              fontSize: compactText ? 10.5 : 11.5,
              lineHeight: compactText ? 13 : 14,
              letterSpacing: compactText ? 0.1 : 0.15,
              fontWeight: isFocused ? '600' : '500',
              marginTop: 2,
              textAlign: 'center',
              alignSelf: 'stretch',
            }}>
            {item.label}
          </AppText>
        ) : null}
      </Animated.View>
    </View>
  );
});

const styles = StyleSheet.create({
  tabItem: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: GLASS_BAR_PADDING,
  },
  tabItemWithLabel: {
    paddingHorizontal: 6,
    paddingBottom: 1,
  },
  tabItemCompact: {
    paddingHorizontal: 3,
  },
  itemContent: {
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
