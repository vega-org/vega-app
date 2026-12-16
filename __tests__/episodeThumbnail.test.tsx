jest.mock('@expo/vector-icons/Ionicons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('Ionicons', props);
});

jest.mock('../src/lib/tv', () => ({isTV: false}));

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

import {describe, expect, it} from '@jest/globals';
import React from 'react';
import {Image, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import EpisodeRowContent from '../src/components/EpisodeRowContent';
import EpisodeThumbnail from '../src/components/EpisodeThumbnail';
import {fallbackPalette, M3PaletteContext} from '../src/theme/M3PaletteContext';

describe('EpisodeThumbnail and EpisodeRowContent', () => {
  it('renders 88x56 image with subtle play pill when episode still is present', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <EpisodeThumbnail
            uri="https://example.com/ep1.jpg"
            fallbackUri="https://example.com/show.jpg"
            accentColor="#8AB4F8"
          />
        </M3PaletteContext.Provider>,
      );
    });

    const image = tree.root.findByType(Image);
    expect(image.props.source).toEqual({uri: 'https://example.com/ep1.jpg'});
    expect(image.props.blurRadius).toBeUndefined();
    const container = tree.root.findAllByType(View)[0];
    expect(container.props.style.width).toBe(88);
    expect(container.props.style.height).toBe(56);
    expect(container.props.style.borderRadius).toBe(8);
    expect(tree.root.findByType('Ionicons' as any).props.name).toBe('play');
  });

  it('renders blurred dimmed show backdrop in mixed season when episode still is missing or fails', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <EpisodeThumbnail
            uri="https://example.com/broken.jpg"
            fallbackUri="https://example.com/show.jpg"
            accentColor="#8AB4F8"
          />
        </M3PaletteContext.Provider>,
      );
    });

    act(() => {
      tree.root.findByType(Image).props.onError();
    });

    const fallbackImage = tree.root.findByType(Image);
    expect(fallbackImage.props.source).toEqual({
      uri: 'https://example.com/show.jpg',
    });
    expect(fallbackImage.props.blurRadius).toBe(8);
    const container = tree.root.findAllByType(View)[0];
    expect(container.props.style.width).toBe(88);
    expect(container.props.style.height).toBe(56);
  });

  it('renders 38x38 compact play tile when season or movie has zero thumbnails', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <EpisodeRowContent
            title="1080p WEB-DL"
            fallbackImage="https://example.com/show.jpg"
            compactThumbnail
            accentColor="#8AB4F8"
            textColor="#FFFFFF"
            mutedTextColor="#AAAAAA"
          />
        </M3PaletteContext.Provider>,
      );
    });

    expect(tree.root.findAllByType(Image)).toHaveLength(0);
    const thumb = tree.root.findByType(EpisodeThumbnail);
    expect(thumb.props.compact).toBe(true);
    const tile = thumb.findAllByType(View)[0];
    expect(tile.props.style.width).toBe(38);
    expect(tile.props.style.height).toBe(38);
    expect(tile.props.style.borderRadius).toBe(10);
  });

  it('transitions from empty placeholder to explicit 88x56 image when async local thumbnail resolves', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <EpisodeThumbnail accentColor="#8AB4F8" />
        </M3PaletteContext.Provider>,
      );
    });

    expect(tree.root.findAllByType(Image)).toHaveLength(0);
    expect(tree.root.findByType('Ionicons' as any).props.name).toBe('play');

    act(() => {
      tree.update(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <EpisodeThumbnail
            uri="file:///data/user/0/com.vega/cache/video-thumbnails/sample.jpg"
            accentColor="#8AB4F8"
          />
        </M3PaletteContext.Provider>,
      );
    });

    const image = tree.root.findByType(Image);
    expect(image.props.source).toEqual({
      uri: 'file:///data/user/0/com.vega/cache/video-thumbnails/sample.jpg',
    });
    expect(image.props.style).toEqual({height: 56, width: 88});
    expect(tree.root.findByType('Ionicons' as any).props.name).toBe('play');
  });
});
