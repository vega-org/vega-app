import React from 'react';

it('skips 650ms AnimatedTabIcon transition on low-memory Android TV', () => {
  jest.isolateModules(() => {
    const ReactLocal = React;
    jest.doMock('react', () => ReactLocal);
    const rtr = require('react-test-renderer');
    const withTimingMock = jest.fn(() => 0);
    const cancelAnimationMock = jest.fn();
    jest.doMock('../src/lib/tv/performance', () => ({isLowMemoryTV: true}));
    jest.doMock('react-native-svg', () => ({
      __esModule: true,
      default: 'Svg',
      G: 'G',
      Path: 'Path',
      Circle: 'Circle',
    }));
    jest.doMock('react-native-linear-gradient', () => 'LinearGradient');
    jest.doMock('react-native-reanimated', () => ({
      __esModule: true,
      default: {createAnimatedComponent: (component: unknown) => component},
      useSharedValue: (value: number) => ReactLocal.useRef({value}).current,
      useAnimatedProps: (callback: () => unknown) => callback(),
      withTiming: withTimingMock,
      cancelAnimation: cancelAnimationMock,
      Easing: {cubic: (value: number) => value, inOut: (fn: unknown) => fn},
      Extrapolation: {CLAMP: 'clamp'},
      interpolate: (v: number) => v,
    }));
    const {AnimatedTabIcon} = require('../src/components/navigation/AnimatedTabIcon');
    let tree!: any;
    rtr.act(() => {
      tree = rtr.create(ReactLocal.createElement(AnimatedTabIcon, {name: 'home', active: false, color: '#fff'}));
    });
    rtr.act(() => {
      tree.update(ReactLocal.createElement(AnimatedTabIcon, {name: 'home', active: true, color: '#fff'}));
    });
    expect(withTimingMock).not.toHaveBeenCalled();
    expect(cancelAnimationMock).toHaveBeenCalled();
    rtr.act(() => tree.unmount());
  });
});

it('keeps ScrollList TV cards on NativeTVFocusRing with zero React focus commits', async () => {
  let renderedProps: any = null;
  let capturedSelect: any = null;
  let tree!: any;
  let commit!: jest.Mock;
  let actFn!: any;
  jest.isolateModules(() => {
    const ReactLocal = React;
    jest.doMock('react', () => ReactLocal);
    const rtr = require('react-test-renderer');
    actFn = rtr.act;
    const RN = require('react-native');
    jest.doMock('../src/lib/tv/performance', () => ({
      isLowMemoryTV: true,
      tvScrollAnimationEnabled: false,
    }));
    jest.doMock('../src/components/tv/NativeTVFocusRing', () => ({
      NativeTVFocusRing: 'VegaTvFocusRing',
      nativeFocusRingAnimated: false,
    }));
    jest.doMock('../src/lib/tv', () => ({
      isTV: true,
      useTVRemote: jest.fn(),
    }));
    jest.doMock('../src/lib/tv/useTVFocusAnimation', () => ({
      useTVFocusAnimation: () => {
        throw new Error('JS focus animation should not run when NativeTVFocusRing is active');
      },
    }));
    jest.doMock('../src/lib/tv/useTVFocusBorderColor', () => ({
      useTVFocusBorderColor: () => '#abcdef',
    }));
    jest.doMock('../src/lib/tv/useTVNavFocusMemory', () => ({
      useSafeIsNavFocused: () => true,
      useTVNavFocusMemory: () => ({preferredFocus: false, onFocus: jest.fn(), onBlur: jest.fn()}),
    }));
    jest.doMock('../src/lib/hooks/useVisibleProviders', () => ({
      useBrowsingProvider: () => ({value: 'prov'}),
    }));
    jest.doMock('../src/lib/storage/FollowedShowsStorage', () => ({
      createFollowedShowId: (p: string, l: string) => `${p}:${l}`,
    }));
    jest.doMock('../src/lib/storage', () => ({
      settingsStorage: {getListViewType: () => 1, setListViewType: jest.fn()},
    }));
    jest.doMock('../src/lib/services/ProviderManager', () => ({
      providerManager: {
        getPosts: () =>
          Promise.resolve([{title: 'Alpha', link: '/a', image: 'https://img/a.jpg'}]),
        getSearchPosts: () => Promise.resolve([]),
      },
    }));
    jest.doMock('@react-navigation/native', () => ({
      useNavigation: () => ({navigate: jest.fn(), goBack: jest.fn()}),
    }));
    jest.doMock('@shopify/flash-list', () => ({
      FlashList: (props: any) => {
        renderedProps = props;
        const item = props.data[0];
        const el = item && !('isSkeleton' in item) ? props.renderItem({item, index: 0}) : null;
        if (el) capturedSelect = el.props.onSelect;
        return ReactLocal.createElement('FlashList', props, el);
      },
    }));
    jest.doMock('../src/components/PosterCornerTag', () => ({PosterCornerTag: 'Tag'}));
    jest.doMock('../src/components/Skeleton', () => 'Skeleton');
    jest.doMock('../src/components/ui/ScreenSafeArea', () => RN.View);
    jest.doMock('../src/components/ui/IconButton', () => 'IconButton');
    jest.doMock('../src/components/ui/Text', () => RN.Text);
    jest.doMock('../src/components/MediaPosterCard', () => ({
      parseAspectRatio: () => 2 / 3,
    }));
    jest.doMock('../src/theme/M3PaletteContext', () => ({
      useM3Colors: () => ({
        surfaceContainerHigh: '#222',
        outlineVariant: '#333',
        onSurface: '#fff',
      }),
    }));
    jest.doMock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
      useFloatingTabBarInset: () => 0,
    }));

    const ScrollList = require('../src/screens/ScrollList').default;
    commit = jest.fn();
    rtr.act(() => {
      tree = rtr.create(
        ReactLocal.createElement(
          ReactLocal.Profiler,
          {id: 'scrolllist', onRender: commit},
          ReactLocal.createElement(ScrollList, {
            route: {params: {title: 'New', filter: 'new', providerValue: 'prov'}},
            navigation: {navigate: jest.fn(), goBack: jest.fn()},
          }),
        ),
      );
    });
  });

  await actFn(async () => {
    await Promise.resolve();
  });
  try {
    expect(renderedProps.drawDistance).toBe(420);
    expect(renderedProps.maxItemsInRecyclePool).toBe(8);
    expect(renderedProps.scrollAnimationEnabled).toBe(false);
    expect(typeof capturedSelect).toBe('function');
    const cardBtn = tree.root.findAll(
      (node: any) =>
        typeof node.props.onFocus === 'function' &&
        typeof node.props.onPress === 'function',
    )[0];
    const ring = cardBtn.findByType('VegaTvFocusRing' as any);
    expect(ring.props.ringColor).toBe('#abcdef');
    // First focus clears initial hasTVPreferredFocus once; steady-state focus/blur makes 0 commits.
    actFn(() => cardBtn.props.onFocus());
    actFn(() => cardBtn.props.onBlur());
    commit.mockClear();
    actFn(() => cardBtn.props.onFocus());
    actFn(() => cardBtn.props.onBlur());
    expect(commit).not.toHaveBeenCalled();
  } finally {
    actFn(() => tree.unmount());
  }
});

it('does not re-render settled SearchResults rows when another provider completes', async () => {
  const sliderRenders: Record<string, number> = {};
  const pending: Record<string, (posts: any[]) => void> = {};
  let tree!: any;
  let actFn!: any;

  jest.isolateModules(() => {
    const ReactLocal = React;
    jest.doMock('react', () => ReactLocal);
    const rtr = require('react-test-renderer');
    actFn = rtr.act;
    const RN = require('react-native');
    jest.doMock('../src/lib/tv', () => ({isTV: true}));
    jest.doMock('../src/lib/tv/performance', () => ({
      isLowMemoryTV: true,
      tvScrollAnimationEnabled: false,
    }));
    jest.doMock('../src/lib/search/runProviderSearches', () => ({
      runProviderSearches: ({providers, signal, search, onSettled}: any) => {
        providers.forEach((item: any) => {
          Promise.resolve(search(item, signal)).then(
            posts => {
              if (!signal.aborted) onSettled(item, {posts});
            },
            err => {
              if (!signal.aborted) onSettled(item, {error: String(err)});
            },
          );
        });
      },
    }));
    jest.doMock('../src/lib/zustand/navigationPreferencesStore', () => ({
      __esModule: true,
      default: (sel: any) => sel({hideAdultProviders: false}),
    }));
    jest.doMock('../src/lib/services/ProviderManager', () => ({
      providerManager: {
        getSearchPosts: ({providerValue}: {providerValue: string}) =>
          new Promise(resolve => {
            pending[providerValue] = resolve;
          }),
      },
    }));
    jest.doMock('../src/lib/hooks/useVisibleProviders', () => ({
      useSearchableStreamingProviders: () => [
        {value: 'p1', display_name: 'One'},
        {value: 'p2', display_name: 'Two'},
      ],
    }));
    jest.doMock('../src/lib/zustand/contentStore', () => {
      const state = {provider: {value: 'p1'}};
      const useStore = (sel: any) => sel(state);
      useStore.getState = () => state;
      return {__esModule: true, default: useStore};
    });
    jest.doMock('../src/lib/zustand/titlePreviewStore', () => ({
      __esModule: true,
      default: (sel: any) => sel({activePreview: null}),
    }));
    jest.doMock('../src/components/Slider', () => (props: any) => {
      sliderRenders[props.providerValue] = (sliderRenders[props.providerValue] || 0) + 1;
      return ReactLocal.createElement('Slider', props);
    });
    jest.doMock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));
    jest.doMock('../src/components/ui/ScreenSafeArea', () => RN.View);
    jest.doMock('../src/components/ui/Text', () => RN.Text);
    jest.doMock('../src/components/ui/LoadingIndicator', () => 'LoadingIndicator');
    jest.doMock('../src/components/ui/IconButton', () => 'IconButton');
    jest.doMock('../src/components/ui/Button', () => 'Button');
    jest.doMock('../src/components/ui/SearchField', () => 'SearchField');
    jest.doMock('../src/components/tv', () => ({
      TVFocusGuide: RN.View,
      TVFocusable: RN.View,
    }));
    jest.doMock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
    jest.doMock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
      useFloatingTabBarInset: () => 0,
    }));

    const SearchResults = require('../src/screens/SearchResults').default;
    rtr.act(() => {
      tree = rtr.create(
        ReactLocal.createElement(SearchResults, {
          route: {params: {filter: 'dune'}},
          navigation: {goBack: jest.fn(), setParams: jest.fn()},
        }),
      );
    });
  });

  try {
    await actFn(async () => {
      pending.p1([{title: 'Dune', link: '/dune'}]);
      await Promise.resolve();
    });
    expect(sliderRenders.p1).toBe(1);

    await actFn(async () => {
      pending.p2([{title: 'Dune 2', link: '/dune2'}]);
      await Promise.resolve();
    });
    expect(sliderRenders.p1).toBe(1);
    expect(sliderRenders.p2).toBe(1);
  } finally {
    actFn(() => tree.unmount());
  }
});

it('keeps Info lightweight on TV and opens Import on demand for an unlinked title', () => {
  const modalMounts: string[] = [];
  jest.isolateModules(() => {
    const ReactLocal = React;
    jest.doMock('react', () => ReactLocal);
    const rtr = require('react-test-renderer');
    const RN = require('react-native');
    const mockModal = (name: string) => (props: object) => {
      modalMounts.push(name);
      return ReactLocal.createElement(name, props);
    };
    jest.doMock('react-native-linear-gradient', () => 'LinearGradient');
    jest.doMock('react-native-reanimated', () => ({
      __esModule: true,
      default: {View: 'AnimatedView'},
      useSharedValue: (v: number) => ({value: v}),
      useAnimatedStyle: (fn: () => any) => fn(),
    }));
    jest.doMock('react-native-safe-area-context', () => ({
      useSafeAreaInsets: () => ({top: 0, bottom: 0, left: 0, right: 0}),
    }));
    jest.doMock('@react-navigation/native', () => ({
      useFocusEffect: jest.fn(),
      useIsFocused: () => true,
    }));
    jest.doMock('expo-status-bar', () => ({StatusBar: 'StatusBar'}));
    jest.doMock('react-native-haptic-feedback', () => ({trigger: jest.fn()}));
    jest.doMock('../src/lib/tv', () => ({isTV: true}));
    jest.doMock('../src/lib/tv/performance', () => ({
      isLowMemoryTV: true,
      tvScrollAnimationEnabled: false,
    }));
    jest.doMock('../src/lib/downloadDestination', () => ({
      downloadOutputExists: () => Promise.resolve(false),
    }));
    jest.doMock('../src/lib/player/offlineContinueWatching', () => ({
      buildOfflinePlayerParamsForDownload: () => ({}),
      findCompletedDownloadForInfo: () => null,
    }));
    const refetchMock = jest.fn(() => Promise.resolve());
    let detailsState: any = {
      info: null,
      meta: null,
      isLoading: true,
      isMetaLoading: false,
      isSynopsisLoading: false,
      error: null,
      refetch: refetchMock,
      localTitle: null,
    };
    jest.doMock('../src/lib/hooks/useContentInfo', () => ({
      useContentDetails: () => detailsState,
    }));
    jest.doMock('../src/lib/hooks/useHomePageData', () => ({
      useArtworkShape: () => ({ready: true, posterLike: true, aspectRatio: 2 / 3}),
    }));
    jest.doMock('../src/lib/hooks/useInfoAccent', () => ({
      useInfoAccent: () => ({accent: null, ready: true}),
    }));
    jest.doMock('../src/lib/storage/FollowedShowsStorage', () => ({
      createFollowedShowId: (p: string, l: string) => `${p}:${l}`,
    }));
    jest.doMock('../src/lib/storage', () => ({
      settingsStorage: {
        isDynamicInfoAccentEnabled: () => false,
        getExcludedQualities: () => [],
        getHiddenNavigationTabs: () => [],
      },
    }));
    jest.doMock('../src/lib/zustand/contentStore', () => (sel: any) =>
      sel({provider: {value: 'p1'}, installedProviders: [{value: 'p1', display_name: 'P1'}]}),
    );
    jest.doMock('../src/lib/zustand/watchListStore', () => (sel: any) =>
      sel({watchList: [], collections: [], setItemCollections: jest.fn(), removeItem: jest.fn()}),
    );
    jest.doMock('../src/lib/zustand/followedShowsStore', () => (sel: any) => sel({shows: []}));
    jest.doMock('../src/lib/zustand/externalListStore', () => {
      const state = {attachments: {}};
      const hook = (sel: any) => sel(state);
      hook.getState = () => state;
      return {__esModule: true, default: hook, linkExternalItemToTracker: jest.fn()};
    });
    jest.doMock('../src/lib/zustand/downloadsStore', () => ({
      __esModule: true,
      default: {getState: () => ({downloads: []})},
    }));
    jest.doMock('../src/lib/zustand/themeStore', () => (sel: any) =>
      sel({backgroundStyle: 'default', ambientFluidMode: 'off'}),
    );
    jest.doMock('../src/lib/tracking/storage', () => ({
      automaticEnabled: () => false,
      titleEnabled: () => false,
      visibleFor: () => false,
      subscribeTrackingStorage: () => () => {},
      read: () => null,
    }));
    jest.doMock('../src/lib/tracking/combined', () => ({
      connectedOrAll: (list: any[]) => list,
      trackingChoices: (list: any[]) => list,
    }));
    jest.doMock('../src/lib/tracking/registry', () => ({trackers: [], libraryDestinations: () => []}));
    jest.doMock('../src/lib/tracking/mappings', () => ({
      mappedAnime: () => false,
      resolveAnimeImdb: () => Promise.resolve(null),
    }));
    jest.doMock('../src/theme/M3PaletteContext', () => ({
      M3PaletteContext: ReactLocal.createContext({}),
      useM3Colors: () => ({background: '#000', primary: '#fff', onSurfaceVariant: '#ccc'}),
    }));
    jest.doMock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
      useFloatingTabBarInset: () => 0,
    }));
    jest.doMock('../src/components/tv', () => ({
      TVFocusGuide: RN.View,
      TVFocusable: 'TVFocusable',
    }));
    jest.doMock('../src/components/ui/StatusBarScrim', () => mockModal('StatusBarScrim'));
    jest.doMock('../src/screens/home/components/InfoStoryModal', () => mockModal('InfoStoryModal'));
    jest.doMock('../src/components/library/LibraryCollectionDialog', () => mockModal('LibraryCollectionDialog'));
    jest.doMock('../src/components/metadata/ProviderMetadataDialog', () => mockModal('ProviderMetadataDialog'));
    jest.doMock('../src/components/metadata/LocalMetadataDialog', () => mockModal('LocalMetadataDialog'));
    jest.doMock('../src/components/FollowShowDialog', () => mockModal('FollowShowDialog'));
    jest.doMock('../src/components/library/ExternalTitleAttachModal', () => mockModal('ExternalTitleAttachModal'));
    jest.doMock('../src/screens/home/components/ContentOverview', () => ({
      __esModule: true,
      default: 'ContentOverview',
      shouldShowSearchInOverview: () => false,
    }));
    jest.doMock('../src/screens/home/components/InfoSkeleton', () => 'InfoSkeleton');
    jest.doMock('../src/components/SeasonList', () => 'SeasonList');
    jest.doMock('../src/components/ScreenOverlayHost', () => RN.View);
    jest.doMock('../src/components/ErrorBoundary', () => ({
      QueryErrorBoundary: RN.View,
    }));
    jest.doMock('../src/components/Skeleton', () => 'Skeleton');
    jest.doMock('../src/components/ui/SoftTopBlur', () => 'SoftTopBlur');
    jest.doMock('../src/components/ui/Button', () => 'Button');
    jest.doMock('../src/components/ui/Text', () => 'Text');
    jest.doMock('../src/components/local-content/LocalEpisodeList', () => 'LocalEpisodeList');
    jest.doMock('../src/components/tracking/TrackingDialog', () => ({TrackingDialog: 'TrackingDialog'}));
    jest.doMock('../src/components/tracking/Controls', () => ({Button: 'TrackingButton', Panel: 'Panel'}));
    jest.doMock('../src/components/tracking/TrackerLogo', () => ({TrackerLogo: 'TrackerLogo'}));
    jest.doMock('../src/platform/feedback', () => ({Toast: {show: jest.fn(), SHORT: 0, LONG: 1}}));
    jest.doMock('../src/lib/imageAccent', () => ({
      extractImageAmbientPalette: () => Promise.resolve(null),
      getCachedAmbientPalette: () => null,
    }));

    const Info = require('../src/screens/home/Info').default;
    let tree!: any;
    rtr.act(() => {
      tree = rtr.create(
        ReactLocal.createElement(Info, {
          route: {params: {link: '/show', provider: 'p1'}},
          navigation: {goBack: jest.fn(), replace: jest.fn()},
        }),
      );
    });
    // Transition loading -> loaded to guard against hooks placed after early returns.
    detailsState = {
      info: {title: 'Test Show', type: 'series', linkList: [{title: 'S1', directLinks: []}], imdbId: 'tt1'},
      meta: {name: 'Test Show'},
      isLoading: false,
      isMetaLoading: false,
      isSynopsisLoading: false,
      error: null,
      refetch: refetchMock,
      localTitle: null,
    };
    rtr.act(() => {
      tree.update(
        ReactLocal.createElement(Info, {
          route: {params: {link: '/show', provider: 'p1', refreshToken: 1}},
          navigation: {goBack: jest.fn(), replace: jest.fn()},
        }),
      );
    });
    const list = tree.root.findByType(RN.FlatList);
    expect(list.props.refreshControl).toBeUndefined();
    expect(list.props.onScroll).toBeUndefined();
    expect(list.props.scrollEventThrottle).toBe(100);
    expect(list.props.scrollAnimationEnabled).toBe(false);
    const img = tree.root.findByType(RN.Image);
    expect(img.props.blurRadius).toBe(6);
    expect(img.props.fadeDuration).toBe(0);
    expect(modalMounts).toEqual([]);

    const externalItem = {key: 'tmdb:series:1', service: 'tmdb', title: 'Test Show'};
    const navigate = jest.fn();
    detailsState = {...detailsState, info: {...detailsState.info, linkList: []}};
    rtr.act(() => {
      tree.update(ReactLocal.createElement(Info, {
        route: {params: {link: `external:${externalItem.key}`, provider: 'external', externalItem}},
        navigation: {
          goBack: jest.fn(),
          navigate,
          getState: () => ({routeNames: ['Feed', 'Info', 'LocalContent']}),
        },
      }));
    });
    expect(tree.root.findAllByType('SeasonList')).toHaveLength(0);
    expect(modalMounts).toEqual([]);
    rtr.act(() => tree.root.findByType('ContentOverview').props.onSearchTitle());
    expect(navigate).toHaveBeenCalledWith('SearchStack', {
      screen: 'SearchResults',
      params: {filter: 'Test Show'},
      initial: false,
    });
    rtr.act(() => tree.root.findByProps({accessibilityLabel: 'Import'}).props.onPress());
    const dialog = tree.root.findByType('ExternalTitleAttachModal');
    expect(dialog.props.item).toEqual(externalItem);
    rtr.act(() => dialog.props.onImportLocalFolder(externalItem));
    expect(navigate).toHaveBeenCalledWith('LocalContent', {attachExternalItem: externalItem});
    rtr.act(() => tree.unmount());
  });
});

// Ensure TypeScript keeps React import clean if jsx transform runs.
void React;
