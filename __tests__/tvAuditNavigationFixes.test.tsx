import React from 'react';
import renderer, {act} from 'react-test-renderer';

const mockFocusGuideSpy = jest.fn();
const mockBottomBarSpy = jest.fn();

jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  const react = require('react');
  const origFindNodeHandle = native.findNodeHandle;
  Object.defineProperty(native, 'findNodeHandle', {
    configurable: true,
    value: (node: any) =>
      typeof node?.__mockTag === 'number'
        ? node.__mockTag
        : origFindNodeHandle(node),
  });
  Object.defineProperty(native, 'TVFocusGuideView', {
    configurable: true,
    value: react.forwardRef((props: any, ref: any) => {
      mockFocusGuideSpy(props);
      return react.createElement(native.View, {...props, ref});
    }),
  });
  return native;
});

jest.mock('../src/lib/tv', () => ({isTV: true}));
jest.mock('../src/lib/tv/constants', () => ({
  isTV: true,
  isAndroidTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => {
    const react = require('react');
    react.useEffect(() => cb(), [cb]);
  },
}));
jest.mock('react-native-reanimated', () => {
  const {View: RNView} = require('react-native');
  return {
    __esModule: true,
    default: {View: RNView},
  };
});
jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: {trigger: jest.fn()},
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, right: 0, bottom: 0, left: 0}),
}));
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#111111',
    error: '#ff5555',
    onPrimary: '#000000',
    onSecondaryContainer: '#eeeeee',
    onSurface: '#ffffff',
    onSurfaceVariant: '#aaaaaa',
    outlineVariant: '#444444',
    primary: '#aabbcc',
    secondaryContainer: '#223344',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
  }),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));
jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});
jest.mock('../src/components/ui/MaterialDialogSurface', () => {
  const react = require('react');
  const {View: RNView} = require('react-native');
  return ({visible, children}: any) =>
    visible ? react.createElement(RNView, {testID: 'dialog'}, children) : null;
});
jest.mock('../src/components/ui/ReorderableDragRow', () => ({
  DragHandle: () => null,
  useReorderableDragHandle: () => ({pan: {}, animatedRowStyle: {}}),
}));
jest.mock('../src/components/tv', () => {
  const react = require('react');
  const {Pressable, View: RNView} = require('react-native');
  let nextTag = 100;
  return {
    TVFocusable: react.forwardRef(({children, ...props}: any, ref: any) => {
      const tagRef = react.useRef(nextTag++);
      react.useEffect(() => {
        const handle = {__mockTag: tagRef.current};
        if (typeof ref === 'function') ref(handle);
        else if (ref) ref.current = handle;
      }, [ref]);
      return react.createElement(
        Pressable,
        {...props, testID: props.testID ?? props.accessibilityLabel},
        typeof children === 'function' ? children({focused: false}) : children,
      );
    }),
    TVFocusGuide: ({children, ...props}: any) => {
      mockFocusGuideSpy(props);
      return react.createElement(RNView, props, children);
    },
  };
});
jest.mock('../src/components/tv/TVFocusGuide', () => {
  const react = require('react');
  const {View: RNView} = require('react-native');
  return {
    TVFocusGuide: (props: any) => {
      mockFocusGuideSpy(props);
      return react.createElement(RNView, props, props.children);
    },
  };
});
jest.mock('../src/components/PlayerControlBar', () => {
  const react = require('react');
  const {View: RNView} = require('react-native');
  return {
    PlayerBottomControlBar: (props: any) => {
      mockBottomBarSpy(props);
      return react.createElement(RNView, {testID: 'preview-bar'});
    },
  };
});
jest.mock('../src/platform/controls', () => ({Host: 'Host', Slider: 'Slider'}));
jest.mock('../src/platform/controlModifiers', () => ({fillMaxWidth: () => ({})}));
jest.mock('../src/lib/externalApps', () => ({
  externalAppKey: (kind: string) => `external-${kind}`,
  getExternalApp: () => 'ask',
  listExternalApps: jest.fn(async () => []),
}));
jest.mock('../src/lib/storage', () => ({
  mainStorage: {setString: jest.fn()},
  settingsStorage: {
    showTabBarLabels: () => true,
    isHapticFeedbackEnabled: () => false,
  },
}));
jest.mock('../src/components/navigation/AnimatedTabIcon', () => ({
  AnimatedTabIcon: 'AnimatedTabIcon',
}));
jest.mock('../src/components/navigation/GlassTabBar', () => ({
  GlassTabBar: 'GlassTabBar',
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

import DropdownField from '../src/components/ui/DropdownField';
import PlayerControlStyleEditor from '../src/components/PlayerControlStyleEditor';
import ExternalAppPreference from '../src/screens/settings/components/ExternalAppPreference';
import NavigationTabRow from '../src/components/settings/NavigationTabRow';
import StreamingTabBar from '../src/components/navigation/StreamingTabBar';
import {defaultPlayerControlStyle} from '../src/lib/player/controlStyle';

describe('TV audit navigation fixes', () => {
  beforeEach(() => {
    mockFocusGuideSpy.mockClear();
    mockBottomBarSpy.mockClear();
  });

  it('uses explicit placeholder and falls back to "Select option" instead of "Select Season" in DropdownField', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <DropdownField
          placeholder="DNS over HTTPS"
          options={[{id: 'cf', label: 'Cloudflare'}]}
          getKey={o => o.id}
          getLabel={o => o.label}
          onChange={jest.fn()}
        />,
      );
    });
    const trigger = tree.root.find(node => typeof node.props.onPress === 'function');
    act(() => trigger.props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain('DNS over HTTPS');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Select Season');
    act(() => tree.unmount());

    act(() => {
      tree = renderer.create(
        <DropdownField
          options={[{id: 'a', label: 'Option A'}]}
          getKey={o => o.id}
          getLabel={o => o.label}
          onChange={jest.fn()}
        />,
      );
    });
    const fallbackTrigger = tree.root.find(
      node => typeof node.props.onPress === 'function',
    );
    act(() => fallbackTrigger.props.onPress());
    expect(JSON.stringify(tree.toJSON())).toContain('Select option');
    expect(JSON.stringify(tree.toJSON())).not.toContain('Select Season');
    act(() => tree.unmount());
  });

  it('disables focus and pointer events on PlayerControlStyleEditor Title preview', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PlayerControlStyleEditor
          value={defaultPlayerControlStyle()}
          color="#aabbcc"
          onChange={jest.fn()}
        />,
      );
    });
    expect(mockBottomBarSpy).toHaveBeenCalledWith(
      expect.objectContaining({interactive: false}),
    );
    const previewContainer = tree.root.find(
      node =>
        node.type === 'View' &&
        node.props.pointerEvents === 'none' &&
        node.props.importantForAccessibility === 'no-hide-descendants' &&
        node.findAllByProps({children: 'Title preview'}).length > 0,
    );
    expect(previewContainer).toBeDefined();
    act(() => tree.unmount());
  });

  it('gives ExternalAppPreference buttons distinct accessibility labels from adjacent switches', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<ExternalAppPreference kind="downloader" />);
    });
    expect(
      tree.root.findByProps({
        accessibilityLabel: 'External downloader app, Ask every time',
      }),
    ).toBeDefined();
    act(() => tree.unmount());

    act(() => {
      tree = renderer.create(<ExternalAppPreference kind="player" />);
    });
    expect(
      tree.root.findByProps({
        accessibilityLabel: 'External player app, Ask every time',
      }),
    ).toBeDefined();
    act(() => tree.unmount());
  });

  it('traps nextFocusRight on Hide Home tab and Settings reorder buttons in NavigationTabRow', () => {
    const shared = {get: () => 0, set: jest.fn()} as any;
    let homeTree!: renderer.ReactTestRenderer;
    act(() => {
      homeTree = renderer.create(
        <NavigationTabRow
          tabId="HomeStack"
          index={0}
          count={6}
          hidden={false}
          rowHeight={shared}
          dragFrom={shared}
          dragY={shared}
          scrollGesture={{} as any}
          onDrop={jest.fn()}
          onDragChange={jest.fn()}
          onMoveUp={jest.fn()}
          onMoveDown={jest.fn()}
          onToggleHidden={jest.fn()}
        />,
      );
    });
    const hideHome = homeTree.root.findByProps({
      accessibilityLabel: 'Hide Home tab',
    });
    expect(typeof hideHome.props.nextFocusRight).toBe('number');
    act(() => homeTree.unmount());

    let settingsTree!: renderer.ReactTestRenderer;
    act(() => {
      settingsTree = renderer.create(
        <NavigationTabRow
          tabId="SettingsStack"
          index={5}
          count={6}
          hidden={false}
          rowHeight={shared}
          dragFrom={shared}
          dragY={shared}
          scrollGesture={{} as any}
          onDrop={jest.fn()}
          onDragChange={jest.fn()}
          onMoveUp={jest.fn()}
          onMoveDown={jest.fn()}
          onToggleHidden={jest.fn()}
        />,
      );
    });
    const moveSettingsUp = settingsTree.root.findByProps({
      accessibilityLabel: 'Move Settings up',
    });
    expect(typeof moveSettingsUp.props.nextFocusRight).toBe('number');
    act(() => settingsTree.unmount());
  });

  it('wraps the TV StreamingTabBar rail in TVFocusGuide with destinations pointing to the active tab', () => {
    const routes = [
      {key: 'home', name: 'HomeStack', params: undefined},
      {key: 'library', name: 'WatchListStack', params: undefined},
    ];
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <StreamingTabBar
          state={{index: 1, routes} as any}
          descriptors={{
            home: {options: {title: 'Home'}},
            library: {options: {title: 'Library'}},
          } as any}
          navigation={{
            emit: jest.fn(() => ({defaultPrevented: false})),
            navigate: jest.fn(),
          } as any}
          insets={{top: 0, right: 0, bottom: 0, left: 0}}
        />,
      );
    });
    const lastGuideProps = mockFocusGuideSpy.mock.calls.at(-1)?.[0];
    expect(lastGuideProps?.destinations).toHaveLength(1);
    expect(typeof lastGuideProps.destinations[0].current?.__mockTag).toBe(
      'number',
    );
    act(() => tree.unmount());
  });
});
