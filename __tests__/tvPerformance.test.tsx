import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {StyleSheet, View} from 'react-native';
import {TVFocusable} from '../src/components/tv/TVFocusable';
import TVFocusPressable from '../src/components/tv/TVFocusPressable';
import {tvScrollAnimationEnabled} from '../src/lib/tv/performance';
import {useTVFocusAnimation} from '../src/lib/tv/useTVFocusAnimation';

jest.mock('../src/lib/tv/constants', () => ({
  isTV: true,
  isAndroidTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
}));
jest.mock('../src/lib/deviceMemoryInfo', () => ({getTotalRamMB: () => 1536}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#abcdef',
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
  NavigationContext: require('react').createContext(null),
}));
// Static feedback must work without creating any Reanimated nodes.
jest.mock('react-native-reanimated', () => ({useReducedMotion: () => false}));

it('uses immediate focus styles for TV player buttons and grid cards', () => {
  let feedback!: ReturnType<typeof useTVFocusAnimation>;
  function Button() {
    feedback = useTVFocusAnimation({focusScale: 1.06});
    return null;
  }
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<Button />);
  });
  try {
    act(() => feedback.handleFocus());
    expect(feedback.scale).toBe(1.06);
    expect(feedback.borderOpacity).toBe(1);
    act(() => feedback.handleBlur());
    expect(feedback.scale).toBe(1);
    expect(feedback.borderOpacity).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});

it('moves immediately on a low-memory Android TV and paints focus without a spring', () => {
  expect(tvScrollAnimationEnabled).toBe(false);
  const onPress = jest.fn();
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <TVFocusable testID="button" onPress={onPress} focusScale={1.08}>
        <View />
      </TVFocusable>,
    );
  });
  const button = () => tree.root.findAllByProps({testID: 'button'})
    .find(node => typeof node.props.onFocus === 'function' && node.props.style)!;
  const ring = () => tree.root.findAllByType(View)
    .map(node => StyleSheet.flatten(node.props.style))
    .find(style => style?.borderColor === '#abcdef');
  try {
    expect(ring()?.opacity).toBe(0);
    act(() => button().props.onFocus());
    expect(ring()?.opacity).toBe(1);
    expect(StyleSheet.flatten(button().props.style).transform).toEqual([{scale: 1.08}]);
    expect(StyleSheet.flatten(button().props.style).zIndex).toBeUndefined();
    act(() => button().props.onPress());
    expect(onPress).toHaveBeenCalledTimes(1);
    act(() => button().props.onBlur());
    expect(ring()?.opacity).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});

it('toggles scale and border ring on TVFocusPressable without zIndex reordering on low-memory TV', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <TVFocusPressable testID="pressable" focusScale={1.06}>
        <View />
      </TVFocusPressable>,
    );
  });
  const button = () => tree.root.findAllByProps({testID: 'pressable'})
    .find(node => typeof node.props.onFocus === 'function' && node.props.style)!;
  const ring = () => tree.root.findAllByType(View)
    .map(node => StyleSheet.flatten(node.props.style))
    .find(style => style?.borderColor === '#abcdef');
  try {
    expect(ring()?.opacity).toBe(0);
    act(() => button().props.onFocus());
    expect(ring()?.opacity).toBe(1);
    expect(StyleSheet.flatten(button().props.style).transform).toEqual([{scale: 1.06}]);
    expect(StyleSheet.flatten(button().props.style).zIndex).toBeUndefined();
    act(() => button().props.onBlur());
    expect(ring()?.opacity).toBe(0);
  } finally {
    act(() => tree.unmount());
  }
});
