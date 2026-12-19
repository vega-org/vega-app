import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {Text, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import type {
  ProviderExtension,
  ProviderSource,
} from '../src/lib/storage/extensionStorage';

let mockSources: ProviderSource[] = [];
let mockAvailableByAuthor: Record<string, ProviderExtension[]> = {};
let mockInstalledProviders: ProviderExtension[] = [];
let mockStoreInstalled: ProviderExtension[] = [];
let mockStoreAvailable: ProviderExtension[] = [];
let mockExpiredAuthors = new Set<string>();
const mockSetInstalledProviders = jest.fn((next: ProviderExtension[]) => {
  mockStoreInstalled = next;
});
const mockSetAvailableProviders = jest.fn((next: ProviderExtension[]) => {
  mockStoreAvailable = next;
});
const mockFetchManifest = jest.fn<any>();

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

jest.mock('react-native-reanimated', () => {
  const {View: MockView} = require('react-native');
  return {
    __esModule: true,
    default: {View: MockView, createAnimatedComponent: (comp: unknown) => comp},
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({value}),
    withRepeat: (value: unknown) => value,
    withTiming: (value: unknown) => value,
    cancelAnimation: jest.fn(),
  };
});

jest.mock('@react-navigation/native', () => ({
  NavigationContext: require('react').createContext(undefined),
  useFocusEffect: jest.fn(),
  useIsFocused: jest.fn(() => true),
}));

jest.mock('react-native-safe-area-context', () => {
  const SafeAreaProvider = ({children}: {children: unknown}) => children;
  SafeAreaProvider.displayName = 'SafeAreaProvider';
  return {
    useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
    SafeAreaProvider,
  };
});

jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: {
    MD5: 'MD5',
    SHA1: 'SHA-1',
    SHA256: 'SHA-256',
    SHA384: 'SHA-384',
    SHA512: 'SHA-512',
  },
}));

jest.mock('react-native-markdown-display', () => ({
  __esModule: true,
  default: () => null,
  MarkdownIt: () => ({}),
}));

jest.mock('react-native-haptic-feedback', () => ({trigger: jest.fn()}));

jest.mock('@expo/vector-icons', () => {
  const ReactMod = require('react');
  const {View: MockView} = require('react-native');
  return {
    MaterialCommunityIcons: (props: Record<string, unknown>) =>
      ReactMod.createElement(MockView, {
        ...props,
        testID: `icon-${String(props.name)}`,
      }),
    Feather: () => null,
    FontAwesome6: () => null,
    MaterialIcons: () => null,
  };
});

jest.mock('../src/components/ui/MaterialDialogSurface', () => {
  const ReactMod = require('react');
  const {View: MockView} = require('react-native');
  return {
    __esModule: true,
    default: ({
      visible,
      children,
    }: {
      visible: boolean;
      children: React.ReactNode;
    }) =>
      visible
        ? ReactMod.createElement(MockView, {testID: 'material-dialog'}, children)
        : null,
  };
});

jest.mock('../src/components/tv', () => {
  const ReactMod = require('react');
  const {View: MockView} = require('react-native');
  return {
    TVFocusable: (props: Record<string, unknown>) =>
      ReactMod.createElement(MockView, props),
    TVFocusGuide: (props: Record<string, unknown>) =>
      ReactMod.createElement(MockView, props),
  };
});

jest.mock('../src/lib/tv', () => ({
  isTV: false,
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('../src/lib/tv/constants', () => ({isTV: false}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    primary: '#6750a4',
    onPrimary: '#ffffff',
    background: '#141218',
    surfaceContainerHigh: '#2b2930',
    surfaceContainerHighest: '#36343b',
    outlineVariant: '#49454f',
    onSurface: '#e6e1e5',
    onSurfaceVariant: '#cac4d0',
    secondaryContainer: '#4a4458',
    onSecondaryContainer: '#e8def8',
    error: '#f2b8b5',
    errorContainer: '#8c1d18',
    onErrorContainer: '#f9dedc',
    tertiaryContainer: '#633b48',
    onTertiaryContainer: '#ffd8e4',
  }),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));

jest.mock('../src/lib/storage/sourceTokenStorage', () => ({
  normalizeSourceToken: (value: string) => value.trim(),
  sourceTokenStorage: {has: () => false, set: jest.fn(), delete: jest.fn()},
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isHapticFeedbackEnabled: () => false,
    isGlassTabBarEnabled: () => false,
    hideGlassTabBarInSubpages: () => false,
    hideDownloadsTab: () => false,
    showContinueWatching: () => true,
    showHeroLibraryButton: () => true,
    hideAdultProviders: () => false,
  },
}));

jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: (selector: (state: {primary: string}) => unknown) =>
    selector({primary: '#6750a4'}),
}));

jest.mock('../src/lib/zustand/contentStore', () => {
  const store = (selector: (state: unknown) => unknown) =>
    selector(store.getState());
  store.getState = () => ({
    provider: {
      value: '',
      display_name: '',
      source: {author: '', url: ''},
      type: 'global',
      version: '',
    },
    setProvider: jest.fn(),
    installedProviders: mockStoreInstalled,
    availableProviders: mockStoreAvailable,
    setInstalledProviders: mockSetInstalledProviders,
    setAvailableProviders: mockSetAvailableProviders,
  });
  return {__esModule: true, default: store};
});

jest.mock('../src/lib/storage/extensionStorage', () => {
  const {
    resolveSelectedProviderSources,
  } = require('../src/lib/providers/providerSources');
  return {
    extensionStorage: {
      getProviderSources: () => mockSources,
      getSelectedProviderSources: () =>
        resolveSelectedProviderSources(mockSources),
      getProviderSource: () =>
        resolveSelectedProviderSources(mockSources)[0] || mockSources[0],
      setSelectedProviderSources: (authors: string[]) => {
        const selectedSet = new Set(authors);
        mockSources = mockSources.map(s => ({
          ...s,
          selected: selectedSet.has(s.author),
        }));
        return mockSources.filter(s => s.selected);
      },
      getInstalledProviders: () => mockInstalledProviders,
      getAvailableProviders: (author = '') => mockAvailableByAuthor[author] || [],
      isManifestCacheExpired: (author = '') => mockExpiredAuthors.has(author),
      isProviderInstalled: () => false,
      uninstallProvider: jest.fn(),
      removeProviderModules: jest.fn(),
      setInstalledProviders: jest.fn(),
      removeProviderSource: jest.fn(),
    },
  };
});

jest.mock('../src/lib/services/ExtensionManager', () => ({
  extensionManager: {
    initialize: jest.fn(async () => undefined),
    fetchManifest: (...args: unknown[]) => mockFetchManifest(...args),
    installProvider: jest.fn(async () => undefined),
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

jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    clearProviderState: jest.fn(),
    getProvider: jest.fn(),
  },
}));

jest.mock('../src/screens/settings/components/ProviderCardActions', () => ({
  ProviderCardActions: () => null,
}));

jest.mock('../src/screens/settings/components/ProviderSettingsModal', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/components/AppDialog', () => {
  const ReactMod = require('react');
  const {Text: MockText, View: MockView} = require('react-native');
  return {
    __esModule: true,
    default: ({
      visible,
      title,
      message,
    }: {
      visible: boolean;
      title: string;
      message: string;
    }) =>
      visible
        ? ReactMod.createElement(
            MockView,
            {testID: 'app-dialog'},
            ReactMod.createElement(MockText, {testID: 'app-dialog-title'}, title),
            ReactMod.createElement(MockText, {testID: 'app-dialog-message'}, message),
          )
        : null,
  };
});

jest.mock('../src/components/ProviderTestProgressDialog', () => ({
  __esModule: true,
  default: () => null,
}));

jest.mock('../src/components/RenderProviderFLagIcon', () => ({
  __esModule: true,
  default: () => null,
}));

import {SourcePickerModal} from '../src/screens/settings/components/SourcePickerModal';
import ProviderCard from '../src/screens/settings/components/ProviderCard';
import Extensions from '../src/screens/settings/Extensions';

const makeProvider = (
  value: string,
  author: string,
  extra: Partial<ProviderExtension> = {},
): ProviderExtension => ({
  value,
  display_name: `${value} (${author})`,
  source: {author, url: `https://${author}.test`},
  version: '1.0',
  icon: '',
  disabled: false,
  type: 'global',
  installed: false,
  ...extra,
});

const collectNodeText = (node: renderer.ReactTestInstance): string => {
  if (node.type === Text || node.type === 'Text') {
    return node.children
      .map(child => (typeof child === 'string' ? child : collectNodeText(child)))
      .join('');
  }
  return node.children
    .map(child => (typeof child === 'string' ? child : collectNodeText(child)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
};

describe('SourcePickerModal checkboxes, ProviderCard sourceLabel, and Extensions multi-source', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSources = [];
    mockAvailableByAuthor = {};
    mockInstalledProviders = [];
    mockStoreInstalled = [];
    mockStoreAvailable = [];
    mockExpiredAuthors = new Set();
    mockSetInstalledProviders.mockClear();
    mockSetAvailableProviders.mockClear();
    mockFetchManifest.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => {
      jest.runOnlyPendingTimers();
    });
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('toggles multiple checkbox rows in SourcePickerModal and applies on Done or discards on Cancel', async () => {
    const sources: ProviderSource[] = [
      {author: 'alpha', url: 'https://alpha.test', name: 'Alpha Named'},
      {author: 'beta', url: 'https://beta.test'},
    ];
    const onApply = jest.fn();
    const onDismiss = jest.fn();
    let tree!: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(
        <SourcePickerModal
          visible
          sources={sources}
          selectedAuthors={['alpha']}
          onDismiss={onDismiss}
          onApplySelection={onApply}
          onRemoveSource={jest.fn(async () => undefined)}
        />,
      );
    });

    const renderedText = collectNodeText(tree.root);
    expect(renderedText).toContain('Alpha Named');
    expect(renderedText).toContain('beta');
    expect(renderedText).toContain('1 of 2 selected');

    const alphaCheckbox = () =>
      tree.root.findByProps({accessibilityRole: 'checkbox', accessibilityLabel: 'Deselect Alpha Named source'});
    const betaCheckbox = () =>
      tree.root.findByProps({accessibilityRole: 'checkbox', accessibilityLabel: 'Select beta source'});

    expect(alphaCheckbox().props.accessibilityState).toEqual({checked: true});
    expect(betaCheckbox().props.accessibilityState).toEqual({checked: false});

    act(() => {
      betaCheckbox().props.onPress();
    });
    expect(onDismiss).not.toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
    expect(collectNodeText(tree.root)).toContain('2 of 2 selected');

    act(() => {
      tree.root.findByProps({accessibilityLabel: 'Apply source selection'}).props.onPress();
    });
    expect(onApply).toHaveBeenCalledWith(['alpha', 'beta']);

    act(() => {
      tree.root.findByProps({accessibilityLabel: 'Cancel source selection'}).props.onPress();
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);

    act(() => tree.unmount());
  });

  it('renders manifest sourceLabel on ProviderCard and falls back to source author', () => {
    const provider = makeProvider('demo', 'raw-author', {
      display_name: 'Demo Provider',
    });
    let tree!: renderer.ReactTestRenderer;

    act(() => {
      tree = renderer.create(
        <ProviderCard
          provider={provider}
          itemKey="raw-author:demo"
          sourceLabel="Pretty Source Name"
          installed={false}
          active={false}
          installing={false}
          updating={false}
          testStatus="untested"
          hasUpdate={false}
          primary="#6750a4"
          onActivate={jest.fn()}
          onInstall={jest.fn()}
          onUpdate={jest.fn()}
          onTest={jest.fn()}
          onUninstall={jest.fn()}
        />,
      );
    });
    expect(collectNodeText(tree.root)).toContain('Pretty Source Name');
    expect(collectNodeText(tree.root)).not.toContain('raw-author');

    act(() => {
      tree.update(
        <ProviderCard
          provider={provider}
          itemKey="raw-author:demo"
          installed={false}
          active={false}
          installing={false}
          updating={false}
          testStatus="untested"
          hasUpdate={false}
          primary="#6750a4"
          onActivate={jest.fn()}
          onInstall={jest.fn()}
          onUpdate={jest.fn()}
          onTest={jest.fn()}
          onUninstall={jest.fn()}
        />,
      );
    });
    expect(collectNodeText(tree.root)).toContain('raw-author');

    act(() => tree.unmount());
  });

  it('aggregates providers, deprecations, source labels, and refreshes across multiple selected sources in Extensions', async () => {
    mockSources = [
      {
        author: 'source-a',
        url: 'https://a.test',
        name: 'Alpha Repo',
        selected: true,
        isDefault: true,
      },
      {
        author: 'source-b',
        url: 'https://b.test',
        name: 'Beta Repo',
        selected: true,
      },
      {
        author: 'source-c',
        url: 'https://c.test',
        name: 'Unselected Repo',
        selected: false,
      },
    ];
    mockInstalledProviders = [
      makeProvider('gone', 'source-b', {installed: true}),
    ];
    mockAvailableByAuthor = {
      'source-a': [makeProvider('shared', 'source-a')],
      'source-b': [
        makeProvider('shared', 'source-b'),
        makeProvider('gone', 'source-b', {disabled: true}),
      ],
      'source-c': [makeProvider('hidden', 'source-c')],
    };

    let tree!: renderer.ReactTestRenderer;
    await act(async () => {
      tree = renderer.create(
        <Extensions
          navigation={{navigate: jest.fn()} as never}
          route={{} as never}
        />,
      );
    });
    await act(async () => {
      jest.runOnlyPendingTimers();
    });

    const combinedCall = mockSetAvailableProviders.mock.calls.at(-1)![0] as ProviderExtension[];
    expect(
      combinedCall.map(p => `${p.source.author}:${p.value}`),
    ).toEqual(['source-a:shared', 'source-b:shared']);

    const {FlatList, ScrollView} = require('react-native');
    const flatList = tree.root.findByType(FlatList);
    expect(flatList.props.data.map((p: ProviderExtension) => `${p.source.author}:${p.value}`)).toEqual([
      'source-b:gone', // Installed plugins precede the rest of the catalog.
      'source-a:shared',
      'source-b:shared',
    ]);
    const innerScroll = flatList.findByType(ScrollView);
    await act(async () => {
      innerScroll.props.onLayout?.({nativeEvent: {layout: {width: 400, height: 800}}});
      jest.runOnlyPendingTimers();
    });

    const cards = tree.root.findAll(
      node =>
        typeof node.props?.itemKey === 'string' &&
        typeof node.props?.onActivate === 'function',
    );
    expect(cards.map(c => c.props.itemKey)).toEqual([
      'source-b:gone', // Installed plugins precede the rest of the catalog.
      'source-a:shared',
      'source-b:shared',
    ]);
    expect(cards[1].props.sourceLabel).toBe('Alpha Repo');
    expect(cards[2].props.sourceLabel).toBe('Beta Repo');
    expect(cards[0].props.deprecated).toBe(true);
    expect(
      tree.root.findByProps({testID: 'provider-deprecated-source-b:gone'}),
    ).toBeDefined();
    expect(collectNodeText(tree.root)).toContain('Alpha Repo');
    expect(collectNodeText(tree.root)).toContain('Beta Repo');

    await act(async () => {
      tree.root.findByProps({accessibilityLabel: 'Manage plugin sources'}).props.onPress();
    });
    // Refreshing all selected sources uses Promise.allSettled so healthy sources update even when one fails.
    mockFetchManifest.mockImplementation(async (source: ProviderSource) => {
      if (source.author === 'source-b') {
        throw new Error('HTTP 500');
      }
      mockAvailableByAuthor[source.author] = [
        makeProvider('shared', source.author),
        makeProvider('fresh', source.author),
      ];
      return mockAvailableByAuthor[source.author];
    });

    await act(async () => {
      await tree.root
        .findByProps({accessibilityLabel: 'Refresh providers'})
        .props.onPress();
    });
    await act(async () => {
      jest.runOnlyPendingTimers();
    });

    expect(mockFetchManifest).toHaveBeenCalledTimes(2);
    const updatedCall = mockSetAvailableProviders.mock.calls.at(-1)![0] as ProviderExtension[];
    expect(updatedCall.some(p => p.value === 'fresh')).toBe(true);
    expect(
      tree.root.findByProps({testID: 'app-dialog-message'}).props.children,
    ).toContain('Beta Repo: HTTP 500');

    await act(async () => {
      tree.unmount();
    });
  });
});
