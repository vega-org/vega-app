import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Modal, UIManager, View} from 'react-native';

const mockWithSpring = jest.fn((target: number) => target);
const mockWithTiming = jest.fn((target: number) => target);

const mockFocusGuideSpy = jest.fn();

jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  const react = require('react');
  const OrigTVFocusGuideView = native.TVFocusGuideView;
  Object.defineProperty(native, 'TVFocusGuideView', {
    configurable: true,
    value: react.forwardRef((props: any, ref: any) => {
      mockFocusGuideSpy(props);
      return react.createElement(OrigTVFocusGuideView || native.View, {...props, ref});
    }),
  });
  return native;
});

jest.mock('react-native-reanimated', () => {
  const {Pressable: RNPressable, View: RNView} = require('react-native');
  return {
    __esModule: true,
    default: {
      View: RNView,
      createAnimatedComponent: (comp: unknown) => comp ?? RNPressable,
    },
    Easing: {
      out: (fn: unknown) => fn,
      ease: (v: number) => v,
      bezier: () => (v: number) => v,
    },
    ReduceMotion: {System: 'system'},
    useReducedMotion: () => false,
    useSharedValue: (initial: number) => {
      let current = initial;
      return {
        get: () => current,
        set: (next: number) => {
          current = next;
        },
      };
    },
    useAnimatedStyle: (fn: () => object) => fn(),
    withSpring: (target: number, config?: unknown) =>
      mockWithSpring(target, config),
    withTiming: (target: number, config?: unknown) =>
      mockWithTiming(target, config),
  };
});

jest.mock('../src/lib/tv/constants', () => ({
  isTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
  TV_FOCUS_ANIMATION_DURATION: 150,
}));

jest.mock('../src/lib/tv', () => ({
  isTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
  TV_FOCUS_ANIMATION_DURATION: 150,
}));

jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: (override?: string) => override || '#A8C7FA',
}));

jest.mock('../src/lib/tv/useTVNavFocusMemory', () => ({
  useSafeIsNavFocused: () => true,
  useTVNavFocusMemory: ({hasTVPreferredFocus}: {hasTVPreferredFocus?: boolean}) => ({
    preferredFocus: Boolean(hasTVPreferredFocus),
    onFocus: jest.fn(),
    onBlur: jest.fn(),
  }),
}));

jest.mock('@react-navigation/native', () => ({
  NavigationContext: require('react').createContext({isFocused: () => true}),
  useIsFocused: () => true,
}));

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#111111',
    error: '#FF5555',
    onError: '#FFFFFF',
    onPrimary: '#000000',
    onSurface: '#FFFFFF',
    onSurfaceVariant: '#BBBBBB',
    outlineVariant: '#333333',
    primary: '#A8C7FA',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#2C2C2C',
  }),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));

jest.mock('@expo/ui/jetpack-compose', () => ({
  BasicAlertDialog: 'BasicAlertDialog',
  Host: 'Host',
  RNHostView: 'RNHostView',
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: 'MaterialCommunityIcons',
  MaterialIcons: 'MaterialIcons',
  Ionicons: 'Ionicons',
  FontAwesome6: 'FontAwesome6',
  Feather: 'Feather',
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('react-native-markdown-display', () => ({
  __esModule: true,
  default: 'Markdown',
  MarkdownIt: jest.fn(() => ({})),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: ({children, ...props}: any) =>
    require('react').createElement(require('react-native').View, props, children),
}));
jest.mock('../src/lib/services/imdbSuggestions', () => ({
  fetchIMDbSuggestions: jest.fn(async () => []),
}));
jest.mock('../src/lib/utils/helpers', () => ({
  sanitizeSearchQuery: (text: string) => text.trim(),
}));
jest.mock('../src/components/search/SearchSuggestions', () => 'SearchSuggestions');
jest.mock('../src/components/ui/SearchField', () => {
  const ReactMock = require('react');
  return {
    __esModule: true,
    default: ReactMock.forwardRef((props: any, ref: any) => {
      ReactMock.useImperativeHandle(ref, () => ({
        focus: jest.fn(),
        blur: jest.fn(),
        getNodeHandle: () => null,
      }));
      return ReactMock.createElement('SearchField', props);
    }),
  };
});

import {TVFocusable} from '../src/components/tv/TVFocusable';
import MaterialDialogSurface from '../src/components/ui/MaterialDialogSurface';
import AppDialogModal from '../src/components/AppDialogModal';
import PlayerMoreMenu from '../src/components/PlayerMoreMenu';
import SearchDialog from '../src/components/SearchDialog';

describe('TV UX and navigation fixes', () => {
  beforeEach(() => {
    mockWithSpring.mockClear();
    mockWithTiming.mockClear();
    mockFocusGuideSpy.mockClear();
  });

  it('TVFocusable animates requested focusScale on focus and keeps the focus ring mounted across blur', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <TVFocusable testID="tv-focusable-btn" focusScale={1.08} borderRadius={16}>
          <View />
        </TVFocusable>,
      );
    });

    const pressable = tree.root
      .findAllByProps({testID: 'tv-focusable-btn'})
      .find(node => typeof node.props.onFocus === 'function')!;
    act(() => pressable.props.onFocus());
    expect(mockWithSpring).toHaveBeenCalledWith(
      1.08,
      expect.objectContaining({dampingRatio: 1}),
    );
    expect(mockWithTiming).toHaveBeenCalledWith(1, expect.any(Object));

    mockWithSpring.mockClear();
    mockWithTiming.mockClear();
    act(() => pressable.props.onBlur());
    expect(mockWithSpring).toHaveBeenCalledWith(1, expect.any(Object));
    expect(mockWithTiming).toHaveBeenCalledWith(0, expect.any(Object));
    act(() => tree.unmount());
  });

  it('MaterialDialogSurface falls back cleanly to dispatchViewManagerCommand when TVFocusGuideView lacks requestTVFocus', () => {
    const native = require('react-native');
    const findNodeSpy = jest
      .spyOn(native, 'findNodeHandle')
      .mockReturnValue(99);
    const dispatchSpy = jest
      .spyOn(UIManager, 'dispatchViewManagerCommand')
      .mockImplementation(jest.fn());

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <MaterialDialogSurface visible onDismiss={jest.fn()}>
          <View />
        </MaterialDialogSurface>,
      );
    });

    expect(() =>
      act(() => tree.root.findByType(Modal).props.onShow()),
    ).not.toThrow();
    expect(dispatchSpy).toHaveBeenCalledWith(99, 'requestTVFocus', []);
    act(() => tree.unmount());
    findNodeSpy.mockRestore();
    dispatchSpy.mockRestore();
  });

  it('AppDialogModal traps focus inside the dialog on TV', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <AppDialogModal
          visible
          title="Confirm"
          message="Are you sure?"
          primary="#A8C7FA"
          onDismiss={jest.fn()}
          actions={[{label: 'OK', variant: 'primary'}]}
        />,
      );
    });

    const trapGuide = mockFocusGuideSpy.mock.calls
      .map(call => call[0])
      .find(
        props =>
          props.trapFocusUp &&
          props.trapFocusDown &&
          props.trapFocusLeft &&
          props.trapFocusRight,
      );
    expect(trapGuide).toBeDefined();
    act(() => tree.unmount());
  });

  it('PlayerMoreMenu closes before invoking control actions on TV so modal transitions do not collide', () => {
    jest.useFakeTimers();
    const calls: string[] = [];
    const onClose = jest.fn(() => calls.push('close'));
    const onControlPress = jest.fn(() => calls.push('action'));

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PlayerMoreMenu
          color="#A8C7FA"
          appearance={{scale: 1, labels: 'full'} as any}
          onClose={onClose}
          controls={[
            {
              id: 'audio',
              title: 'Audio',
              label: 'English',
              icon: 'waveform',
              visible: true,
              onPress: onControlPress,
            },
          ]}
        />,
      );
    });

    const row = tree.root.findByProps({accessibilityLabel: 'Audio, English'});
    act(() => row.props.onPress());
    expect(calls).toEqual(['close']);

    act(() => jest.advanceTimersByTime(60));
    expect(calls).toEqual(['close', 'action']);

    act(() => tree.unmount());
    jest.useRealTimers();
  });

  it('SearchDialog traps focus on TV and assigns preferred focus only to SearchField', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <SearchDialog
          placeholder="Search movies..."
          onSearch={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });

    const trapGuide = mockFocusGuideSpy.mock.calls
      .map(call => call[0])
      .find(
        props =>
          props.autoFocus &&
          props.trapFocusUp &&
          props.trapFocusDown &&
          props.trapFocusLeft &&
          props.trapFocusRight,
      );
    expect(trapGuide).toBeDefined();

    const closeButton = tree.root
      .findAllByProps({accessibilityLabel: 'Close search'})
      .find(node => typeof node.props.onPress === 'function')!;
    expect(closeButton.props.hasTVPreferredFocus).toBe(false);

    const searchField = tree.root.findByType('SearchField' as any);
    expect(searchField.props.hasTVPreferredFocus).toBe(true);

    act(() => tree.unmount());
  });
});
