import React from 'react';
import {Image, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';

const mockFocusGuideSpy = jest.fn();
const mockTabButtonSpy = jest.fn();

jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  const react = require('react');
  Object.defineProperty(native, 'TVFocusGuideView', {
    configurable: true,
    value: react.forwardRef((props: any, ref: any) => {
      mockFocusGuideSpy(props);
      return react.createElement(native.View, {...props, ref});
    }),
  });
  return native;
});

jest.mock('../src/lib/tv/constants', () => ({
  isTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
  TV_FOCUS_ANIMATION_DURATION: 150,
}));

jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#88ccff',
}));

jest.mock('../src/lib/tv/useTVRemote', () => ({
  useTVRemote: jest.fn(),
}));

jest.mock('../src/lib/tv/useTVNavFocusMemory', () => ({
  useSafeIsNavFocused: () => true,
  useTVNavFocusMemory: () => ({
    preferredFocus: false,
    onFocus: jest.fn(),
    onBlur: jest.fn(),
  }),
}));

jest.mock('@react-navigation/native', () => ({
  NavigationContext: require('react').createContext({isFocused: () => true}),
  useIsFocused: () => true,
}));

jest.mock('react-native-reanimated', () => ({
  useReducedMotion: () => false,
}));

jest.mock('../src/components/PosterCornerTag', () => ({
  PosterCornerTag: 'PosterCornerTag',
}));

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
    secondaryContainer: '#444444',
    onSecondaryContainer: '#eeeeee',
    onSurface: '#ffffff',
    onSurfaceVariant: '#aaaaaa',
    outlineVariant: '#555555',
    primary: '#88ccff',
    primaryContainer: '#224466',
    onPrimaryContainer: '#ffffff',
    onPrimary: '#000000',
  }),
}));

jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: {trigger: jest.fn()},
}));

jest.mock('../src/components/navigation/AnimatedTabIcon', () => ({
  AnimatedTabIcon: 'AnimatedTabIcon',
}));

jest.mock('../src/components/navigation/GlassTabBar', () => ({
  GlassTabBar: 'GlassTabBar',
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    showTabBarLabels: () => true,
    isHapticFeedbackEnabled: () => false,
  },
}));

jest.mock('../src/lib/zustand/navigationPreferencesStore', () => ({
  __esModule: true,
  default: (select: (state: any) => any) =>
    select({
      glassTabBar: false,
      hideGlassTabBarInSubpages: false,
      showTabBarLabels: true,
    }),
}));

jest.mock('../src/lib/zustand/tabVisibilityStore', () => ({
  useTabVisibilityStore: (select: (state: any) => any) => select({subpages: {}}),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, right: 0, bottom: 0, left: 0}),
}));

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  return {
    TVFocusable: ReactMod.forwardRef((props: any, _ref: any) => {
      mockTabButtonSpy(props);
      const rendered =
        typeof props.children === 'function'
          ? props.children({focused: false})
          : props.children;
      return ReactMod.createElement('TVFocusable', props, rendered);
    }),
  };
});

import {TVFocusGuide} from '../src/components/tv/TVFocusGuide';
import MediaPosterCard from '../src/components/MediaPosterCard';
import StreamingTabBar from '../src/components/navigation/StreamingTabBar';
import useTVNavigationStore from '../src/lib/zustand/tvNavigationStore';

const ROUTES = [
  {key: 'home', name: 'HomeStack', title: 'Home'},
  {key: 'settings', name: 'SettingsStack', title: 'Settings'},
];

const makeTabBarProps = () => ({
  state: {
    index: 0,
    routes: ROUTES.map(r => ({key: r.key, name: r.name, params: undefined})),
  } as any,
  descriptors: Object.fromEntries(
    ROUTES.map(r => [r.key, {options: {title: r.title}}]),
  ) as any,
  navigation: {emit: jest.fn(() => ({defaultPrevented: false})), navigate: jest.fn()} as any,
  insets: {top: 0, right: 0, bottom: 0, left: 0},
});

describe('TV home performance and focus optimizations', () => {
  beforeEach(() => {
    mockFocusGuideSpy.mockClear();
    mockTabButtonSpy.mockClear();
    useTVNavigationStore.setState({
      activeTabKey: 'home',
      activeScreenFocusHandle: null,
      focusHandleTabKey: null,
    });
  });

  it('TVFocusGuide omits destinations prop when none are supplied', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <TVFocusGuide trapFocusDown>
          <View />
        </TVFocusGuide>,
      );
    });
    expect(mockFocusGuideSpy).toHaveBeenCalledTimes(1);
    expect(mockFocusGuideSpy.mock.calls[0][0].destinations).toBeUndefined();
    act(() => tree.unmount());
  });

  it('StreamingTabBar ignores activeScreenFocusHandle updates while unfocused and restores it on rail focus', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<StreamingTabBar {...makeTabBarProps()} />);
    });

    const initialCalls = mockTabButtonSpy.mock.calls.length;
    expect(initialCalls).toBe(2);

    act(() => {
      useTVNavigationStore.getState().setActiveScreenFocusHandle(777);
    });
    expect(mockTabButtonSpy).toHaveBeenCalledTimes(initialCalls);

    const homeTab = tree.root
      .findAllByType('TVFocusable' as any)
      .find(node => node.props.accessibilityLabel === 'Home')!;
    act(() => {
      homeTab.props.onFocus();
    });

    const updatedHomeTab = tree.root
      .findAllByType('TVFocusable' as any)
      .find(node => node.props.accessibilityLabel === 'Home')!;
    expect(updatedHomeTab.props.nextFocusRight).toBe(777);
    act(() => tree.unmount());
  });

  it('TVMediaPosterCard mounts the focus ring only when focused and skips re-rendering Image on focus change', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <MediaPosterCard
          title="Hijack"
          poster="https://example.com/poster.jpg"
          width={124}
          onPress={jest.fn()}
        />,
      );
    });

    const getFocusRing = () =>
      tree.root
        .findAllByType(View)
        .filter(
          node =>
            node.props.pointerEvents === 'none' &&
            node.props.style &&
            node.props.style.borderColor === '#88ccff',
        );

    expect(getFocusRing()).toHaveLength(0);
    const imgBefore = tree.root.findByType(Image);
    const pressable = tree.root.findAll(
      node => typeof node.props.onFocus === 'function',
    )[0];

    act(() => {
      pressable.props.onFocus();
    });
    expect(getFocusRing()).toHaveLength(1);
    expect(tree.root.findByType(Image)).toBe(imgBefore);

    act(() => {
      pressable.props.onBlur();
    });
    expect(getFocusRing()).toHaveLength(0);
    act(() => tree.unmount());
  });
});
