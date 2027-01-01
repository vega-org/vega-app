import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import React from 'react';
import {BackHandler, Platform, Share, StyleSheet, TextInput as NativeTextInput} from 'react-native';
import renderer, {act} from 'react-test-renderer';

let mockFinishTransition: ((finished: boolean) => void) | undefined;
let mockDeferTransition = false;
let mockRunFocusEffects = false;
const mockNavigate = jest.fn();
const mockParentNavigate = jest.fn();
const mockGetSearchPosts = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockGetCatalogAndGenres = jest.fn<(...args: any[]) => Promise<any>>();
const mockGetPosts = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockShowAppDialog = jest.fn();
const mockFetchFeedCatalogPage = jest.fn<(...args: any[]) => Promise<any>>();
const mockFetchConnectedList = jest.fn<(...args: any[]) => Promise<any>>();
const mockPreviewAndResolveImport = jest.fn<(...args: any[]) => Promise<any>>();
const mockPreviewTmdbPublicList = jest.fn<(...args: any[]) => Promise<any>>();
const mockSearchTmdbTitles = jest.fn<(...args: any[]) => Promise<any>>();
const mockFetchFeedHeroMetadata = jest.fn<(...args: any[]) => Promise<any>>();
const mockFetchFeedHeroFallbackItems = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock('react-native-mmkv-storage', () => {
  const trackingStore = new Map<string, string>();
  const mainStore = new Map<string, string>();
  const cacheStore = new Map<string, string>();
  return {
    mockTrackingStore: trackingStore,
    mockMainStore: mainStore,
    mockCacheStore: cacheStore,
    MMKVLoader: class {
      private instanceId = 'default';
      withInstanceID(id: string) {
        this.instanceId = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        const store =
          this.instanceId === 'tracking'
            ? trackingStore
            : this.instanceId === 'cache'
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
            const val = store.get(key);
            return val === undefined ? undefined : val === 'true';
          },
          setBool: (key: string, value: boolean) => {
            store.set(key, String(value));
          },
          getInt: (key: string) => {
            const val = store.get(key);
            return val === undefined ? undefined : Number(val);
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

const {mockTrackingStore, mockMainStore, mockCacheStore} = jest.requireMock(
  'react-native-mmkv-storage',
) as {
  mockTrackingStore: Map<string, string>;
  mockMainStore: Map<string, string>;
  mockCacheStore: Map<string, string>;
};

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/docs',
  ExternalDirectoryPath: '/mock/ext',
  exists: jest.fn(async () => false),
  readDir: jest.fn(async () => []),
}));
jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
  isSafDownloadLocation: () => false,
  getSafEntryName: () => '',
}));
jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => ({
    tmdbApiKey: 'tmdb-key',
    traktClientId: 'trakt-key',
    malClientId: 'mal-key',
    anilistClientId: '1',
  }),
}));
jest.mock('@react-navigation/native', () => {
  const ReactMock = require('react');
  return {
    useNavigation: () => ({
      navigate: mockNavigate,
      goBack: jest.fn(),
      getParent: () => ({navigate: mockParentNavigate}),
    }),
    useIsFocused: () => true,
    useFocusEffect: (effect: () => void | (() => void)) =>
      ReactMock.useEffect(() => (mockRunFocusEffects ? effect() : undefined), [effect]),
    NavigationContext: ReactMock.createContext(undefined),
  };
});
const mockSuggestions = jest.fn<(...args: any[]) => Promise<any[]>>();
jest.mock('../src/lib/services/imdbSuggestions', () => ({
  fetchIMDbSuggestions: (...args: any[]) => mockSuggestions(...args),
}));
jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));
jest.mock('react-native-haptic-feedback', () => ({
  __esModule: true,
  default: {trigger: jest.fn()},
  HapticFeedbackTypes: {
    effectTick: 'effectTick',
    effectClick: 'effectClick',
    impactMedium: 'impactMedium',
    effectHeavyClick: 'effectHeavyClick',
  },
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
    FadeIn: {duration: () => undefined},
    FadeInDown: {
      delay: () => ({
        springify: () => ({
          damping: () => ({
            stiffness: () => undefined,
          }),
        }),
      }),
    },
    cancelAnimation: jest.fn(),
    withSpring: (v: unknown) => v,
    withTiming: (
      v: unknown,
      _config?: unknown,
      callback?: (finished: boolean) => void,
    ) => {
      if (mockDeferTransition && callback) mockFinishTransition = callback;
      else callback?.(true);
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
      externalBlocks: [],
      blocksExternalGesture: (other: unknown) => {
        native.externalBlocks.push(other);
        return native;
      },
      disallowInterruption: (value: boolean) => {
        native.disallowsInterruption = value;
        return native;
      },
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
      enabled: () => pan,
      maxPointers: (count: number) => {
        pan.pointers = count;
        return pan;
      },
      activeOffsetX: () => pan,
      failOffsetY: (range: number[]) => {
        pan.verticalLimits = range;
        return pan;
      },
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
jest.mock('expo-blur', () => ({BlurView: 'BlurView'}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');
jest.mock('react-native-svg', () => {
  const ReactMock = require('react');
  return {
    __esModule: true,
    default: ({children}: any) => ReactMock.createElement('Svg', null, children),
    Path: (props: any) => ReactMock.createElement('Path', props),
    Defs: ({children}: any) => ReactMock.createElement('Defs', null, children),
    LinearGradient: ({children, ...props}: any) =>
      ReactMock.createElement('LinearGradient', props, children),
    Stop: (props: any) => ReactMock.createElement('Stop', props),
  };
});
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#000',
    onBackground: '#fff',
    primary: '#aabbcc',
    onPrimary: '#000',
    primaryContainer: '#112233',
    onPrimaryContainer: '#fff',
    secondary: '#99aabb',
    secondaryContainer: '#223344',
    onSecondaryContainer: '#fff',
    surfaceContainer: '#181818',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
    onSurface: '#ffffff',
    onSurfaceVariant: '#bbbbbb',
    outlineVariant: '#444444',
    error: '#ff6666',
    errorContainer: '#441111',
    onErrorContainer: '#ffcccc',
  }),
  useM3HostTheme: () => ({}),
}));
jest.mock('../src/theme/ThemeBackdropContext', () => ({
  useThemeBackdrop: () => () => null,
  useAmbientBackdrop: () => undefined,
}));
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/lib/tv/constants', () => ({isTV: false}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('../src/lib/tv/useTVRemote', () => ({useTVRemote: () => {}}));
jest.mock('../src/lib/tv/useTVNavFocusMemory', () => ({
  useSafeIsNavFocused: () => true,
  useTVNavFocusMemory: () => ({
    preferredFocus: false,
    onFocus: () => {},
    onBlur: () => {},
  }),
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
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('../src/components/ui/FocusedStatusBar', () => () => null);
jest.mock('../src/components/ui/StatusBarScrim', () => () => null);
jest.mock('../src/components/ui/SearchField', () => {
  const ReactMock = require('react');
  const {TextInput, Pressable, Text, View} = require('react-native');
  return ({value, onChangeText, onClear, placeholder, onSubmit}: any) =>
    ReactMock.createElement(
      View,
      null,
      ReactMock.createElement(TextInput, {
        accessibilityLabel: placeholder || 'Search',
        value,
        placeholder,
        onChangeText,
        onSubmitEditing: () => onSubmit(value),
      }),
      value
        ? ReactMock.createElement(
            Pressable,
            {accessibilityRole: 'button', accessibilityLabel: 'Clear search', onPress: onClear},
            ReactMock.createElement(Text, null, 'Clear'),
          )
        : null,
    );
});
jest.mock('../src/components/ui/Button', () => {
  const ReactMock = require('react');
  const {Pressable, Text} = require('react-native');
  return ({children, onPress}: any) =>
    ReactMock.createElement(
      Pressable,
      {accessibilityRole: 'button', accessibilityLabel: String(children), onPress},
      ReactMock.createElement(Text, null, children),
    );
});
jest.mock('../src/lib/hooks/useHomePageData', () => ({
  useArtworkShape: () => ({ready: true, posterLike: false}),
  prefetchArtworkShape: jest.fn(),
}));
jest.mock('../src/lib/imageAccent', () => ({
  extractImageAmbientPalette: jest.fn(async () => undefined),
  getCachedAmbientPalette: () => undefined,
  getImageAccent: async (_uri: string | undefined, fallback: string) => fallback,
}));
jest.mock('../src/components/ui/LoadingIndicator', () => 'LoadingIndicator');
jest.mock('../src/components/Skeleton', () => 'SkeletonLoader');
jest.mock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
  useFloatingTabBarInset: () => 0,
}));
jest.mock('../src/components/library/LibraryCollectionDialog', () => 'LibraryCollectionDialog');
jest.mock('../src/lib/zustand/appDialogStore', () => ({
  showAppDialog: (...args: any[]) => mockShowAppDialog(...args),
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getSearchPosts: (...args: any[]) => mockGetSearchPosts(...args),
    getCatalogAndGenres: (...args: any[]) => mockGetCatalogAndGenres(...args),
    getPosts: (...args: any[]) => mockGetPosts(...args),
  },
}));
jest.mock('../src/lib/library/externalListApi', () => ({
  fetchConnectedList: (...args: any[]) => mockFetchConnectedList(...args),
  fetchImportedList: jest.fn(),
  fetchLazyExternalTab: jest.fn(),
  mapTraktMediaItem: jest.fn(),
  previewAndResolveImport: (...args: any[]) => mockPreviewAndResolveImport(...args),
}));
jest.mock('../src/lib/feed/tmdbCatalogApi', () => ({
  fetchTmdbCatalogPage: jest.fn(),
  fetchTmdbReleases: jest.fn(async () => ({items: [], hasNextPage: false})),
  getOptionalTmdbApiKey: () => 'tmdb-key',
  parseTmdbListInput: jest.fn(),
  previewTmdbPublicList: (...args: any[]) => mockPreviewTmdbPublicList(...args),
  searchTmdbTitles: (...args: any[]) => mockSearchTmdbTitles(...args),
}));
jest.mock('../src/lib/feed/tvmazeSchedule', () => ({
  fetchStreamingReleases: jest.fn(async (day: string) => [{
    key: 'tvmaze:series:78665:3791179',
    kind: 'external',
    item: {
      key: 'tvmaze:series:78665',
      title: 'Dexter: Resurrection',
      kind: 'series',
      service: 'tvmaze',
      imdbId: 'tt33043892',
      remoteId: '78665',
    },
    season: 2,
    episode: 10,
    airingAt: new Date(day + 'T12:00:00').getTime(),
  }]),
}));
jest.mock('../src/lib/feed/aniListCatalogApi', () => ({
  ...jest.requireActual('../src/lib/feed/aniListCatalogApi'),
  fetchAnimeReleases: jest.fn(async () => ({
    items: [{
      key: 'episode-38',
      kind: 'external',
      item: {
        key: 'series-1',
        title: 'Calendar series',
        poster: 'https://img.test/cover.jpg',
        kind: 'series',
        service: 'anilist',
        remoteId: '1',
      },
      episode: 38,
      airingAt: Date.now() - 60000,
    }],
    hasNextPage: false,
  })),
}));
jest.mock('../src/lib/feed/feedHeroApi', () => {
  const actual = jest.requireActual('../src/lib/feed/feedHeroApi') as typeof import('../src/lib/feed/feedHeroApi');
  return {
    ...actual,
    fetchFeedHeroMetadata: (...args: any[]) => mockFetchFeedHeroMetadata(...args),
    fetchFeedHeroFallbackItems: (...args: any[]) => mockFetchFeedHeroFallbackItems(...args),
  };
});
jest.mock('../src/lib/feed/feedCatalogApi', () => ({
  fetchFeedCatalogPage: (...args: any[]) => mockFetchFeedCatalogPage(...args),
  getFeedCatalogAccountScope: () => 'public',
  getLibraryLocalFeedItems: () => [],
}));

import {FlatList, ScrollView} from 'react-native';
import ManageFeedModal from '../src/components/feed/ManageFeedModal';
import ReleaseCalendar from '../src/components/feed/ReleaseCalendar';
import {externalItemKey} from '../src/lib/library/externalListTypes';
import {__resetTrackingStorageForTests} from '../src/lib/tracking/storage';
import useContentStore from '../src/lib/zustand/contentStore';
import useContinueWatchingStore from '../src/lib/zustand/continueWatchingStore';
import useNavigationPreferencesStore from '../src/lib/zustand/navigationPreferencesStore';
import useExternalListStore from '../src/lib/zustand/externalListStore';
import useFollowedShowsStore from '../src/lib/zustand/followedShowsStore';
import useWatchListStore from '../src/lib/zustand/watchListStore';
import {watchListStorage} from '../src/lib/storage/WatchListStorage';
import {libraryFeedItem} from '../src/lib/feed/feedTypes';
import useFeedStore from '../src/lib/zustand/feedStore';
import Feed from '../src/screens/feed/Feed';
import FeedCatalog from '../src/screens/feed/FeedCatalog';

const flush = () =>
  act(async () => {
    await new Promise(resolve => setTimeout(resolve, 30));
  });

const textOf = (node: any): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  const children = Array.isArray(node.children) ? node.children : [];
  return children.map(textOf).join('');
};

const isExposed = (node: renderer.ReactTestInstance) => {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (parent.props.accessibilityElementsHidden) return false;
  }
  return true;
};

describe('Feed UI flows', () => {
  let client: QueryClient;
  let tree: renderer.ReactTestRenderer | undefined;
  let shareSpy: jest.SpiedFunction<typeof Share.share>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockDeferTransition = false;
    mockRunFocusEffects = false;
    mockFinishTransition = undefined;
    mockTrackingStore.clear();
    mockMainStore.clear();
    mockCacheStore.clear();
    __resetTrackingStorageForTests();
    useFeedStore.getState().reloadFromStorage();
    useExternalListStore.getState().reloadFromStorage();
    useWatchListStore.setState({watchList: [], collections: watchListStorage.getCollections()});
    useContentStore.setState({
      provider: {
        value: 'cinema',
        display_name: 'CinemaProvider',
        version: '1.0.0',
        installed: true,
        disabled: false,
        type: 'global',
      } as any,
      installedProviders: [
        {
          value: 'cinema',
          display_name: 'CinemaProvider',
          version: '1.0.0',
          installed: true,
          disabled: false,
          type: 'global',
        } as any,
      ],
    });
    client = new QueryClient({
      defaultOptions: {queries: {retry: false, gcTime: 0}},
    });
    shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({action: Share.sharedAction});
  });

  afterEach(() => {
    if (tree) {
      const mounted = tree;
      tree = undefined;
      act(() => mounted.unmount());
    }
    client.clear();
    shareSpy.mockRestore();
  });

  it('adds the live Continue Watching row only when its Appearance setting is enabled', async () => {
    const previousItems = useContinueWatchingStore.getState().items;
    const {showContinueWatching, setShowContinueWatching} = useNavigationPreferencesStore.getState();
    useFeedStore.setState({catalogs: [], showHero: false});
    setShowContinueWatching(false);

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <Feed />
          </QueryClientProvider>,
        );
      });

      const press = (label: string) =>
        tree!.root.findAllByProps({accessibilityLabel: label})[0].props.onPress();
      const addLabel = 'Continue Watching, Pick up where you left off';
      act(() => press('Manage catalogs'));
      act(() => press('Add catalog'));
      expect(tree!.root.findAllByProps({accessibilityLabel: addLabel})).toHaveLength(0);

      act(() => setShowContinueWatching(true));
      act(() => press(addLabel));
      act(() => useFeedStore.getState().reloadFromStorage());
      expect(useFeedStore.getState().catalogs).toEqual([
        expect.objectContaining({
          source: {kind: 'library-continue-watching'},
        }),
      ]);
      expect(textOf(tree!.root)).toContain('Videos you start watching will appear here.');

      await act(async () => useContinueWatchingStore.setState({items: [{
        id: 'started-show',
        title: 'Started show',
        infoUrl: 'https://example.test/show',
        providerValue: 'cinema',
        type: 'series',
        episode: {title: 'Episode 1', link: 'https://example.test/episode-1'},
        position: 120,
        duration: 1200,
        updatedAt: 1,
      }]}));
      const card = tree!.root.findAll(node =>
        typeof node.props.onPress === 'function' && textOf(node).includes('Started show'),
      )[0];
      expect(card).toBeDefined();
      act(() => card.props.onPress());
      expect(mockNavigate).toHaveBeenCalledWith('Info', {
        link: 'https://example.test/show',
        provider: 'cinema',
      });

      act(() => press('Manage catalogs'));
      act(() => press('Add catalog'));
      expect(tree!.root.findAllByProps({accessibilityLabel: addLabel})).toHaveLength(0);
      act(() => press('Close add catalog'));

      act(() => setShowContinueWatching(false));
      expect(textOf(tree!.root)).not.toContain('Started show');
      await act(async () => setShowContinueWatching(true));
      expect(textOf(tree!.root)).toContain('Started show');
    } finally {
      act(() => {
        setShowContinueWatching(showContinueWatching);
        useContinueWatchingStore.setState({items: previousItems});
      });
    }
  });

  it('loads Calendar on demand and retains the selected filter across tab changes', async () => {
    const {fetchTmdbReleases} = require('../src/lib/feed/tmdbCatalogApi');
    mockFetchFeedCatalogPage.mockResolvedValue({
      page: 1,
      hasNextPage: false,
      items: [],
    });
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    expect(fetchTmdbReleases).not.toHaveBeenCalled();
    const button = (label: string) =>
      tree!.root.findAll(
        n => typeof n.props.onPress === 'function' && textOf(n) === label,
      )[0];
    const pager = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(node => node.props.gesture.kind === 'pan')!.props.gesture;
    const swipe = {translationX: -120, velocityX: -1000};
    expect(pager.pointers).toBe(1);
    expect(pager.verticalLimits).toEqual([-10, 10]);
    await act(async () => {
      pager.handlers.onStart();
      pager.handlers.onUpdate(swipe);
      pager.handlers.onEnd(swipe, false);
    });
    expect(fetchTmdbReleases).not.toHaveBeenCalled();
    mockDeferTransition = true;
    await act(async () => {
      pager.handlers.onStart();
      pager.handlers.onUpdate(swipe);
      pager.handlers.onEnd(swipe, true);
    });
    expect(fetchTmdbReleases).not.toHaveBeenCalled();
    mockDeferTransition = false;
    await act(async () => mockFinishTransition!(true));
    await flush();
    expect(fetchTmdbReleases).toHaveBeenCalledTimes(2);
    const release = tree!.root.findAll(
      n => n.props.accessibilityRole === 'button' &&
        typeof n.props.onPress === 'function' && textOf(n).includes('Calendar series'),
    )[0];
    // The Android release dropped layout styles supplied by a press-state callback.
    expect(StyleSheet.flatten(release.props.style)).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
    });
    expect(textOf(release)).toContain('Ep 38');
    expect(textOf(release)).toContain('Aired');
    act(() => release.props.onPress());
    expect(mockNavigate).toHaveBeenCalledWith('Info', expect.objectContaining({
      provider: 'external',
      externalItem: expect.objectContaining({title: 'Calendar series'}),
    }));
    expect(textOf(tree!.toJSON())).toContain('Dexter: Resurrection');
    expect(textOf(tree!.toJSON())).toContain('TV · S2E10');
    act(() => button('TV').props.onPress());
    expect(textOf(tree!.toJSON())).toContain('TV · S2E10');
    act(() => button('Anime').props.onPress());
    act(() =>
      tree!.root
        .findAllByProps({accessibilityLabel: 'Month view'})[0]
        .props.onPress(),
    );
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Next month'}).length,
    ).toBeGreaterThan(0);
    act(() => {
      const back = {translationX: 120, velocityX: 1000};
      pager.handlers.onStart();
      pager.handlers.onUpdate(back);
      pager.handlers.onEnd(back, true);
    });
    expect(button('Feed').props.accessibilityState.selected).toBe(true);
    act(() => button('Calendar').props.onPress());
    expect(button('Anime').props.accessibilityState.selected).toBe(true);
    expect(textOf(tree!.toJSON())).not.toContain('Load more');
    expect(textOf(tree!.toJSON())).not.toContain('TVmaze');
  });

  it('hides the Feed tab header when hero is enabled and uses infinite scroll on Calendar', async () => {
    const {fetchTmdbReleases} = require('../src/lib/feed/tmdbCatalogApi');
    fetchTmdbReleases.mockImplementation(
      async (source: string, _day: string, page: number) => ({
        items:
          source === 'movie' && page === 1
            ? [
                {
                  key: 'tmdb:movie:1',
                  kind: 'external',
                  item: {
                    key: 'tmdb:movie:1',
                    title: 'Page 1 Movie',
                    kind: 'movie',
                    service: 'tmdb',
                    remoteId: '1',
                  },
                },
              ]
            : source === 'movie' && page === 2
              ? [
                  {
                    key: 'tmdb:movie:2',
                    kind: 'external',
                    item: {
                      key: 'tmdb:movie:2',
                      title: 'Page 2 Movie',
                      kind: 'movie',
                      service: 'tmdb',
                      remoteId: '2',
                    },
                  },
                ]
              : [],
        hasNextPage: source === 'movie' && page === 1,
      }),
    );
    mockFetchFeedCatalogPage.mockResolvedValue({
      page: 1,
      hasNextPage: false,
      items: [],
    });
    mockFetchFeedHeroFallbackItems.mockResolvedValue([]);
    useFeedStore.getState().setShowHero(true);

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    await flush();

    // The offscreen Calendar can prepare its own tabs without exposing them on Feed.
    const visibleTabs = () => tree!.root.findAllByProps({accessibilityRole: 'tab'})
      .filter(isExposed);
    expect(visibleTabs()).toHaveLength(0);

    const pager = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(node => node.props.gesture.kind === 'pan')!.props.gesture;
    const swipe = {translationX: -120, velocityX: -1000};
    await act(async () => {
      pager.handlers.onStart();
      pager.handlers.onUpdate(swipe);
      pager.handlers.onEnd(swipe, true);
    });
    await flush();

    expect(visibleTabs().length).toBeGreaterThan(0);
    expect(textOf(tree!.toJSON())).toContain('Page 1 Movie');
    expect(textOf(tree!.toJSON())).not.toContain('Load more');
    expect(textOf(tree!.toJSON())).not.toContain('TVmaze');

    const lists = tree!.root.findAllByType(FlatList);
    const calendarList = lists[lists.length - 1];
    await act(async () => {
      calendarList.props.onEndReached?.();
    });
    await flush();

    expect(textOf(tree!.toJSON())).toContain('Page 2 Movie');
    expect(calendarList.props.ListFooterComponent).toBeNull();
    fetchTmdbReleases.mockReset();
    fetchTmdbReleases.mockResolvedValue({items: [], hasNextPage: false});
  });
  it('keeps Following loading until all unmatched schedule pages are checked', async () => {
    const {fetchTmdbReleases} = require('../src/lib/feed/tmdbCatalogApi');
    const previousShows = useFollowedShowsStore.getState().shows;
    useFollowedShowsStore.setState({
      shows: [{
        provider: 'cinema',
        link: 'https://cinema.test/followed',
        title: 'Unscheduled show',
      } as (typeof previousShows)[number]],
    });
    let finishSecondPage!: (page: {items: never[]; hasNextPage: boolean}) => void;
    const secondPage = new Promise(resolve => {
      finishSecondPage = resolve;
    });
    fetchTmdbReleases.mockImplementation(
      async (source: string, _day: string, page: number) =>
        source === 'tv' && page === 2
          ? secondPage
          : {items: [], hasNextPage: source === 'tv' && page === 1},
    );

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <ReleaseCalendar active bottom={0} onOpen={jest.fn()} />
          </QueryClientProvider>,
        );
      });
      await flush();
      const following = tree!.root.findAll(
        node => typeof node.props.onPress === 'function' && textOf(node) === 'Following',
      )[0];
      act(() => following.props.onPress());
      await flush();

      const list = () => tree!.root.findByType(FlatList);
      const emptyMessage = 'No matching followed shows in these results.';
      expect(fetchTmdbReleases).toHaveBeenCalledWith('tv', expect.any(String), 2, expect.anything());
      expect(list().props.onEndReached).toBeUndefined();
      expect(list().props.ListFooterComponent).not.toBeNull();
      expect(textOf(tree!.toJSON())).not.toContain(emptyMessage);

      await act(async () => finishSecondPage({items: [], hasNextPage: true}));
      await flush();
      await flush();

      expect(fetchTmdbReleases.mock.calls
        .filter(([source]: [string]) => source === 'tv')
        .map(([, , page]: [string, string, number]) => page)).toEqual([1, 2, 3]);
      expect(list().props.ListFooterComponent).toBeNull();
      expect(textOf(tree!.toJSON())).toContain(emptyMessage);
    } finally {
      act(() => useFollowedShowsStore.setState({shows: previousShows}));
      fetchTmdbReleases.mockReset();
      fetchTmdbReleases.mockResolvedValue({items: [], hasNextPage: false});
    }
  });
  it('renders default TMDB rows, isolates row errors, attaches provider cleanly, and shares via long-press menu', async () => {
    const duneKey = externalItemKey('tmdb', 'movie', '438631');
    mockFetchFeedCatalogPage.mockImplementation(async (catalog: any) => {
      if (catalog.id === 'default-tmdb-trending-week') {
        return {
          page: 1,
          hasNextPage: true,
          items: [
            {
              kind: 'external',
              key: duneKey,
              item: {
                key: duneKey,
                service: 'tmdb',
                remoteId: '438631',
                kind: 'movie',
                title: 'Dune',
                poster: 'https://img/dune.jpg',
                year: 2021,
                rating: 7.8,
                tmdbId: 438631,
                url: 'https://www.themoviedb.org/movie/438631',
              },
            },
          ],
        };
      }
      if (catalog.id === 'default-tmdb-popular-movies') {
        throw new Error('Popular failed');
      }
      return {page: 1, hasNextPage: false, items: []};
    });

    mockGetSearchPosts.mockResolvedValue([
      {
        title: 'Dune (2021)',
        link: 'https://cinema.test/dune',
        image: 'https://cinema.test/dune.jpg',
      },
    ]);

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Trending row rendered its poster, Popular row isolated its error with Retry
    expect(textOf(tree!.toJSON())).toContain('Trending This Week');
    expect(textOf(tree!.toJSON())).toContain('Dune');
    const gestures = () =>
      tree!.root.findAllByType('GestureDetector' as any).map(node => node.props.gesture);
    const pager = gestures().find(g => g.kind === 'pan');
    expect(pager).toBeDefined();
    const rowGesture = gestures().find(g => g.kind === 'native' && g.externalBlocks.includes(pager));
    expect(rowGesture?.disallowsInterruption).toBe(true);
    const swipe = (direction: number) => {
      const event = {translationX: direction * 120, velocityX: direction * 1000};
      pager.handlers.onStart();
      pager.handlers.onUpdate(event);
      pager.handlers.onEnd(event, true);
    };
    const trendingHeading = () =>
      tree!.root.findAllByProps({accessibilityLabel: 'Open Trending This Week'})[0];
    mockDeferTransition = true;
    try {
      act(() => swipe(-1));
      expect(isExposed(trendingHeading())).toBe(false);
      act(() => swipe(1));
      act(() => mockFinishTransition?.(true));
      expect(isExposed(trendingHeading())).toBe(true);
    } finally {
      mockDeferTransition = false;
      mockFinishTransition = undefined;
    }
    expect(gestures()).toContain(pager);
    expect(gestures()).toContain(rowGesture);
    expect(textOf(tree!.toJSON())).toContain('Popular failed');
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Retry Popular Movies'}).length,
    ).toBeGreaterThan(0);

    // Tapping heading navigates to FeedCatalog
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Open Trending This Week'})[0]
        .props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('FeedCatalog', {
      catalogId: 'default-tmdb-trending-week',
    });

    // The unlinked card opens metadata. Import is also available by long pressing.
    const duneCard = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Dune'))
      .find(
        n =>
          n.props.accessibilityRole !== 'button' &&
          n.props.accessibilityLabel !== 'Open Trending This Week',
      );
    expect(duneCard).toBeDefined();
    const picker = () => tree!.root.findByType('LibraryCollectionDialog' as any).props;
    const addToLibrary = () => tree!.root.findAllByProps({accessibilityLabel: 'Add to Library'})[0].props.onPress();
    const unlinkedCard = tree!.root.findAll(node =>
      typeof node.props.onLongPress === 'function' && textOf(node).includes('Dune'))[0];
    await act(async () => unlinkedCard.props.onLongPress());
    await act(async () => addToLibrary());
    expect(picker().visible).toBe(true);
    expect(picker().item).toMatchObject({title: 'Dune', externalItem: {key: duneKey}});
    expect(picker().content).toMatchObject({title: 'Dune', kind: 'movie', tmdbId: 438631});
    const weekend = useWatchListStore.getState().createCollection({name: 'Weekend', icon: 'popcorn'});
    await act(async () => useWatchListStore.getState().setItemCollections(picker().item, [weekend.id]));
    expect(useExternalListStore.getState().attachments[duneKey]).toBeUndefined();
    const saved = watchListStorage.getWatchList();
    expect(saved).toHaveLength(1);
    expect(libraryFeedItem(saved[0])).toMatchObject({kind: 'external', item: {key: duneKey}});
    await act(async () => useWatchListStore.getState().addItem({
      title: 'Dune', link: 'https://cinema.test/dune', provider: 'cinema', poster: '',
    }));
    await act(async () => picker().onClose());
    await act(async () => {
      duneCard!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenLastCalledWith('Info', expect.objectContaining({
      link: `external:${duneKey}`,
      provider: 'external',
      externalItem: expect.objectContaining({key: duneKey}),
    }));
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Import local content'})).toHaveLength(0);
    await act(async () => unlinkedCard.props.onLongPress());
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Import'})[0].props.onPress();
    });
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Import local content'}).length,
    ).toBeGreaterThan(0);

    // Pick installed provider -> auto-search & attach
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'CinemaProvider'})[0].props.onPress();
    });
    await flush();

    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Select Dune (2021)'})[0]
        .props.onPress();
    });

    expect(useExternalListStore.getState().attachments[duneKey]).toMatchObject({
      imported: {key: duneKey},
      provider: 'cinema',
      link: 'https://cinema.test/dune',
    });
    expect(watchListStorage.getWatchList()).toEqual([
      expect.objectContaining({link: 'https://cinema.test/dune', collections: ['watchlist', weekend.id]}),
    ]);
    expect(mockNavigate).toHaveBeenCalledWith(
      'Info',
      expect.objectContaining({
        link: 'https://cinema.test/dune',
        provider: 'cinema',
      }),
    );

    mockNavigate.mockClear();

    // Subsequent tap opens Info directly
    const attachedCard = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Dune'))
      .find(
        n =>
          n.props.accessibilityRole !== 'button' &&
          n.props.accessibilityLabel !== 'Open Trending This Week',
      );
    await act(async () => {
      attachedCard!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      'Info',
      expect.objectContaining({link: 'https://cinema.test/dune'}),
    );

    // Floating three-dot button is absent; long-press opens ExternalTitleMenuModal with Share title
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Dune options'}),
    ).toHaveLength(0);
    const longPressCard = tree!.root
      .findAll(
        n =>
          typeof n.props?.onLongPress === 'function' &&
          textOf(n).includes('Dune'),
      )
      .find(
        n =>
          n.props.accessibilityRole !== 'button' &&
          n.props.accessibilityLabel !== 'Open Trending This Week',
      );
    expect(longPressCard).toBeDefined();
    await act(async () => {
      longPressCard!.props.onLongPress();
    });
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Change linked source'}).length,
    ).toBeGreaterThan(0);
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Add to Library'}).length,
    ).toBeGreaterThan(0);
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Open on TMDB'}).length,
    ).toBeGreaterThan(0);
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Remove linked source'}).length,
    ).toBeGreaterThan(0);

    expect(tree!.root.findAllByProps({accessibilityLabel: 'Share title'})).toHaveLength(0);
    await act(async () => addToLibrary());
    expect(picker().item).toMatchObject({provider: 'cinema', link: 'https://cinema.test/dune'});
    expect(picker().content).toMatchObject({tmdbId: 438631, provider: 'cinema'});
  });

  it('supports Add Catalog logo-only tabs, custom filters/rename, Manage Feed actions, and FeedCatalog pagination', async () => {
    mockFetchFeedCatalogPage.mockImplementation(async (_cat: any, page: number) => ({
      page,
      hasNextPage: page === 1,
      items: [
        {
          kind: 'external',
          key: externalItemKey('tmdb', 'movie', String(page)),
          item: {
            key: externalItemKey('tmdb', 'movie', String(page)),
            service: 'tmdb',
            remoteId: String(page),
            kind: 'movie',
            title: `Movie Page ${page}`,
          },
        },
      ],
    }));

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Add catalogs through the scrolling settings control.
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Add catalog'})).toHaveLength(0);
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Manage catalogs'})[0].props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Add catalog'})[0].props.onPress();
    });

    // Logo-only tabs for TMDB, Trakt, MyAnimeList, AniList
    for (const label of ['TMDB', 'Trakt', 'MyAnimeList', 'AniList']) {
      const tab = tree!.root.findAllByProps({accessibilityLabel: label})[0];
      expect(textOf(tab)).toBe('');
    }

    // Check both discovery and account-only sequel options before adding a custom row.
    mockTrackingStore.set('anilist:session', JSON.stringify({
      name: 'alice', access_token: 't1', expires: 9e15,
    }));
    mockFetchConnectedList.mockResolvedValue({tabs: []});
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'AniList'})[0].props.onPress();
    });
    for (const name of ['Seasonal Sequels', 'Upcoming Sequels', 'My Sequels']) {
      const rows = tree!.root.findAll(node => node.props.accessibilityLabel?.startsWith(name + ','));
      expect(rows.length).toBeGreaterThan(0);
    }
    await act(async () => {
      tree!.root
        .findAllByProps({
          accessibilityLabel: 'Custom Discover, Filter by genre, year and sort order',
        })[0]
        .props.onPress();
    });

    // Edit catalog name and save
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Catalog name'})[0]
        .props.onChangeText('My Horror Anime');
    });
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Horror'})[0]
        .props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Add to Feed'})[0].props.onPress();
    });

    const added = useFeedStore
      .getState()
      .catalogs.find(c => c.name === 'My Horror Anime');
    expect(added).toMatchObject({
      service: 'anilist',
      filters: {genre: 'Horror'},
    });

    // Open Manage catalogs and rename / hide / restore defaults
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Manage catalogs'})[0]
        .props.onPress();
    });
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'My Horror Anime actions'})[0]
        .props.onPress();
    });
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Hide from Feed'})[0]
        .props.onPress();
    });
    expect(
      useFeedStore.getState().catalogs.find(c => c.id === added!.id)?.hidden,
    ).toBe(true);

    act(() => tree!.unmount());
    tree = undefined;

    // Test FeedCatalog paginated grid screen
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <FeedCatalog
            route={{
              key: 'fc',
              name: 'FeedCatalog',
              params: {catalogId: 'default-tmdb-trending-week'},
            }}
            navigation={
              {navigate: mockNavigate, goBack: jest.fn()} as any
            }
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    expect(textOf(tree!.toJSON())).toContain('Movie Page 1');
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Movie Page 1 options'}),
    ).toHaveLength(0);
    const gridCard = tree!.root
      .findAll(
        n =>
          typeof n.props?.onLongPress === 'function' &&
          textOf(n).includes('Movie Page 1'),
      )
      .find(n => n.props.accessibilityRole !== 'button');
    expect(gridCard).toBeDefined();
    const grid = tree!.root.findByType(FlatList);
    await act(async () => {
      grid.props.onEndReached();
    });
    await flush();
    expect(mockFetchFeedCatalogPage).toHaveBeenCalledWith(
      expect.anything(),
      2,
      expect.anything(),
    );
    expect(textOf(tree!.toJSON())).toContain('Movie Page 2');
  });

  it('returns from See All with the Android Back button while the catalog is focused', async () => {
    mockRunFocusEffects = true;
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    const remove = jest.fn();
    const back = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({remove});
    const goBack = jest.fn();
    const canGoBack = jest.fn(() => true);
    mockFetchFeedCatalogPage.mockResolvedValue({items: [], page: 1, hasNextPage: false});

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <FeedCatalog
              route={{key: 'fc', name: 'FeedCatalog', params: {catalogId: 'default-tmdb-trending-week'}}}
              navigation={{navigate: mockNavigate, goBack, canGoBack} as any}
            />
          </QueryClientProvider>,
        );
      });
      expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
      const [, onBack] = back.mock.calls[0];
      expect(onBack()).toBe(true);
      expect(goBack).toHaveBeenCalledTimes(1);
      canGoBack.mockReturnValue(false);
      expect(onBack()).toBe(false);
      expect(goBack).toHaveBeenCalledTimes(1);
      act(() => tree!.unmount());
      tree = undefined;
      expect(remove).toHaveBeenCalledTimes(1);
    } finally {
      back.mockRestore();
      platform.restore();
    }
  });

  it('adds an installed provider catalog/genre from Add Catalog, opens its items directly, and stops pagination on duplicates', async () => {
    mockGetCatalogAndGenres.mockResolvedValue({
      catalog: [{title: 'New Shows', filter: 'new-shows'}],
      genres: [{title: 'Action', filter: 'genre/action'}],
    });
    mockFetchFeedCatalogPage.mockImplementation(async (catalog: any, page: number) => {
      if (catalog.source?.kind === 'provider-catalog') {
        return {
          page,
          hasNextPage: true,
          items: [
            {
              kind: 'provider',
              key: 'provider:cinema:https://cinema.test/severance',
              title: 'Severance',
              poster: 'https://cinema.test/sev.jpg',
              link: 'https://cinema.test/severance',
              provider: 'cinema',
              cornerTag: '4K',
            },
          ],
        };
      }
      return {page, hasNextPage: false, items: []};
    });

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Add catalogs through the scrolling settings control.
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Add catalog'})).toHaveLength(0);
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Manage catalogs'})[0].props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Add catalog'})[0].props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Providers'})[0].props.onPress();
    });
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'CinemaProvider'})[0]
        .props.onPress();
    });
    await flush();

    expect(mockGetCatalogAndGenres).toHaveBeenCalledWith(
      expect.objectContaining({providerValue: 'cinema'}),
    );
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Catalog: New Shows'}).length,
    ).toBeGreaterThan(0);
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'Genre: Action'}).length,
    ).toBeGreaterThan(0);

    // Choose New Shows -> rename -> save
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Catalog: New Shows'})[0]
        .props.onPress();
    });
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Catalog name'})[0]
        .props.onChangeText('VMovies New Shows');
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Add to Feed'})[0].props.onPress();
    });
    await flush();

    const added = useFeedStore
      .getState()
      .catalogs.find(c => c.name === 'VMovies New Shows');
    expect(added).toMatchObject({
      service: 'provider',
      source: {
        kind: 'provider-catalog',
        providerValue: 'cinema',
        filter: 'new-shows',
        categoryType: 'catalog',
      },
    });

    // Bring new provider row into view and wait for its items
    const list = tree!.root
      .findAllByType(FlatList)
      .find(n => typeof n.props.onViewableItemsChanged === 'function')!;
    await act(async () => {
      list.props.onViewableItemsChanged({viewableItems: [{item: added}]});
    });
    await flush();

    const card = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Severance'))
      .find(n => n.props.accessibilityRole !== 'button');
    expect(card).toBeDefined();
    await act(async () => {
      card!.props.onPress();
    });
    // Provider items navigate directly to Info without attachment modal
    expect(mockNavigate).toHaveBeenCalledWith(
      'Info',
      expect.objectContaining({
        link: 'https://cinema.test/severance',
        provider: 'cinema',
      }),
    );

    act(() => tree!.unmount());
    tree = undefined;

    // Duplicate items returned on page 2 stop pagination
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <FeedCatalog
            route={{
              key: 'fc-prov',
              name: 'FeedCatalog',
              params: {catalogId: added!.id},
            }}
            navigation={{navigate: mockNavigate, goBack: jest.fn()} as any}
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    const grid = tree!.root.findByType(FlatList);
    await act(async () => {
      grid.props.onEndReached();
    });
    await flush();
    await act(async () => {
      grid.props.onEndReached();
    });
    await flush();

    const callsForAdded = mockFetchFeedCatalogPage.mock.calls.filter(
      call => call[0]?.id === added!.id,
    );
    expect(callsForAdded.map(c => c[1])).toEqual([1, 2]);
  });

  it('ManageFeedModal wraps modal gestures, locks scroll immediately on handle press, and reorders catalogs', async () => {
    await act(async () => {
      tree = renderer.create(
        <ManageFeedModal
          visible
          onOpenAddCatalog={jest.fn()}
          onEditCatalog={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });

    expect(
      tree!.root.findAllByType('GestureHandlerRootView' as any).length,
    ).toBeGreaterThanOrEqual(1);

    const scrollDetector = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(n => n.props.gesture?.kind === 'native');
    expect(scrollDetector).toBeDefined();
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(true);

    const initialFirst = useFeedStore.getState().catalogs[0];
    const handleDetector = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(
        n =>
          n.props.gesture?.kind === 'pan' &&
          n.findAll(
            child =>
              child.props?.accessibilityLabel === `Reorder ${initialFirst.name}`,
          ).length > 0,
      );
    expect(handleDetector).toBeDefined();
    const pan = handleDetector!.props.gesture;
    expect(pan.externalBlocks).toContain(scrollDetector!.props.gesture);

    // Pressing handle locks ScrollView before finger moves
    await act(async () => {
      pan.handlers.onBegin();
    });
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(false);

    // Drag down past two rows (~140px with 66px row height -> index 2) and drop
    await act(async () => {
      pan.handlers.onStart();
      pan.handlers.onUpdate({translationY: 140});
      pan.handlers.onEnd();
    });

    expect(useFeedStore.getState().catalogs[2].id).toBe(initialFirst.id);
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(true);

    // Cancelling a handle touch unlocks ScrollView without moving
    const nextFirst = useFeedStore.getState().catalogs[0];
    const nextPan = tree!.root
      .findAllByType('GestureDetector' as any)
      .find(
        n =>
          n.props.gesture?.kind === 'pan' &&
          n.findAll(
            child =>
              child.props?.accessibilityLabel === `Reorder ${nextFirst.name}`,
          ).length > 0,
      )!.props.gesture;

    await act(async () => {
      nextPan.handlers.onBegin();
    });
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(false);

    await act(async () => {
      nextPan.handlers.onFinalize({}, false);
    });
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(true);
    expect(useFeedStore.getState().catalogs[0].id).toBe(nextFirst.id);
  });

  it('keeps Hero and Search off by default, toggles them in ManageFeedModal, and renders FeedHero + TMDB search', async () => {
    const duneKey = externalItemKey('tmdb', 'movie', '438631');
    const inceptionKey = externalItemKey('tmdb', 'movie', '27205');
    mockFetchFeedCatalogPage.mockResolvedValue({
      page: 1,
      hasNextPage: false,
      items: [
        {
          kind: 'external',
          key: duneKey,
          item: {
            key: duneKey,
            service: 'tmdb',
            remoteId: '438631',
            kind: 'movie',
            title: 'Dune',
            poster: 'https://img/dune.jpg',
            tmdbId: 438631,
          },
        },
      ],
    });
    mockFetchFeedHeroMetadata.mockResolvedValue({
      key: duneKey,
      title: 'Dune',
      background: 'https://img/dune-bg.jpg',
      logo: 'https://img/dune-logo.png',
      genres: ['Sci-Fi', 'Adventure'],
      tmdbId: 438631,
    });
    mockSearchTmdbTitles.mockResolvedValue({
      page: 1,
      hasNextPage: false,
      items: [
        {
          kind: 'external',
          key: inceptionKey,
          item: {
            key: inceptionKey,
            service: 'tmdb',
            remoteId: '27205',
            kind: 'movie',
            title: 'Inception',
            poster: 'https://img/inception.jpg',
            year: 2010,
            tmdbId: 27205,
          },
        },
      ],
    });

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Feed />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Off by default
    const feedTitles = () => tree!.root
      .findAllByProps({children: 'Feed', role: 'titleMedium'})
      .filter(isExposed);
    expect(feedTitles().length).toBeGreaterThan(0);
    expect(tree!.root.findAllByProps({testID: 'feed-hero'})).toHaveLength(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Search TMDB'})).toHaveLength(0);

    // Open ManageFeedModal via gear icon and toggle Show hero + Show search on
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Manage catalogs'})[0].props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Show hero'})[0].props.onPress();
      tree!.root.findAllByProps({accessibilityLabel: 'Show search'})[0].props.onPress();
    });
    expect(useFeedStore.getState().showHero).toBe(true);
    expect(useFeedStore.getState().showSearch).toBe(true);
    expect(feedTitles()).toHaveLength(0);

    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Close manage catalogs'})[0].props.onPress();
    });
    await flush();

    expect(tree!.root.findAllByProps({testID: 'feed-hero'}).length).toBeGreaterThan(0);
    expect(tree!.root.findAllByType(NativeTextInput)).toHaveLength(0);
    const feedList = tree!.root.findAllByType(FlatList).find(list => list.props.ListHeaderComponent);
    expect(feedList).toBeDefined();
    const openSearch = () => tree!.root.findAllByProps({accessibilityLabel: 'Search TMDB'})[0].props.onPress();
    await act(async () => { openSearch(); });
    const search = tree!.root.findByType(NativeTextInput);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Manage catalogs'}).length).toBeGreaterThan(0);
    expect(feedList!.props.stickyHeaderIndices).toBeUndefined();
    expect(search.props.accessibilityLabel).toBe('Search TMDB');
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Watch now'}).length).toBeGreaterThan(0);

    mockSuggestions.mockResolvedValue([{title: 'Inception', type: 'movie'}]);
    await act(async () => { search.props.onChangeText('Incep'); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)); });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Edit search with Inception'})[0].props.onPress();
    });
    expect(search.props.value).toBe('Inception');
    expect(mockSearchTmdbTitles).not.toHaveBeenCalled();
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Search suggestion: Inception'})[0].props.onPress();
    });
    expect(tree!.root.findAllByType(NativeTextInput)).toHaveLength(0);
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
    await flush();

    expect(mockSearchTmdbTitles).toHaveBeenCalledWith('Inception', 1, expect.anything());
    expect(tree!.root.findAllByProps({testID: 'feed-hero'})).toHaveLength(0);
    const resultCard = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Inception'))
      .find(n => n.props.accessibilityRole !== 'button');
    expect(resultCard).toBeDefined();

    await act(async () => {
      resultCard!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenLastCalledWith('Info', expect.objectContaining({
      link: `external:${inceptionKey}`,
      provider: 'external',
      externalItem: expect.objectContaining({key: inceptionKey}),
    }));
  });
});
