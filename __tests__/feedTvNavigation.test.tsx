import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import React from 'react';
import {ScrollView, TextInput, UIManager} from 'react-native';
import renderer, {act} from 'react-test-renderer';

let mockIsTV = true;

jest.mock('react-native', () => {
  const native = jest.requireActual('react-native');
  const origFindNodeHandle = native.findNodeHandle;
  Object.defineProperty(native, 'findNodeHandle', {
    configurable: true,
    value: (node: any) =>
      typeof node?.__mockTag === 'number'
        ? node.__mockTag
        : origFindNodeHandle(node),
  });
  return native;
});

jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/constants', () => ({
  get isTV() {
    return mockIsTV;
  },
  isAndroidTV: true,
  TV_FOCUS_BORDER_WIDTH: 3,
}));
jest.mock('../src/lib/tv/performance', () => ({
  isLowMemoryTV: true,
  tvScrollAnimationEnabled: false,
}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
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
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
}));
jest.mock('react-native-gesture-handler', () => {
  const react = require('react');
  const {View: RNView} = require('react-native');
  const makeNative = () => {
    const g: any = {
      disallowInterruption: () => g,
      shouldCancelWhenOutside: () => g,
    };
    return g;
  };
  const makePan = () => {
    const g: any = {
      enabled: () => g,
      activeOffsetX: () => g,
      failOffsetY: () => g,
      onUpdate: () => g,
      onEnd: () => g,
      onFinalize: () => g,
    };
    return g;
  };
  return {
    GestureHandlerRootView: ({children, ...props}: any) =>
      react.createElement(RNView, props, children),
    Gesture: {Pan: makePan, Native: makeNative},
    GestureDetector: ({children}: any) =>
      react.createElement(RNView, {testID: 'gesture-detector'}, children),
  };
});
jest.mock('react-native-reanimated', () => {
  const react = require('react');
  const {View: RNView} = require('react-native');
  return {
    __esModule: true,
    default: {View: RNView},
    FadeIn: {duration: () => undefined},
    FadeInDown: {
      delay: () => ({springify: () => ({damping: () => ({stiffness: () => undefined})})}),
    },
    runOnJS: (fn: any) => fn,
    useAnimatedStyle: () => ({}),
    useSharedValue: (v: unknown) =>
      react.useRef({value: v, get: () => v, set: jest.fn()}).current,
    withSpring: (v: unknown) => v,
  };
});
jest.mock('@react-navigation/native', () => ({
  NavigationContext: require('react').createContext(undefined),
  useFocusEffect: (cb: () => void) => {
    const react = require('react');
    react.useEffect(() => cb(), [cb]);
  },
}));
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    background: '#111111',
    error: '#ff5555',
    errorContainer: '#441111',
    onBackground: '#ffffff',
    onErrorContainer: '#ffcccc',
    onPrimary: '#000000',
    onPrimaryContainer: '#ffffff',
    onSecondaryContainer: '#eeeeee',
    onSurface: '#ffffff',
    onSurfaceVariant: '#aaaaaa',
    outlineVariant: '#444444',
    primary: '#aabbcc',
    primaryContainer: '#223344',
    secondary: '#99aabb',
    secondaryContainer: '#223344',
    surfaceContainer: '#181818',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
  }),
  useM3HostTheme: () => ({colorScheme: 'dark'}),
}));
jest.mock('../src/theme/ThemeBackdropContext', () => ({
  useThemeBackdrop: () => () => null,
  useAmbientBackdrop: () => undefined,
}));
jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});
jest.mock('../src/components/ui/FocusedStatusBar', () => () => null);
jest.mock('../src/components/ui/LoadingIndicator', () => 'LoadingIndicator');
jest.mock('../src/components/ui/ReorderableDragRow', () => ({
  DragHandle: () => null,
  useReorderableDragHandle: () => ({pan: {}, animatedRowStyle: {}}),
}));
jest.mock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
  useFloatingTabBarInset: () => 0,
}));
jest.mock('../src/components/tv/TVFocusable', () => {
  const react = require('react');
  const {Pressable} = require('react-native');
  let nextTag = 300;
  return {
    __esModule: true,
    default: react.forwardRef(({children, ...props}: any, ref: any) => {
      const tagRef = react.useRef(nextTag++);
      react.useEffect(() => {
        const handle = {__mockTag: tagRef.current};
        if (typeof ref === 'function') ref(handle);
        else if (ref) ref.current = handle;
      }, [ref]);
      return react.createElement(
        Pressable,
        {...props, testID: props.testID ?? props.accessibilityLabel},
        typeof children === 'function' ? children({focused: false}) : children,
      );
    }),
  };
});
jest.mock('../src/components/tv', () => {
  const react = require('react');
  const {Pressable} = require('react-native');
  let nextTag = 200;
  return {
    TVFocusable: react.forwardRef(({children, ...props}: any, ref: any) => {
      const tagRef = react.useRef(nextTag++);
      react.useEffect(() => {
        const handle = {__mockTag: tagRef.current};
        if (typeof ref === 'function') ref(handle);
        else if (ref) ref.current = handle;
      }, [ref]);
      return react.createElement(
        Pressable,
        {...props, testID: props.testID ?? props.accessibilityLabel},
        typeof children === 'function' ? children({focused: false}) : children,
      );
    }),
    TVFocusGuide: ({children, ...props}: any) => {
      const {View: RNView} = require('react-native');
      return react.createElement(RNView, props, children);
    },
  };
});
jest.mock('../src/components/ui/Button', () => {
  const react = require('react');
  const {Pressable} = require('react-native');
  let nextTag = 500;
  return react.forwardRef(({children, ...props}: any, ref: any) => {
    const tagRef = react.useRef(nextTag++);
    react.useEffect(() => {
      const handle = {__mockTag: tagRef.current};
      if (typeof ref === 'function') ref(handle);
      else if (ref) ref.current = handle;
    }, [ref]);
    return react.createElement(
      Pressable,
      {...props, accessibilityLabel: String(children)},
      children,
    );
  });
});
jest.mock('../src/components/MediaPosterCard', () => {
  const react = require('react');
  const {Pressable} = require('react-native');
  let nextTag = 800;
  return react.forwardRef((props: any, ref: any) => {
    const tagRef = react.useRef(nextTag++);
    react.useEffect(() => {
      const handle = {__mockTag: tagRef.current};
      if (typeof ref === 'function') ref(handle);
      else if (ref) ref.current = handle;
    }, [ref]);
    return react.createElement(Pressable, {...props, testID: `card-${props.title}`});
  });
});
jest.mock('../src/components/feed/FeedServiceBadge', () => ({
  FeedServiceBadge: () => null,
}));
jest.mock('../src/components/tracking/TrackerLogo', () => ({
  TrackerLogo: () => null,
}));
jest.mock('../src/components/ProviderIcon', () => () => null);
jest.mock('../src/components/ProviderCatalogBadge', () => () => null);
jest.mock('../src/components/library/LibraryIcon', () => () => null);
jest.mock('../src/components/library/LibraryCollectionDialog', () => () => null);
jest.mock('../src/lib/hooks/useHomePageData', () => ({
  useArtworkShape: () => ({ready: true, posterLike: false, aspectRatio: 16 / 9}),
}));
jest.mock('../src/lib/imageAccent', () => ({
  extractImageAmbientPalette: jest.fn(async () => undefined),
  getCachedAmbientPalette: () => undefined,
}));
jest.mock('../src/lib/feed/feedHeroApi', () => ({
  useFeedHeroRotation: (items: any[]) => ({
    item: items[0],
    activeIndex: 0,
    readyKeys: items.map(i => i.key),
    step: jest.fn(),
  }),
  useFeedHeroMetadata: (item: any) => ({
    data: item ? {title: item.title, genres: ['Action']} : undefined,
    isFetching: false,
  }),
}));
jest.mock('../src/lib/feed/useFeedCatalog', () => ({
  useFeedPersonalTrackingSync: () => 0,
  useFeedCatalogInfinite: () => ({
    items: [
      {kind: 'external', key: 'k1', item: {key: 'k1', service: 'tmdb', remoteId: '1', kind: 'movie', title: 'Alpha'}},
      {kind: 'external', key: 'k2', item: {key: 'k2', service: 'tmdb', remoteId: '2', kind: 'movie', title: 'Beta'}},
    ],
    isLoading: false,
    isRefetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    error: null,
    fetchNextPage: jest.fn(async () => undefined),
    refetch: jest.fn(async () => undefined),
  }),
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getCatalogAndGenres: jest.fn(async () => ({catalog: [], genres: []})),
    getSearchPosts: jest.fn(async () => []),
  },
}));
jest.mock('../src/lib/storage', () => ({
  mainStorage: {getObject: () => undefined, setObject: jest.fn(), getString: () => undefined, setString: jest.fn()},
  settingsStorage: {isHapticFeedbackEnabled: () => false},
}));
jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {getObject: () => undefined, setObject: jest.fn(), getString: () => undefined, setString: jest.fn(), getBool: () => false, setBool: jest.fn(), getArray: () => [], setArray: jest.fn()},
  registerStorageClearHook: jest.fn(),
}));
jest.mock('../src/lib/localContent/library', () => ({
  localContentLink: (id: string) => `local:${id}`,
}));
jest.mock('../src/lib/library/externalListApi', () => ({
  fetchConnectedList: jest.fn(async () => ({tabs: []})),
  previewAndResolveImport: jest.fn(),
}));
jest.mock('../src/lib/feed/tmdbCatalogApi', () => ({
  previewTmdbPublicList: jest.fn(),
}));
jest.mock('../src/lib/tracking/registry', () => ({trackers: []}));
jest.mock('../src/lib/tracking/storage', () => ({subscribeTrackingStorage: () => () => {}}));
jest.mock('../src/lib/hooks/useVisibleProviders', () => ({
  useCatalogInstalledProviders: () => [],
  useStreamingInstalledProviders: () => [],
}));
jest.mock('../src/lib/zustand/appDialogStore', () => ({showAppDialog: jest.fn()}));
jest.mock('../src/lib/zustand/contentStore', () => {
  const store: any = (sel: any) => sel({provider: {value: 'v'}, installedProviders: []});
  return {__esModule: true, default: store};
});
jest.mock('../src/lib/zustand/localContentStore', () => ({
  __esModule: true,
  default: (sel: any) => sel({titles: []}),
}));
jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true,
  default: (sel: any) => sel({collections: []}),
}));
jest.mock('../src/lib/zustand/externalListStore', () => ({
  __esModule: true,
  default: (sel: any) => sel({importedLists: [], attachments: {}}),
}));
jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: (sel: any) => sel({backgroundStyle: 'default', ambientFluidMode: 'off'}),
}));
jest.mock('../src/lib/zustand/feedStore', () => {
  const sampleCatalog = {
    id: 'cat-1',
    name: 'Trending',
    service: 'tmdb',
    source: {kind: 'tmdb-preset', preset: 'trending'},
    createdAt: 0,
    updatedAt: 0,
  };
  const state = {
    catalogs: [sampleCatalog],
    showHero: false,
    showSearch: false,
    setShowHero: jest.fn(),
    setShowSearch: jest.fn(),
    renameCatalog: jest.fn(),
    duplicateCatalog: jest.fn(),
    toggleCatalogHidden: jest.fn(),
    removeCatalog: jest.fn(),
    reorderCatalogs: jest.fn(),
    moveCatalog: jest.fn(),
    restoreDefaults: jest.fn(),
    updateCatalog: jest.fn(),
  };
  return {
    __esModule: true,
    default: (sel: any) => sel(state),
  };
});

import TVTextField from '../src/components/tv/TVTextField';
import FeedHero from '../src/components/feed/FeedHero';
import ManageFeedRow from '../src/components/feed/ManageFeedRow';
import ManageFeedActionPanel from '../src/components/feed/ManageFeedActionPanel';
import ManageFeedModal from '../src/components/feed/ManageFeedModal';
import AddCatalogModal from '../src/components/feed/AddCatalogModal';
import CatalogEditorModal from '../src/components/feed/CatalogEditorModal';
import ExternalTitleAttachModal from '../src/components/library/ExternalTitleAttachModal';
import FeedCatalog from '../src/screens/feed/FeedCatalog';

describe('Feed TV remote navigation fixes', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    mockIsTV = true;
  });

  afterEach(() => {
    if (tree) {
      const mounted = tree;
      tree = undefined;
      act(() => mounted.unmount());
    }
  });

  it('TVTextField renders plain TextInput on phone and button-to-input toggle on TV', () => {
    mockIsTV = false;
    act(() => {
      tree = renderer.create(
        <TVTextField accessibilityLabel="Name" value="Hi" onChangeText={jest.fn()} />,
      );
    });
    expect(tree!.root.findAllByType(TextInput)).toHaveLength(1);
    act(() => tree!.unmount());

    mockIsTV = true;
    act(() => {
      tree = renderer.create(
        <TVTextField
          accessibilityLabel="Name"
          placeholder="Enter name"
          value=""
          onChangeText={jest.fn()}
        />,
      );
    });
    expect(tree!.root.findAllByType(TextInput)).toHaveLength(0);
    const trigger = tree!.root.find(
      node =>
        node.props.accessibilityLabel === 'Name' &&
        typeof node.props.onPress === 'function',
    );
    act(() => trigger.props.onPress());
    expect(tree!.root.findAllByType(TextInput)).toHaveLength(1);
  });

  it('FeedHero skips GestureDetector on TV and wires nextFocusUp and hero arrows', () => {
    const items: any[] = [
      {key: 'h1', service: 'tmdb', remoteId: '1', kind: 'movie', title: 'One'},
      {key: 'h2', service: 'tmdb', remoteId: '2', kind: 'movie', title: 'Two'},
    ];
    act(() => {
      tree = renderer.create(
        <FeedHero
          items={items}
          topFocusNode={999}
          onPressItem={jest.fn()}
        />,
      );
    });
    expect(tree!.root.findAllByProps({testID: 'gesture-detector'})).toHaveLength(0);
    const watchNow = tree!.root.findByProps({accessibilityLabel: 'Watch now'});
    const prevBtn = tree!.root.findByProps({accessibilityLabel: 'Previous featured title'});
    const nextBtn = tree!.root.findByProps({accessibilityLabel: 'Next featured title'});
    expect(watchNow.props.nextFocusUp).toBe(999);
    expect(prevBtn.props.nextFocusUp).toBe(999);
    expect(nextBtn.props.nextFocusUp).toBe(999);
    expect(typeof nextBtn.props.nextFocusRight).toBe('number');
  });

  it('ManageFeedRow traps nextFocusRight on actions and nextFocusLeft on Move up', () => {
    const shared = {get: () => 0, set: jest.fn()} as any;
    const catalog: any = {
      id: 'cat-1',
      name: 'Trending',
      service: 'tmdb',
      source: {kind: 'tmdb-preset', preset: 'trending'},
    };
    act(() => {
      tree = renderer.create(
        <ManageFeedRow
          catalog={catalog}
          index={0}
          count={2}
          rowHeight={shared}
          dragFrom={shared}
          dragY={shared}
          onDrop={jest.fn()}
          onDragChange={jest.fn()}
          onMoveUp={jest.fn()}
          onMoveDown={jest.fn()}
          onOpenMenu={jest.fn()}
        />,
      );
    });
    expect(
      typeof tree!.root.findByProps({accessibilityLabel: 'Trending actions'}).props.nextFocusRight,
    ).toBe('number');
    expect(
      typeof tree!.root.findByProps({accessibilityLabel: 'Move Trending up'}).props.nextFocusLeft,
    ).toBe('number');
  });

  it('sets focusable={false} on Feed modal ScrollViews and TV FeedCatalog grid', () => {
    const modals = [
      <ManageFeedModal
        key="m"
        visible
        onOpenAddCatalog={jest.fn()}
        onEditCatalog={jest.fn()}
        onClose={jest.fn()}
      />,
      <AddCatalogModal
        key="a"
        visible
        onSelectDraft={jest.fn()}
        onSelectPublicImport={jest.fn()}
        onOpenSocialTracking={jest.fn()}
        onClose={jest.fn()}
      />,
      <CatalogEditorModal
        key="e"
        visible
        draft={{
          name: 'Draft',
          service: 'tmdb',
          source: {kind: 'tmdb-preset', preset: 'popular'},
        }}
        onSaveEdit={jest.fn()}
        onSaveNew={jest.fn()}
        onClose={jest.fn()}
      />,
      <ExternalTitleAttachModal
        key="x"
        visible
        item={{
          key: 'k1',
          service: 'tmdb',
          remoteId: '1',
          kind: 'movie',
          title: 'Alpha',
        }}
        onAttach={jest.fn()}
        onImportLocalFolder={jest.fn()}
        onClose={jest.fn()}
      />,
    ];

    for (const el of modals) {
      act(() => {
        tree = renderer.create(el);
      });
      const scrolls = tree!.root.findAllByType(ScrollView);
      expect(scrolls.length).toBeGreaterThan(0);
      for (const s of scrolls) {
        expect(s.props.focusable).toBe(false);
        expect(s.props.accessible).toBe(false);
      }
      act(() => tree!.unmount());
      tree = undefined;
    }

    const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
    act(() => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <FeedCatalog
            route={{key: 'fc', name: 'FeedCatalog', params: {catalogId: 'cat-1'}}}
            navigation={{goBack: jest.fn()} as any}
          />
        </QueryClientProvider>,
      );
    });
    const gridScroll = tree!.root.findByType(ScrollView);
    expect(gridScroll.props.focusable).toBe(false);
    expect(gridScroll.props.accessible).toBe(false);
    expect(gridScroll.props.scrollAnimationEnabled).toBe(false);
    client.clear();
  });

  it('ManageFeedActionPanel dispatches requestTVFocus to Rename and TVTextField trigger', () => {
    jest.useFakeTimers();
    const dispatchSpy = jest
      .spyOn(UIManager, 'dispatchViewManagerCommand')
      .mockImplementation(() => {});
    try {
      const catalog: any = {
        id: 'cat-1',
        name: 'Trending',
        service: 'tmdb',
        source: {kind: 'tmdb-preset', preset: 'trending'},
      };
      const baseProps = {
        menuIndex: 0,
        totalCount: 2,
        renameValue: 'Trending',
        onChangeRenameValue: jest.fn(),
        onCancelRename: jest.fn(),
        onConfirmRename: jest.fn(),
        onStartRename: jest.fn(),
        onEditFilters: jest.fn(),
        onDuplicate: jest.fn(),
        onToggleHidden: jest.fn(),
        onMoveUp: jest.fn(),
        onMoveDown: jest.fn(),
        onRemove: jest.fn(),
      };
      act(() => {
        tree = renderer.create(
          <ManageFeedActionPanel {...baseProps} menuTarget={catalog} />,
        );
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.any(Number),
        'requestTVFocus',
        [],
      );
      dispatchSpy.mockClear();

      act(() => {
        tree!.update(
          <ManageFeedActionPanel {...baseProps} renameTarget={catalog} />,
        );
      });
      expect(tree!.root.findAllByType(TextInput)).toHaveLength(0);
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.any(Number),
        'requestTVFocus',
        [],
      );
    } finally {
      dispatchSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('ManageFeedModal restores focus to Show hero when closing the action sub-panel', () => {
    jest.useFakeTimers();
    const dispatchSpy = jest
      .spyOn(UIManager, 'dispatchViewManagerCommand')
      .mockImplementation(() => {});
    try {
      act(() => {
        tree = renderer.create(
          <ManageFeedModal
            visible
            onOpenAddCatalog={jest.fn()}
            onEditCatalog={jest.fn()}
            onClose={jest.fn()}
          />,
        );
      });
      const actionsBtn = tree!.root.findByProps({
        accessibilityLabel: 'Trending actions',
      });
      act(() => {
        actionsBtn.props.onPress();
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      dispatchSpy.mockClear();

      const closeBtn = tree!.root.findByProps({
        accessibilityLabel: 'Close manage catalogs',
      });
      act(() => {
        closeBtn.props.onPress();
      });
      act(() => {
        jest.advanceTimersByTime(100);
      });
      expect(dispatchSpy).toHaveBeenCalledWith(
        expect.any(Number),
        'requestTVFocus',
        [],
      );
    } finally {
      dispatchSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('uses focusScale=1 on wide modal rows, TVTextField, and ScrollView items', () => {
    const findPressable = (label: string) =>
      tree!.root.find(
        node =>
          node.props.accessibilityLabel === label &&
          typeof node.props.onPress === 'function',
      );
    const findPressableContaining = (substr: string) =>
      tree!.root.find(
        node =>
          typeof node.props.accessibilityLabel === 'string' &&
          node.props.accessibilityLabel.includes(substr) &&
          typeof node.props.onPress === 'function',
      );

    act(() => {
      tree = renderer.create(
        <TVTextField accessibilityLabel="Name" value="" onChangeText={jest.fn()} />,
      );
    });
    expect(findPressable('Name').props.focusScale).toBe(1);
    act(() => tree!.unmount());
    tree = undefined;

    act(() => {
      tree = renderer.create(
        <ManageFeedModal
          visible
          onOpenAddCatalog={jest.fn()}
          onEditCatalog={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });
    for (const label of ['Show hero', 'Show search', 'Add catalog', 'Restore defaults']) {
      expect(findPressable(label).props.focusScale).toBe(1);
    }
    act(() => tree!.unmount());
    tree = undefined;

    act(() => {
      tree = renderer.create(
        <ManageFeedActionPanel
          menuTarget={{
            id: 'cat-1',
            name: 'Trending',
            service: 'tmdb',
            source: {kind: 'tmdb-preset', preset: 'trending'},
            createdAt: 0,
            updatedAt: 0,
          }}
          menuIndex={0}
          totalCount={2}
          renameValue="Trending"
          onChangeRenameValue={jest.fn()}
          onCancelRename={jest.fn()}
          onConfirmRename={jest.fn()}
          onStartRename={jest.fn()}
          onEditFilters={jest.fn()}
          onDuplicate={jest.fn()}
          onToggleHidden={jest.fn()}
          onMoveUp={jest.fn()}
          onMoveDown={jest.fn()}
          onRemove={jest.fn()}
        />,
      );
    });
    expect(findPressable('Rename').props.focusScale).toBe(1);
    act(() => tree!.unmount());
    tree = undefined;

    act(() => {
      tree = renderer.create(
        <ExternalTitleAttachModal
          visible
          item={{
            key: 'k1',
            service: 'tmdb',
            remoteId: '1',
            kind: 'movie',
            title: 'Alpha',
          }}
          onAttach={jest.fn()}
          onImportLocalFolder={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });
    expect(findPressable('Import local content').props.focusScale).toBe(1);
    expect(tree!.root.findAll(node => node.props.children === 'Providers')).toHaveLength(0);
    expect(tree!.root.findAll(node => node.props.children === 'No providers')).toHaveLength(0);
    act(() => tree!.unmount());
    tree = undefined;

    act(() => {
      tree = renderer.create(
        <AddCatalogModal
          visible
          onSelectDraft={jest.fn()}
          onSelectPublicImport={jest.fn()}
          onOpenSocialTracking={jest.fn()}
          onClose={jest.fn()}
        />,
      );
    });
    expect(findPressable('TMDB').props.focusScale).toBe(1);
    expect(findPressableContaining('Trending').props.focusScale).toBe(1);
  });
});
