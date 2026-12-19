const mockNavigate = jest.fn();
const mockParentNavigate = jest.fn();
let mockParentNav: {navigate: jest.Mock} | undefined = {
  navigate: mockParentNavigate,
};

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useNavigation: () => ({
    navigate: mockNavigate,
    getParent: () => mockParentNav,
  }),
}));

jest.mock('react-native-reanimated', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    FadeInRight: {duration: () => ({})},
  };
});

jest.mock('@expo/vector-icons', () => {
  const ReactMod = require('react');
  return {
    MaterialCommunityIcons: (props: Record<string, unknown>) =>
      ReactMod.createElement('MaterialCommunityIcons', props),
  };
});

const mockGetDocumentAsync = jest.fn();
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));

jest.mock('react-native-haptic-feedback', () => {
  const trigger = jest.fn();
  return {__esModule: true, default: {trigger}, trigger};
});

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: () => false,
  },
}));

jest.mock('../src/lib/zustand/contentStore', () => {
  const state = {
    provider: null,
    installedProviders: [],
  };
  const store = (selector: (s: typeof state) => unknown) => selector(state);
  store.getState = () => state;
  return {__esModule: true, default: store};
});

jest.mock('../src/lib/tv/constants', () => ({
  isTV: false,
}));

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  const TVFocusable = ReactMod.forwardRef(
    (
      {children, ...props}: {children?: unknown} & Record<string, unknown>,
      ref: unknown,
    ) =>
      ReactMod.createElement(
        View,
        {...props, ref},
        typeof children === 'function' ? children({focused: false}) : children,
      ),
  );
  return {TVFocusable};
});

import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import renderer, {act} from 'react-test-renderer';
import Tutorial from '../src/components/Touturial';
import {fallbackPalette, M3PaletteContext} from '../src/theme/M3PaletteContext';

const findButton = (tree: renderer.ReactTestRenderer, label: string) =>
  tree.root.find(
    node =>
      node.props?.accessibilityRole === 'button' &&
      node.props?.accessibilityLabel === label,
  );

describe('Tutorial empty Home screen', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    mockParentNavigate.mockClear();
    mockGetDocumentAsync.mockReset();
    mockParentNav = {navigate: mockParentNavigate};
  });

  it('renders Install Cloud Providers, Play local file, and Import local media buttons', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <Tutorial />
        </M3PaletteContext.Provider>,
      );
    });

    expect(findButton(tree, 'Install MovieBox Web')).toBeDefined();
    expect(findButton(tree, 'Install Cloud Providers')).toBeDefined();
    expect(findButton(tree, 'Play local file')).toBeDefined();
    expect(findButton(tree, 'Import local media')).toBeDefined();
  });

  it('navigates to WatchListStack LocalContent when Import local media is pressed', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <Tutorial />
        </M3PaletteContext.Provider>,
      );
    });

    act(() => {
      findButton(tree, 'Import local media').props.onPress();
    });

    expect(mockParentNavigate).toHaveBeenCalledWith('WatchListStack', {
      screen: 'LocalContent',
      initial: false,
    });
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('falls back to navigation when parent navigator is absent and supports Install Cloud Providers', () => {
    mockParentNav = undefined;
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <Tutorial />
        </M3PaletteContext.Provider>,
      );
    });

    act(() => {
      findButton(tree, 'Import local media').props.onPress();
      findButton(tree, 'Install Cloud Providers').props.onPress();
    });

    expect(mockNavigate).toHaveBeenNthCalledWith(1, 'WatchListStack', {
      screen: 'LocalContent',
      initial: false,
    });
    expect(mockNavigate).toHaveBeenNthCalledWith(2, 'SettingsStack', {
      screen: 'Extensions',
      initial: false,
    });
  });

  it('launches Player when Play local file picks a video', async () => {
    mockGetDocumentAsync.mockResolvedValueOnce({
      canceled: false,
      assets: [{uri: 'content://video/1', name: 'sample.mp4'}],
    });

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <M3PaletteContext.Provider value={fallbackPalette}>
          <Tutorial />
        </M3PaletteContext.Provider>,
      );
    });

    await act(async () => {
      await findButton(tree, 'Play local file').props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith(
      'Player',
      expect.objectContaining({
        directUrl: 'content://video/1',
        primaryTitle: 'sample.mp4',
      }),
    );
  });
});
