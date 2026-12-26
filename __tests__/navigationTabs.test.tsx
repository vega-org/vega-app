import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {ScrollView} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('react-native-mmkv-storage', () => {
  const mainStore = new Map<string, string>();
  const trackStore = new Map<string, string>();
  const cacheStore = new Map<string, string>();
  return {
    mockMainStore: mainStore,
    mockTrackStore: trackStore,
    mockCacheStore: cacheStore,
    MMKVLoader: class {
      private id = 'default';
      withInstanceID(id: string) {
        this.id = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        const store =
          this.id === 'tracking'
            ? trackStore
            : this.id === 'cache'
              ? cacheStore
              : mainStore;
        return {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          getString: (key: string) => store.get(key),
          setString: (key: string, value: string) => {
            store.set(key, value);
          },
          getBool: (key: string) => {
            const v = store.get(key);
            return v === undefined ? undefined : v === 'true';
          },
          setBool: (key: string, value: boolean) => {
            store.set(key, String(value));
          },
          getInt: (key: string) => {
            const v = store.get(key);
            return v === undefined ? undefined : Number(v);
          },
          setInt: (key: string, value: number) => {
            store.set(key, String(value));
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
          clearStore: () => {
            store.clear();
          },
          indexer: {
            hasKey: (key: string) => store.has(key),
            getKeys: async () => Array.from(store.keys()),
          },
        };
      }
    },
  };
});

const {mockMainStore, mockTrackStore, mockCacheStore} = jest.requireMock(
  'react-native-mmkv-storage',
) as {
  mockMainStore: Map<string, string>;
  mockTrackStore: Map<string, string>;
  mockCacheStore: Map<string, string>;
};

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
  isSafDownloadLocation: () => false,
  getSafEntryName: () => '',
}));
jest.mock('expo-document-picker', () => ({getDocumentAsync: jest.fn()}));
jest.mock('expo-file-system/legacy', () => ({readAsStringAsync: jest.fn()}));
jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/docs',
  ExternalDirectoryPath: '/mock/ext',
  exists: jest.fn(async () => false),
  readDir: jest.fn(async () => []),
}));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));
jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: {trigger: jest.fn()},
}));
jest.mock('react-native-reanimated', () => {
  const ReactMock = require('react');
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (c: any) => c,
    },
    useSharedValue: (v: unknown) =>
      ReactMock.useRef({
        value: v,
        get() {
          return this.value;
        },
        set(next: unknown) {
          this.value = next;
        },
      }).current,
    useAnimatedStyle: (fn: () => any) => {
      try {
        return fn();
      } catch {
        return {};
      }
    },
    withTiming: (
      v: unknown,
      _config?: unknown,
      callback?: (finished: boolean) => void,
    ) => {
      if (typeof callback === 'function') callback(true);
      return v;
    },
    runOnJS: (fn: any) => fn,
  };
});
jest.mock('react-native-gesture-handler', () => {
  const ReactMock = require('react');
  const makeNative = () => {
    const native: any = {
      kind: 'native',
      disallowInterruption: () => native,
      shouldCancelWhenOutside: () => native,
    };
    return native;
  };
  const makePan = () => {
    const handlers: Record<string, any> = {};
    const externalBlocks: unknown[] = [];
    const pan: any = {
      kind: 'pan',
      handlers,
      externalBlocks,
      minDistance: () => pan,
      activateAfterLongPress: () => pan,
      shouldCancelWhenOutside: () => pan,
      hitSlop: () => pan,
      blocksExternalGesture: (...gestures: unknown[]) => {
        externalBlocks.push(...gestures);
        return pan;
      },
      onBegin: (fn: any) => {
        handlers.onBegin = fn;
        return pan;
      },
      onStart: (fn: any) => {
        handlers.onStart = fn;
        return pan;
      },
      onUpdate: (fn: any) => {
        handlers.onUpdate = fn;
        return pan;
      },
      onEnd: (fn: any) => {
        handlers.onEnd = fn;
        return pan;
      },
      onFinalize: (fn: any) => {
        handlers.onFinalize = fn;
        return pan;
      },
    };
    return pan;
  };
  return {
    GestureHandlerRootView: ({children, ...props}: any) =>
      ReactMock.createElement('GestureHandlerRootView', props, children),
    Gesture: {Pan: makePan, Native: makeNative},
    GestureDetector: ({children, gesture}: any) =>
      ReactMock.createElement('GestureDetector', {gesture}, children),
  };
});
jest.mock('@expo/vector-icons', () => ({MaterialIcons: 'MaterialIcons'}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');

const mockTabNavigate = jest.fn();
const mockStackNavigate = jest.fn();
const mockNavigation = {
  navigate: mockStackNavigate,
  goBack: jest.fn(),
  canGoBack: () => false,
  getParent: () => ({navigate: mockTabNavigate}),
};

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: () => {},
  useIsFocused: () => true,
  useNavigation: () => mockTabNavigate && {navigate: mockTabNavigate},
}));

jest.mock('../src/lib/tv', () => ({isTV: false}));
const mockTvModule = jest.requireMock('../src/lib/tv') as {isTV: boolean};
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#000',
    onBackground: '#fff',
    primary: '#aabbcc',
    onPrimary: '#000',
    secondaryContainer: '#223344',
    onSecondaryContainer: '#fff',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
    onSurface: '#ffffff',
    onSurfaceVariant: '#bbbbbb',
    outlineVariant: '#444444',
  }),
}));
jest.mock('../src/theme/ThemeBackdropContext', () => ({
  useThemeBackdrop: () => () => null,
}));
jest.mock('../src/components/tv', () => {
  const ReactMock = require('react');
  const {Pressable, View} = require('react-native');
  return {
    TVFocusGuide: ({children, ...props}: any) =>
      ReactMock.createElement(View, props, children),
    TVFocusable: ReactMock.forwardRef(({children, ...props}: any, ref: any) =>
      ReactMock.createElement(
        Pressable,
        {...props, ref},
        typeof children === 'function' ? children({focused: false}) : children,
      ),
    ),
  };
});
jest.mock('../src/components/ui/Text', () => {
  const ReactMock = require('react');
  const {Text} = require('react-native');
  return ({children, ...props}: any) => ReactMock.createElement(Text, props, children);
});
jest.mock('../src/components/ui/SettingsSearchTarget', () => {
  const ReactMock = require('react');
  const {ScrollView: RNScrollView} = require('react-native');
  return {
    SettingsSearchScrollView: ({children, ...props}: any) =>
      ReactMock.createElement(RNScrollView, props, children),
  };
});
jest.mock('../src/components/ui/SettingsSection', () => {
  const ReactMock = require('react');
  const {Text, View} = require('react-native');
  return ({title, children}: any) =>
    ReactMock.createElement(View, null, ReactMock.createElement(Text, null, title), children);
});
jest.mock('../src/components/ui/SettingsRow', () => {
  const ReactMock = require('react');
  const {Pressable, Text} = require('react-native');
  return ({title, description, onPress}: any) =>
    ReactMock.createElement(
      Pressable,
      {accessibilityRole: 'button', accessibilityLabel: title, onPress},
      ReactMock.createElement(Text, null, title),
      description ? ReactMock.createElement(Text, null, description) : null,
    );
});
jest.mock('../src/components/ui/SettingsSwitchRow', () => {
  const ReactMock = require('react');
  const {Pressable, Text} = require('react-native');
  return ({title, description, value, onValueChange}: any) =>
    ReactMock.createElement(
      Pressable,
      {
        accessibilityRole: 'switch',
        accessibilityLabel: title,
        accessibilityState: {checked: value},
        onPress: () => onValueChange(!value),
      },
      ReactMock.createElement(Text, null, title),
      description ? ReactMock.createElement(Text, null, description) : null,
    );
});
jest.mock('../src/components/ui/SettingsChoiceDialog', () => () => null);
jest.mock('../src/components/ui/SettingsTopBlur', () => ({
  useSettingsTopBlur: () => ({topInset: 0, onScroll: jest.fn(), blurElement: null}),
}));
jest.mock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
  useFloatingTabBarInset: () => 0,
}));
jest.mock('../src/screens/settings/components/AppearancePreference', () => () => null);
jest.mock('../src/screens/settings/components/DnsPreference', () => () => null);
jest.mock('../src/screens/settings/components/GitHubStarButton', () => () => null);
jest.mock('../src/components/ui/ScreenSafeArea', () => {
  const ReactMock = require('react');
  const {View} = require('react-native');
  return ({children, ...props}: any) => ReactMock.createElement(View, props, children);
});
jest.mock('../src/components/ui/SearchField', () => 'SearchField');
jest.mock('../src/components/ui/Button', () => 'Button');
jest.mock('../src/components/RenderProviderFLagIcon', () => () => null);
jest.mock('../src/components/ProviderAdultBadge', () => () => null);
jest.mock('../src/lib/discord/discordPresence', () => ({
  isDiscordPresenceSupported: () => false,
}));
jest.mock('../src/lib/appBuildConfig', () => ({
  isPlayStoreBuild: () => false,
  getEmbeddedAppExtra: () => ({}),
}));
jest.mock('../src/lib/hooks/useVisibleProviders', () => ({
  useBrowsingProvider: () => ({value: 'prov-1', display_name: 'One'}),
  useVisibleInstalledProviders: () => [
    {value: 'prov-1', display_name: 'One', type: 'global', version: '1.0'},
  ],
}));
jest.mock('../src/lib/zustand/followedShowsStore', () => ({
  __esModule: true,
  default: (select: any) => select({shows: [], updateInterval: 'daily'}),
}));
jest.mock('../src/lib/storage/FollowedShowsStorage', () => ({
  EPISODE_UPDATE_INTERVAL_OPTIONS: [
    {value: 'off'},
    {value: 'custom'},
    {value: '12h'},
    {value: '24h'},
    {value: '48h'},
    {value: '72h'},
    {value: '168h'},
  ],
  getEpisodeUpdateIntervalLabel: () => 'Daily',
}));
jest.mock('../src/lib/zustand/tvNavigationStore', () => {
  const store = () => null;
  store.getState = () => ({setActiveScreenFocusHandle: jest.fn()});
  return {__esModule: true, default: store};
});
jest.mock('../src/lib/performance/idleWork', () => ({
  scheduleDeferredRender: () => () => {},
}));

import {
  DEFAULT_NAVIGATION_TAB_ORDER,
  formatNavigationTabsSummary,
  getHiddenNavigationTabsInOrder,
  getVisibleNavigationTabs,
  isDefaultNavigationTabsConfig,
  navigateToSettingsScreen,
  navigateToTabDestination,
  normalizeHiddenNavigationTabs,
  normalizeNavigationTabOrder,
} from '../src/lib/navigation/navigationTabs';
import {createBackup, restoreBackup} from '../src/lib/backup';
import {SettingsKeys} from '../src/lib/storage/settingsKeys';
import {mainStorage} from '../src/lib/storage/StorageService';
import useNavigationPreferencesStore from '../src/lib/zustand/navigationPreferencesStore';
import Appearance from '../src/screens/settings/Appearance';
import Settings from '../src/screens/settings/Settings';

const textOf = (node: any): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  const children = Array.isArray(node.children) ? node.children : [];
  return children.map(textOf).join('');
};

describe('navigation tabs customization', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    jest.clearAllMocks();
    mockTvModule.isTV = false;
    mockMainStore.clear();
    mockTrackStore.clear();
    mockCacheStore.clear();
    useNavigationPreferencesStore.getState().syncFromStorage();
  });

  afterEach(() => {
    if (tree) {
      act(() => tree!.unmount());
      tree = undefined;
    }
  });

  it('normalizes order/hidden tabs, enforces Settings visibility, and formats summary', () => {
    expect(
      normalizeNavigationTabOrder([
        'FeedStack',
        'UnknownTab',
        'FeedStack',
        'HomeStack',
      ]),
    ).toEqual([
      'FeedStack',
      'HomeStack',
      'SearchStack',
      'WatchListStack',
      'DownloadsStack',
      'SettingsStack',
    ]);

    expect(
      normalizeHiddenNavigationTabs([
        'DownloadsStack',
        'SettingsStack',
        'Invalid',
        'DownloadsStack',
      ]),
    ).toEqual(['DownloadsStack']);

    expect(
      getVisibleNavigationTabs(
        ['FeedStack', 'HomeStack', 'SettingsStack'],
        ['FeedStack'],
      ),
    ).toEqual([
      'HomeStack',
      'SettingsStack',
      'SearchStack',
      'WatchListStack',
      'DownloadsStack',
    ]);

    expect(
      getHiddenNavigationTabsInOrder(
        ['DownloadsStack', 'HomeStack', 'FeedStack'],
        ['FeedStack', 'DownloadsStack'],
      ),
    ).toEqual(['DownloadsStack', 'FeedStack']);

    expect(
      isDefaultNavigationTabsConfig([...DEFAULT_NAVIGATION_TAB_ORDER], []),
    ).toBe(true);
    expect(
      formatNavigationTabsSummary([...DEFAULT_NAVIGATION_TAB_ORDER], []),
    ).toBe('Reorder or hide navigation tabs');
    expect(
      formatNavigationTabsSummary(
        ['FeedStack', 'HomeStack', 'SearchStack', 'WatchListStack', 'DownloadsStack', 'SettingsStack'],
        [],
      ),
    ).toBe('Custom order');
    expect(
      formatNavigationTabsSummary(
        ['DownloadsStack', 'FeedStack', 'HomeStack', 'SearchStack', 'WatchListStack', 'SettingsStack'],
        ['FeedStack', 'DownloadsStack'],
      ),
    ).toBe('Hidden: Downloads, Feed');
  });

  it('routes cross-tab navigation cleanly when tabs are visible or inside SettingsStack', () => {
    // Already inside SettingsStack (FeedStack is hidden)
    const settingsStackNav = {
      navigate: jest.fn(),
      getState: () => ({
        type: 'stack',
        routeNames: ['Settings', 'Extensions', 'FeedStack', 'SearchStack'],
      }),
      getParent: () => tabHostHidden,
    };
    const tabHostHidden = {
      navigate: jest.fn(),
      getState: () => ({
        type: 'tab',
        routeNames: ['HomeStack', 'SettingsStack'],
      }),
    };
    const feedInsideSettingsNav = {
      navigate: jest.fn(),
      getState: () => ({type: 'stack', routeNames: ['Feed', 'Info']}),
      getParent: () => settingsStackNav,
    };

    navigateToSettingsScreen(feedInsideSettingsNav, 'Extensions');
    expect(settingsStackNav.navigate).toHaveBeenCalledWith('Extensions', undefined);

    // SearchStack is mounted inside SettingsStack -> navigates directly on settingsStackNav
    navigateToTabDestination(feedInsideSettingsNav, 'SearchStack', {
      screen: 'SearchResults',
      params: {filter: 'Dune'},
    });
    expect(settingsStackNav.navigate).toHaveBeenCalledWith('SearchStack', {
      screen: 'SearchResults',
      params: {filter: 'Dune'},
    });

    // Visible HomeStack on tab host -> navigates on tabHostHidden
    navigateToTabDestination(feedInsideSettingsNav, 'HomeStack');
    expect(tabHostHidden.navigate).toHaveBeenCalledWith('HomeStack', undefined);

    // Hidden WatchListStack not in current stack -> navigates via SettingsStack
    const visibleHomeNav = {
      navigate: jest.fn(),
      getState: () => ({type: 'stack', routeNames: ['Home', 'Info']}),
      getParent: () => tabHostHidden,
    };
    navigateToTabDestination(visibleHomeNav, 'WatchListStack', {
      screen: 'LocalContent',
    });
    expect(tabHostHidden.navigate).toHaveBeenCalledWith('SettingsStack', {
      screen: 'WatchListStack',
      params: {screen: 'LocalContent'},
      initial: false,
    });
  });

  it('Appearance hides separate Downloads switch, opens Navigation tabs modal to reorder/hide, protects Settings, and resets', async () => {
    await act(async () => {
      tree = renderer.create(
        <Appearance navigation={mockNavigation as any} route={{} as any} />,
      );
    });

    // Separate Hide downloads tab toggle is removed
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Hide downloads tab'}),
    ).toHaveLength(0);

    // Open Navigation tabs modal
    await act(async () => {
      tree!.root
        .findByProps({accessibilityLabel: 'Navigation tabs'})
        .props.onPress();
    });

    // Settings has lock indicator and cannot be hidden
    expect(
      tree!.root.findByProps({
        accessibilityLabel: 'Settings tab cannot be hidden',
      }),
    ).toBeDefined();
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Hide Settings tab'}),
    ).toHaveLength(0);

    // Toggle Downloads and Feed hidden
    await act(async () => {
      tree!.root
        .findByProps({accessibilityLabel: 'Hide Downloads tab'})
        .props.onPress();
    });
    await act(async () => {
      tree!.root
        .findByProps({accessibilityLabel: 'Hide Feed tab'})
        .props.onPress();
    });
    expect(useNavigationPreferencesStore.getState().hiddenNavigationTabs).toEqual([
      'DownloadsStack',
      'FeedStack',
    ]);
    expect(useNavigationPreferencesStore.getState().hideDownloadsTab).toBe(true);

    // Defensive check: direct call cannot hide SettingsStack
    await act(async () => {
      useNavigationPreferencesStore
        .getState()
        .toggleNavigationTabHidden('SettingsStack');
    });
    expect(
      useNavigationPreferencesStore.getState().hiddenNavigationTabs,
    ).not.toContain('SettingsStack');

    const modalScroll = () =>
      tree!.root
        .findAllByType('GestureDetector' as any)
        .find(n => n.props.gesture?.kind === 'native')!
        .findByType(ScrollView);

    // Drag Home handle down 1 slot to reorder after Feed
    const pan = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(
        n =>
          n.props.gesture?.kind === 'pan' &&
          n.findAll(c => c.props?.accessibilityLabel === 'Reorder Home')
            .length > 0,
      )!.props.gesture;
    await act(async () => {
      pan.handlers.onBegin();
    });
    expect(modalScroll().props.scrollEnabled).toBe(false);
    await act(async () => {
      pan.handlers.onStart();
      pan.handlers.onUpdate({translationY: 70});
      pan.handlers.onEnd();
    });
    expect(modalScroll().props.scrollEnabled).toBe(true);
    expect(useNavigationPreferencesStore.getState().navigationTabOrder.slice(0, 2)).toEqual([
      'FeedStack',
      'HomeStack',
    ]);

    // Reset to default restores order and clears hidden tabs
    await act(async () => {
      tree!.root
        .findByProps({accessibilityLabel: 'Reset to default'})
        .props.onPress();
    });
    expect(useNavigationPreferencesStore.getState().navigationTabOrder).toEqual(
      DEFAULT_NAVIGATION_TAB_ORDER,
    );
    expect(useNavigationPreferencesStore.getState().hiddenNavigationTabs).toEqual([]);
    expect(useNavigationPreferencesStore.getState().hideDownloadsTab).toBe(false);
  });

  it('TV mode exposes arrow move buttons in NavigationTabsModal', async () => {
    mockTvModule.isTV = true;
    await act(async () => {
      tree = renderer.create(
        <Appearance navigation={mockNavigation as any} route={{} as any} />,
      );
    });
    await act(async () => {
      tree!.root
        .findByProps({accessibilityLabel: 'Navigation tabs'})
        .props.onPress();
    });
    await act(async () => {
      tree!.root.findByProps({accessibilityLabel: 'Move Feed up'}).props.onPress();
    });
    expect(
      useNavigationPreferencesStore.getState().navigationTabOrder.slice(0, 2),
    ).toEqual(['FeedStack', 'HomeStack']);
  });

  it('Settings lists hidden tabs in configured order under Navigation and opens them on tap', async () => {
    useNavigationPreferencesStore
      .getState()
      .setNavigationTabOrder([
        'FeedStack',
        'HomeStack',
        'DownloadsStack',
        'SearchStack',
        'WatchListStack',
        'SettingsStack',
      ]);
    useNavigationPreferencesStore
      .getState()
      .setHiddenNavigationTabs(['DownloadsStack', 'FeedStack', 'HomeStack']);

    await act(async () => {
      tree = renderer.create(
        <Settings navigation={mockNavigation as any} route={{} as any} />,
      );
    });

    const renderedText = textOf(tree!.root);
    expect(renderedText).toContain('Navigation');
    expect(renderedText).not.toContain('Account & Sync');
    expect(renderedText).toContain('Social & Tracking');
    expect(renderedText.indexOf('Feed')).toBeLessThan(
      renderedText.indexOf('Downloads'),
    );

    await act(async () => {
      tree!.root.findByProps({accessibilityLabel: 'Feed'}).props.onPress();
    });
    expect(mockStackNavigate).toHaveBeenCalledWith('FeedStack');

    // Selecting a provider navigates inside SettingsStack when HomeStack is hidden
    await act(async () => {
      tree!.root
        .findAll(n => typeof n.props?.onPress === 'function' && textOf(n).includes('One'))
        .slice(-1)[0]
        .props.onPress();
    });
    expect(mockStackNavigate).toHaveBeenCalledWith('HomeStack');
    expect(mockTabNavigate).not.toHaveBeenCalledWith('HomeStack');
  });

  it('backs up and restores navigation tab order/visibility and migrates legacy hideDownloadsTab backups', () => {
    useNavigationPreferencesStore
      .getState()
      .setNavigationTabOrder([
        'SearchStack',
        'HomeStack',
        'FeedStack',
        'WatchListStack',
        'DownloadsStack',
        'SettingsStack',
      ]);
    useNavigationPreferencesStore
      .getState()
      .setHiddenNavigationTabs(['FeedStack', 'DownloadsStack']);

    const backup = createBackup({
      settings: true,
      library: false,
      providers: false,
      history: false,
      progress: false,
      followedShows: false,
      feed: false,
    });

    mockMainStore.clear();
    useNavigationPreferencesStore.getState().syncFromStorage();

    // Tamper backup to try hiding SettingsStack
    backup.settings![SettingsKeys.HIDDEN_NAVIGATION_TABS] = [
      'FeedStack',
      'SettingsStack' as any,
    ];
    restoreBackup(backup);

    expect(
      useNavigationPreferencesStore.getState().navigationTabOrder[0],
    ).toBe('SearchStack');
    expect(useNavigationPreferencesStore.getState().hiddenNavigationTabs).toEqual([
      'FeedStack',
    ]);

    // Legacy backup without HIDDEN_NAVIGATION_TABS
    restoreBackup({
      app: 'vega',
      version: 2,
      createdAt: new Date().toISOString(),
      settings: {
        [SettingsKeys.HIDE_DOWNLOADS_TAB]: true,
      },
    });
    expect(useNavigationPreferencesStore.getState().hiddenNavigationTabs).toEqual([
      'DownloadsStack',
    ]);
    expect(
      mainStorage.getArray<string>(SettingsKeys.HIDDEN_NAVIGATION_TABS),
    ).toEqual(['DownloadsStack']);
  });
});
