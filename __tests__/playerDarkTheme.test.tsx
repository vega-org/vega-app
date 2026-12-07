jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  Object.defineProperty(rn, 'findNodeHandle', {
    configurable: true,
    value: jest.fn(() => 123),
  });
  return rn;
});
jest.mock('expo-blur', () => ({BlurView: 'BlurView'}));
jest.mock('nativewind', () => ({
  vars: (entries: Record<string, string>) => entries,
}));

jest.mock('../src/platform/materialColors', () => {
  const {fallbackPalette} = jest.requireActual('../src/theme/M3PaletteContext');
  const {createCoherentAccentRoles, DEFAULT_SEED} = jest.requireActual(
    '../src/theme/seeds',
  );
  return {
    isDynamicColorAvailable: true,
    getMaterialColors: jest.fn(
      ({scheme, seedColor}: {scheme: 'light' | 'dark'; seedColor?: string}) => ({
        ...fallbackPalette,
        ...createCoherentAccentRoles(
          seedColor || (scheme === 'light' ? '#18181B' : DEFAULT_SEED),
          scheme,
        ),
      }),
    ),
  };
});

jest.mock('../src/lib/zustand/themeStore', () => {
  const state = {
    source: 'custom' as 'wallpaper' | 'custom',
    primary: '#FFFFFF',
  };
  const hook = (selector: (s: typeof state) => unknown) => selector(state);
  hook.getState = () => state;
  return {__esModule: true, default: hook};
});

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isAmbientVideoEnabled: () => true,
    getAmbientIntensity: () => 0.35,
    getAmbientSpread: () => 1,
    getAmbientResponseMs: () => 220,
    getSubtitleFontSize: () => 16,
    getSubtitleTextOpacity: () => 1,
    getSubtitleOpacity: () => 1,
    getSubtitleBottomPadding: () => 10,
    isHapticFeedbackEnabled: () => false,
  },
}));

let mockIsTV = false;
jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/constants', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#FFFFFF',
}));

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('MaterialCommunityIcon', props);
});
jest.mock('@expo/vector-icons/MaterialIcons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('MaterialIcon', props);
});

jest.mock('@expo/ui/jetpack-compose', () => {
  const ReactMod = require('react');
  return {
    Host: (props: Record<string, unknown>) =>
      ReactMod.createElement('ComposeHost', props),
    Slider: (props: Record<string, unknown>) =>
      ReactMod.createElement('ComposeSlider', props),
  };
});
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({
  fillMaxWidth: () => ({}),
}));

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  return {
    TVFocusGuide: (props: Record<string, unknown>) =>
      ReactMod.createElement('FocusGuide', props),
    TVFocusable: ReactMod.forwardRef((props: object, ref: unknown) =>
      ReactMod.createElement('FocusButton', {...props, ref}),
    ),
  };
});

jest.mock('react-native-reanimated', () => {
  const ReactMod = require('react');
  return {
    __esModule: true,
    default: {View: require('react-native').View},
    runOnJS: (fn: unknown) => fn,
    useAnimatedStyle: (fn: () => object) => fn(),
    useSharedValue: (initial: unknown) =>
      ReactMod.useRef({
        value: initial,
        get() {
          return this.value;
        },
        set(value: unknown) {
          this.value = value;
        },
      }).current,
  };
});

jest.mock('react-native-gesture-handler', () => {
  const builder = () => ({
    activateAfterLongPress() {
      return this;
    },
    onStart() {
      return this;
    },
    onUpdate() {
      return this;
    },
    onEnd() {
      return this;
    },
    onFinalize() {
      return this;
    },
  });
  return {
    GestureHandlerRootView: 'GestureRoot',
    GestureDetector: 'GestureDetector',
    Gesture: {
      Pan: builder,
      Tap: builder,
      Exclusive: (pan: unknown, tap: unknown) => ({pan, tap}),
    },
  };
});

import {beforeEach, describe, expect, it} from '@jest/globals';
import React from 'react';
import {Pressable, StyleSheet, Text} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import PlayerControlArrangement from '../src/components/PlayerControlArrangement';
import type {PlayerControl} from '../src/components/PlayerControlBar';
import PlayerControlEditor from '../src/components/PlayerControlEditor';
import PlayerControlStyleEditor from '../src/components/PlayerControlStyleEditor';
import PlayerErrorOverlay from '../src/components/player/PlayerErrorOverlay';
import {
  defaultPlayerControlLayout,
  PLAYER_CONTROL_IDS,
} from '../src/lib/player/controlLayout';
import {defaultPlayerControlStyle} from '../src/lib/player/controlStyle';
import {getMaterialColors} from '../src/platform/materialColors';
import type {MaterialColors} from '../src/theme/colors';
import {
  fallbackPalette,
  M3HostThemeContext,
  M3PaletteContext,
} from '../src/theme/M3PaletteContext';
import {
  buildPlayerDarkTheme,
  ensureDarkSurfaceAccent,
} from '../src/theme/playerTheme';
import {
  createCoherentAccentRoles,
  createMinimalSurfaceRoles,
  DEFAULT_SEED,
  getHexLuminance,
  isLightHex,
  normalizeHex,
  readableOnColor,
} from '../src/theme/seeds';

const buildLightSettingsPalette = (seed = DEFAULT_SEED): MaterialColors => ({
  ...fallbackPalette,
  ...createCoherentAccentRoles(seed, 'light'),
  ...createMinimalSurfaceRoles('light', '#F6F6F8'),
});

const controls: PlayerControl[] = PLAYER_CONTROL_IDS.map(id => ({
  id,
  title: id,
  label: id,
  icon: id === 'decoder' ? 'memory' : 'cast',
  iconText: id === 'decoder' ? 'HW' : undefined,
  visible: true,
  onPress: jest.fn(),
}));

beforeEach(() => {
  mockIsTV = false;
  (getMaterialColors as jest.Mock).mockClear();
});

describe('hex contrast helpers', () => {
  it('supports 3-digit hex values in readableOnColor and isLightHex', () => {
    expect(readableOnColor('#fff')).toBe('#17100F');
    expect(isLightHex('#fff')).toBe(true);
    expect(readableOnColor('#111')).toBe('#FFFFFF');
    expect(isLightHex('#111')).toBe(false);
  });

  it('lifts dark accent colors for dark cinema surfaces', () => {
    const lifted = ensureDarkSurfaceAccent('#18181B');
    const normalized = normalizeHex(lifted)!;
    expect(getHexLuminance(normalized)).toBeGreaterThanOrEqual(110);
    expect(ensureDarkSurfaceAccent('#FFFFFF')).toBe('#FFFFFF');
  });
});

describe('buildPlayerDarkTheme', () => {
  it('builds a coherent dark palette for monochrome custom themes', () => {
    const {palette, hostTheme} = buildPlayerDarkTheme({
      source: 'custom',
      seed: '#FFFFFF',
    });

    expect(palette.background).toBe('#000000');
    expect(palette.surfaceContainerHigh).toBe('#212124');
    expect(palette.primary).toBe('#FFFFFF');
    expect(palette.onPrimary).toBe('#17100F');
    expect(hostTheme).toEqual({colorScheme: 'dark', seedColor: '#FFFFFF'});
  });

  it('lifts dark custom seeds to high-contrast accents on dark surfaces', () => {
    (getMaterialColors as jest.Mock).mockImplementationOnce(() => ({
      ...fallbackPalette,
      primary: '#18181B',
      onPrimary: '#FFFFFF',
    }));

    const {palette, hostTheme} = buildPlayerDarkTheme({
      source: 'custom',
      seed: '#18181B',
    });

    expect(palette.primary).not.toBe('#18181B');
    expect(getHexLuminance(palette.primary as `#${string}`)).toBeGreaterThan(
      150,
    );
    expect(palette.onPrimary).toBe('#17100F');
    expect(hostTheme.colorScheme).toBe('dark');
  });

  it('requests dark scheme from wallpaper source without a custom seedColor', () => {
    const {hostTheme} = buildPlayerDarkTheme({
      source: 'wallpaper',
      seed: '#18181B',
    });

    expect(getMaterialColors).toHaveBeenCalledWith({scheme: 'dark'});
    expect(hostTheme).toEqual({colorScheme: 'dark'});
  });
});

describe('PlayerControlEditor and PlayerControlStyleEditor under forced dark theme', () => {
  it('keeps Close button, Style pills, and Compose Slider dark-themed and readable', () => {
    const {palette, hostTheme} = buildPlayerDarkTheme({
      source: 'custom',
      seed: '#FFFFFF',
    });

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3HostThemeContext.Provider value={hostTheme}>
          <M3PaletteContext.Provider value={palette}>
            <PlayerControlEditor
              layout={defaultPlayerControlLayout()}
              controls={controls}
              color="#18181B"
              onSave={jest.fn()}
              onClose={jest.fn()}
            />
          </M3PaletteContext.Provider>
        </M3HostThemeContext.Provider>,
      );
    });

    const closeButton = tree.root.findByProps({accessibilityLabel: 'Close'});
    const closeText = closeButton.findByType(Text);
    const closeStyle = StyleSheet.flatten(closeText.props.style);
    expect(closeStyle.color).not.toBe('#18181B');
    expect(isLightHex(closeStyle.color)).toBe(true);

    const styleTab = tree.root.findByProps({accessibilityLabel: 'Style'});
    act(() => {
      styleTab.props.onPress();
    });

    const fullPill = tree.root.findAllByProps({accessibilityLabel: 'Full'})[0];
    const fullPillStyle = StyleSheet.flatten(fullPill.props.style);
    const fullTextStyle = StyleSheet.flatten(fullPill.findByType(Text).props.style);
    expect(isLightHex(fullPillStyle.backgroundColor)).toBe(true);
    expect(fullTextStyle.color).toBe('#17100F');

    const shortPill = tree.root.findAllByProps({accessibilityLabel: 'Short'})[0];
    const shortPillStyle = StyleSheet.flatten(shortPill.props.style);
    const shortTextStyle = StyleSheet.flatten(shortPill.findByType(Text).props.style);
    expect(shortPillStyle.backgroundColor).toBe('#212124');
    expect(shortTextStyle.color).toBe('#F2F2F4');

    const composeHosts = tree.root.findAllByType('ComposeHost' as any);
    expect(composeHosts.length).toBeGreaterThan(0);
    for (const host of composeHosts) {
      expect(host.props.colorScheme).toBe('dark');
    }

    const sliders = tree.root.findAllByType('ComposeSlider' as any);
    expect(sliders.length).toBeGreaterThan(0);
    for (const slider of sliders) {
      expect(isLightHex(slider.props.colors.thumbColor)).toBe(true);
      expect(isLightHex(slider.props.colors.activeTrackColor)).toBe(true);
      expect(slider.props.colors.inactiveTrackColor).toBe('#2A2A2E');
      expect(slider.props.colors.activeTickColor).toBeTruthy();
      expect(slider.props.colors.inactiveTickColor).toBe('#3A3A3F');
    }

    act(() => tree.unmount());
  });
});

describe('Settings Light Mode compatibility', () => {
  it('renders readable light pills in PlayerControlStyleEditor and light tokens in PlayerControlArrangement', () => {
    const lightPalette = buildLightSettingsPalette('#FFFFFF');

    let styleTree!: renderer.ReactTestRenderer;
    act(() => {
      styleTree = renderer.create(
        <M3HostThemeContext.Provider value={{colorScheme: 'light'}}>
          <M3PaletteContext.Provider value={lightPalette}>
            <PlayerControlStyleEditor
              value={defaultPlayerControlStyle()}
              color={lightPalette.primary}
              onChange={jest.fn()}
            />
          </M3PaletteContext.Provider>
        </M3HostThemeContext.Provider>,
      );
    });

    const fullPill = styleTree.root.findAllByProps({accessibilityLabel: 'Full'})[0];
    expect(StyleSheet.flatten(fullPill.props.style).backgroundColor).toBe(
      '#18181B',
    );
    expect(
      StyleSheet.flatten(fullPill.findByType(Text).props.style).color,
    ).toBe('#FFFFFF');

    const shortPill = styleTree.root.findAllByProps({
      accessibilityLabel: 'Short',
    })[0];
    expect(StyleSheet.flatten(shortPill.props.style).backgroundColor).toBe(
      lightPalette.surfaceContainerHigh,
    );
    expect(
      StyleSheet.flatten(shortPill.findByType(Text).props.style).color,
    ).toBe('#141418');
    act(() => styleTree.unmount());

    let arrangeTree!: renderer.ReactTestRenderer;
    act(() => {
      arrangeTree = renderer.create(
        <M3PaletteContext.Provider value={lightPalette}>
          <PlayerControlArrangement
            page
            layout={defaultPlayerControlLayout()}
            controls={controls}
            color={lightPalette.primary}
            onChange={jest.fn()}
          />
        </M3PaletteContext.Provider>,
      );
    });

    const audioToken = arrangeTree.root.findByProps({
      accessibilityLabel: 'Move audio',
    });
    const tokenStyle = StyleSheet.flatten(audioToken.props.style);
    expect(tokenStyle.backgroundColor).toBe(lightPalette.surfaceContainerHigh);
    expect(tokenStyle.borderColor).toBe(lightPalette.outlineVariant);

    const audioIcon = audioToken.findByType('MaterialCommunityIcon' as any);
    expect(audioIcon.props.color).toBe('#141418');
    act(() => arrangeTree.unmount());
  });
});

describe('PlayerErrorOverlay', () => {
  it('avoids Pressable function style props and uses readable primary button text', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PlayerErrorOverlay
          error={{
            title: 'Playback failed',
            summary: 'Stream error',
            rawMessage: 'error',
          }}
          primaryColor="#FFFFFF"
          hasNextServer
          nextServerTitle="Server 2"
          isTV={false}
          onTryNextServer={jest.fn()}
          onRetry={jest.fn()}
          onGoBack={jest.fn()}
        />,
      );
    });

    const pressables = tree.root.findAll(
      node =>
        node.type === Pressable ||
        (typeof node.type === 'function' && node.type.name === 'Pressable'),
    );
    expect(pressables.length).toBeGreaterThan(0);
    for (const pressable of pressables) {
      expect(typeof pressable.props.style).not.toBe('function');
    }

    const nextServerText = tree.root
      .findAllByType(Text)
      .find(node => node.props.children === 'Try Server 2')!;
    expect(StyleSheet.flatten(nextServerText.props.style).color).toBe(
      '#17100F',
    );

    act(() => tree.unmount());
  });
});
