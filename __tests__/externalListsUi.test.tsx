import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import React from 'react';
import {RefreshControl, Share} from 'react-native';
import renderer, {act} from 'react-test-renderer';

jest.mock('../src/lib/uriPermission', () => ({
  releasePersistableUriPermission: jest.fn(),
}));

const mockNavigate = jest.fn();
const mockParentNavigate = jest.fn();
const mockGetSearchPosts = jest.fn<(...args: any[]) => Promise<any[]>>();
const mockShowAppDialog = jest.fn();
const mockRemoveTraktItems = jest.fn(async (..._args: unknown[]) => {});
const mockFetchConnectedList = jest.fn<(...args: any[]) => Promise<any>>();
const mockFetchImportedList = jest.fn<(...args: any[]) => Promise<any>>();
const mockPreviewAndResolveImport = jest.fn<(...args: any[]) => Promise<any>>();

jest.mock('react-native-mmkv-storage', () => {
  const trackingStore = new Map<string, string>();
  const mainStore = new Map<string, string>();
  return {
    mockTrackingStore: trackingStore,
    mockMainStore: mainStore,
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
        const store = this.instanceId === 'tracking' ? trackingStore : mainStore;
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

const {mockTrackingStore, mockMainStore} = jest.requireMock('react-native-mmkv-storage') as {
  mockTrackingStore: Map<string, string>;
  mockMainStore: Map<string, string>;
};

jest.mock('expo-blur', () => {
  const {View} = require('react-native');
  return {BlurView: View};
});

jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
  };
});

jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
  normalizeDownloadLocationConfig: (v: unknown) => v,
  isDefaultDownloadLocation: () => true,
  ensureDownloadFolderExists: jest.fn(async () => undefined),
}));

jest.mock('expo-crypto', () => ({
  getRandomBytesAsync: async () => new Uint8Array(32).fill(1),
}));

jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => ({traktClientId: 't-id', malClientId: 'm-id', anilistClientId: '1'}),
}));

jest.mock('@react-navigation/native', () => {
  const ReactMock = require('react');
  return {
    useNavigation: () => ({
      navigate: mockNavigate,
      getParent: () => ({navigate: mockParentNavigate}),
    }),
    useFocusEffect: () => {},
    NavigationContext: ReactMock.createContext(undefined),
  };
});

jest.mock('react-native-safe-area-context', () => ({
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

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialCommunityIcons');
jest.mock('@expo/vector-icons/MaterialIcons', () => 'MaterialIcons');

jest.mock('react-native-svg', () => {
  const ReactMock = require('react');
  return {
    __esModule: true,
    default: ({children}: any) => ReactMock.createElement('Svg', null, children),
    Path: (props: any) => ReactMock.createElement('Path', props),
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
    TVFocusGuide: ({children, ...props}: any) => ReactMock.createElement(View, props, children),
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
jest.mock('../src/components/ui/FocusedStatusBar', () => () => null);
jest.mock('../src/components/ui/LoadingIndicator', () => 'LoadingIndicator');
jest.mock('../src/components/ui/SearchField', () => 'SearchField');
jest.mock('../src/components/ui/SettingsChoiceDialog', () => 'SettingsChoiceDialog');
jest.mock('../src/components/navigation/FloatingTabBarInsetContext', () => ({
  useFloatingTabBarInset: () => 0,
}));
jest.mock('../src/components/library/LibraryCollectionDialog', () => () => null);
jest.mock('../src/components/metadata/MetadataPicker', () => ({
  MetadataPicker: 'MetadataPicker',
}));
jest.mock('../src/components/metadata/MetadataEpisodeSwitch', () => 'MetadataEpisodeSwitch');
jest.mock('../src/lib/sync/syncService', () => ({
  syncFromSharedFolderIfDue: () => () => {},
}));
jest.mock('../src/lib/zustand/appDialogStore', () => ({
  showAppDialog: (...args: any[]) => mockShowAppDialog(...args),
}));
jest.mock('../src/lib/services/ProviderManager', () => ({
  providerManager: {
    getSearchPosts: (...args: any[]) => mockGetSearchPosts(...args),
  },
}));
jest.mock('../src/lib/library/externalListApi', () => ({
  traktRemovalPath: (tab: {id: string}) => tab.id === 'watchlist' ? 'sync/watchlist/remove' : undefined,
  removeTraktItems: (...args: unknown[]) => mockRemoveTraktItems(...args),
  fetchConnectedList: (...args: any[]) => mockFetchConnectedList(...args),
  fetchImportedList: (...args: any[]) => mockFetchImportedList(...args),
  fetchLazyExternalTab: jest.fn(async () => []),
  previewAndResolveImport: (...args: any[]) => mockPreviewAndResolveImport(...args),
}));

import LocalMetadataDialog from '../src/components/metadata/LocalMetadataDialog';
import ProviderMetadataDialog from '../src/components/metadata/ProviderMetadataDialog';
import {externalItemKey} from '../src/lib/library/externalListTypes';
import {__resetTrackingStorageForTests} from '../src/lib/tracking/storage';
import {__resetTraktAuthForTests} from '../src/lib/tracking/trakt/auth';
import useContentStore from '../src/lib/zustand/contentStore';
import useExternalListStore from '../src/lib/zustand/externalListStore';
import useLocalContentStore from '../src/lib/zustand/localContentStore';
import {localContentLink} from '../src/lib/localContent/library';
import {releasePersistableUriPermission} from '../src/lib/uriPermission';
import Library from '../src/screens/Library';

const flush = () => act(async () => {
  await new Promise(resolve => setTimeout(resolve, 25));
});

const textOf = (node: any): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (!node || typeof node !== 'object') return '';
  const children = Array.isArray(node.children) ? node.children : [];
  return children.map(textOf).join('');
};

describe('External DB lists UI in Library and Info menus', () => {
  let client: QueryClient;
  let tree: renderer.ReactTestRenderer | undefined;
  let shareSpy: jest.SpiedFunction<typeof Share.share>;

  beforeEach(() => {
    jest.clearAllMocks();
    shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({action: Share.sharedAction});
    mockTrackingStore.clear();
    mockMainStore.clear();
    __resetTrackingStorageForTests();
    __resetTraktAuthForTests();
    useExternalListStore.getState().reloadFromStorage();
    useLocalContentStore.setState({titles: []});
    useContentStore.setState({
      provider: {
        value: 'p1',
        display_name: 'AnimeStream',
        version: '1.0.0',
        installed: true,
        disabled: false,
        type: 'global',
      } as any,
      installedProviders: [
        {
          value: 'p1',
          display_name: 'AnimeStream',
          version: '1.0.0',
          installed: true,
          disabled: false,
          type: 'global',
        } as any,
      ],
    });
    // afterEach clears the client, so mutations need no five-minute GC timer.
    client = new QueryClient({
      defaultOptions: {queries: {retry: false, gcTime: 0}, mutations: {gcTime: Infinity}},
    });
  });

  afterEach(() => {
    shareSpy.mockRestore();
    if (tree) {
      const mounted = tree;
      tree = undefined;
      act(() => mounted.unmount());
    }
    client.clear();
  });

  it('forgets hidden and Feed imports only from the fixed Local tab', async () => {
    const title = {
      id: 'old', rootUri: 'content://shared', folderUri: 'content://shared/old',
      name: 'Old show', inLibrary: false, useMetadataTitles: false,
      episodes: [{uri: 'content://video', name: '01.mp4', folder: ''}],
    };
    useLocalContentStore.getState().saveTitles([
      title, {...title, id: 'feed', name: 'Feed show', inLibrary: true},
    ]);
    const link = localContentLink(title.id);
    const external = useExternalListStore.getState();
    external.attachItem('anime', {link, provider: 'local', title: title.name}, ['alias']);
    external.attachItem('other', {link: localContentLink('feed'), provider: 'local', title: 'Feed show'});
    const match = JSON.stringify(['account', 'local', link, 'series']);
    mockTrackingStore.set(match, '{"id":"123"}');
    mockTrackingStore.set('enabled:' + match, 'true');
    mockTrackingStore.set('pending:account', JSON.stringify([
      {content: {provider: 'local', link}}, {content: {provider: 'p1', link: 'other'}},
    ]));
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Library /></QueryClientProvider>);
    });
    const button = (accessibilityLabel: string) =>
      tree!.root.findAllByProps({accessibilityLabel})[0].props;
    const card = (name: string) =>
      tree!.root.findAll(node => node.props.title === name && !!node.props.onLongPress)[0];
    expect(card(title.name)).toBeUndefined();
    expect(button('Local, 2 titles').onLongPress).toBeUndefined();
    act(() => button('Local, 2 titles').onPress());
    expect(card('Feed show')).toBeDefined();
    act(() => card(title.name).props.onLongPress());
    act(() => button('Forget from Vega').onPress());
    const dialog = mockShowAppDialog.mock.calls.at(-1)![0] as {
      actions: {label: string; onPress?: () => void}[];
    };
    expect(dialog.actions.map(action => action.label)).toEqual(['Cancel', 'Forget']);
    expect(useLocalContentStore.getState().titles).toHaveLength(2);
    await act(async () => { dialog.actions[1].onPress!(); });
    expect(card(title.name)).toBeUndefined();
    expect(button('Local, 1 titles').accessibilityState.selected).toBe(true);
    expect(useLocalContentStore.getState().titles.map(t => t.id)).toEqual(['feed']);
    expect(releasePersistableUriPermission).not.toHaveBeenCalled();
    expect(Object.keys(useExternalListStore.getState().attachments)).toEqual(['other']);
    expect(mockTrackingStore.has(match)).toBe(false);
    expect(mockTrackingStore.has('enabled:' + match)).toBe(false);
    expect(JSON.parse(mockTrackingStore.get('pending:account')!)).toHaveLength(1);
    act(() => card('Feed show').props.onLongPress());
    act(() => button('Forget from Vega').onPress());
    const last = mockShowAppDialog.mock.calls.at(-1)![0] as typeof dialog;
    await act(async () => { last.actions[1].onPress!(); });
    expect(releasePersistableUriPermission).toHaveBeenCalledWith(title.rootUri);
    expect(useLocalContentStore.getState().titles).toEqual([]);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Local, 0 titles'})).toHaveLength(0);
    expect(button('All, 0 titles').accessibilityState.selected).toBe(true);
    act(() => useLocalContentStore.getState().saveTitles([title]));
    expect(button('Local, 1 titles').accessibilityState.selected).toBe(false);
  });

  it('selects Trakt titles and removes them only after confirmation', async () => {
    mockTrackingStore.set('trakt:session', JSON.stringify({username: 'alice', access_token: 'tok',
      created_at: Date.now() / 1000, expires_in: 3600}));
    __resetTraktAuthForTests();
    useExternalListStore.getState().setActiveSource({type: 'connected', service: 'trakt'});
    const items = ['Arrival', 'Severance'].map((title, index) => ({
      title, key: title, service: 'trakt', kind: index ? 'series' : 'movie', remoteId: String(index + 1),
    }));
    const watchlist = {id: 'watchlist', name: 'Watchlist', items};
    mockFetchConnectedList.mockResolvedValue({tabs: [watchlist, {id: 'watched', name: 'Watched', items}],
      defaultTabId: 'watchlist'});
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Library/></QueryClientProvider>);
    });
    await flush();
    const button = (label: string) => tree!.root.findAllByProps({accessibilityLabel: label})[0];
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Refresh list'})).toHaveLength(0);
    for (const label of ['Manage Trakt lists', 'Select items', 'Share list']) {
      const target = button(label);
      expect(target.props.style).toMatchObject({
        backgroundColor: '#222222',
        borderRadius: 18,
        height: 36,
        width: 36,
      });
      expect(target.findByType('MaterialCommunityIcons' as any).props.color).toBe('#aabbcc');
    }
    await act(async () => button('Share list').props.onPress());
    expect(shareSpy).toHaveBeenCalledWith({
      title: 'Trakt · Watchlist',
      message: 'https://trakt.tv/users/alice/watchlist',
    });
    const card = tree!.root.findAll(node => !!node.props.onLongPress && textOf(node).includes('Arrival'))[0];
    act(() => card.props.onLongPress());
    expect(textOf(tree!.toJSON())).toContain('1 selected');
    act(() => button('Select all').props.onPress());
    act(() => button('Remove selected titles').props.onPress());
    expect(mockRemoveTraktItems).not.toHaveBeenCalled();
    const dialog = mockShowAppDialog.mock.calls.at(-1)![0] as {actions: {onPress: () => void}[]};
    await act(async () => dialog.actions[1].onPress());
    await flush();
    expect(mockRemoveTraktItems).toHaveBeenCalledWith('alice', watchlist, items);
    act(() => button('Watched').props.onPress());
    expect(button('Select items')).toBeUndefined();
  });

  it('hides Share list on local Library, warns before sharing private Trakt lists, and enables pull-to-refresh on empty external lists', async () => {
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Library /></QueryClientProvider>);
    });
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Share list'})).toHaveLength(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Refresh list'})).toHaveLength(0);
    act(() => tree!.unmount());
    tree = undefined;

    mockTrackingStore.set('trakt:session', JSON.stringify({
      username: 'alice',
      access_token: 'tok',
      created_at: Date.now() / 1000,
      expires_in: 3600,
    }));
    __resetTraktAuthForTests();
    useExternalListStore.getState().setActiveSource({type: 'connected', service: 'trakt'});
    mockFetchConnectedList.mockResolvedValue({
      tabs: [{
        id: 'list:weekend',
        name: 'Weekend',
        items: [],
        shareUrl: 'https://trakt.tv/users/alice-slug/lists/weekend',
        privacy: 'private',
      }],
      defaultTabId: 'list:weekend',
    });
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Library /></QueryClientProvider>);
    });
    await flush();

    expect(tree!.root.findAllByType(RefreshControl)).toHaveLength(1);
    const shareButton = tree!.root.findAllByProps({accessibilityLabel: 'Share list'})[0];
    act(() => shareButton.props.onPress());
    expect(shareSpy).not.toHaveBeenCalled();
    const dialog = mockShowAppDialog.mock.calls.at(-1)![0] as {
      title: string;
      actions: {label: string; onPress?: () => void}[];
    };
    expect(dialog.title).toMatch(/private/i);
    await act(async () => dialog.actions[1].onPress!());
    expect(shareSpy).toHaveBeenCalledWith({
      title: 'Trakt · Weekend',
      message: 'https://trakt.tv/users/alice-slug/lists/weekend',
    });
  });

  it('uses shortName MAL as the Library header title for connected MyAnimeList', async () => {
    mockTrackingStore.set('myanimelist:session', JSON.stringify({
      access_token: 'mal-tok',
      expires_in: 3600,
      expires: Date.now() + 3600_000,
      name: 'bob',
    }));
    useExternalListStore.getState().setActiveSource({type: 'connected', service: 'myanimelist'});
    mockFetchConnectedList.mockResolvedValue({
      tabs: [{id: '__all__', name: 'All', count: 0, items: []}],
      defaultTabId: '__all__',
    });
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}><Library /></QueryClientProvider>);
    });
    await flush();

    const selector = tree!.root.findAllByProps({accessibilityLabel: 'Library source: MAL. Switch source'})[0];
    expect(selector).toBeDefined();
    expect(textOf(selector)).toContain('MAL');
    expect(textOf(selector)).not.toContain('MyAnimeList');
  });

  it('switches library source via header selector, hides + New on external tabs, attaches provider, and supports changing/removing via long press', async () => {
    mockTrackingStore.set(
      'anilist:session',
      JSON.stringify({
        access_token: 'tok',
        expires_in: 3600,
        expires: Date.now() + 3600_000,
        name: 'carol',
      }),
    );

    const steinsKey = externalItemKey('anilist', 'series', '9253');
    mockFetchConnectedList.mockResolvedValue({
      tabs: [
        {
          id: 'All',
          name: 'All',
          count: 1,
          items: [
            {
              key: steinsKey,
              service: 'anilist',
              remoteId: '9253',
              kind: 'series',
              title: 'Steins;Gate',
              altTitle: 'Steins;Gate',
              poster: 'https://img/sg.jpg',
              year: 2011,
              status: 'Completed',
              url: 'https://anilist.co/anime/9253',
            },
          ],
        },
        {
          id: 'Completed',
          name: 'Completed',
          count: 1,
          items: [
            {
              key: steinsKey,
              service: 'anilist',
              remoteId: '9253',
              kind: 'series',
              title: 'Steins;Gate',
              poster: 'https://img/sg.jpg',
              year: 2011,
              status: 'Completed',
            },
          ],
        },
      ],
      defaultTabId: 'All',
    });

    mockGetSearchPosts.mockResolvedValue([
      {
        title: 'Steins;Gate (Sub)',
        link: 'https://animestream.test/steins-gate',
        image: 'https://animestream.test/sg.jpg',
      },
    ]);

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Library />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Local view shows '+ New' category button
    expect(tree!.root.findAllByProps({accessibilityLabel: 'New category'}).length).toBeGreaterThan(0);

    // Tap header selector
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Library source: Library. Switch source'})[0]
        .props.onPress();
    });

    // Switch to connected AniList
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'AniList, @carol'})[0].props.onPress();
    });
    await flush();

    expect(mockFetchConnectedList).toHaveBeenCalledWith('anilist');
    // External view shows native tabs and NO '+ New' button
    expect(tree!.root.findAllByProps({accessibilityLabel: 'New category'})).toHaveLength(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'All, 1 titles'}).length).toBeGreaterThan(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Completed, 1 titles'}).length).toBeGreaterThan(0);

    // Tap unattached card -> opens attach modal
    const card = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Steins;Gate'))
      .find(n => n.props.accessibilityRole !== 'button' && n.props.accessibilityRole !== 'tab');
    expect(card).toBeDefined();
    await act(async () => {
      card!.props.onPress();
    });

    expect(tree!.root.findAllByProps({accessibilityLabel: 'Import local content'}).length).toBeGreaterThan(0);

    // Click AnimeStream provider -> searches via providerManager
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'AnimeStream'})[0].props.onPress();
    });
    await flush();

    expect(mockGetSearchPosts).toHaveBeenCalledWith(
      expect.objectContaining({
        searchQuery: 'Steins;Gate',
        providerValue: 'p1',
      }),
    );

    // Select search result -> attaches and navigates to Info with externalItem
    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Select Steins;Gate (Sub)'})[0]
        .props.onPress();
    });

    expect(useExternalListStore.getState().attachments[steinsKey]).toMatchObject({
      provider: 'p1',
      link: 'https://animestream.test/steins-gate',
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      'Info',
      expect.objectContaining({
        link: 'https://animestream.test/steins-gate',
        provider: 'p1',
        externalItem: expect.objectContaining({key: steinsKey, remoteId: '9253'}),
      }),
    );

    mockNavigate.mockClear();

    // Tapping card again now navigates directly without reopening attach modal
    const attachedCard = tree!.root
      .findAll(n => n.props?.onPress && textOf(n).includes('Steins;Gate'))
      .find(n => n.props.accessibilityRole !== 'button' && n.props.accessibilityRole !== 'tab');
    await act(async () => {
      attachedCard!.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith(
      'Info',
      expect.objectContaining({link: 'https://animestream.test/steins-gate'}),
    );

    // Floating three-dot button is absent; long-pressing card opens ExternalTitleMenuModal -> Remove linked source
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Steins;Gate options'})).toHaveLength(0);
    const longPressTarget = tree!.root
      .findAll(n => typeof n.props?.onLongPress === 'function' && textOf(n).includes('Steins;Gate'))
      .find(n => n.props.accessibilityRole !== 'button' && n.props.accessibilityRole !== 'tab');
    expect(longPressTarget).toBeDefined();
    await act(async () => {
      longPressTarget!.props.onLongPress();
    });
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Change linked source'}).length).toBeGreaterThan(0);

    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Remove linked source'})[0].props.onPress();
    });
    expect(useExternalListStore.getState().attachments[steinsKey]).toBeUndefined();
  });

  it('imports a public list via ImportExternalListDialog and switches Library to its tabs without + New', async () => {
    const duneKey = externalItemKey('trakt', 'movie', '10');
    mockPreviewAndResolveImport.mockResolvedValue({
      configDraft: {
        service: 'trakt',
        name: 'Top Picks',
        subtitle: 'Trakt · @alice',
        target: {type: 'trakt-user-list', username: 'alice', listSlug: 'top-picks'},
      },
      initialData: {
        tabs: [
          {
            id: '__all__',
            name: 'All',
            count: 1,
            items: [
              {
                key: duneKey,
                service: 'trakt',
                remoteId: '10',
                kind: 'movie',
                title: 'Dune',
                year: 2021,
              },
            ],
          },
          {id: 'movies', name: 'Movies', count: 1, items: []},
        ],
        defaultTabId: '__all__',
      },
    });

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Library />
        </QueryClientProvider>,
      );
    });

    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'Library source: Library. Switch source'})[0]
        .props.onPress();
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Import list'})[0].props.onPress();
    });

    const malTab = tree!.root.findAllByProps({accessibilityRole: 'tab', accessibilityLabel: 'MyAnimeList'})[0];
    expect(textOf(malTab.findAllByType('Pressable' as any)[0])).toBe('');
    await act(async () => {
      malTab.props.onPress();
    });
    expect(
      tree!.root.findAllByProps({accessibilityLabel: 'List URL or username'})[0].props.placeholder,
    ).toBe('MAL animelist URL or username');
    await act(async () => {
      tree!.root.findAllByProps({accessibilityRole: 'tab', accessibilityLabel: 'Trakt'})[0].props.onPress();
    });

    await act(async () => {
      tree!.root
        .findAllByProps({accessibilityLabel: 'List URL or username'})[0]
        .props.onChangeText('https://trakt.tv/users/alice/lists/top-picks');
    });
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Import'})[0].props.onPress();
    });
    await flush();

    expect(mockPreviewAndResolveImport).toHaveBeenCalledWith(
      'trakt',
      'https://trakt.tv/users/alice/lists/top-picks',
      '',
    );
    expect(useExternalListStore.getState().activeSource.type).toBe('imported');
    expect(tree!.root.findAllByProps({accessibilityLabel: 'New category'})).toHaveLength(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'All, 1 titles'}).length).toBeGreaterThan(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Movies, 1 titles'}).length).toBeGreaterThan(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Library source: Top Picks. Switch source'}).length).toBeGreaterThan(0);
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Refresh list'})).toHaveLength(0);
    await act(async () => {
      tree!.root.findAllByProps({accessibilityLabel: 'Share list'})[0].props.onPress();
    });
    expect(shareSpy).toHaveBeenCalledWith({
      title: 'Top Picks',
      message: 'https://trakt.tv/users/alice/lists/top-picks',
    });
  });

  it('offers external link, Change linked source, and Unlink source in Info metadata dialogs when provided', async () => {
    const onOpenExternal = jest.fn();
    const onChange = jest.fn();
    const onUnlink = jest.fn();
    const onClose = jest.fn();

    let providerTree!: renderer.ReactTestRenderer;
    await act(async () => {
      providerTree = renderer.create(
        <ProviderMetadataDialog
          visible
          onClose={onClose}
          info={{title: 'Show', image: '', synopsis: '', type: 'series', linkList: []} as any}
          provider="p1"
          link="https://p1/show"
          externalServiceLabel="AniList"
          onOpenExternal={onOpenExternal}
          onChangeLinkedSource={onChange}
          onUnlinkSource={onUnlink}
        />,
      );
    });

    await act(async () => {
      providerTree.root
        .findAllByProps({accessibilityLabel: 'Open on AniList'})[0]
        .props.onPress();
    });
    expect(onOpenExternal).toHaveBeenCalledTimes(1);


    await act(async () => {
      providerTree.root
        .findAllByProps({accessibilityLabel: 'Change linked source'})[0]
        .props.onPress();
    });
    expect(onChange).toHaveBeenCalledTimes(1);

    await act(async () => {
      providerTree.root.findAllByProps({accessibilityLabel: 'Unlink source'})[0].props.onPress();
    });
    expect(onUnlink).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(3);
    act(() => providerTree.unmount());

    let localTree!: renderer.ReactTestRenderer;
    await act(async () => {
      localTree = renderer.create(
        <LocalMetadataDialog
          visible
          onClose={onClose}
          title={{
            id: 'loc1',
            rootUri: 'r',
            folderUri: 'f',
            name: 'Local Show',
            episodes: [],
            useMetadataTitles: true,
          }}
          externalServiceLabel="AniList"
          onOpenExternal={onOpenExternal}
          onChangeLinkedSource={onChange}
          onUnlinkSource={onUnlink}
        />,
      );
    });

    await act(async () => {
      localTree.root
        .findAllByProps({accessibilityLabel: 'Open on AniList'})[0]
        .props.onPress();
    });
    expect(onOpenExternal).toHaveBeenCalledTimes(2);


    await act(async () => {
      localTree.root
        .findAllByProps({accessibilityLabel: 'Change linked source'})[0]
        .props.onPress();
    });
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(5);
    act(() => localTree.unmount());
  });
});
