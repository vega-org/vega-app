jest.mock('react-native-haptic-feedback', () => {
  const trigger = jest.fn();
  return {
    __esModule: true,
    default: {trigger},
    trigger,
  };
});

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: () => true,
  },
}));

let mockIsTV = false;
jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));

jest.mock('../src/components/tv', () => {
  const {View} = require('react-native');
  return {TVFocusable: View, TVFocusGuide: View};
});

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

import {describe, expect, it, beforeEach} from '@jest/globals';
import React from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import renderer, {act} from 'react-test-renderer';
import FullNamePickerModal, {
  resolvePickerPalette,
  type FullNamePickerOption,
} from '../src/components/season/FullNamePickerModal';
import type {MaterialColors} from '../src/theme/colors';
import {buildDetailPalette} from '../src/theme/detailPalette';
import {fallbackPalette, M3PaletteContext} from '../src/theme/M3PaletteContext';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
  isLightHex,
} from '../src/theme/seeds';

const buildThemeColors = (
  seed: string,
  scheme: 'light' | 'dark',
  baseBg: `#${string}`,
): MaterialColors => ({
  ...fallbackPalette,
  ...createCoherentAccentRoles(seed, scheme),
  ...createMinimalSurfaceRoles(scheme, baseBg),
});

describe('resolvePickerPalette', () => {
  const lightMono = buildThemeColors(DEFAULT_SEED, 'light', '#F6F6F8');
  const darkMono = buildThemeColors(DEFAULT_SEED, 'dark', '#000000');
  const darkColored = buildThemeColors('#2196F3', 'dark', '#0D0F13');
  const lightDetail = buildDetailPalette(
    buildThemeColors('#2196F3', 'light', '#F6F6F8'),
    '#2196F3',
  );
  const darkDetail = buildDetailPalette(darkColored, '#2196F3');

  it.each([
    ['Light Detail Palette', lightDetail],
    ['Dark Detail Palette', darkDetail],
    ['Light Monochrome', lightMono],
    ['Dark Monochrome', darkMono],
    ['Dark Colored Seed', darkColored],
  ])('keeps distinct selection surface and contrast-safe text for %s', (_name, colors) => {
    const palette = resolvePickerPalette(colors);

    expect(palette.selectedBg.toLowerCase()).not.toBe(
      palette.cardBg.toLowerCase(),
    );

    if (isLightHex(palette.selectedBg)) {
      expect(isLightHex(palette.selectedText)).toBe(false);
    } else {
      expect(isLightHex(palette.selectedText)).toBe(true);
    }

    if (!isLightHex(colors.background)) {
      expect(isLightHex(palette.selectedBg)).toBe(false);
    }
  });
});

describe('FullNamePickerModal', () => {
  const options: FullNamePickerOption[] = [
    {
      key: 's2-1080p',
      fullTitle: 'Season 2 • 1080p • WEB-DL • H265',
      selected: false,
      badges: ['1080p', 'WEB-DL', 'H265'],
    },
    {
      key: 's2-2160p',
      fullTitle: 'Season 2 • 2160p • WEB-DL • H265',
      selected: true,
      badges: ['2160p', 'WEB-DL', 'H265'],
    },
    {
      key: 's1-1080p',
      fullTitle: 'Season 1 • 1080p • WEB-DL • H264 • AVC',
      selected: false,
    },
  ];

  beforeEach(() => {
    mockIsTV = false;
    (ReactNativeHapticFeedback.trigger as jest.Mock).mockClear();
  });

  it('renders separators, avoids function Pressable style props, enables foreground ripple, and handles selection', () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    const lightDetail = buildDetailPalette(
      buildThemeColors('#2196F3', 'light', '#F6F6F8'),
      '#2196F3',
    );

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={lightDetail}>
          <FullNamePickerModal
            visible
            title="Select Season"
            options={options}
            focusBorderColor="#FFFFFF"
            onSelect={onSelect}
            onClose={onClose}
          />
        </M3PaletteContext.Provider>,
      );
    });

    const separators = tree.root
      .findAllByType(View)
      .filter(node => {
        const flat = StyleSheet.flatten(node.props.style);
        return flat?.height === 1 && flat?.marginHorizontal === 12;
      });
    expect(separators).toHaveLength(options.length - 1);

    const allPressables = tree.root.findAll(
      node =>
        node.type === Pressable ||
        (typeof node.type === 'function' && node.type.name === 'Pressable'),
    );
    expect(allPressables).toHaveLength(options.length + 1);
    for (const pressable of allPressables) {
      expect(typeof pressable.props.style).not.toBe('function');
    }

    const optionPressables = allPressables.filter(
      pressable => pressable.props.accessibilityRole === 'button',
    );
    expect(optionPressables).toHaveLength(options.length);

    for (const pressable of optionPressables) {
      expect(pressable.props.android_ripple).toEqual(
        expect.objectContaining({foreground: true, borderless: false}),
      );
    }

    act(() => {
      optionPressables[2].props.onPress();
    });

    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith(options[2], 2);
    expect(ReactNativeHapticFeedback.trigger).toHaveBeenCalledWith(
      'effectTick',
      expect.any(Object),
    );

    act(() => tree.unmount());
  });
});
