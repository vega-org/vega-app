import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';

let mockIsTV = false;

jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('../src/lib/storage', () => {
  const boolStore = new Map<string, boolean>();
  const stringStore = new Map<string, string>();
  const readBool = (key: string, defaultValue = false) =>
    boolStore.has(key) ? boolStore.get(key)! : defaultValue;

  return {
    __mockBoolStorage: boolStore,
    __mockStringStorage: stringStore,
    settingsStorage: {
      showHamburgerMenu: () => readBool('showHamburgerMenu', true),
      setShowHamburgerMenu: (show: boolean) =>
        boolStore.set('showHamburgerMenu', show),
      isGlassTabBarEnabled: () => readBool('glassTabBar', true),
      setGlassTabBarEnabled: (v: boolean) => boolStore.set('glassTabBar', v),
      hideGlassTabBarInSubpages: () =>
        readBool('hideGlassTabBarInSubpages', true),
      setHideGlassTabBarInSubpages: (v: boolean) =>
        boolStore.set('hideGlassTabBarInSubpages', v),
      hideDownloadsTab: () => readBool('hideDownloadsTab', false),
      setHideDownloadsTab: (v: boolean) =>
        boolStore.set('hideDownloadsTab', v),
      showContinueWatching: () => readBool('showContinueWatching', true),
      setShowContinueWatching: (v: boolean) =>
        boolStore.set('showContinueWatching', v),
      showHeroLibraryButton: () => readBool('showHeroLibraryButton', false),
      setShowHeroLibraryButton: (v: boolean) =>
        boolStore.set('showHeroLibraryButton', v),
      hideAdultProviders: () => readBool('hideAdultProviders', false),
      setHideAdultProviders: (v: boolean) =>
        boolStore.set('hideAdultProviders', v),
      isHoldPreviewEnabled: () => readBool('holdPreviewEnabled', true),
      setHoldPreviewEnabled: (v: boolean) =>
        boolStore.set('holdPreviewEnabled', v),
      isHoldPreviewOnlyWhileHolding: () =>
        readBool('holdPreviewOnlyWhileHolding', false),
      setHoldPreviewOnlyWhileHolding: (v: boolean) =>
        boolStore.set('holdPreviewOnlyWhileHolding', v),
      showTabBarLabels: () => readBool('showTabBarLabels', true),
      setShowTabBarLabels: (v: boolean) => boolStore.set('showTabBarLabels', v),
      isHapticFeedbackEnabled: () => false,
      getBool: (key: string, defaultValue = false) =>
        readBool(key, defaultValue),
      setBool: (key: string, v: boolean) => boolStore.set(key, v),
      getString: (key: string) => stringStore.get(key),
      setString: (key: string, v: string) => stringStore.set(key, v),
    },
  };
});

jest.mock('../src/lib/storage/SettingsStorage', () => ({
  get settingsStorage() {
    return require('../src/lib/storage').settingsStorage;
  },
}));

jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/constants', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));

jest.mock('@react-navigation/native', () => {
  const ReactMod = require('react');
  return {
    NavigationRouteContext: ReactMod.createContext(undefined),
    useIsFocused: () => true,
    useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
    useFocusEffect: jest.fn(),
  };
});

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => {
  const {View: MockView} = require('react-native');
  return MockView;
});
jest.mock('react-native-haptic-feedback', () => ({trigger: jest.fn()}));
jest.mock('react-native-linear-gradient', () => {
  const {View: MockView} = require('react-native');
  return MockView;
});
jest.mock('react-native-safe-area-context', () => {
  const {View: MockView} = require('react-native');
  return {
    SafeAreaView: MockView,
    useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
  };
});
jest.mock('react-native-gesture-handler', () => ({
  Gesture: {
    Pan: () => {
      const chain: Record<string, unknown> = {};
      for (const method of [
        'enabled',
        'activeOffsetX',
        'failOffsetY',
        'onUpdate',
        'onEnd',
        'onFinalize',
      ]) {
        chain[method] = () => chain;
      }
      return chain;
    },
  },
  GestureDetector: ({children}: {children: React.ReactNode}) => children,
}));
jest.mock('react-native-reanimated', () => {
  const {Image: MockImage, View: MockView} = require('react-native');
  const builder: Record<string, unknown> = {};
  for (const method of ['delay', 'duration', 'springify', 'damping', 'stiffness']) {
    builder[method] = () => builder;
  }
  return {
    __esModule: true,
    default: {View: MockView, Image: MockImage},
    FadeIn: builder,
    FadeInDown: builder,
    runOnJS: (fn: unknown) => fn,
    useAnimatedStyle: () => ({}),
    useSharedValue: (initial: number) => ({
      get: () => initial,
      set: jest.fn(),
    }),
    withSpring: (value: unknown) => value,
  };
});

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#121212',
    onBackground: '#ffffff',
    onSurface: '#ffffff',
    onSurfaceVariant: '#bbbbbb',
    surfaceContainerLow: '#1b1b1b',
    surfaceContainerHighest: '#2a2a2a',
    primary: '#ffffff',
    onPrimary: '#000000',
    outline: '#888888',
    outlineVariant: '#444444',
  }),
}));

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  const {View: MockView} = require('react-native');
  const TVFocusable = ReactMod.forwardRef(
    ({children, ...props}: any, _ref: any) =>
      ReactMod.createElement(
        MockView,
        props,
        typeof children === 'function' ? children({focused: false}) : children,
      ),
  );
  return {TVFocusable, TVFocusGuide: MockView};
});
jest.mock('../src/components/ui/Button', () => {
  const ReactMod = require('react');
  const {View: MockView} = require('react-native');
  return ReactMod.forwardRef(
    ({children, ...props}: any, _ref: any) =>
      ReactMod.createElement(MockView, props, children),
  );
});
jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});
jest.mock('../src/components/ui/SearchField', () => {
  const ReactMod = require('react');
  return ReactMod.forwardRef(() => null);
});
jest.mock('../src/components/search/SearchSuggestions', () => () => null);
jest.mock('../src/components/library/LibraryCollectionDialog', () => () => null);
jest.mock('../src/components/ui/SettingsChoiceDialog', () => () => null);
jest.mock('../src/lib/zustand/feedStore', () => {
  const state = {showHero: false, showSearch: false, setShowHero: jest.fn(), setShowSearch: jest.fn()};
  return (select: (value: typeof state) => unknown) => select(state);
});
jest.mock('../src/screens/settings/components/AppearancePreference', () => () => null);
jest.mock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
  useFloatingTabBarInset: () => 0,
}));
jest.mock('../src/lib/imageAccent', () => ({
  extractImageAccent: jest.fn(async () => undefined),
}));
jest.mock('../src/lib/services/imdbSuggestions', () => ({
  fetchIMDbSuggestions: jest.fn(async () => []),
}));
jest.mock('../src/lib/hooks/useHomePageData', () => ({
  useArtworkShape: () => ({ready: false, posterLike: false, aspectRatio: 16 / 9}),
  useHeroMetadata: () => ({data: {title: 'Hero Show'}}),
  useHeroRotation: () => ({
    post: {title: 'Hero Show', link: 'https://example.com/hero'},
    activeIndex: 0,
    readyLinks: [],
    step: jest.fn(),
  }),
}));
jest.mock('../src/lib/hooks/useVisibleProviders', () => ({
  useBrowsingProvider: () => ({value: 'vega', display_name: 'Vega'}),
}));
jest.mock('../src/lib/zustand/herostore', () => ({
  __esModule: true,
  default: (select: (state: {heroes: unknown[]}) => unknown) =>
    select({heroes: []}),
}));
jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: (select: (state: {backgroundStyle: string}) => unknown) =>
    select({backgroundStyle: 'default'}),
}));
jest.mock('../src/lib/zustand/watchListStore', () => {
  const store = (select: (state: {watchList: unknown[]}) => unknown) =>
    select({watchList: []});
  store.getState = () => ({
    collections: [],
    removeItem: jest.fn(),
    setItemCollections: jest.fn(),
  });
  return {__esModule: true, default: store};
});

import Hero from '../src/components/Hero';
import Appearance from '../src/screens/settings/Appearance';
import useNavigationPreferencesStore from '../src/lib/zustand/navigationPreferencesStore';

const {__mockBoolStorage: mockBoolStorage} = require('../src/lib/storage') as {
  __mockBoolStorage: Map<string, boolean>;
};

const findTopBar = (tree: renderer.ReactTestRenderer) =>
  tree.root.find(
    node =>
      typeof node.type === 'string' &&
      node.props.style?.position === 'absolute' &&
      node.props.style?.flexDirection === 'row' &&
      node.props.style?.zIndex === 30,
  );

const findPressableByLabel = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.findAll(
    node =>
      node.props.accessibilityLabel === label &&
      typeof node.props.onPress === 'function',
  );

describe('Hamburger menu setting', () => {
  beforeEach(() => {
    mockIsTV = false;
    mockBoolStorage.clear();
    useNavigationPreferencesStore.getState().syncFromStorage();
  });

  it('shows the drawer button on Hero by default, keeps it when swipe is disabled, and hides it when showHamburgerMenu is false', () => {
    const onOpenDrawer = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <Hero isDrawerOpen={false} onOpenDrawer={onOpenDrawer} />,
      );
    });

    const drawerBtn = findPressableByLabel(tree, 'Open provider drawer');
    expect(drawerBtn).toHaveLength(1);
    expect(findTopBar(tree).props.style.justifyContent).toBe('space-between');

    act(() => {
      drawerBtn[0].props.onPress();
    });
    expect(onOpenDrawer).toHaveBeenCalledTimes(1);

    // Turning off Hamburger menu hides the button and right-aligns Search
    act(() => {
      useNavigationPreferencesStore.getState().setShowHamburgerMenu(false);
    });
    expect(findPressableByLabel(tree, 'Open provider drawer')).toHaveLength(0);
    expect(findPressableByLabel(tree, 'Search in Vega')).toHaveLength(1);
    expect(findTopBar(tree).props.style.justifyContent).toBe('flex-end');

    // Turning it back on while disableDrawer (swipe disabled) is true still shows the button
    act(() => {
      useNavigationPreferencesStore.getState().setShowHamburgerMenu(true);
      useNavigationPreferencesStore.getState().setDisableDrawer(true);
    });
    const drawerBtnSwipeDisabled = findPressableByLabel(
      tree,
      'Open provider drawer',
    );
    expect(drawerBtnSwipeDisabled).toHaveLength(1);
    expect(findTopBar(tree).props.style.justifyContent).toBe('space-between');

    act(() => {
      drawerBtnSwipeDisabled[0].props.onPress();
    });
    expect(onOpenDrawer).toHaveBeenCalledTimes(2);

    act(() => tree.unmount());
  });

  it('shows updated description in Appearance and toggles store/storage state', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <Appearance navigation={{goBack: jest.fn()} as any} route={{} as any} />,
      );
    });

    const serialized = JSON.stringify(tree.toJSON());
    expect(serialized).toContain('Show the provider menu button on Home');
    expect(serialized).not.toContain('currently has no effect');

    const hamburgerSwitch = tree.root.findAll(
      node =>
        node.props.accessibilityRole === 'switch' &&
        node.props.accessibilityLabel === 'Hamburger menu' &&
        typeof node.props.onPress === 'function',
    );
    expect(hamburgerSwitch).toHaveLength(1);
    expect(hamburgerSwitch[0].props.accessibilityState).toEqual({
      checked: true,
    });

    act(() => {
      hamburgerSwitch[0].props.onPress();
    });

    expect(useNavigationPreferencesStore.getState().showHamburgerMenu).toBe(
      false,
    );
    expect(mockBoolStorage.get('showHamburgerMenu')).toBe(false);

    act(() => tree.unmount());
  });
});
