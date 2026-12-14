jest.mock('../src/components/ui/SettingsSliderRow', () => () => null);
jest.mock('../src/lib/zustand/navigationPreferencesStore', () => {
  const state = {glassTabBar: true};
  const store = (selector: (s: typeof state) => unknown) => selector(state);
  return {__esModule: true, default: store};
});
jest.mock('../src/lib/zustand/themeStore', () => {
  const mockState = {
    source: 'custom' as 'wallpaper' | 'custom',
    primary: '#FFFFFF',
    isCustom: true,
    mode: 'dark' as 'system' | 'dark' | 'light',
    backgroundStyle: 'default' as string,
    ambientFluidInfoOnly: false,
    setSource: jest.fn(),
    setPrimary: jest.fn(),
    setCustom: jest.fn(),
    setMode: jest.fn(),
    setBackgroundStyle: jest.fn(),
    setAmbientFluidInfoOnly: jest.fn(),
  };
  const hook = (selector: (state: typeof mockState) => unknown) =>
    selector(mockState);
  hook.getState = () => mockState;
  return {__esModule: true, default: hook};
});

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    getLauncherIcon: () => 'white',
    setLauncherIcon: jest.fn(),
    isDynamicInfoAccentEnabled: () => false,
    setDynamicInfoAccentEnabled: jest.fn(),
    isHapticFeedbackEnabled: () => true,
  },
}));

jest.mock('../src/lib/storage/SettingsStorage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: () => false,
  },
}));

jest.mock('../src/lib/launcherIcon', () => ({
  setLauncherIcon: jest.fn(async () => undefined),
}));

jest.mock('../src/platform/feedback', () => ({
  Toast: {show: jest.fn(), SHORT: 0, LONG: 1},
}));

jest.mock('../src/platform/materialColors', () => ({
  isDynamicColorAvailable: true,
}));

jest.mock('react-native-haptic-feedback', () => {
  const trigger = jest.fn();
  return {__esModule: true, default: {trigger}, trigger};
});

jest.mock('react-native-linear-gradient', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('LinearGradient', props);
});

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('MaterialCommunityIcons', props);
});

jest.mock('../src/components/ui/SettingsSearchTarget', () => ({
  SettingsSearchAnchor: ({children}: {children: unknown}) => children,
}));

jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});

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

import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {Platform, Pressable, StyleSheet, Switch, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import useThemeStore from '../src/lib/zustand/themeStore';
import AppearancePreference from '../src/screens/settings/components/AppearancePreference';
import {THEME_BACKGROUND_PRESETS} from '../src/theme/backgrounds';
import type {MaterialColors} from '../src/theme/colors';
import {fallbackPalette, M3PaletteContext} from '../src/theme/M3PaletteContext';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
  M3_SEEDS,
} from '../src/theme/seeds';

const buildPalette = (
  scheme: 'dark' | 'light',
  seed: string,
  baseBg: `#${string}`,
): MaterialColors => ({
  ...fallbackPalette,
  ...createCoherentAccentRoles(seed, scheme),
  ...createMinimalSurfaceRoles(scheme, baseBg),
});

const isPressableFiber = (node: renderer.ReactTestInstance) =>
  node.type === Pressable ||
  (typeof node.type === 'function' && node.type.name === 'Pressable');

const findPressableByTestId = (
  tree: renderer.ReactTestRenderer,
  testID: string,
) =>
  tree.root.find(
    node => isPressableFiber(node) && node.props.testID === testID,
  );

describe('AppearancePreference', () => {
  beforeEach(() => {
    mockIsTV = false;
    Object.defineProperty(Platform, 'OS', {value: 'android', configurable: true});

    const state = useThemeStore.getState();
    state.source = 'custom';
    state.primary = DEFAULT_SEED;
    state.mode = 'dark';
    state.backgroundStyle = 'default';
    state.ambientFluidInfoOnly = false;
    (state.setMode as jest.Mock).mockClear();
    (state.setBackgroundStyle as jest.Mock).mockClear();
    (state.setAmbientFluidInfoOnly as jest.Mock).mockClear();
    (state.setPrimary as jest.Mock).mockClear();
    (state.setSource as jest.Mock).mockClear();
  });

  it('renders all modes, background presets, and accent seeds in Dark Mode with contrast-safe White checkmark and zero function Pressable styles', () => {
    const darkMono = buildPalette('dark', DEFAULT_SEED, '#000000');

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={darkMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });

    const pressables = tree.root.findAll(isPressableFiber);
    expect(pressables.length).toBeGreaterThan(0);
    for (const pressable of pressables) {
      expect(typeof pressable.props.style).not.toBe('function');
    }

    for (const view of tree.root.findAllByType(View)) {
      expect(StyleSheet.flatten(view.props.style)?.flexWrap).not.toBe('wrap');
    }

    for (const [testID, expectedMode] of [
      ['theme-mode-system', 'system'],
      ['theme-mode-dark', 'dark'],
      ['theme-mode-light', 'light'],
    ] as const) {
      act(() => {
        findPressableByTestId(tree, testID).props.onPress();
      });
      expect(useThemeStore.getState().setMode).toHaveBeenCalledWith(
        expectedMode,
      );
    }

    for (const preset of THEME_BACKGROUND_PRESETS) {
      act(() => {
        findPressableByTestId(
          tree,
          `background-style-${preset.id}`,
        ).props.onPress();
      });
      expect(useThemeStore.getState().setBackgroundStyle).toHaveBeenCalledWith(
        preset.id,
      );
    }

    for (const seed of M3_SEEDS) {
      act(() => {
        findPressableByTestId(tree, `accent-seed-${seed.name}`).props.onPress();
      });
      expect(useThemeStore.getState().setPrimary).toHaveBeenCalledWith(
        seed.color,
      );
    }

    const whiteSeedPressable = findPressableByTestId(tree, 'accent-seed-White');
    const whiteCheck = whiteSeedPressable.find(
      node =>
        node.type === ('MaterialCommunityIcons' as any) &&
        node.props.name === 'check',
    );
    expect(whiteCheck.props.color).toBe('#17100F');
    expect(whiteCheck.props.color).not.toBe('#FFFFFF');

    act(() => tree.unmount());
  });

  it('renders cleanly in Light Mode and keeps high-contrast White swatch check', () => {
    const state = useThemeStore.getState();
    state.mode = 'light';
    state.backgroundStyle = 'velvet';
    state.primary = DEFAULT_SEED;
    const lightMono = buildPalette('light', DEFAULT_SEED, '#F6F6F8');

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={lightMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });

    const whiteSeedPressable = findPressableByTestId(tree, 'accent-seed-White');
    const whiteCheck = whiteSeedPressable.find(
      node =>
        node.type === ('MaterialCommunityIcons' as any) &&
        node.props.name === 'check',
    );
    expect(whiteCheck.props.color).toBe('#17100F');

    const serialized = JSON.stringify(tree.toJSON());
    expect(serialized).toContain('Theme');
    expect(serialized).toContain('Theme mode');
    expect(serialized).toContain('Background style');
    expect(serialized).toContain('Ambient fluid only on info page');
    expect(serialized).toContain('Accent color');
    expect(serialized).toContain('Launcher icon');
    expect(serialized).toContain('Dynamic info accent');

    act(() => tree.unmount());
  });

  it('toggles ambient fluid info-only mode and clears it only when switching to app-wide Ambient Fluid', () => {
    const state = useThemeStore.getState();
    const darkMono = buildPalette('dark', DEFAULT_SEED, '#000000');

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={darkMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });

    const infoOnlySwitch = tree.root.find(
      node =>
        node.type === Switch &&
        node.props.accessibilityLabel === 'Ambient fluid only on info page',
    );
    act(() => {
      infoOnlySwitch.props.onValueChange(true);
    });
    expect(state.setAmbientFluidInfoOnly).toHaveBeenCalledWith(true);

    act(() => tree.unmount());

    state.ambientFluidInfoOnly = true;
    state.backgroundStyle = 'default';
    (state.setAmbientFluidInfoOnly as jest.Mock).mockClear();
    (state.setBackgroundStyle as jest.Mock).mockClear();

    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={darkMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });

    act(() => {
      findPressableByTestId(tree, 'background-style-slate').props.onPress();
    });
    expect(state.setBackgroundStyle).toHaveBeenCalledWith('slate');
    expect(state.setAmbientFluidInfoOnly).not.toHaveBeenCalled();

    act(() => {
      findPressableByTestId(
        tree,
        'background-style-ambient-fluid',
      ).props.onPress();
    });
    expect(state.setAmbientFluidInfoOnly).toHaveBeenCalledWith(false);
    expect(state.setBackgroundStyle).toHaveBeenCalledWith('ambient-fluid');

    act(() => tree.unmount());
  });
});
