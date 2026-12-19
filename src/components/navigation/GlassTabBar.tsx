import {
  ACCESSORY_CLEARANCE,
  RemoteAccessory,
  useRemoteAccessory,
} from './RemoteAccessory';
import {AnimatedTabIcon} from './AnimatedTabIcon';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ChromeNative} from '../ui/ChromeNative';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import {GestureDetector} from 'react-native-gesture-handler';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  findNodeHandle,
  I18nManager,
  Keyboard,
  type LayoutChangeEvent,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  GLASS_BAR_BOTTOM_MARGIN,
  GLASS_BAR_HEIGHT_COMPACT,
  GLASS_BAR_HEIGHT_WITH_LABELS,
  GLASS_BAR_MIN_BOTTOM_INSET,
  GLASS_BAR_PADDING,
} from './FloatingTabBarInsetContext';
import {GlassTabBarItem, type GlassTabItem} from './GlassTabBarItem';
import {useGlassTabBarGesture} from './useGlassTabBarGesture';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';
import {useAmbientBackdrop} from '../../theme/ThemeBackdropContext';
import useThemeStore from '../../lib/zustand/themeStore';

export type {GlassTabItem};

interface GlassTabBarProps {
  items: GlassTabItem[];
  selectedIndex: number;
  showLabels: boolean;
  hideOnKeyboard?: boolean;
  hidden?: boolean;
  blurTarget?: View;
  onSelect: (index: number, options?: {skipHaptic?: boolean}) => boolean;
}

const SUBPAGE_TRANSITION_MS = 200;
const DARK_GLASS_GRADIENT_COLORS = [
  'rgba(44, 44, 48, 0.46)',
  'rgba(22, 22, 26, 0.46)',
];
const LIGHT_GLASS_GRADIENT_COLORS = [
  'rgba(255, 255, 255, 0.78)',
  'rgba(242, 242, 247, 0.74)',
];

const GlassTabBarBackdrop = React.memo(function GlassTabBarBackdrop({
  blurActive,
  blurTarget,
  isLight,
  blurStrength,
  gradientColors,
}: {
  blurActive: boolean;
  blurTarget?: View;
  isLight: boolean;
  blurStrength: number;
  gradientColors?: readonly [string, string];
}) {
  const blurTargetRef = useMemo(
    () => (blurTarget ? {current: blurTarget} : undefined),
    [blurTarget],
  );
  const targetTag =
    ChromeNative && Platform.OS === 'android' && Number(Platform.Version) >= 31 &&
    blurActive && blurTarget && !gradientColors
      ? (findNodeHandle(blurTarget) ?? 0)
      : 0;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {!targetTag && blurActive && (Platform.OS === 'ios' || blurTarget) && (
        <BlurView
          style={StyleSheet.absoluteFill}
          tint={
            isLight ? 'systemChromeMaterialLight' : 'systemChromeMaterialDark'
          }
          intensity={Math.max(1, blurStrength)}
          blurReductionFactor={3.5}
          blurMethod={blurTarget ? 'dimezisBlurView' : undefined}
          blurTarget={blurTargetRef}
        />
      )}
      {ChromeNative && !gradientColors && blurActive && blurTarget ? (
        <ChromeNative
          pointerEvents="none"
          kind="glass"
          targetTag={targetTag}
          light={isLight}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <LinearGradient
          colors={
            gradientColors
              ? [...gradientColors]
              : isLight
                ? LIGHT_GLASS_GRADIENT_COLORS
                : DARK_GLASS_GRADIENT_COLORS
          }
          style={StyleSheet.absoluteFill}
        />
      )}
    </View>
  );
});

export const GlassTabBar = React.memo(function GlassTabBar({
  items: routes,
  selectedIndex: activeRoute,
  showLabels,
  hideOnKeyboard = false,
  hidden = false,
  blurTarget,
  onSelect: selectRoute,
}: GlassTabBarProps) {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const blurSetting = useThemeStore(state => state.blurEnabled);
  const blurStrength = useThemeStore(state => state.blurStrength);
  const ambientBackdrop = useAmbientBackdrop();
  const backdropGradientColors = useMemo<readonly [string, string] | undefined>(
    () =>
      ambientBackdrop
        ? [ambientBackdrop.glassSurface, ambientBackdrop.glassSurfaceBottom]
        : undefined,
    [ambientBackdrop],
  );
  const remoteAccessory = useRemoteAccessory();
  const useBlur = blurSetting && !isLight && blurStrength > 0;
  const insets = useSafeAreaInsets();
  const {width: windowWidth} = useWindowDimensions();
  const reducedMotion = Boolean(useReducedMotion());
  const rtl = I18nManager.isRTL;
  const [keyboardVisible, setKeyboardVisible] = useState(false);
  const [blurActive, setBlurActive] = useState(!hidden);
  const hiddenRef = useRef(hidden);

  useEffect(() => {
    hiddenRef.current = hidden;
  }, [hidden]);

  useEffect(() => {
    if (!hideOnKeyboard) {
      setKeyboardVisible(false);
      return;
    }
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [hideOnKeyboard]);

  const hideProgress = useSharedValue(hidden ? 1 : 0);
  const windowWidthShared = useSharedValue(windowWidth);

  useEffect(() => {
    windowWidthShared.set(windowWidth);
  }, [windowWidth, windowWidthShared]);

  const handleHideFinished = useCallback(() => {
    if (hiddenRef.current) {
      setBlurActive(false);
    }
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      hideProgress.set(hidden ? 1 : 0);
      setBlurActive(!hidden);
      return;
    }
    if (!hidden) {
      setBlurActive(true);
    }
    hideProgress.set(
      withTiming(
        hidden ? 1 : 0,
        {
          duration: SUBPAGE_TRANSITION_MS,
          easing: Easing.inOut(Easing.cubic),
        },
        finished => {
          'worklet';
          if (finished && hidden) {
            runOnJS(handleHideFinished)();
          }
        },
      ),
    );
  }, [handleHideFinished, hidden, hideProgress, reducedMotion]);

  const subpageStyle = useAnimatedStyle(() => {
    const progress = hideProgress.get();
    const direction = rtl ? 1 : -1;
    const offset = progress * windowWidthShared.get() * direction;
    return {
      opacity: 1 - progress,
      transform: [{translateX: offset === 0 ? 0 : offset}],
    };
  });

  // Search occupies its own circle on the glass dock. Keep the navigator's
  // original order intact, including installations that hide Downloads.
  const searchIndex =
    (ChromeNative || Platform.OS === 'ios') && windowWidth >= 330
      ? routes.findIndex(route => route.icon === 'search')
      : -1;
  const items = useMemo(
    () =>
      searchIndex < 0 ? routes : routes.filter((_, i) => i !== searchIndex),
    [routes, searchIndex],
  );
  const searchSelected = searchIndex >= 0 && activeRoute === searchIndex;
  const selectedIndex = searchSelected
    ? 0
    : activeRoute - (searchIndex >= 0 && activeRoute > searchIndex ? 1 : 0);
  const onSelect = useCallback<GlassTabBarProps['onSelect']>(
    (index, options) =>
      selectRoute(
        searchIndex >= 0 && index >= searchIndex ? index + 1 : index,
        options,
      ),
    [searchIndex, selectRoute],
  );

  const {barWidth, position, gesture, lens, pressHighlight, handleBarLayout} =
    useGlassTabBarGesture({
      itemCount: items.length,
      selectedIndex,
      reducedMotion,
      rtl,
      hidden,
      onSelect,
    });

  const onBarLayout = useCallback(
    (event: LayoutChangeEvent) => {
      handleBarLayout(event.nativeEvent.layout.width);
    },
    [handleBarLayout],
  );

  if (hideOnKeyboard && keyboardVisible) {
    return null;
  }

  const pillHeight = showLabels
    ? GLASS_BAR_HEIGHT_WITH_LABELS
    : GLASS_BAR_HEIGHT_COMPACT;
  const pillRadius = pillHeight / 2;
  const selectionRadius = showLabels ? 28 : 22;
  const compactText = routes.length >= 5;
  const sidePadding = 16;
  const tabWidth =
    barWidth > 0
      ? Math.max(0, barWidth - GLASS_BAR_PADDING * 2) /
        Math.max(1, items.length)
      : 0;

  return (
    <Animated.View
      pointerEvents={hidden ? 'none' : 'box-none'}
      accessibilityElementsHidden={hidden}
      importantForAccessibility={hidden ? 'no-hide-descendants' : 'auto'}
      style={[
        styles.overlay,
        {
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 8,
          paddingTop: remoteAccessory ? ACCESSORY_CLEARANCE : 0,
          paddingBottom:
            Math.max(insets.bottom, GLASS_BAR_MIN_BOTTOM_INSET) +
            GLASS_BAR_BOTTOM_MARGIN,
          paddingLeft: Math.max(insets.left, sidePadding),
          paddingRight: Math.max(insets.right, sidePadding),
        },
        subpageStyle,
      ]}>
      {remoteAccessory && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: Math.max(insets.left, sidePadding),
            right: Math.max(insets.right, sidePadding),
            height: 54,
          }}>
          <RemoteAccessory light={isLight}>
            <GlassTabBarBackdrop
              blurStrength={blurStrength}
              blurActive={useBlur && blurActive}
              blurTarget={blurTarget}
              isLight={isLight}
              gradientColors={backdropGradientColors}
            />
          </RemoteAccessory>
        </View>
      )}
      <View
        style={[
          styles.shadowShell,
          isLight && styles.lightShadowShell,
          {
            borderRadius: pillRadius,
            width: Math.min(
              480,
              windowWidth -
                Math.max(insets.left, sidePadding) -
                Math.max(insets.right, sidePadding) -
                (searchIndex >= 0 ? pillHeight + 8 : 0),
            ),
          },
        ]}>
        <GestureDetector gesture={gesture}>
          <View
            onLayout={onBarLayout}
            style={[
              styles.glassBar,
              isLight && styles.lightGlassBar,
              ambientBackdrop && {borderColor: ambientBackdrop.glassBorder},
              {
                height: pillHeight,
                borderRadius: pillRadius,
                paddingHorizontal: GLASS_BAR_PADDING,
                backgroundColor:
                  useBlur && (Platform.OS === 'ios' || blurTarget)
                    ? 'transparent'
                    : ambientBackdrop
                      ? ambientBackdrop.glassSurface
                      : isLight
                        ? 'rgba(248, 248, 250, 0.92)'
                        : 'rgba(22, 22, 26, 0.88)',
              },
            ]}>
            <GlassTabBarBackdrop
              blurStrength={blurStrength}
              blurActive={useBlur && blurActive}
              blurTarget={blurTarget}
              isLight={isLight}
              gradientColors={backdropGradientColors}
            />
            {!searchSelected && (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.glassSelection,
                  isLight && styles.lightGlassSelection,
                  ambientBackdrop && {
                    backgroundColor: ambientBackdrop.glassSelection,
                    borderColor: ambientBackdrop.glassSelectionBorder,
                  },
                  {width: tabWidth, borderRadius: selectionRadius},
                  lens,
                ]}>
                {ChromeNative && (
                  <ChromeNative
                    pointerEvents="none"
                    kind="rim"
                    light={isLight}
                    style={StyleSheet.absoluteFill}
                  />
                )}
                <Animated.View
                  pointerEvents="none"
                  style={[
                    StyleSheet.absoluteFill,
                    styles.glassSelectionHighlight,
                    isLight && styles.lightGlassSelectionHighlight,
                    {borderRadius: selectionRadius},
                    pressHighlight,
                  ]}
                />
              </Animated.View>
            )}
            {items.map((item, index) => (
              <GlassTabBarItem
                key={item.key}
                item={item}
                index={index}
                isFocused={!searchSelected && index === selectedIndex}
                standaloneActive={searchSelected}
                showLabels={showLabels}
                compactText={compactText}
                position={position}
                onSelect={onSelect}
              />
            ))}
          </View>
        </GestureDetector>
      </View>
      {searchIndex >= 0 && (
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{selected: searchSelected}}
          accessibilityLabel={routes[searchIndex].label}
          onPress={() => selectRoute(searchIndex)}
          style={[
            styles.glassBar,
            {
              height: pillHeight,
              width: pillHeight,
              borderRadius: pillRadius,
              justifyContent: 'center',
              backgroundColor:
                blurTarget || Platform.OS === 'ios' ? 'transparent' : '#1C1C1E',
              alignItems: 'center',
            },
          ]}>
          <GlassTabBarBackdrop
            blurStrength={blurStrength}
            blurActive={useBlur && blurActive}
            blurTarget={blurTarget}
            isLight={isLight}
            gradientColors={backdropGradientColors}
          />
          {searchSelected && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                inset: 4,
                backgroundColor: '#ffffff29',
                borderRadius: pillRadius,
              }}
            />
          )}
          {ChromeNative ? (
            <ChromeNative
              pointerEvents="none"
              kind="search"
              light={isLight}
              style={{width: 25, height: 25}}
            />
          ) : (
            <AnimatedTabIcon
              name="search"
              active={searchSelected}
              color="#FFFFFF"
              size={25}
            />
          )}
        </Pressable>
      )}
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'transparent',
    zIndex: 20,
  },
  shadowShell: {
    maxWidth: '100%',
    alignSelf: 'center',
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.45,
    shadowRadius: 18,
    elevation: 14,
  },
  lightShadowShell: {
    shadowOpacity: 0.14,
  },
  glassBar: {
    alignItems: 'center',
    flexDirection: 'row',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.09)',
    overflow: 'hidden',
  },
  lightGlassBar: {
    borderColor: 'rgba(20, 20, 24, 0.1)',
  },
  glassSelection: {
    position: 'absolute',
    top: GLASS_BAR_PADDING,
    bottom: GLASS_BAR_PADDING,
    start: GLASS_BAR_PADDING,
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    borderColor: 'rgba(255, 255, 255, 0.06)',
  },
  lightGlassSelection: {
    backgroundColor: 'rgba(20, 20, 24, 0.08)',
    borderColor: 'rgba(20, 20, 24, 0.06)',
  },
  glassSelectionHighlight: {
    borderWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    borderColor: 'rgba(255, 255, 255, 0.22)',
  },
  lightGlassSelectionHighlight: {
    backgroundColor: 'rgba(255, 255, 255, 0.36)',
    borderColor: 'rgba(20, 20, 24, 0.14)',
  },
});
