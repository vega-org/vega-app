import React from 'react';
import {Animated} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import AnimatedHourglass from '../src/components/AnimatedHourglass';

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
}));

it('renders and manages native-driver loop animations cleanly without Reanimated', () => {
  const stopFns = [jest.fn(), jest.fn()];
  const startFns = [jest.fn(), jest.fn()];
  let callIndex = 0;
  const loopSpy = jest.spyOn(Animated, 'loop').mockImplementation(() => {
    const idx = callIndex++ % 2;
    return {
      start: startFns[idx],
      stop: stopFns[idx],
      reset: jest.fn(),
    } as any;
  });
  const timingSpy = jest.spyOn(Animated, 'timing');

  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(
      <AnimatedHourglass sandColor="#aabbcc" frameColor="#ffffff" size={80} />,
    );
  });

  expect(tree.root.findAllByType('Svg' as any)).toHaveLength(3);
  expect(timingSpy).toHaveBeenCalledWith(
    expect.any(Animated.Value),
    expect.objectContaining({useNativeDriver: true, toValue: 1, duration: 2600}),
  );
  expect(timingSpy).toHaveBeenCalledWith(
    expect.any(Animated.Value),
    expect.objectContaining({useNativeDriver: true, duration: 340}),
  );
  expect(startFns[0]).toHaveBeenCalledTimes(1);
  expect(startFns[1]).toHaveBeenCalledTimes(1);

  act(() => {
    tree.unmount();
  });

  expect(stopFns[0]).toHaveBeenCalledTimes(1);
  expect(stopFns[1]).toHaveBeenCalledTimes(1);

  loopSpy.mockRestore();
  timingSpy.mockRestore();
});
