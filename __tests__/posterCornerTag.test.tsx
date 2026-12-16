jest.mock('expo-blur', () => ({BlurView: 'BlurView'}));

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

import {describe, expect, it} from '@jest/globals';
import React from 'react';
import {Text, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {
  getCornerTagMetrics,
  PosterCornerTag,
} from '../src/components/PosterCornerTag';

describe('PosterCornerTag', () => {
  it('scales typography, padding, inset, and maxWidth proportionally to poster width', () => {
    const small = getCornerTagMetrics(70, 10);
    const medium = getCornerTagMetrics(115, 10);
    const large = getCornerTagMetrics(140, 10);

    expect(small.fontSize).toBeLessThan(medium.fontSize);
    expect(medium.fontSize).toBeLessThanOrEqual(large.fontSize);
    expect(small.paddingHorizontal).toBeLessThan(medium.paddingHorizontal);
    expect(small.maxWidth).toBe(70 - small.inset * 2);
    expect(medium.maxWidth).toBe(115 - medium.inset * 2);
  });

  it('renders single-line uppercase tag bounded to poster width and omits blank tags', () => {
    let emptyTree!: renderer.ReactTestRenderer;
    act(() => {
      emptyTree = renderer.create(
        <PosterCornerTag tag="   " posterWidth={70} />,
      );
    });
    expect(emptyTree.toJSON()).toBeNull();

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PosterCornerTag tag="vegamovies" posterWidth={70} />,
      );
    });

    const container = tree.root.findByType(View);
    const text = tree.root.findByType(Text);
    const metrics = getCornerTagMetrics(70, 10);

    expect(container.props.style.maxWidth).toBe(metrics.maxWidth);
    expect(text.props.numberOfLines).toBe(1);
    expect(text.props.ellipsizeMode).toBe('tail');
    expect(text.props.style.fontSize).toBe(metrics.fontSize);
    expect(text.props.children).toBe('VEGAMOVIES');
  });
});
