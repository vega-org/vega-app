import React from 'react';
import {View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import TVFocusPressable from '../src/components/tv/TVFocusPressable';
import MediaPosterCard from '../src/components/MediaPosterCard';

jest.mock('../src/components/tv/NativeTVFocusRing', () => ({
  NativeTVFocusRing: 'VegaTvFocusRing',
}));
jest.mock('../src/lib/tv/constants', () => ({isTV: true, isAndroidTV: true}));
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
jest.mock('react-native-reanimated', () => ({useReducedMotion: () => false}));
jest.mock('../src/components/PosterCornerTag', () => ({PosterCornerTag: 'Tag'}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/components/ui/Text', () => 'Text');
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));

it.each(['toolbar', 'poster'])('keeps the native %s ring mounted without React focus commits', kind => {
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
        ) : (
          <MediaPosterCard title="Example" width={124} onFocus={onFocus} onPress={onPress} />
        )}
      </React.Profiler>,
    );
  });
  try {
    const button = tree.root.findAll(node =>
      typeof node.props.onFocus === 'function' && typeof node.props.onPress === 'function',
    ).pop()!;
    const ring = button.findByType('VegaTvFocusRing' as any);
    expect(ring.props).toMatchObject({
      pointerEvents: 'none',
      ringColor: '#abcdef',
      focusScale: kind === 'toolbar' ? 1.08 : 1.05,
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
});
