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
    ambientFluidMode: 'off' as 'off' | 'info' | 'all',
    setSource: jest.fn(),
    setPrimary: jest.fn(),
    setCustom: jest.fn(),
    setMode: jest.fn(),
    setBackgroundStyle: jest.fn(),
    setAmbientFluidMode: jest.fn(),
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
  const ReactMod = require('react');
  const {View} = require('react-native');
  const TVFocusable = ({
    children,
    ...props
  }: {
    children?: unknown;
  } & Record<string, unknown>) =>
    ReactMod.createElement(
      View,
      props,
      typeof children === 'function' ? children({focused: false}) : children,
    );
  return {TVFocusable, TVFocusGuide: View};
});

import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {Platform, Pressable, StyleSheet, View} from 'react-native';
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
    state.ambientFluidMode = 'off';
    (state.setMode as jest.Mock).mockClear();
    (state.setBackgroundStyle as jest.Mock).mockClear();
    (state.setAmbientFluidMode as jest.Mock).mockClear();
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

    for (const preset of THEME_BACKGROUND_PRESETS.filter(
      item => item.kind !== 'ambient',
    )) {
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

    for (const [testID, expectedAmbientMode] of [
      ['ambient-fluid-mode-off', 'off'],
      ['ambient-fluid-mode-info', 'info'],
      ['ambient-fluid-mode-all', 'all'],
    ] as const) {
      act(() => {
        findPressableByTestId(tree, testID).props.onPress();
      });
      expect(
        useThemeStore.getState().setAmbientFluidMode,
      ).toHaveBeenCalledWith(expectedAmbientMode);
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
    expect(serialized).toContain('Ambient Fluid');
    expect(serialized).not.toContain('Ambient fluid only on info page');
    expect(serialized).toContain('Accent color');
    expect(serialized).toContain('Launcher icon');
    expect(serialized).toContain('Dynamic info accent');

    act(() => tree.unmount());
  });

  it('keeps info mode active when picking a base swatch and switches to off when picking a base swatch from all-pages mode', () => {
    const state = useThemeStore.getState();
    const darkMono = buildPalette('dark', DEFAULT_SEED, '#000000');

    state.ambientFluidMode = 'info';
    state.backgroundStyle = 'default';

    let tree!: renderer.ReactTestRenderer;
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
    expect(state.setAmbientFluidMode).not.toHaveBeenCalled();

    act(() => tree.unmount());

    state.ambientFluidMode = 'all';
    state.backgroundStyle = 'default';
    (state.setAmbientFluidMode as jest.Mock).mockClear();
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
    expect(state.setAmbientFluidMode).toHaveBeenCalledWith('off');

    act(() => tree.unmount());
  });

  it('renders Ambient Fluid TVFocusable segments cleanly on TV', () => {
    mockIsTV = true;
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

    for (const view of tree.root.findAllByType(View)) {
      expect(StyleSheet.flatten(view.props.style)?.flexWrap).not.toBe('wrap');
    }

    for (const [testID, expectedMode] of [
      ['ambient-fluid-mode-off', 'off'],
      ['ambient-fluid-mode-info', 'info'],
      ['ambient-fluid-mode-all', 'all'],
    ] as const) {
      const node = tree.root.find(
        item => item.type === View && item.props.testID === testID,
      );
      act(() => {
        node.props.onPress();
      });
      expect(state.setAmbientFluidMode).toHaveBeenCalledWith(expectedMode);
    }

    act(() => tree.unmount());
  });

  it('shows Blur effects on phone when glassTabBar is enabled and hides it on TV without a trailing divider', () => {
    const darkMono = buildPalette('dark', DEFAULT_SEED, '#000000');

    let phoneTree!: renderer.ReactTestRenderer;
    act(() => {
      phoneTree = renderer.create(
        <M3PaletteContext.Provider value={darkMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });
    expect(JSON.stringify(phoneTree.toJSON())).toContain('Blur effects');
    const phoneDynamicRow = phoneTree.root.find(
      node =>
        typeof node.type === 'object' &&
        node.props.title === 'Dynamic info accent',
    );
    expect(phoneDynamicRow.props.divider).toBe(true);
    act(() => phoneTree.unmount());

    mockIsTV = true;
    let tvTree!: renderer.ReactTestRenderer;
    act(() => {
      tvTree = renderer.create(
        <M3PaletteContext.Provider value={darkMono}>
          <AppearancePreference />
        </M3PaletteContext.Provider>,
      );
    });
    expect(JSON.stringify(tvTree.toJSON())).not.toContain('Blur effects');
    const tvDynamicRow = tvTree.root.find(
      node =>
        typeof node.type === 'object' &&
        node.props.title === 'Dynamic info accent',
    );
    expect(tvDynamicRow.props.divider).toBe(false);
    act(() => tvTree.unmount());
  });
});
