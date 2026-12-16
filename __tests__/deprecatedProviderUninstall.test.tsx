jest.mock('react-native-markdown-display', () => ({
  __esModule: true,
  default: () => null,
  MarkdownIt: () => ({}),
}));

jest.mock('@expo/ui/jetpack-compose', () => ({}));
jest.mock('@expo/ui/jetpack-compose/modifiers', () => ({
  fillMaxWidth: () => ({}),
  padding: () => ({}),
}));

jest.mock('expo-crypto', () => ({
  randomUUID: () => 'test-uuid',
}));

jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getProvider: jest.fn(),
  },
}));

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }
    initialize() {
      return {
        getString: jest.fn(),
        setString: jest.fn(),
        getBool: jest.fn(),
        setBool: jest.fn(),
        getInt: jest.fn(),
        setInt: jest.fn(),
        getItem: jest.fn(),
        setItem: jest.fn(),
        removeItem: jest.fn(),
        clearStore: jest.fn(),
      };
    }
  },
}));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
  useIsFocused: jest.fn(() => true),
}));

jest.mock('react-native-haptic-feedback', () => ({
  trigger: jest.fn(),
}));

jest.mock('@expo/vector-icons', () => ({
  MaterialCommunityIcons: () => null,
  FontAwesome6: () => null,
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: jest.fn(() => false),
    isGlassTabBarEnabled: jest.fn(() => false),
    hideGlassTabBarInSubpages: jest.fn(() => false),
    hideDownloadsTab: jest.fn(() => false),
    showContinueWatching: jest.fn(() => true),
    showHeroLibraryButton: jest.fn(() => true),
    hideAdultProviders: jest.fn(() => false),
  },
}));

const deprecatedProvider = {
  value: 'durbinlive',
  display_name: 'DurbinLive',
  source: {author: 'Zenda-Cross', url: 'https://example.test/source'},
  version: '1.0',
  icon: '',
  disabled: false,
  type: 'global' as const,
  installed: true,
  hasSettings: false,
};

jest.mock('../src/lib/zustand/contentStore', () => {
  const state = {
    provider: deprecatedProvider,
    setProvider: jest.fn(),
    installedProviders: [deprecatedProvider],
    availableProviders: [],
    setInstalledProviders: jest.fn(),
    setAvailableProviders: jest.fn(),
  };
  const store = (selector: (s: typeof state) => unknown) => selector(state);
  store.getState = () => state;
  return {__esModule: true, default: store};
});

const mockUninstallProvider = jest.fn();
jest.mock('../src/lib/storage/extensionStorage', () => ({
  extensionStorage: {
    getProviderSource: jest.fn(() => deprecatedProvider.source),
    getProviderSources: jest.fn(() => [deprecatedProvider.source]),
    getInstalledProviders: jest.fn(() => [deprecatedProvider]),
    getAvailableProviders: jest.fn(() => []),
    uninstallProvider: (...args: unknown[]) => mockUninstallProvider(...args),
  },
}));

jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    initialize: jest.fn(async () => undefined),
    fetchManifest: jest.fn(async () => []),
  },
}));

jest.mock('../src/lib/services/UpdateProviders', () => ({
  updateProvidersService: {
    checkForUpdatesManual: jest.fn(async () => []),
  },
}));

jest.mock('../src/lib/services/providerDiagnostics', () => ({
  ProviderDiagnosticError: class extends Error {},
  testProvider: jest.fn(),
}));

jest.mock('../src/screens/settings/components/ProviderSourceManager', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/screens/settings/components/ProviderSettingsModal', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/screens/settings/components/ProviderCard', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: (props: Record<string, unknown>) =>
      ReactMod.createElement(View, {
        testID: `provider-card-${(props.provider as {value: string}).value}`,
        onDeprecatedPress: props.onDeprecatedPress,
      }),
  };
});

jest.mock('../src/components/ProviderTestProgressDialog', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#000',
    surfaceContainerHigh: '#222',
    surfaceContainerHighest: '#333',
    onSurface: '#fff',
    onSurfaceVariant: '#aaa',
    primary: '#fff',
    secondary: '#ccc',
    tertiary: '#0f0',
    error: '#f55',
    outlineVariant: '#444',
    secondaryContainer: '#333',
    onSecondaryContainer: '#fff',
  }),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  return {
    TVFocusable: (props: Record<string, unknown>) =>
      ReactMod.createElement(View, props),
    TVFocusGuide: (props: Record<string, unknown>) =>
      ReactMod.createElement(View, props),
  };
});

jest.mock('../src/components/tv/TVFocusable', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  return {
    TVFocusable: (props: Record<string, unknown>) =>
      ReactMod.createElement(View, props),
  };
});

jest.mock('../src/lib/tv', () => ({
  isTV: true,
}));

import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import AppDialogModal from '../src/components/AppDialogModal';
import Extensions from '../src/screens/settings/Extensions';

describe('deprecated provider uninstall and dialog chaining', () => {
  beforeEach(() => {
    mockUninstallProvider.mockClear();
  });

  it('uninstalls a deprecated provider directly when tapping Uninstall in the removed-by-author dialog', async () => {
    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <Extensions
          navigation={{navigate: jest.fn()} as never}
          route={{} as never}
        />,
      );
    });

    const card = tree.root.find(
      node => node.type === View && node.props.testID === 'provider-card-durbinlive',
    );
    await act(async () => {
      card.props.onDeprecatedPress();
    });

    const uninstallBtn = tree.root.find(
      node =>
        node.type === View &&
        node.props.testID === 'deprecated-uninstall-durbinlive',
    );
    await act(async () => {
      uninstallBtn.props.onPress();
    });

    expect(mockUninstallProvider).toHaveBeenCalledWith(
      'durbinlive',
      'Zenda-Cross',
    );

    await act(async () => {
      tree.unmount();
    });
  });

  it('dismisses before invoking action.onPress so chained dialogs stay open', () => {
    const order: string[] = [];
    let tree!: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(
        <AppDialogModal
          visible={true}
          title="First"
          message="Step 1"
          primary="#fff"
          actions={[
            {
              label: 'Next',
              testID: 'next-btn',
              onPress: () => order.push('onPress'),
            },
          ]}
          onDismiss={() => order.push('onDismiss')}
        />,
      );
    });

    const nextBtn = tree.root.find(
      node => node.type === View && node.props.testID === 'next-btn',
    );
    act(() => {
      nextBtn.props.onPress();
    });

    expect(order).toEqual(['onDismiss', 'onPress']);

    act(() => {
      tree.unmount();
    });
  });
});
