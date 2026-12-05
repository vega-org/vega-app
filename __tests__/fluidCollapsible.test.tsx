import React from 'react';
import renderer, {act} from 'react-test-renderer';
import {Text, View} from 'react-native';

jest.mock('react-native-reanimated', () => {
  const ReactModule = require('react');
  const {View: RNView} = require('react-native');
  return {
    __esModule: true,
    default: {
      View: RNView,
    },
    useSharedValue: (initial: number) =>
      ReactModule.useRef({value: initial}).current,
    useAnimatedStyle: (fn: () => unknown) => fn(),
    useReducedMotion: () => false,
    withTiming: jest.fn(
      (value: number, _config?: unknown, cb?: (finished?: boolean) => void) => {
        cb?.(true);
        return value;
      },
    ),
    runOnJS: (fn: () => void) => fn,
    Easing: {
      cubic: (value: number) => value,
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
    },
  };
});

import FluidCollapsible from '../src/components/ui/FluidCollapsible';

describe('FluidCollapsible', () => {
  it('mounts content on expand and unmounts after collapse settles', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <FluidCollapsible expanded={false}>
          <Text>Parts details</Text>
        </FluidCollapsible>,
      );
    });
    expect(tree.root.findAllByType(Text)).toHaveLength(0);

    act(() => {
      tree.update(
        <FluidCollapsible expanded={true}>
          <Text>Parts details</Text>
        </FluidCollapsible>,
      );
    });
    expect(tree.root.findAllByType(Text)).toHaveLength(1);

    const measurer = tree.root
      .findAllByType(View)
      .find(node => typeof node.props.onLayout === 'function');
    act(() => {
      measurer?.props.onLayout({nativeEvent: {layout: {height: 164}}});
    });

    act(() => {
      tree.update(
        <FluidCollapsible expanded={false}>
          <Text>Parts details</Text>
        </FluidCollapsible>,
      );
    });
    expect(tree.root.findAllByType(Text)).toHaveLength(0);
    act(() => tree.unmount());
  });
});
