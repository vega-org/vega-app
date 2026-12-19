import type {BottomTabBarProps} from '@react-navigation/bottom-tabs';
import React, {useState} from 'react';
import {
  TouchableOpacity,
  StyleSheet,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {settingsStorage} from '../../lib/storage';
import useNavigationPreferencesStore from '../../lib/zustand/navigationPreferencesStore';
import {useTabVisibilityStore} from '../../lib/zustand/tabVisibilityStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';
import {AnimatedTabIcon, type AnimatedTabIconName} from './AnimatedTabIcon';
import {isTabRouteOnSubpage, TAB_ROOT_SCREENS} from './FloatingTabBarInsetContext';
import {GlassTabBar, type GlassTabItem} from './GlassTabBar';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {isTV} from '../../lib/tv/constants';
import {isLowMemoryTV} from '../../lib/tv/performance';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';

const TV_STATIC_ICONS: Record<
  AnimatedTabIconName,
  {active: string; inactive: string}
> = {
  home: {active: 'home', inactive: 'home-outline'},
  feed: {active: 'compass', inactive: 'compass-outline'},
  search: {active: 'magnify', inactive: 'magnify'},
  watchlist: {active: 'bookmark', inactive: 'bookmark-outline'},
  download: {active: 'download', inactive: 'download-outline'},
  settings: {active: 'cog', inactive: 'cog-outline'},
};

const TAB_ICONS: Record<string, AnimatedTabIconName> = {
  HomeStack: 'home',
  FeedStack: 'feed',
  SearchStack: 'search',
  WatchListStack: 'watchlist',
  DownloadsStack: 'download',
  SettingsStack: 'settings',
};

interface TabButtonProps {
  routeKey: string;
  routeName: string;
  isFocused: boolean;
  isFirst: boolean;
  isLast: boolean;
  label: string;
  icon: AnimatedTabIconName;
  accessibilityLabel?: string;
  isNavigationRail: boolean;
  showLabels: boolean;
  colors: any;
  railFocusHandle: number | null;
  activeTabRef?: React.MutableRefObject<View | null>;
  onFocus?: () => void;
  onBlur?: () => void;
  onPress: () => void;
  onLongPress: () => void;
}

import {TVFocusable} from '../tv';
import {TVFocusGuide} from '../tv/TVFocusGuide';

import useTVNavigationStore, {
  selectRailFocusHandle,
} from '../../lib/zustand/tvNavigationStore';

const StreamingTabButton = React.memo(({
  routeKey,
  isFocused,
  isFirst,
  isLast,
  label,
  icon,
  accessibilityLabel,
  isNavigationRail,
  showLabels,
  colors,
  railFocusHandle,
  activeTabRef,
  onFocus,
  onBlur,
  onPress,
  onLongPress,
}: TabButtonProps) => {
  const focusBorderColor = useTVFocusBorderColor();
  const tabRef = React.useRef<View | null>(null);
  const [tabHandle, setTabHandle] = useState<number | null>(null);
  const setTabNodeRef = React.useCallback(
    (node: View | null) => {
      tabRef.current = node;
      if (activeTabRef) {
        activeTabRef.current = node;
      }
      if (!isTV) return;
      const handle = node ? findNodeHandle(node) : null;
      setTabHandle(prev => (prev === handle ? prev : handle));
    },
    [activeTabRef],
  );

  if (isTV) {
    return (
      <TVFocusable
        ref={setTabNodeRef}
        registerScreenFocus={false}
        onLayout={() => {
          const handle = tabRef.current ? findNodeHandle(tabRef.current) : null;
          setTabHandle(prev => (prev === handle ? prev : handle));
        }}
        nextFocusLeft={tabHandle}
        nextFocusRight={railFocusHandle ?? undefined}
        nextFocusUp={isFirst ? tabHandle : undefined}
        nextFocusDown={isLast ? tabHandle : undefined}
        key={routeKey}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || label}
        onFocus={onFocus}
        onBlur={onBlur}
        onPress={onPress}
        onLongPress={onLongPress}
        focusScale={1.08}
        showFocusBorder={false}
        style={{
          alignItems: 'center',
          height: showLabels ? 60 : 44,
          justifyContent: 'center',
          minWidth: 48,
          width: 64,
        }}>
        {({focused}) => (
          <>
            <View
              pointerEvents="none"
              style={{
                alignItems: 'center',
                backgroundColor: isFocused
                  ? colors.secondaryContainer
                  : focused
                    ? colors.surfaceContainerHighest
                    : 'transparent',
                borderColor: focused ? focusBorderColor : 'transparent',
                borderWidth: 2,
                borderRadius: 18,
                height: 38,
                justifyContent: 'center',
                overflow: 'hidden',
                width: 62,
              }}>
              {isLowMemoryTV ? (
                <MaterialCommunityIcons
                  name={
                    (isFocused
                      ? TV_STATIC_ICONS[icon].active
                      : TV_STATIC_ICONS[icon].inactive) as any
                  }
                  size={24}
                  color={
                    isFocused
                      ? colors.onSecondaryContainer
                      : focused
                        ? colors.onSurface
                        : colors.onSurfaceVariant
                  }
                />
              ) : (
                <AnimatedTabIcon
                  name={icon}
                  active={isFocused}
                  color={
                    isFocused
                      ? colors.onSecondaryContainer
                      : focused
                        ? colors.onSurface
                        : colors.onSurfaceVariant
                  }
                  size={24}
                />
              )}
            </View>
            {showLabels ? (
              <AppText
                role={
                  isFocused || focused ? 'labelMediumEmphasized' : 'labelMedium'
                }
                numberOfLines={1}
                style={{
                  color:
                    isFocused || focused
                      ? colors.onSurface
                      : colors.onSurfaceVariant,
                  marginTop: 4,
                  textAlign: 'center',
                  fontWeight: focused ? '700' : isFocused ? '600' : '400',
                }}>
                {label}
              </AppText>
            ) : null}
          </>
        )}
      </TVFocusable>
    );
  }

  return (
    <TouchableOpacity
      key={routeKey}
      accessibilityRole="button"
      accessibilityState={isFocused ? {selected: true} : {}}
      accessibilityLabel={accessibilityLabel || label}
      activeOpacity={0.85}
      onLongPress={onLongPress}
      onPress={onPress}
      style={{
        alignItems: 'center',
        flex: isNavigationRail ? undefined : 1,
        height: isNavigationRail
          ? showLabels
            ? 72
            : 56
          : showLabels
            ? 58
            : 42,
        justifyContent: 'center',
        minWidth: 48,
        width: isNavigationRail ? 88 : undefined,
      }}>
      <View
        pointerEvents="none"
        style={{
          alignItems: 'center',
          backgroundColor: isFocused ? colors.secondaryContainer : 'transparent',
          borderRadius: 16,
          height: 34,
          justifyContent: 'center',
          overflow: 'hidden',
          width: 58,
        }}>
        <AnimatedTabIcon
          name={icon}
          active={isFocused}
          color={
            isFocused ? colors.onSecondaryContainer : colors.onSurfaceVariant
          }
          size={24}
        />
      </View>
      {showLabels ? (
        <AppText
          role={isFocused ? 'labelMediumEmphasized' : 'labelMedium'}
          numberOfLines={1}
          style={{
            color: isFocused ? colors.onSurface : colors.onSurfaceVariant,
            marginTop: 4,
            textAlign: 'center',
            fontWeight: isFocused ? '600' : '400',
          }}>
          {label}
        </AppText>
      ) : null}
    </TouchableOpacity>
  );
});

const getTabLabel = (
  descriptors: BottomTabBarProps['descriptors'],
  routeKey: string,
  routeName: string,
) => {
  const descriptor = descriptors[routeKey];
  return typeof descriptor?.options.tabBarLabel === 'string'
    ? descriptor.options.tabBarLabel
    : typeof descriptor?.options.title === 'string'
      ? descriptor.options.title
      : routeName;
};

const StreamingTabBar = ({
  state,
  descriptors,
  navigation,
  blurTarget,
}: BottomTabBarProps & {blurTarget?: View}) => {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const {width: windowWidth, height: windowHeight} = useWindowDimensions();
  const isNavigationRail = isTV || Math.min(windowWidth, windowHeight) >= 600;
  const glassEnabled = useNavigationPreferencesStore(
    state => state.glassTabBar,
  );
  const hideGlassTabBarInSubpages = useNavigationPreferencesStore(
    state => state.hideGlassTabBarInSubpages,
  );
  const showLabels = useNavigationPreferencesStore(
    state => state.showTabBarLabels,
  );
  const glass = glassEnabled && !isNavigationRail;
  const bottomBarPadding = Math.max(insets.bottom, 8);
  const activeTabKey = state.routes[state.index]?.key ?? null;
  const activeSubpage = useTabVisibilityStore(s => activeTabKey ? s.subpages[activeTabKey] : undefined);
  const [railHasFocus, setRailHasFocus] = useState(false);
  const railBlurTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Subscribe to the active screen's focus handle only while focus sits on the
  // rail so D-pad moves inside the content pane do not re-render the rail.
  const railFocusHandle = useTVNavigationStore(s =>
    isTV && railHasFocus ? selectRailFocusHandle(s) : null,
  );
  const stateRef = React.useRef(state);
  const navigationRef = React.useRef(navigation);
  const activeTabRef = React.useRef<View | null>(null);
  const railDestinations = React.useMemo(() => [activeTabRef], []);

  React.useEffect(
    () => () => {
      if (railBlurTimerRef.current) {
        clearTimeout(railBlurTimerRef.current);
      }
    },
    [],
  );

  const handleRailFocus = React.useCallback(() => {
    if (railBlurTimerRef.current) {
      clearTimeout(railBlurTimerRef.current);
      railBlurTimerRef.current = null;
    }
    setRailHasFocus(true);
  }, []);

  const handleRailBlur = React.useCallback(() => {
    if (railBlurTimerRef.current) {
      clearTimeout(railBlurTimerRef.current);
    }
    railBlurTimerRef.current = setTimeout(() => {
      railBlurTimerRef.current = null;
      setRailHasFocus(false);
    }, 50);
  }, []);

  React.useLayoutEffect(() => {
    stateRef.current = state;
    navigationRef.current = navigation;
  }, [navigation, state]);

  React.useLayoutEffect(() => {
    if (isTV) useTVNavigationStore.getState().setActiveTabKey(activeTabKey);
  }, [activeTabKey]);

  const activateTab = React.useCallback(
    (index: number, options?: {skipHaptic?: boolean}) => {
      const currentState = stateRef.current;
      const currentNavigation = navigationRef.current;
      const route = currentState.routes[index];
      if (!route) return false;

      const event = currentNavigation.emit({
        type: 'tabPress',
        target: route.key,
        canPreventDefault: true,
      });
      if (event.defaultPrevented) return false;

      if (index !== currentState.index) {
        if (!options?.skipHaptic && settingsStorage.isHapticFeedbackEnabled()) {
          ReactNativeHapticFeedback.trigger('effectClick', {
            enableVibrateFallback: true,
            ignoreAndroidSystemSettings: false,
          });
        }
        if (isTV && TAB_ROOT_SCREENS[route.name]) {
          currentNavigation.navigate(route.name, {
            screen: TAB_ROOT_SCREENS[route.name],
          });
        } else {
          currentNavigation.navigate(route.name, route.params);
        }
      } else if (isTV) {
        const rootScreen = TAB_ROOT_SCREENS[route.name];
        if (rootScreen) {
          currentNavigation.navigate(route.name, {
            screen: rootScreen,
          });
        }
      }
      return true;
    },
    [],
  );

  // Keep Settings addressable for profile taps, app links and provider setup.
  // Phones have no Settings button, including when glass is disabled.
  const visibleRoutes = React.useMemo(
    () => isNavigationRail ? state.routes : state.routes.filter(route => route.name !== 'SettingsStack'),
    [isNavigationRail, state.routes],
  );
  const visibleIndex = visibleRoutes.findIndex(route => route.key === activeTabKey);
  const activateVisible = React.useCallback(
    (index: number, options?: {skipHaptic?: boolean}) =>
      activateTab(stateRef.current.routes.findIndex(r => r.key === visibleRoutes[index]?.key), options),
    [activateTab, visibleRoutes],
  );
  const glassItems: GlassTabItem[] = React.useMemo(
    () =>
      visibleRoutes.map(route => {
        const descriptor = descriptors[route.key];
        return {
          key: route.key,
          label: getTabLabel(descriptors, route.key, route.name),
          icon: TAB_ICONS[route.name] ?? 'home',
          accessibilityLabel: descriptor?.options.tabBarAccessibilityLabel,
        };
      }),
    [descriptors, visibleRoutes],
  );

  // When Settings is open, retain the highlight of the originating tab.
  const previousKey = state.history?.slice().reverse().find(h => h.type === 'route' && h.key !== activeTabKey);
  const highlighted = visibleIndex >= 0 ? visibleIndex : Math.max(0,
    visibleRoutes.findIndex(r => previousKey?.type === 'route' && r.key === previousKey.key),
  );

  if (glass) {
    const activeRoute = state.routes[state.index];
    const hiddenOnSubpage =
      hideGlassTabBarInSubpages && (activeSubpage ?? isTabRouteOnSubpage(activeRoute));
    const hideOnKeyboard = Boolean(
      activeRoute
        ? descriptors[activeRoute.key]?.options.tabBarHideOnKeyboard
        : false,
    );

    return (
      <GlassTabBar
        blurTarget={blurTarget}
        items={glassItems}
        selectedIndex={highlighted}
        showLabels={showLabels}
        hideOnKeyboard={hideOnKeyboard}
        hidden={hiddenOnSubpage}
        onSelect={activateVisible}
      />
    );
  }

  const tabs = visibleRoutes.map((route, index) => {
    const descriptor = descriptors[route.key];
    return (
      <StreamingTabButton
        key={route.key}
        routeKey={route.key}
        routeName={route.name}
        isFocused={highlighted === index}
        isFirst={index === 0}
        isLast={index === visibleRoutes.length - 1}
        label={getTabLabel(descriptors, route.key, route.name)}
        icon={TAB_ICONS[route.name] ?? 'home'}
        accessibilityLabel={descriptor.options.tabBarAccessibilityLabel}
        isNavigationRail={isNavigationRail}
        showLabels={showLabels}
        colors={colors}
        railFocusHandle={railFocusHandle}
        activeTabRef={visibleIndex === index ? activeTabRef : undefined}
        onFocus={isTV ? handleRailFocus : undefined}
        onBlur={isTV ? handleRailBlur : undefined}
        onPress={() => activateVisible(index)}
        onLongPress={() =>
          navigation.emit({type: 'tabLongPress', target: route.key})
        }
      />
    );
  });

  if (isTV) {
    return (
      <TVFocusGuide
        destinations={railDestinations}
        style={{
          backgroundColor: 'transparent',
          height: '100%',
          justifyContent: 'center',
          paddingLeft: insets.left + 4,
          paddingRight: 4,
          width: 96 + insets.left,
        }}>
        <View
          style={{
            alignItems: 'center',
            alignSelf: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: colors.outlineVariant,
            borderRadius: 28,
            borderWidth: StyleSheet.hairlineWidth,
            flexDirection: 'column',
            gap: 4,
            paddingHorizontal: 4,
            paddingVertical: 8,
          }}>
          {tabs}
        </View>
      </TVFocusGuide>
    );
  }

  return (
    <View
      style={{
        backgroundColor: colors.surfaceContainerHigh,
        borderRightColor: isNavigationRail ? colors.outlineVariant : undefined,
        borderRightWidth: isNavigationRail ? StyleSheet.hairlineWidth : 0,
        height: isNavigationRail ? '100%' : undefined,
        paddingBottom: isNavigationRail
          ? Math.max(insets.bottom, 12)
          : bottomBarPadding,
        paddingLeft: isNavigationRail ? insets.left : 4,
        paddingRight: 4,
        paddingTop: isNavigationRail ? Math.max(insets.top, 16) : 6,
        width: isNavigationRail ? 96 + insets.left : undefined,
      }}>
      <View
        style={{
          alignItems: isNavigationRail ? 'center' : undefined,
          flex: isNavigationRail ? 1 : undefined,
          flexDirection: isNavigationRail ? 'column' : 'row',
          gap: isNavigationRail ? 8 : undefined,
          height: isNavigationRail ? undefined : showLabels ? 58 : 42,
        }}>
        {tabs}
      </View>
    </View>
  );
};

export default StreamingTabBar;
