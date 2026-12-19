jest.mock('../src/lib/services/ProviderManager', () => ({}));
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

const fixtureProvider = {
  value: 'fixture-provider',
  display_name: 'Fixture Provider',
  source: {author: 'fixture', url: 'https://example.test/fixture'},
  version: '1.0',
  icon: '',
  disabled: false,
  type: 'global' as const,
  installed: false,
  hasSettings: false,
};

jest.mock('../src/lib/zustand/contentStore', () => {
  const state = {
    provider: {value: '', display_name: '', source: {author: '', url: ''}, type: '', version: ''},
    setProvider: jest.fn(),
    installedProviders: [],
    availableProviders: [fixtureProvider],
    setInstalledProviders: jest.fn(),
    setAvailableProviders: jest.fn(),
  };
  const store = (selector: (s: typeof state) => unknown) => selector(state);
  store.getState = () => state;
  return {__esModule: true, default: store};
});

jest.mock('../src/lib/storage/extensionStorage', () => ({
  extensionStorage: {
    getProviderSource: jest.fn(() => ({
      author: 'fixture',
      url: 'https://example.test/fixture',
    })),
    getInstalledProviders: jest.fn(() => []),
    getAvailableProviders: jest.fn(() => [fixtureProvider]),
  },
}));

jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    initialize: jest.fn(async () => undefined),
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

jest.mock('../src/screens/settings/components/ProviderCard', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/components/AppDialog', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/components/ProviderTestProgressDialog', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#000',
    surfaceContainerHigh: '#222',
    onSurface: '#fff',
    onSurfaceVariant: '#aaa',
    primary: '#fff',
    secondaryContainer: '#333',
    onSecondaryContainer: '#fff',
  }),
}));

jest.mock('../src/components/tv', () => ({
  TVFocusable: 'TVFocusable',
  TVFocusGuide: 'TVFocusGuide',
}));

jest.mock('../src/lib/tv', () => ({
  isTV: false,
}));

import React from 'react';
import {FlatList} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import Extensions from '../src/screens/settings/Extensions';
import {
  FloatingTabBarInsetContext,
  getGlassTabBarClearance,
} from '../src/components/navigation/FloatingTabBarInsetContext';

it.each([true, false])(
  'clears plugin search and the floating glass tab bar on the Providers list when labels are %s',
  async showLabels => {
    const inset = getGlassTabBarClearance(28, showLabels);
    let tree!: renderer.ReactTestRenderer;

    const renderScreen = (value: number) => (
      <FloatingTabBarInsetContext.Provider value={value}>
        <Extensions
          navigation={{navigate: jest.fn()} as never}
          route={{} as never}
        />
      </FloatingTabBarInsetContext.Provider>
    );
    const paddingBottom = () =>
      tree.root.findByType(FlatList).props.contentContainerStyle.paddingBottom;

    await act(async () => {
      tree = renderer.create(renderScreen(inset));
    });
    expect(paddingBottom()).toBe(100 + inset);

    await act(async () => {
      tree.update(renderScreen(0));
    });
    expect(paddingBottom()).toBe(100);

    await act(async () => {
      tree.unmount();
    });
  },
);
