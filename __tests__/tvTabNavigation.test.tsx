import React from 'react';
import renderer, {act} from 'react-test-renderer';

const mockNavigate = jest.fn();
const mockEmit = jest.fn(() => ({defaultPrevented: false}));

jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: {trigger: jest.fn()},
}));
jest.mock('../src/components/navigation/AnimatedTabIcon', () => ({
  AnimatedTabIcon: 'AnimatedTabIcon',
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
jest.mock('../src/components/navigation/GlassTabBar', () => ({
  GlassTabBar: 'GlassTabBar',
}));
jest.mock('../src/lib/tv/constants', () => ({isTV: true}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('../src/lib/zustand/tvNavigationStore', () => {
  const store = () => null;
  store.getState = () => ({
    setActiveTabKey: jest.fn(),
    setActiveScreenFocusHandle: jest.fn(),
  });
  return {
    __esModule: true,
    default: store,
    selectRailFocusHandle: () => null,
  };
});
jest.mock('../src/components/tv', () => {
  const ReactModule = require('react');
  return {
    TVFocusable: ({children, onPress, accessibilityLabel}: any) => {
      const rendered = typeof children === 'function' ? children({focused: false}) : children;
      return ReactModule.createElement(
        'TVFocusable',
        {onPress, accessibilityLabel},
        rendered,
      );
    },
  };
});
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    showTabBarLabels: () => true,
    isHapticFeedbackEnabled: () => false,
  },
}));
jest.mock('../src/lib/zustand/navigationPreferencesStore', () => ({
  __esModule: true,
  default: (select: (state: any) => any) =>
    select({glassTabBar: false, hideGlassTabBarInSubpages: false}),
}));
jest.mock('../src/lib/zustand/tabVisibilityStore', () => ({
  useTabVisibilityStore: (select: (state: any) => any) => select({subpages: {}}),
}));
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    surfaceContainerHigh: '#222222',
    secondaryContainer: '#333333',
    onSecondaryContainer: '#eeeeee',
    onSurface: '#ffffff',
    onSurfaceVariant: '#aaaaaa',
    outlineVariant: '#444444',
    primary: '#ff8888',
  }),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, right: 0, bottom: 0, left: 0}),
}));

import StreamingTabBar from '../src/components/navigation/StreamingTabBar';

const FIVE_ROUTES = [
  {key: 'home', name: 'HomeStack', title: 'Home'},
  {key: 'search', name: 'SearchStack', title: 'Search'},
  {key: 'library', name: 'WatchListStack', title: 'Library'},
  {key: 'downloads', name: 'DownloadsStack', title: 'Downloads'},
  {key: 'settings', name: 'SettingsStack', title: 'Settings'},
];

function makeProps(selectedIndex: number) {
  const descriptors: Record<string, any> = {};
  for (const route of FIVE_ROUTES) {
    descriptors[route.key] = {
      options: {title: route.title},
    };
  }
  return {
    state: {
      index: selectedIndex,
      routes: FIVE_ROUTES.map(r => ({
        key: r.key,
        name: r.name,
        params: undefined,
      })),
    } as any,
    descriptors: descriptors as any,
    navigation: {emit: mockEmit, navigate: mockNavigate} as any,
    insets: {top: 0, right: 0, bottom: 0, left: 0},
  };
}

describe('TV Tab Navigation', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockEmit.mockClear();
  });

  it('navigates to the root screen of SettingsStack when clicking Settings from Home on TV', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<StreamingTabBar {...makeProps(0)} />);
    });

    const buttons = tree.root.findAllByType('TVFocusable' as any);
    const settingsButton = buttons.find(
      b => b.props.accessibilityLabel === 'Settings',
    );
    expect(settingsButton).toBeDefined();

    act(() => {
      settingsButton?.props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith('SettingsStack', {
      screen: 'Settings',
    });
  });

  it('pops/navigates back to Settings root screen when clicking Settings tab while already on Settings', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<StreamingTabBar {...makeProps(4)} />);
    });

    const buttons = tree.root.findAllByType('TVFocusable' as any);
    const settingsButton = buttons.find(
      b => b.props.accessibilityLabel === 'Settings',
    );
    expect(settingsButton).toBeDefined();

    act(() => {
      settingsButton?.props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith('SettingsStack', {
      screen: 'Settings',
    });
  });
});
