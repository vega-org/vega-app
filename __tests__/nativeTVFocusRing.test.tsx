import React from 'react';
import {StyleSheet, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import TVFocusPressable from '../src/components/tv/TVFocusPressable';
import {TVFocusable} from '../src/components/tv/TVFocusable';
import TVTouchable from '../src/components/tv/TVTouchable';
import MediaPosterCard from '../src/components/MediaPosterCard';

jest.mock('../src/components/tv/NativeTVFocusRing', () => ({
  NativeTVFocusRing: 'VegaTvFocusRing',
  nativeFocusRingAnimated: false,
}));
jest.mock('../src/lib/tv/constants', () => ({
  isTV: true,
  isAndroidTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
}));
jest.mock('../src/lib/tv/performance', () => ({isLowMemoryTV: true}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#abcdef',
}));
jest.mock('../src/lib/tv/useTVNavFocusMemory', () => ({
  useSafeIsNavFocused: () => true,
  useTVNavFocusMemory: () => ({onFocus: jest.fn(), onBlur: jest.fn()}),
}));
jest.mock('@react-navigation/native', () => ({
  NavigationContext: require('react').createContext(null),
}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {
    View: 'AnimatedView',
    createAnimatedComponent: (component: any) => component,
  },
  Easing: {bezier: () => (t: number) => t, out: (fn: any) => fn, ease: (t: number) => t},
  ReduceMotion: {System: 'system'},
  useReducedMotion: () => false,
  useSharedValue: (initial: number) => ({value: initial, get: () => initial, set: jest.fn()}),
  useAnimatedStyle: (fn: () => any) => fn(),
  withSpring: (v: number) => v,
  withTiming: (v: number) => v,
}));
jest.mock('../src/components/PosterCornerTag', () => ({PosterCornerTag: 'Tag'}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/components/ui/Text', () => 'Text');
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));

it.each(['toolbar', 'poster', 'focusable', 'touchable'])(
  'keeps the native %s ring mounted without React focus commits',
  kind => {
    const onFocus = jest.fn();
    const onPress = jest.fn();
    const commit = jest.fn();
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <React.Profiler id={kind} onRender={commit}>
          {kind === 'toolbar' ? (
            <TVFocusPressable onFocus={onFocus} onPress={onPress} focusScale={1.08}>
              <View />
            </TVFocusPressable>
          ) : kind === 'poster' ? (
            <MediaPosterCard title="Example" width={124} onFocus={onFocus} onPress={onPress} />
          ) : kind === 'focusable' ? (
            <TVFocusable onFocus={onFocus} onPress={onPress} focusScale={1.04} borderRadius={10}>
              <View />
            </TVFocusable>
          ) : (
            <TVTouchable onFocus={onFocus} onPress={onPress} focusScale={1.07} focusBorderRadius={12}>
              <View />
            </TVTouchable>
          )}
        </React.Profiler>,
      );
    });
    try {
      const button = tree.root
        .findAll(
          node =>
            typeof node.props.onFocus === 'function' &&
            typeof node.props.onPress === 'function',
        )
        .pop()!;
      const ring = button.findByType('VegaTvFocusRing' as any);
      expect(ring.props).toMatchObject({
        pointerEvents: 'none',
        ringColor: kind === 'touchable' ? '#FFFFFF' : '#abcdef',
        focusScale:
          kind === 'toolbar'
            ? 1.08
            : kind === 'poster'
              ? 1.05
              : kind === 'focusable'
                ? 1.04
                : 1.07,
        animateFocus: false,
      });
      commit.mockClear();
      act(() => button.props.onFocus({}));
      act(() => button.props.onPress({}));
      act(() => button.props.onBlur?.({}));
      expect(onFocus).toHaveBeenCalledTimes(1);
      expect(onPress).toHaveBeenCalledTimes(1);
      expect(commit).not.toHaveBeenCalled();
    } finally {
      act(() => tree.unmount());
    }
  },
);

it('falls back to JS TVFocusable when focusedStyle or render-prop children are passed', () => {
  let treeFocused!: renderer.ReactTestRenderer;
  let treeFn!: renderer.ReactTestRenderer;
  act(() => {
    treeFocused = renderer.create(
      <TVFocusable testID="styled" focusedStyle={{opacity: 0.9}} onPress={jest.fn()}>
        <View />
      </TVFocusable>,
    );
    treeFn = renderer.create(
      <TVFocusable testID="fn" onPress={jest.fn()}>
        {({focused}) => <View testID={focused ? 'child-on' : 'child-off'} />}
      </TVFocusable>,
    );
  });
  try {
    expect(treeFocused.root.findAllByType('VegaTvFocusRing' as any)).toHaveLength(0);
    expect(treeFn.root.findAllByType('VegaTvFocusRing' as any)).toHaveLength(0);
    const fnButton = treeFn.root
      .findAll(
        node =>
          typeof node.props.onFocus === 'function' &&
          typeof node.props.onPress === 'function',
      )
      .pop()!;
    act(() => fnButton.props.onFocus());
    expect(treeFn.root.findByProps({testID: 'child-on'})).toBeTruthy();
  } finally {
    act(() => {
      treeFocused.unmount();
      treeFn.unmount();
    });
  }
});

it('keeps TVTouchable focusable while disabled and focused', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <TVTouchable testID="touch" disabled={false} onPress={jest.fn()}>
        <View />
      </TVTouchable>,
    );
  });
  const btn = () =>
    tree.root
      .findAllByProps({testID: 'touch'})
      .find(node => typeof node.props.onFocus === 'function')!;
  try {
    act(() => btn().props.onFocus({}));
    act(() => {
      tree.update(
        <TVTouchable testID="touch" disabled={true} onPress={jest.fn()}>
          <View />
        </TVTouchable>,
      );
    });
    expect(btn().props.focusable).toBe(true);
    expect(btn().props.disabled).toBe(false);
    expect(btn().props.onPress).toBeUndefined();
    act(() => btn().props.onBlur({}));
    expect(btn().props.focusable).toBe(false);
    expect(btn().props.disabled).toBe(true);
    expect(StyleSheet.flatten(btn().props.style)).toBeUndefined();
  } finally {
    act(() => tree.unmount());
  }
});
