import {afterEach, beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {Clipboard, Image, Linking, ScrollView, StyleSheet} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {QueryClient, QueryClientProvider} from '@tanstack/react-query';

const mockStore = new Map<string, string>();
let mockExtra: {traktClientId?: string} = {};
let mockPreventRemoveState = false;
let mockBeforeRemoveHandler: ((e: {data: {action: unknown}}) => void) | undefined;
const mockCompletedDispatches: unknown[] = [];
const mockNavigateDispatch = jest.fn((action: unknown) => {
  if (mockPreventRemoveState) {
    throw new Error('usePreventRemove recursion: dispatch called while preventRemove is true');
  }
  mockCompletedDispatches.push(action);
});

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }
    withEncryption() {
      return this;
    }
    initialize() {
      return {
        getString: (key: string) => mockStore?.get(key),
        setString: (key: string, value: string) => {
          mockStore.set(key, value);
        },
        removeItem: (key: string) => {
          mockStore.delete(key);
        },
        clearStore: () => {
          mockStore.clear();
        },
      };
    }
  },
}));

const mockTick = jest.fn();
let mockHaptics = true;
jest.mock('react-native-haptic-feedback', () => ({trigger: (...args: unknown[]) => mockTick(...args)}));

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'MaterialIcon');

jest.mock('react-native-svg', () => {
  const ReactMock = require('react');
  return {
    __esModule: true,
    default: ({children}: any) => ReactMock.createElement('Svg', null, children),
    Path: (props: any) => ReactMock.createElement('Path', props),
  };
});

jest.mock('@react-navigation/native', () => {
  const ReactMock = require('react');
  return {
    useNavigation: () => ({dispatch: mockNavigateDispatch}),
    usePreventRemove: (enabled: boolean, callback: (e: {data: {action: unknown}}) => void) => {
      ReactMock.useInsertionEffect(() => {
        mockPreventRemoveState = enabled;
        return () => {
          mockPreventRemoveState = false;
        };
      }, [enabled]);
      mockBeforeRemoveHandler = callback;
    },
  };
});

jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    primary: '#aabbcc',
    primaryContainer: '#223344',
    onPrimary: '#000000',
    onSurface: '#ffffff',
    onSurfaceVariant: '#bbbbbb',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
    outlineVariant: '#444444',
    error: '#ff6666',
  }),
  useM3HostTheme: () => ({}),
}));

jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/components/tv', () => {
  const ReactMock = require('react');
  const {Pressable, View} = require('react-native');
  return {
    TVFocusGuide: ({children, ...props}: any) => ReactMock.createElement(View, props, children),
    TVFocusable: ({children, ...props}: any) =>
      ReactMock.createElement(
        Pressable,
        props,
        typeof children === 'function' ? children({focused: false}) : children,
      ),
  };
});

jest.mock('../src/components/ui/Text', () => {
  const ReactMock = require('react');
  const {Text} = require('react-native');
  return ({children, ...props}: any) => ReactMock.createElement(Text, props, children);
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

jest.mock('../src/lib/appBuildConfig', () => ({
  getEmbeddedAppExtra: () => mockExtra,
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    getWatchedPercent: () => 85,
    isHapticFeedbackEnabled: () => mockHaptics,
  },
}));

const mockTrackers: Tracker[] = [];
jest.mock('../src/lib/tracking/registry', () => ({
  get trackers() {
    return mockTrackers;
  },
}));

import {aniList, myAnimeList} from '../src/lib/tracking/anime';
import {combinedAnime, combinedSetting, setCombined, trackingChoices} from '../src/lib/tracking/combined';
import {isLastEpisode} from '../src/lib/tracking/episode';
import {ListSectionHeader, OnlineListSections, SaveToOnlineList} from '../src/components/library/SaveToOnlineList';
import {ManageOnlineLists} from '../src/components/library/ManageOnlineLists';
import {customListsQuery, preloadCustomLists} from '../src/lib/tracking/customLists';
import {TrackingAccount} from '../src/components/tracking/Account';
import {LibraryListSettings} from '../src/components/tracking/LibraryListSettings';
import {showService} from '../src/lib/tracking/listVisibility';
import {TrackerLogo} from '../src/components/tracking/TrackerLogo';
import {TrackingDialog} from '../src/components/tracking/TrackingDialog';
import {usePlaybackTracking} from '../src/components/tracking/usePlaybackTracking';
import LoadingIndicator from '../src/components/ui/LoadingIndicator';
import {pendingCount} from '../src/lib/tracking/queue';
import {
  __resetTrackingStorageForTests,
  accountKey,
  automaticEnabled,
  matchKey,
  savedMatch,
  setTitleEnabled,
  titleEnabled,
  confirmGuesses,
  requireOptIn,
  write,
} from '../src/lib/tracking/storage';
import type {Content, ListStatus, Match, Tracker} from '../src/lib/tracking/types';

const showContent: Content = {
  provider: 'test-provider',
  link: 'https://provider.test/bb',
  title: 'Breaking Bad',
  kind: 'series',
  imdbId: 'tt0903747',
};

const matchOne: Match = {
  id: '1388',
  title: 'Breaking Bad',
  year: 2008,
  status: 'ended',
  rating: 9.2,
  genres: ['drama', 'crime'],
  url: 'https://trakt.tv/shows/breaking-bad',
};

const matchTwo: Match = {
  id: '2000',
  title: 'Metastasis',
  year: 2014,
};

function makeTracker(overrides: Partial<Tracker> = {}): Tracker {
  let user: string | undefined = 'alice';
  return {
    id: 'trakt',
    name: 'Trakt',
    account: () => user,
    connect: jest.fn(async showCode => {
      showCode('ABCD-1234', 'https://trakt.tv/activate');
      user = 'alice';
    }),
    disconnect: jest.fn(async () => {
      user = undefined;
    }),
    lookup: jest.fn(async () => matchOne),
    search: jest.fn(async () => [matchOne, matchTwo]),
    progress: jest.fn(async () => ({
      watched: [{season: 1, episode: 1}],
      available: [
        {season: 1, episode: 1},
        {season: 1, episode: 2},
        {season: 1, episode: 3},
      ],
      total: 3,
      next: {season: 1, episode: 2},
    })),
    episodeTitle: jest.fn(async () => "Cat's in the Bag..."),
    ratings: jest.fn(async () => ({community: 9.1, personal: 8})),
    rate: jest.fn(async () => {}),
    setWatched: jest.fn(async () => {}),
    scrobble: jest.fn(async () => {}),
    ...overrides,
  };
}

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {retry: false, gcTime: 0},
      mutations: {retry: false, gcTime: 0},
    },
  });
}

function textValues(root: renderer.ReactTestInstance): string[] {
  return root.findAllByType('Text' as any).flatMap(node => {
    const children = node.props.children;
    if (typeof children === 'string' || typeof children === 'number') {
      return [String(children)];
    }
    if (Array.isArray(children)) {
      return [children.filter(c => c !== null && c !== undefined && c !== false).join('')];
    }
    return [];
  });
}

function findButtons(root: renderer.ReactTestInstance, label: string) {
  const seen = new Set<unknown>();
  return root.findAll(node => {
    if (
      typeof node.type === 'string' ||
      node.props.accessibilityLabel !== label ||
      typeof node.props.onPress !== 'function'
    ) {
      return false;
    }
    if (seen.has(node.props.onPress)) return false;
    seen.add(node.props.onPress);
    return true;
  });
}

function findButton(root: renderer.ReactTestInstance, label: string) {
  const matches = findButtons(root, label);
  if (matches.length !== 1) {
    throw new Error(`Expected 1 button "${label}", found ${matches.length}`);
  }
  return matches[0];
}

function findField(root: renderer.ReactTestInstance, label: string) {
  const matches = root.findAll(
    node =>
      typeof node.type !== 'string' &&
      node.props.accessibilityLabel === label &&
      typeof node.props.onChangeText === 'function',
  );
  if (!matches.length) {
    throw new Error(`Expected field "${label}"`);
  }
  return matches[0];
}

async function flush(ms = 20) {
  await act(async () => {
    await new Promise(resolve => setTimeout(resolve, ms));
  });
}

describe('tracking UI components', () => {
  let client: QueryClient;
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(() => {
    mockStore.clear();
    mockHaptics = true;
    mockTick.mockClear();
    mockExtra = {};
    mockTrackers.length = 0;
    mockPreventRemoveState = false;
    mockBeforeRemoveHandler = undefined;
    mockCompletedDispatches.length = 0;
    mockNavigateDispatch.mockClear();
    __resetTrackingStorageForTests();
    client = makeClient();
  });

  afterEach(async () => {
    if (tree) {
      await act(async () => {
        tree?.unmount();
      });
      tree = undefined;
    }
    client.clear();
    jest.useRealTimers();
  });

  it('shows connected list settings only and remembers hidden destinations per account', async () => {
    let account: string | undefined;
    const tracker = makeTracker({account: () => account, addToList: async () => 'saved',
      customLists: async () => [{id: '19', name: 'Weekend'}]});
    const settings = <QueryClientProvider client={client}>
      <LibraryListSettings trackers={[tracker]}/>
    </QueryClientProvider>;
    const toggle = async (label: string) => {
      await act(async () => findButton(tree!.root, label).props.onPress());
    };
    await act(async () => { tree = renderer.create(settings); });
    expect(textValues(tree!.root)).not.toContain('Add to Library');
    await act(async () => { account = 'alice'; write('session', account); });
    await flush();
    await toggle('Weekend');
    await toggle('Trakt');
    expect(showService(tracker, 'alice')).toBe(false);
    expect(showService(tracker, 'bob')).toBe(true);
    await toggle('Trakt');
    await toggle('Show online lists');
    expect(showService(tracker, 'alice')).toBe(false);
    expect(findButtons(tree!.root, 'Trakt')).toHaveLength(0);
    await toggle('Show online lists');
    expect(showService(tracker, 'alice')).toBe(true);
    await act(async () => tree!.update(<QueryClientProvider client={client}>
      <OnlineListSections trackers={[tracker]} onSelect={jest.fn()}/>
    </QueryClientProvider>));
    expect(findButtons(tree!.root, 'Trakt · Weekend')).toHaveLength(0);
    expect(findButton(tree!.root, 'Trakt · Watchlist')).toBeDefined();
    await act(async () => tree!.update(settings));
    await toggle('Watchlist');
    await act(async () => tree!.update(<QueryClientProvider client={client}>
      <OnlineListSections trackers={[tracker]} onSelect={jest.fn()}/>
    </QueryClientProvider>));
    expect(tree!.root.findAllByType(TrackerLogo)).toHaveLength(0);
    await act(async () => tree!.update(settings));
    await act(async () => { account = undefined; write('session', account); });
    expect(textValues(tree!.root)).not.toContain('Add to Library');
  });

  it('shows custom lists beside the watchlist and saves to the chosen list', async () => {
    const list = {id: '19', name: 'Weekend'};
    const addToList = jest.fn<NonNullable<Tracker['addToList']>>().mockResolvedValue('saved');
    const tracker = makeTracker({customLists: async () => [list], addToList});
    const select = jest.fn();
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <OnlineListSections trackers={[tracker]} onSelect={select}/>
      </QueryClientProvider>);
    });
    await flush();
    expect(textValues(tree!.root)).toEqual(expect.arrayContaining(['Trakt', 'Watchlist', 'Weekend']));
    expect(tree!.root.findAllByType(TrackerLogo)).toHaveLength(1);
    expect(findButton(tree!.root, 'Trakt · Watchlist')).toBeDefined();
    await act(async () => findButton(tree!.root, 'Trakt · Weekend').props.onPress());
    expect(select).toHaveBeenCalledWith({tracker, account: 'alice', list});
    await act(async () => tree!.update(<QueryClientProvider client={client}>
      <SaveToOnlineList tracker={tracker} account="alice" list={list} content={showContent} onClose={() => {}}/>
    </QueryClientProvider>));
    await flush();
    await act(async () => findButton(tree!.root, 'Save to Weekend').props.onPress());
    expect(addToList).toHaveBeenCalledWith({id: matchOne.id, kind: 'series'}, '19');
  });

  it('styles the manage lists button to match the online list section header and opens manager', async () => {
    const tracker = makeTracker({
      customLists: async () => [{id: '19', name: 'Weekend'}],
      changeList: jest.fn(async () => undefined),
    });
    const onManage = jest.fn();
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <OnlineListSections trackers={[tracker]} onSelect={() => {}} onManage={onManage}/>
      </QueryClientProvider>);
    });
    await flush();
    const manageButton = findButton(tree!.root, 'Manage Trakt lists');
    expect(manageButton.props.style).toMatchObject({
      backgroundColor: '#333333',
      borderRadius: 16,
      height: 32,
      width: 32,
    });
    expect(manageButton.findByType('MaterialIcon' as any).props).toMatchObject({
      name: 'playlist-edit',
      color: '#aabbcc',
    });
    await act(async () => manageButton.props.onPress());
    expect(onManage).toHaveBeenCalledWith({tracker, account: 'alice'});
  });

  it('renders the square rounded Vega icon in the local library section header', async () => {
    await act(async () => {
      tree = renderer.create(<ListSectionHeader/>);
    });
    const icon = tree!.root.findByType(Image);
    expect(icon.props.source).toEqual(require('../assets/vega-icon.png'));
    expect(icon.props.style).toEqual({height: 18, width: 18, borderRadius: 4, overflow: 'hidden'});
  });

  it('creates a named remote list and requires confirmation before deletion', async () => {
    const list = {id: '19', name: 'Weekend'};
    const changeList = jest.fn<NonNullable<Tracker['changeList']>>().mockResolvedValueOnce(list);
    const tracker = makeTracker({customLists: async () => changeList.mock.calls.length === 1 ? [list] : [], changeList});
    const onCreated = jest.fn();
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <ManageOnlineLists tracker={tracker} account="alice" onClose={() => {}} onCreated={onCreated}/>
      </QueryClientProvider>);
    });
    await flush();
    await act(async () => findButton(tree!.root, 'New list').props.onPress());
    await act(async () => findField(tree!.root, 'List name').props.onChangeText(' Weekend '));
    await act(async () => findButton(tree!.root, 'Create').props.onPress());
    await flush();
    expect(onCreated).toHaveBeenCalledWith(list);
    expect(changeList).toHaveBeenCalledWith({kind: 'create', name: 'Weekend'});
    await act(async () => findButton(tree!.root, 'Weekend').props.onPress());
    await act(async () => findButton(tree!.root, 'Delete list').props.onPress());
    expect(changeList).toHaveBeenCalledTimes(1);
    await act(async () => findButton(tree!.root, 'Confirm delete').props.onPress());
    await flush();
    expect(changeList).toHaveBeenLastCalledWith({kind: 'delete', list});
    expect(findButtons(tree!.root, 'Weekend')).toHaveLength(0);
  });

  it('preloads lists and restores them in a fresh query client for the same account', async () => {
    const lists = [{id: '19', name: 'Weekend'}];
    const customLists = jest.fn(async () => lists);
    const tracker = makeTracker({customLists});
    const startup = makeClient();
    preloadCustomLists(startup, [tracker]);
    const options = customListsQuery(tracker, 'alice');
    await expect(startup.fetchQuery(options)).resolves.toEqual(lists);
    startup.clear();
    expect(customListsQuery(tracker, 'bob').initialData).toBeUndefined();

    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <OnlineListSections trackers={[tracker]} onSelect={() => {}}/>
      </QueryClientProvider>);
    });
    expect(findButton(tree!.root, 'Trakt · Weekend')).toBeDefined();
    expect(textValues(tree!.root)).not.toContain('Loading custom lists…');
    expect(customLists).toHaveBeenCalledTimes(1);
  });

  it('confirms the selected online title and can retry a failed save', async () => {
    const addToList = jest.fn<NonNullable<Tracker['addToList']>>()
      .mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce('saved');
    const tracker = makeTracker({lookup: async () => undefined, addToList});
    await act(async () => {
      tree = renderer.create(<QueryClientProvider client={client}>
        <SaveToOnlineList tracker={tracker} account="alice" content={showContent} onClose={() => {}}/>
      </QueryClientProvider>);
    });
    await flush();
    await flush();
    await act(async () => findButton(tree!.root, matchTwo.title).props.onPress());
    expect(addToList).not.toHaveBeenCalled();
    await act(async () => findButton(tree!.root, 'Save to Watchlist').props.onPress());
    await flush();
    expect(textValues(tree!.root)).toContain('Offline');
    await act(async () => findButton(tree!.root, 'Save to Watchlist').props.onPress());
    await flush();
    expect(addToList).toHaveBeenLastCalledWith({kind: 'series', id: matchTwo.id}, undefined);
    expect(findButton(tree!.root, 'Done')).toBeDefined();
  });

  it('TrackingAccount prompts for custom credentials when unconfigured, starts device login, toggles auto, and disconnects', async () => {
    let user: string | undefined;
    let customCreds: {id: string; secret?: string} | undefined;
    let resolveConnect!: () => void;
    const tracker = makeTracker({
      account: () => user,
      credentials: {
        requiresSecret: false,
        configured: () => Boolean(customCreds),
        hasCustom: () => Boolean(customCreds),
        save: jest.fn((id: string, secret?: string) => {
          customCreds = {id: id.trim(), secret: secret?.trim() || undefined};
        }),
        clear: jest.fn(() => {
          customCreds = undefined;
        }),
        helpUrl: 'https://trakt.tv/oauth/applications',
      },
      connect: jest.fn(
        showCode =>
          new Promise<void>(resolve => {
            showCode('WXYZ-9999', 'https://trakt.tv/activate');
            resolveConnect = () => {
              user = 'bob';
              resolve();
            };
          }),
      ),
      disconnect: jest.fn(async () => {
        user = undefined;
      }),
    });

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingAccount tracker={tracker} />
        </QueryClientProvider>,
      );
    });

    // Open Connect Trakt -> shows credentials form first (client secret optional)
    await act(async () => {
      findButton(tree!.root, 'Connect Trakt').props.onPress();
    });
    expect(textValues(tree!.root).join(' ')).toContain('client ID');
    expect(findField(tree!.root, 'Client secret (optional)')).toBeTruthy();

    await act(async () => {
      findField(tree!.root, 'Client ID').props.onChangeText('my-id');
    });
    expect(findButton(tree!.root, 'Save & continue').props.disabled).toBe(false);
    await act(async () => {
      findButton(tree!.root, 'Save & continue').props.onPress();
    });
    await flush();

    // Device code displayed while waiting
    expect(tracker.credentials?.save).toHaveBeenCalledWith('my-id', '');
    expect(textValues(tree!.root)).toContain('WXYZ-9999');
    expect(tree!.root.findAllByType(LoadingIndicator).length).toBeGreaterThanOrEqual(1);

    const setString = jest.spyOn(Clipboard, 'setString').mockImplementation(() => {});
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await act(async () => {
        findButton(tree!.root, 'Copy code').props.onPress();
      });
      expect(setString).toHaveBeenCalledWith('WXYZ-9999');
      expect(textValues(tree!.root)).toContain('Copied');
      expect(textValues(tree!.root)).toContain('Copied to clipboard');

      await act(async () => {
        findButton(tree!.root, 'Copy & open page').props.onPress();
      });
      expect(setString).toHaveBeenCalledTimes(2);
      expect(setString).toHaveBeenLastCalledWith('WXYZ-9999');
      expect(openURL).toHaveBeenCalledWith('https://trakt.tv/activate');
    } finally {
      setString.mockRestore();
      openURL.mockRestore();
    }

    await act(async () => {
      resolveConnect();
    });
    await flush();

    expect(textValues(tree!.root)).toContain('Connected as @bob');
    expect(automaticEnabled(tracker)).toBe(true);

    expect(requireOptIn(tracker)).toBe(true);
    expect(confirmGuesses(tracker)).toBe(true);
    await act(async () => {
      findButton(tree!.root, 'Require per-title opt-in').props.onPress();
      findButton(tree!.root, 'Confirm guessed episodes').props.onPress();
    });
    expect(requireOptIn(tracker)).toBe(false);
    expect(confirmGuesses(tracker)).toBe(false);
    // Toggle automatic tracking off
    await act(async () => {
      findButton(tree!.root, 'Automatic tracking').props.onPress();
    });
    expect(automaticEnabled(tracker)).toBe(false);

    // Disconnect clears session
    await act(async () => {
      findButton(tree!.root, 'Disconnect Trakt').props.onPress();
    });
    await flush();
    expect(tracker.disconnect).toHaveBeenCalledTimes(1);
    expect(textValues(tree!.root)).toContain('Connect Trakt');
  });

  it('uses a single episode count and whole-star ratings for MyAnimeList', async () => {
    const tracker = makeTracker({cumulative: true, wholeRatings: true, name: 'MyAnimeList'});
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={tracker} content={showContent} onClose={jest.fn()}/>
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    expect(textValues(tree!.root)).toContain('Through episode 2 of 3');
    expect(textValues(tree!.root)).not.toContain('Episode rating');
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Season'})).toHaveLength(0);
    const slider = tree!.root.findByProps({testID: 'tracking-star-slider'});
    const current = slider.props.accessibilityValue.now;
    await act(async () => { slider.props.onAccessibilityAction({nativeEvent: {actionName: 'increment'}}); });
    await flush();
    expect(tracker.rate).toHaveBeenCalledWith({kind: 'series', id: '1388'}, current + 1);
  });

  it('previews half-star swipes, ticks per step when enabled, and saves only on release', async () => {
    const tracker = makeTracker();
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={tracker} content={showContent} onClose={jest.fn()}/>
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    const slider = tree!.root.findByProps({testID: 'tracking-star-slider'});
    const touch = (locationX: number) => ({nativeEvent: {pageX: 60 + locationX, locationX}});
    slider.props.onLayout({nativeEvent: {layout: {width: 250}}});
    expect(slider.props.accessibilityValue.now).toBe(8);
    expect(slider.findAllByType('MaterialIcon' as any)).toHaveLength(10);
    expect(slider.props.onStartShouldSetResponder()).toBe(true);
    await act(async () => {
      slider.props.onResponderGrant(touch(95));
      slider.props.onResponderMove(touch(110));
      slider.props.onResponderMove(touch(111));
    });
    expect(textValues(tree!.root)).toContain('4.5 • Meh');
    expect(tree!.root.findAllByProps({name: 'star-half-full'}).length).toBeGreaterThan(0);
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(false);
    expect(mockTick).toHaveBeenCalledTimes(2);
    expect(tracker.rate).not.toHaveBeenCalled();
    await act(async () => {
      slider.props.onResponderRelease(touch(111));
    });
    await flush();
    expect(mockTick).toHaveBeenCalledTimes(2);
    expect(tracker.rate).toHaveBeenCalledTimes(1);
    expect(tracker.rate).toHaveBeenCalledWith({kind: 'series', id: '1388'}, 4.5);
    expect(slider.props.accessibilityValue.now).toBe(4.5);
    expect(tree!.root.findByType(ScrollView).props.scrollEnabled).toBe(true);

    mockHaptics = false;
    await act(async () => {
      slider.props.onResponderGrant(touch(55));
      slider.props.onResponderMove(touch(-50));
    });
    expect(textValues(tree!.root)).toContain('0.5 • Awful');
    await act(async () => { slider.props.onResponderTerminate(); });
    expect(slider.props.accessibilityValue.now).toBe(4.5);
    expect(tracker.rate).toHaveBeenCalledTimes(1);
    await act(async () => {
      slider.props.onResponderGrant(touch(150));
      slider.props.onResponderMove(touch(170));
      slider.props.onResponderRelease(touch(340));
    });
    expect(tracker.rate).toHaveBeenLastCalledWith({kind: 'series', id: '1388'}, 10);
    expect(mockTick).toHaveBeenCalledTimes(2);
  });

  it('TrackingDialog resolves title, updates match via search, manages watched status and ratings', async () => {
    jest.useFakeTimers();
    const tracker = makeTracker();
    const onClose = jest.fn();

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={tracker} content={showContent} onClose={onClose} />
        </QueryClientProvider>,
      );
    });

    expect(textValues(tree!.root)).toContain('Finding Breaking Bad…');
    expect(tree!.root.findAllByType(LoadingIndicator).length).toBeGreaterThanOrEqual(1);

    // Flush lookup & progress queries, advance past 300ms episode debounce, then flush details query & RQ notify timer.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(350);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });

    const texts = textValues(tree!.root);
    expect(texts).toContain('Breaking Bad');
    expect(texts).toContain('1 of 3 episodes watched');
    expect(texts).toContain("S01E02 · Cat's in the Bag...");

    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await act(async () => {
        findButton(tree!.root, 'Open on Trakt').props.onPress();
      });
      expect(openURL).toHaveBeenCalledWith('https://trakt.tv/shows/breaking-bad');
    } finally {
      openURL.mockRestore();
    }

    // Single-episode mark watched for S01E02 (bulk button hidden when only 1 episode would be marked)
    expect(tree!.root.findAllByProps({accessibilityLabel: 'Mark through here'})).toHaveLength(0);
    await act(async () => {
      findButton(tree!.root, 'Mark watched').props.onPress();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(tracker.setWatched).toHaveBeenCalledWith(
      {kind: 'series', id: '1388', episode: {season: 1, episode: 2}},
      true,
      undefined,
    );

    expect(textValues(tree!.root)).toContain('2 of 3 episodes watched');
    expect(tracker.progress).toHaveBeenCalledTimes(1);
    await act(async () => {
      findButton(tree!.root, 'Mark unwatched').props.onPress();
    });
    await act(async () => { await jest.advanceTimersByTimeAsync(20); });
    // Advance to the last episode and mark both remaining episodes.
    await act(async () => {
      findButton(tree!.root, 'Next episode').props.onPress();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(350);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      findButton(tree!.root, 'Mark through here').props.onPress();
    });
    expect(textValues(tree!.root)).toContain('Mark 2 unwatched episodes through S01E03 as watched on Trakt?');
    expect(findButtons(tree!.root, 'Mark through here')).toHaveLength(0);
    await act(async () => {
      findButton(tree!.root, 'Cancel').props.onPress();
    });
    expect(tracker.setWatched).toHaveBeenCalledTimes(2);
    await act(async () => {
      findButton(tree!.root, 'Mark through here').props.onPress();
    });
    await act(async () => {
      findButton(tree!.root, 'Mark watched').props.onPress();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(tracker.setWatched).toHaveBeenCalledWith(
      {kind: 'series', id: '1388', episode: {season: 1, episode: 3}},
      true,
      [{season: 1, episode: 2}, {season: 1, episode: 3}],
    );

    // Tapping the right half of the last star saves a full ten stars.
    const slider = tree!.root.findByProps({testID: 'tracking-star-slider'});
    await act(async () => {
      slider.props.onLayout({nativeEvent: {layout: {width: 250}}});
      slider.props.onResponderGrant({nativeEvent: {pageX: 295, locationX: 245}});
      slider.props.onResponderRelease({nativeEvent: {pageX: 295}});
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(tracker.rate).toHaveBeenCalledWith({kind: 'series', id: '1388'}, 10);

    // Remove rating
    await act(async () => {
      findButton(tree!.root, 'Remove rating').props.onPress();
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(tracker.rate).toHaveBeenCalledWith({kind: 'series', id: '1388'}, undefined);

    // Change match -> search -> pick alternate match
    await act(async () => {
      findButton(tree!.root, 'Change match').props.onPress();
    });
    expect(findButton(tree!.root, 'Back').findByType('MaterialIcon' as any).props.name).toBe('close');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(400);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      findButton(tree!.root, 'Metastasis').props.onPress();
    });
    expect(savedMatch(tracker, showContent)).toEqual(matchTwo);
  });

  it('preloads season counts, wraps backward, and separates opt-in from matching and removal', async () => {
    const tracker = makeTracker({
      episodes: jest.fn(async () => [
        {season: 1, episode: 1, title: 'Pilot'},
        {season: 1, episode: 2, title: 'Second'},
        {season: 2, episode: 1, title: 'New season'},
      ]),
      deleteHistory: jest.fn(async () => {}),
    });
    const onClose = jest.fn();
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={tracker} content={showContent} onClose={onClose} />
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    expect(titleEnabled(tracker, showContent)).toBe(false);
    expect(textValues(tree!.root)).toContain('S01E02 · Second');
    expect(textValues(tree!.root)).toContain('Episode  ·  2 total');
    expect(findButton(tree!.root, 'Next episode').props.disabled).toBe(true);
    const previous = async (label: string) => {
      const button = findButton(tree!.root, 'Previous ' + label);
      expect(button.props.disabled).toBeFalsy();
      await act(async () => { button.props.onPress(); });
    };
    await previous('episode');
    expect(textValues(tree!.root)).toContain('S01E01 · Pilot');
    await previous('episode');
    expect(textValues(tree!.root)).toContain('S01E02 · Second');
    await previous('season');
    expect(textValues(tree!.root)).toContain('S02E01 · New season');
    expect(findButton(tree!.root, 'Previous episode').props.disabled).toBe(true);
    await previous('season');
    expect(textValues(tree!.root)).toContain('S01E01 · Pilot');
    await act(async () => {
      findButton(tree!.root, 'Track this show').props.onPress();
      findButton(tree!.root, 'Next season').props.onPress();
    });
    expect(titleEnabled(tracker, showContent)).toBe(true);
    expect(savedMatch(tracker, showContent)).toEqual(matchOne);
    expect(textValues(tree!.root)).toContain('S02E01 · New season');
    expect(tracker.episodeTitle).not.toHaveBeenCalled();
    expect(tracker.episodes).toHaveBeenCalledTimes(1);
    await act(async () => { findButton(tree!.root, 'Delete options').props.onPress(); });
    await act(async () => { findButton(tree!.root, 'Remove tracking').props.onPress(); });
    await flush();
    expect(titleEnabled(tracker, showContent)).toBe(false);
    expect(savedMatch(tracker, showContent)).toBeUndefined();
    expect(tracker.deleteHistory).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('only deletes history after a separate confirmation and keeps the title enabled', async () => {
    const tracker = makeTracker({deleteHistory: jest.fn(async () => {})});
    const movie: Content = {...showContent, kind: 'movie'};
    setTitleEnabled(tracker, movie, true);
    const onClose = jest.fn();
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={tracker} content={movie} onClose={onClose} />
        </QueryClientProvider>,
      );
    });
    await flush();
    await act(async () => { findButton(tree!.root, 'Delete options').props.onPress(); });
    await act(async () => { findButton(tree!.root, 'Delete Trakt history…').props.onPress(); });
    expect(tracker.deleteHistory).not.toHaveBeenCalled();
    await act(async () => { findButton(tree!.root, 'Delete history').props.onPress(); });
    await flush();
    expect(tracker.deleteHistory).toHaveBeenCalledWith({kind: 'movie', id: '1388'});
    expect(titleEnabled(tracker, movie)).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('TrackingDialog confirmation allows offline episode submission but blocks permanent 404', async () => {
    jest.useFakeTimers();
    const offlineError = new Error('Network request failed');
    const trackerOffline = makeTracker({
      episodeTitle: jest.fn(async () => {
        throw offlineError;
      }),
      setWatched: jest.fn(async () => {
        throw offlineError;
      }),
    });

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog
            key="offline"
            tracker={trackerOffline}
            content={showContent}
            confirmation={{automatic: false, season: 1, episode: 2}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(350);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });

    expect(textValues(tree!.root)).toContain(
      'Episode title unavailable offline — update will sync when online.',
    );
    const body = tree!.root.findByType(ScrollView);
    expect(StyleSheet.flatten(body.props.style)).toMatchObject({flexGrow: 0, flexShrink: 1});
    expect(body.findAllByProps({testID: 'tracking-footer'})).toHaveLength(0);
    const footer = tree!.root.findByProps({testID: 'tracking-footer'});
    expect(findButton(footer, 'Update').props.disabled).toBe(false);
    expect(findButton(footer, 'Skip')).toBeTruthy();

    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await act(async () => {
        findButton(tree!.root, 'Open on Trakt').props.onPress();
      });
      expect(openURL).toHaveBeenCalledWith('https://trakt.tv/shows/breaking-bad');
    } finally {
      openURL.mockRestore();
    }

    await act(async () => {
      findButton(tree!.root, 'Update').props.onPress();
    });
    expect(pendingCount(trackerOffline)).toBe(1);

    // 404 disables Update
    const tracker404 = makeTracker({
      episodeTitle: jest.fn(async () => {
        throw Object.assign(new Error('Title or episode not found on Trakt.'), {status: 404});
      }),
    });
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <TrackingDialog
            key="404"
            tracker={tracker404}
            content={showContent}
            confirmation={{automatic: false, season: 99, episode: 99}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(350);
    });
    await act(async () => {
      await jest.advanceTimersByTimeAsync(20);
    });
    expect(findButton(tree!.root, 'Update').props.disabled).toBe(true);
    expect(textValues(tree!.root)).toContain('Title or episode not found on Trakt.');
  });

  it('usePlaybackTracking prevents Back once on watched inferred episode, prompts, and dispatches cleanly without recursion', async () => {
    const tracker = makeTracker();
    setTitleEnabled(tracker, showContent, true);
    mockTrackers.push(tracker);
    const pausePlayer = jest.fn();
    const advanceEpisode = jest.fn();
    let api!: ReturnType<typeof usePlaybackTracking>;

    const Harness = ({episodeTitle}: {episodeTitle: string}) => {
      api = usePlaybackTracking(
        {
          linkIndex: 0,
          episodeList: [{title: episodeTitle, link: 'ep2'}],
          imdbId: 'tt0903747',
          type: 'series',
          primaryTitle: 'Breaking Bad',
          secondaryTitle: 'Season 1',
          poster: {},
          providerValue: 'test-provider',
          infoUrl: 'https://provider.test/bb',
        },
        {title: episodeTitle, link: 'ep2'},
        false,
        pausePlayer,
      );
      return api.dialog;
    };

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Harness episodeTitle="S01E02 - Cat in the Bag" />
        </QueryClientProvider>,
      );
    });

    // Progress reaches watched threshold -> preventRemove turns on
    await act(async () => {
      api.progress(90, 100);
    });
    expect(mockPreventRemoveState).toBe(true);

    // Back press intercepts via usePreventRemove
    const navAction = {type: 'GO_BACK'};
    await act(async () => {
      mockBeforeRemoveHandler?.({data: {action: navAction}});
    });
    expect(pausePlayer).toHaveBeenCalledTimes(1);
    expect(mockPreventRemoveState).toBe(false);
    expect(mockCompletedDispatches).toEqual([]);
    expect(api.dialog).not.toBeNull();

    // Tap Skip -> dispatches navigation cleanly with preventRemove already false (no recursion)
    await act(async () => {
      findButtons(tree!.root, 'Skip').at(-1)!.props.onPress();
    });
    expect(mockNavigateDispatch).toHaveBeenCalledWith(navAction);
    expect(mockCompletedDispatches).toEqual([navAction]);

    // Test Next Episode leave flow with another session
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={client}>
          <Harness episodeTitle="S01E03 - And the Bag's in the River" />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(92, 100);
    });
    await act(async () => {
      api.leave(advanceEpisode);
    });
    expect(pausePlayer).toHaveBeenCalledTimes(2);
    expect(advanceEpisode).not.toHaveBeenCalled();

    await act(async () => {
      findButtons(tree!.root, 'Skip').at(-1)!.props.onPress();
    });
    expect(advanceEpisode).toHaveBeenCalledTimes(1);
    expect(accountKey(tracker)).toContain('alice');
  });

  it('resolves and opens tracker URL when a cached match lacks url', async () => {
    const legacyMatch: Match = {id: '1388', title: 'Breaking Bad'};
    const resolveUrl = jest.fn(async () => 'https://trakt.tv/shows/breaking-bad');
    const tracker = makeTracker({
      lookup: jest.fn(async () => legacyMatch),
      resolveUrl,
    });
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <TrackingDialog tracker={tracker} content={showContent} onClose={jest.fn()} />
          </QueryClientProvider>,
        );
      });
      await flush();

      await act(async () => {
        findButton(tree!.root, 'Open on Trakt').props.onPress();
      });
      await flush();

      expect(resolveUrl).toHaveBeenCalledWith({kind: 'series', id: '1388'});
      expect(openURL).toHaveBeenCalledWith('https://trakt.tv/shows/breaking-bad');
    } finally {
      openURL.mockRestore();
    }
  });

  it('pairs anime entries, shows both counts and retries only the failed list', async () => {
    const services = [myAnimeList, aniList];
    for (const service of services) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    expect(combinedSetting()).toBe(false);
    setCombined(true);
    expect(trackingChoices(services)).toEqual([combinedAnime]);
    const search = jest.spyOn(aniList, 'search').mockResolvedValue([{id: '23', malId: '42', title: 'Anime title'}]);
    const malSearch = jest.spyOn(myAnimeList, 'search').mockResolvedValue([]);
    const count = (n: number) => ({watched: Array.from({length: n}, (_, i) => ({season: 1, episode: i + 1})), total: 12});
    const malProgress = jest.spyOn(myAnimeList, 'progress').mockResolvedValue(count(3));
    const aniProgress = jest.spyOn(aniList, 'progress').mockResolvedValue(count(6));
    const malSave = jest.spyOn(myAnimeList, 'setWatched').mockRejectedValueOnce(new Error('Offline')).mockResolvedValue(undefined);
    const aniSave = jest.spyOn(aniList, 'setWatched').mockResolvedValue(undefined);
    try {
      await act(async () => {
        tree = renderer.create(<QueryClientProvider client={client}>
          <TrackingDialog tracker={combinedAnime} content={showContent} onClose={jest.fn()}/>
        </QueryClientProvider>);
      });
      await flush();
      await act(async () => findButton(tree!.root, 'Anime title').props.onPress());
      await flush();
      await flush();
      expect(malSearch).not.toHaveBeenCalled();
      expect(textValues(tree!.root).join(' ')).toContain('3/12 episodes');
      expect(textValues(tree!.root).join(' ')).toContain('6/12 episodes');
      expect(malSave).not.toHaveBeenCalled();
      expect(findButton(tree!.root, 'Track on both').props.accessibilityRole).toBe('switch');
      await act(async () => findButton(tree!.root, 'Track on both').props.onPress());
      for (const service of services) expect(titleEnabled(service, showContent)).toBe(true);
      expect(savedMatch(myAnimeList, showContent)?.id).toBe('42');
      expect(savedMatch(aniList, showContent)?.id).toBe('23');
      await act(async () => findButton(tree!.root, 'Set progress').props.onPress());
      await flush();
      await act(async () => findButton(tree!.root, 'Retry MAL').props.onPress());
      await flush();
      expect(malSave).toHaveBeenCalledTimes(2);
      expect(aniSave).toHaveBeenCalledTimes(1);
      expect(malSave).toHaveBeenCalledWith({id: '42', kind: 'series', episode: {season: 1, episode: 6}}, true);
      await myAnimeList.disconnect();
      expect(combinedSetting()).toBeUndefined();
      expect(trackingChoices(services)).toEqual(services);
    } finally {
      for (const spy of [search, malSearch, malProgress, aniProgress, malSave, aniSave]) spy.mockRestore();
    }
  });

  it('CombinedDialog reuses switch toggle, dedicated List status sub-panel, and inline rating removal', async () => {
    for (const service of [myAnimeList, aniList]) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    setCombined(true);
    write(matchKey(myAnimeList, showContent), {id: '42', title: 'The Apothecary Diaries Season 3'});
    write(matchKey(aniList, showContent), {id: '23', title: 'The Apothecary Diaries Season 3'});

    const malState: {listStatus: ListStatus; personal?: number} = {listStatus: 'Watching', personal: 6};
    const aniState: {listStatus: ListStatus; personal?: number} = {listStatus: 'Watching', personal: 6};
    let failNextMalStatus = false;

    const malProgress = jest.spyOn(myAnimeList, 'progress').mockImplementation(async () => ({
      listStatus: malState.listStatus,
      watched: [],
      total: 12,
      personal: malState.personal,
    }));
    const aniProgress = jest.spyOn(aniList, 'progress').mockImplementation(async () => ({
      listStatus: aniState.listStatus,
      watched: [],
      total: 12,
      personal: aniState.personal,
    }));
    const malSetStatus = jest.spyOn(myAnimeList as Required<Tracker>, 'setStatus').mockImplementation(async (_, status) => {
      if (failNextMalStatus) {
        failNextMalStatus = false;
        throw new Error('MAL unavailable');
      }
      malState.listStatus = status;
    });
    const aniSetStatus = jest.spyOn(aniList as Required<Tracker>, 'setStatus').mockImplementation(async (_, status) => {
      aniState.listStatus = status;
    });
    const malRate = jest.spyOn(myAnimeList, 'rate').mockImplementation(async (_, score) => {
      malState.personal = score || undefined;
    });
    const aniRate = jest.spyOn(aniList, 'rate').mockImplementation(async (_, score) => {
      aniState.personal = score || undefined;
    });
    const diffClient = makeClient();

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <TrackingDialog tracker={combinedAnime} content={showContent} onClose={jest.fn()} />
          </QueryClientProvider>,
        );
      });
      await flush();
      await flush();

      expect(findButton(tree!.root, 'Track on both').props.accessibilityRole).toBe('switch');
      expect(findButton(tree!.root, 'List status · Watching')).toBeTruthy();
      expect(textValues(tree!.root)).toContain('6.0 • Decent');
      expect(textValues(tree!.root)).not.toContain('Remove rating');

      const removeBtn = findButton(tree!.root, 'Remove rating');
      expect(removeBtn.props.disabled).toBe(false);
      expect(removeBtn.findByType('MaterialIcon' as any).props.name).toBe('trash-can-outline');

      // Open dedicated List status sub-panel
      await act(async () => {
        findButton(tree!.root, 'List status · Watching').props.onPress();
      });
      expect(textValues(tree!.root)).toContain('List status');
      expect(textValues(tree!.root)).not.toContain('6.0 • Decent');
      expect(tree!.root.findAllByProps({accessibilityLabel: 'Episode'})).toHaveLength(0);
      expect(StyleSheet.flatten(findButton(tree!.root, 'Watching').props.style)).toMatchObject({
        backgroundColor: '#aabbcc',
      });
      expect(StyleSheet.flatten(findButton(tree!.root, 'Completed').props.style)).toMatchObject({
        backgroundColor: '#333333',
      });

      // Selecting Completed updates both lists and returns to main panel
      await act(async () => {
        findButton(tree!.root, 'Completed').props.onPress();
      });
      await flush();
      await flush();

      expect(malSetStatus).toHaveBeenCalledWith({kind: 'series', id: '42'}, 'Completed');
      expect(aniSetStatus).toHaveBeenCalledWith({kind: 'series', id: '23'}, 'Completed');
      expect(findButton(tree!.root, 'List status · Completed')).toBeTruthy();

      // Inline Remove rating clears both services and disables the icon action
      await act(async () => {
        findButton(tree!.root, 'Remove rating').props.onPress();
      });
      await flush();
      await flush();

      expect(malRate).toHaveBeenCalledWith({kind: 'series', id: '42'}, undefined);
      expect(aniRate).toHaveBeenCalledWith({kind: 'series', id: '23'}, undefined);
      expect(findButton(tree!.root, 'Remove rating').props.disabled).toBe(true);
      expect(textValues(tree!.root)).toContain('Slide to rate');

      // Differing statuses and partial failure keeps status sub-panel open for retry
      malState.listStatus = 'Watching';
      aniState.listStatus = 'Plan to watch';
      failNextMalStatus = true;

      await act(async () => {
        tree!.update(
          <QueryClientProvider client={diffClient}>
            <TrackingDialog key="diff-status" tracker={combinedAnime} content={showContent} onClose={jest.fn()} />
          </QueryClientProvider>,
        );
      });
      await flush();
      await flush();

      await act(async () => {
        findButton(tree!.root, 'List status · Watching / Plan to watch').props.onPress();
      });
      expect(textValues(tree!.root)).toContain('MAL: Watching · AniList: Plan to watch');
      expect(StyleSheet.flatten(findButton(tree!.root, 'Watching').props.style)).toMatchObject({
        backgroundColor: '#333333',
      });
      expect(StyleSheet.flatten(findButton(tree!.root, 'Plan to watch').props.style)).toMatchObject({
        backgroundColor: '#333333',
      });

      await act(async () => {
        findButton(tree!.root, 'Dropped').props.onPress();
      });
      await flush();
      await flush();

      expect(textValues(tree!.root)).toContain('MAL could not be updated.');
      expect(findButton(tree!.root, 'Retry MAL')).toBeTruthy();

      await act(async () => {
        findButton(tree!.root, 'Retry MAL').props.onPress();
      });
      await flush();
      await flush();

      expect(findButton(tree!.root, 'List status · Dropped')).toBeTruthy();
    } finally {
      diffClient.clear();
      for (const spy of [malProgress, aniProgress, malSetStatus, aniSetStatus, malRate, aniRate]) {
        spy.mockRestore();
      }
    }
  });

  it('CombinedDialog shows Set progress loader inside the button without inserting a top loader', async () => {
    for (const service of [myAnimeList, aniList]) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    setCombined(true);
    write(matchKey(myAnimeList, showContent), {id: '42', title: 'Black Clover'});
    write(matchKey(aniList, showContent), {id: '23', title: 'Black Clover'});

    let resolveProgressSave!: () => void;
    const malProgress = jest.spyOn(myAnimeList, 'progress').mockResolvedValue({
      listStatus: 'Watching',
      watched: [],
      total: 12,
    });
    const aniProgress = jest.spyOn(aniList, 'progress').mockResolvedValue({
      listStatus: 'Watching',
      watched: [],
      total: 12,
    });
    const malSave = jest.spyOn(myAnimeList, 'setWatched').mockImplementation(
      () => new Promise<void>(resolve => {
        resolveProgressSave = resolve;
      }),
    );
    const aniSave = jest.spyOn(aniList, 'setWatched').mockResolvedValue(undefined);

    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <TrackingDialog tracker={combinedAnime} content={showContent} onClose={jest.fn()} />
          </QueryClientProvider>,
        );
      });
      await flush();
      await flush();

      expect(tree!.root.findAllByType(LoadingIndicator)).toHaveLength(0);

      await act(async () => {
        findButton(tree!.root, 'Set progress').props.onPress();
      });
      await flush();

      const setProgressBtn = findButton(tree!.root, 'Set progress');
      expect(setProgressBtn.findAllByType(LoadingIndicator)).toHaveLength(1);
      expect(tree!.root.findAllByType(LoadingIndicator)).toHaveLength(1);

      await act(async () => {
        resolveProgressSave();
      });
      await flush();
      await flush();

      expect(tree!.root.findAllByType(LoadingIndicator)).toHaveLength(0);
    } finally {
      resolveProgressSave?.();
      for (const spy of [malProgress, aniProgress, malSave, aniSave]) {
        spy.mockRestore();
      }
    }
  });

  it('removes an entry from MAL or AniList individually and from both in CombinedDialog with retry', async () => {
    const malTracker = makeTracker({
      id: 'myanimelist',
      name: 'MyAnimeList',
      shortName: 'MAL',
      animeList: true,
      cumulative: true,
      deleteHistory: jest.fn(async () => {}),
    });
    const onSingleClose = jest.fn();
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog tracker={malTracker} content={showContent} onClose={onSingleClose} />
        </QueryClientProvider>,
      );
    });
    await flush();

    await act(async () => { findButton(tree!.root, 'Delete options').props.onPress(); });
    await act(async () => { findButton(tree!.root, 'Remove from MAL…').props.onPress(); });
    expect(malTracker.deleteHistory).not.toHaveBeenCalled();
    await act(async () => { findButton(tree!.root, 'Remove from list').props.onPress(); });
    await flush();
    expect(malTracker.deleteHistory).toHaveBeenCalledWith({kind: 'series', id: '1388'});
    expect(onSingleClose).toHaveBeenCalledTimes(1);

    for (const service of [myAnimeList, aniList]) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    setCombined(true);
    write(matchKey(myAnimeList, showContent), {id: '42', title: 'Black Clover'});
    write(matchKey(aniList, showContent), {id: '23', title: 'Black Clover'});

    const malProgress = jest.spyOn(myAnimeList, 'progress').mockResolvedValue({
      listStatus: 'Watching',
      watched: [{season: 1, episode: 1}],
      total: 12,
    });
    const aniProgress = jest.spyOn(aniList, 'progress').mockResolvedValue({
      listStatus: 'Watching',
      watched: [{season: 1, episode: 1}],
      total: 12,
    });
    const malDelete = jest.spyOn(myAnimeList, 'deleteHistory')
      .mockRejectedValueOnce(new Error('MAL offline'))
      .mockResolvedValue(undefined);
    const aniDelete = jest.spyOn(aniList, 'deleteHistory').mockResolvedValue(undefined);
    const onCombinedClose = jest.fn();
    const combinedClient = makeClient();

    try {
      await act(async () => {
        tree!.update(
          <QueryClientProvider client={combinedClient}>
            <TrackingDialog key="combined-delete" tracker={combinedAnime} content={showContent} onClose={onCombinedClose} />
          </QueryClientProvider>,
        );
      });
      await flush();
      await flush();

      await act(async () => { findButton(tree!.root, 'Remove tracking').props.onPress(); });
      await act(async () => { findButton(tree!.root, 'Remove from MAL & AniList…').props.onPress(); });
      expect(malDelete).not.toHaveBeenCalled();
      expect(aniDelete).not.toHaveBeenCalled();

      await act(async () => { findButton(tree!.root, 'Remove from both lists').props.onPress(); });
      await flush();
      await flush();

      expect(textValues(tree!.root)).toContain('MAL could not be removed.');
      expect(onCombinedClose).not.toHaveBeenCalled();

      await act(async () => { findButton(tree!.root, 'Retry MAL').props.onPress(); });
      await flush();
      await flush();

      expect(malDelete).toHaveBeenCalledTimes(2);
      expect(aniDelete).toHaveBeenCalledTimes(1);
      expect(onCombinedClose).toHaveBeenCalledTimes(1);
    } finally {
      combinedClient.clear();
      for (const spy of [malProgress, aniProgress, malDelete, aniDelete]) {
        spy.mockRestore();
      }
    }
  });

  it('switches trackers from the header title with icons and short MAL label even when animeOnly is on', async () => {
    const traktTracker = makeTracker({id: 'trakt', name: 'Trakt'});
    const malTracker = makeTracker({
      id: 'myanimelist',
      name: 'MyAnimeList',
      shortName: 'MAL',
      animeList: true,
      cumulative: true,
      wholeRatings: true,
      lookup: jest.fn(async () => undefined),
      search: jest.fn(async () => [{id: '42', title: 'The Detective Is Already Dead'}]),
    });
    const aniTracker = makeTracker({
      id: 'anilist',
      name: 'AniList',
      animeList: true,
      cumulative: true,
    });
    mockTrackers.push(traktTracker, malTracker, aniTracker);

    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog
            tracker={traktTracker}
            availableTrackers={mockTrackers}
            content={showContent}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    // Header has tracker logo and clickable title
    expect(tree!.root.findAllByType('Svg' as any).length).toBeGreaterThanOrEqual(1);
    const switchBtn = findButton(tree!.root, 'Switch tracker, Trakt');
    await act(async () => {
      switchBtn.props.onPress();
    });

    // Switcher shows Trakt, short MAL, and AniList with icons even though animeOnly is on
    expect(findButton(tree!.root, 'Trakt')).toBeTruthy();
    expect(findButton(tree!.root, 'MAL')).toBeTruthy();
    expect(findButton(tree!.root, 'AniList')).toBeTruthy();

    await act(async () => {
      findButton(tree!.root, 'MAL').props.onPress();
    });
    await flush();

    // Switched to MAL search view with MAL icon + clickable title
    expect(textValues(tree!.root)).toContain('Search MAL');
    expect(findButton(tree!.root, 'Switch tracker, Search MAL')).toBeTruthy();
    expect(tree!.root.findAllByType('Svg' as any).length).toBeGreaterThanOrEqual(1);
  });

  it('renders MyAnimeList inside a full-height royal-blue badge matching AniList proportions', async () => {
    await act(async () => {
      tree = renderer.create(<TrackerLogo id="myanimelist" size={24} />);
    });

    const malSvg = tree!.root.findByType('Svg' as any);
    const malPaths = malSvg.findAllByType('Path' as any);
    expect(malPaths).toHaveLength(2);
    expect(malPaths[0].props.fill).toBe('#355EC9');
    expect(malPaths[1].props.fill).toBe('#FFFFFF');
    expect(malPaths[1].props.transform).toContain('scale(0.84)');

    await act(async () => {
      tree!.update(<TrackerLogo id="combined-anime" size={20} />);
    });

    expect(tree!.root.findAllByType('Svg' as any)).toHaveLength(2);
  });

  it('determines last episode across cumulative and multi-season series', () => {
    expect(isLastEpisode({season: 1, episode: 12}, {watched: [], total: 12}, undefined, true)).toBe(true);
    expect(isLastEpisode({season: 1, episode: 11}, {watched: [], total: 12}, undefined, true)).toBe(false);
    expect(isLastEpisode({season: 1, episode: 12}, {watched: []}, undefined, true)).toBe(false);
    const available = [
      {season: 0, episode: 1},
      {season: 1, episode: 1},
      {season: 1, episode: 2},
      {season: 2, episode: 1},
      {season: 2, episode: 2},
    ];
    expect(isLastEpisode({season: 1, episode: 2}, {watched: [], available}, undefined, false)).toBe(false);
    expect(isLastEpisode({season: 2, episode: 2}, {watched: [], available}, undefined, false)).toBe(true);
    expect(isLastEpisode({season: 0, episode: 1}, {watched: [], available}, undefined, false)).toBe(false);
  });

  it('omits Change match in confirmation dialogs, shows poster and dimmed backdrop, and prompts rating on finale or movie when unrated', async () => {
    const tracker = makeTracker({
      ratings: jest.fn(async () => ({community: 9.1, personal: undefined})),
    });
    const contentWithArt: Content = {
      ...showContent,
      poster: 'https://img.test/poster.jpg',
      background: 'https://img.test/backdrop.jpg',
    };

    // Episode 2 of 3 (not finale): no Change match, backdrop + poster shown, no rating bar
    const sliders = (root: renderer.ReactTestInstance) =>
      root.findAllByProps({testID: 'tracking-star-slider'}).filter(node => typeof node.type === 'string');
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <TrackingDialog
            key="ep2"
            tracker={tracker}
            content={contentWithArt}
            confirmation={{automatic: false, season: 1, episode: 2}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await flush();

    expect(findButtons(tree!.root, 'Change match')).toHaveLength(0);
    expect(tree!.root.findByProps({testID: 'tracking-backdrop-image'}).props.source).toEqual({
      uri: 'https://img.test/backdrop.jpg',
    });
    expect(
      StyleSheet.flatten(tree!.root.findByProps({testID: 'tracking-backdrop-overlay'}).props.style),
    ).toMatchObject({backgroundColor: '#222222'});
    expect(tree!.root.findAllByType(Image).some(img => img.props.source?.uri === 'https://img.test/poster.jpg')).toBe(
      true,
    );
    expect(sliders(tree!.root)).toHaveLength(0);

    // Episode 3 of 3 (finale) when unrated: shows RatingBar
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <TrackingDialog
            key="ep3"
            tracker={tracker}
            content={contentWithArt}
            confirmation={{automatic: false, season: 1, episode: 3}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    expect(sliders(tree!.root)).toHaveLength(1);

    // Episode 3 of 3 when already rated: hides RatingBar
    const ratedTracker = makeTracker({
      ratings: jest.fn(async () => ({community: 9.1, personal: 8})),
    });
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <TrackingDialog
            key="ep3-rated"
            tracker={ratedTracker}
            content={contentWithArt}
            confirmation={{automatic: false, season: 1, episode: 3}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    expect(sliders(tree!.root)).toHaveLength(0);

    // Movie confirmation when unrated: falls back to match.poster and shows RatingBar
    const movieContent: Content = {
      provider: 'test-provider',
      link: 'https://provider.test/movie',
      title: 'El Camino',
      kind: 'movie',
    };
    const movieMatch: Match = {id: '99', title: 'El Camino', poster: 'https://img.test/match-poster.jpg'};
    const movieTracker = makeTracker({
      lookup: jest.fn(async () => movieMatch),
      ratings: jest.fn(async () => ({community: 7.5, personal: undefined})),
    });
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <TrackingDialog
            key="movie"
            tracker={movieTracker}
            content={movieContent}
            confirmation={{automatic: true}}
            onClose={jest.fn()}
          />
        </QueryClientProvider>,
      );
    });
    await flush();
    await flush();
    expect(
      tree!.root.findAllByType(Image).some(img => img.props.source?.uri === 'https://img.test/match-poster.jpg'),
    ).toBe(true);
    expect(sliders(tree!.root)).toHaveLength(1);
  });

  it('removes per-row pencil in CombinedDialog confirmation and supports rating on last episode', async () => {
    for (const service of [myAnimeList, aniList]) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    setCombined(true);
    const malMatch: Match = {id: '42', title: 'Anime title', poster: 'https://img.test/mal.jpg'};
    const aniMatch: Match = {id: '23', malId: '42', title: 'Anime title'};
    write(matchKey(myAnimeList, showContent), malMatch);
    write(matchKey(aniList, showContent), aniMatch);
    const count = (n: number) => ({
      watched: Array.from({length: n}, (_, i) => ({season: 1, episode: i + 1})),
      total: 12,
    });
    const malProgress = jest.spyOn(myAnimeList, 'progress').mockResolvedValue(count(11));
    const aniProgress = jest.spyOn(aniList, 'progress').mockResolvedValue(count(11));
    const malRate = jest.spyOn(myAnimeList, 'rate').mockResolvedValue(undefined);
    const aniRate = jest.spyOn(aniList, 'rate').mockResolvedValue(undefined);
    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={client}>
            <TrackingDialog
              tracker={combinedAnime}
              content={{...showContent, background: 'https://img.test/anime-bg.jpg'}}
              confirmation={{automatic: false, season: 1, episode: 12}}
              onClose={jest.fn()}
            />
          </QueryClientProvider>,
        );
      });
      await flush();

      expect(findButtons(tree!.root, 'Change MAL match')).toHaveLength(0);
      expect(findButtons(tree!.root, 'Change AniList match')).toHaveLength(0);
      const sliders = tree!.root
        .findAllByProps({testID: 'tracking-star-slider'})
        .filter(node => typeof node.type === 'string');
      expect(sliders).toHaveLength(1);

      await act(async () => {
        sliders[0].props.onAccessibilityAction({nativeEvent: {actionName: 'increment'}});
      });
      await flush();
      expect(malRate).toHaveBeenCalledWith({kind: 'series', id: '42'}, 1);
      expect(aniRate).toHaveBeenCalledWith({kind: 'series', id: '23'}, 0.5);
    } finally {
      malProgress.mockRestore();
      aniProgress.mockRestore();
      malRate.mockRestore();
      aniRate.mockRestore();
    }
  });

  it('prompts for rating on leaving player when finale completes without confirmation, and skips non-finale or already rated', async () => {
    const ratingsMock = jest.fn(async () => ({community: 9.0, personal: undefined as number | undefined}));
    const tracker = makeTracker({ratings: ratingsMock});
    setTitleEnabled(tracker, showContent, true);
    write(matchKey(tracker, showContent), matchOne);
    mockTrackers.push(tracker);
    const pausePlayer = jest.fn();
    let api!: ReturnType<typeof usePlaybackTracking>;

    const Harness = ({episodeNumber}: {episodeNumber: number}) => {
      api = usePlaybackTracking(
        {
          linkIndex: 0,
          episodeList: [{title: 'Ep', link: 'ep', seasonNumber: 1, episodeNumber}],
          imdbId: 'tt0903747',
          type: 'series',
          primaryTitle: 'Breaking Bad',
          poster: {
            poster: 'https://img.test/p.jpg',
            background: 'https://img.test/bg.jpg',
          },
          providerValue: 'test-provider',
          infoUrl: 'https://provider.test/bb',
        },
        {title: 'Ep', link: 'ep', seasonNumber: 1, episodeNumber},
        false,
        pausePlayer,
      );
      return api.dialog;
    };

    // Finale (episode 3 of 3) with no confirmation needed, unrated -> prompts on leave, Skip proceeds
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={client}>
          <Harness episodeNumber={3} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(95, 100);
    });
    expect(mockPreventRemoveState).toBe(true);
    const proceedFinale = jest.fn();
    await act(async () => {
      api.leave(proceedFinale);
    });
    await flush();
    await flush();
    expect(proceedFinale).not.toHaveBeenCalled();
    expect(textValues(tree!.root)).toContain('Rate on Trakt');
    expect(
      tree!.root.findAllByProps({testID: 'tracking-star-slider'}).filter(node => typeof node.type === 'string'),
    ).toHaveLength(1);

    await act(async () => {
      findButtons(tree!.root, 'Skip').at(-1)!.props.onPress();
    });
    expect(proceedFinale).toHaveBeenCalledTimes(1);

    // Non-finale (episode 2 of 3) -> auto-closes and calls proceed without showing RatingBar
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <Harness episodeNumber={2} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(95, 100);
    });
    const proceedMid = jest.fn();
    await act(async () => {
      api.leave(proceedMid);
    });
    await flush();
    await flush();
    expect(proceedMid).toHaveBeenCalledTimes(1);
    expect(api.dialog).toBeNull();

    // Finale when already rated -> auto-closes and calls proceed
    ratingsMock.mockResolvedValue({community: 9.0, personal: 9});
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={makeClient()}>
          <Harness episodeNumber={3} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(95, 100);
    });
    const proceedRated = jest.fn();
    await act(async () => {
      api.leave(proceedRated);
    });
    await flush();
    await flush();
    expect(proceedRated).toHaveBeenCalledTimes(1);
    expect(api.dialog).toBeNull();
  });

  it('prefetches rating data during playback so leaving opens the prompt at once or skips it', async () => {
    const ratingsMock = jest.fn(async () => ({community: 9.0, personal: undefined as number | undefined}));
    const tracker = makeTracker({ratings: ratingsMock});
    setTitleEnabled(tracker, showContent, true);
    write(matchKey(tracker, showContent), matchOne);
    mockTrackers.push(tracker);
    const clients: QueryClient[] = [];
    const cacheClient = () => {
      const value = new QueryClient({defaultOptions: {queries: {retry: false, staleTime: 5 * 60 * 1000}}});
      clients.push(value);
      return value;
    };
    let api!: ReturnType<typeof usePlaybackTracking>;
    const Harness = ({episodeNumber}: {episodeNumber: number}) => {
      api = usePlaybackTracking(
        {
          linkIndex: 0,
          episodeList: [{title: 'Ep', link: 'ep', seasonNumber: 1, episodeNumber}],
          imdbId: 'tt0903747',
          type: 'series',
          primaryTitle: 'Breaking Bad',
          providerValue: 'test-provider',
          infoUrl: 'https://provider.test/bb',
        },
        {title: 'Ep', link: 'ep', seasonNumber: 1, episodeNumber},
        false,
        jest.fn(),
      );
      return api.dialog;
    };

    // Finale: ratings load while the episode plays, before the player is left.
    await act(async () => {
      tree = renderer.create(
        <QueryClientProvider client={cacheClient()}>
          <Harness episodeNumber={3} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(10, 100);
    });
    await flush();
    await flush();
    expect(ratingsMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      api.progress(95, 100);
    });
    const proceedFinale = jest.fn();
    await act(async () => {
      api.leave(proceedFinale);
    });
    expect(textValues(tree!.root)).toContain('Rate on Trakt');
    expect(textValues(tree!.root)).not.toContain('Checking rating…');
    await act(async () => {
      findButtons(tree!.root, 'Skip').at(-1)!.props.onPress();
    });
    expect(proceedFinale).toHaveBeenCalledTimes(1);

    // Middle episode: prefetched progress rules out the prompt, so the player
    // isn't blocked and leaving never opens a dialog.
    ratingsMock.mockClear();
    await act(async () => {
      tree!.update(
        <QueryClientProvider client={cacheClient()}>
          <Harness episodeNumber={2} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      api.progress(10, 100);
    });
    await flush();
    await flush();
    await act(async () => {
      api.progress(95, 100);
    });
    expect(mockPreventRemoveState).toBe(false);
    expect(ratingsMock).not.toHaveBeenCalled();
    const proceedMid = jest.fn();
    await act(async () => {
      api.leave(proceedMid);
    });
    expect(proceedMid).toHaveBeenCalledTimes(1);
    expect(api.dialog).toBeNull();
    clients.forEach(value => value.clear());
  });

  it('opens one list as its own tracking page from a combined row and returns on close', async () => {
    for (const service of [myAnimeList, aniList]) {
      mockStore.set(service.id + ':session', JSON.stringify({name: 'viewer'}));
    }
    setCombined(true);
    write(matchKey(myAnimeList, showContent), {id: '42', title: 'Show on MAL'});
    write(matchKey(aniList, showContent), {id: '23', title: 'Show on AniList'});
    const spies = [
      jest.spyOn(myAnimeList, 'progress').mockImplementation(async () => ({watched: [], total: 12})),
      jest.spyOn(aniList, 'progress').mockImplementation(async () => ({watched: [], total: 11})),
      jest.spyOn(myAnimeList, 'ratings').mockImplementation(async () => ({})),
      jest.spyOn(aniList, 'ratings').mockImplementation(async () => ({})),
    ];
    const onClose = jest.fn();
    try {
      await act(async () => {
        tree = renderer.create(
          <QueryClientProvider client={makeClient()}>
            <TrackingDialog tracker={combinedAnime} content={showContent} onClose={onClose} />
          </QueryClientProvider>,
        );
      });
      await flush();
      await flush();
      await act(async () => {
        findButton(tree!.root, 'Open AniList tracking').props.onPress();
      });
      await flush();
      expect(textValues(tree!.root)).toContain('AniList');
      expect(textValues(tree!.root)).not.toContain('Track on both');
      expect(findButtons(tree!.root, 'Change match')).toHaveLength(1);

      await act(async () => {
        findButtons(tree!.root, 'Close').at(-1)!.props.onPress();
      });
      await flush();
      expect(onClose).not.toHaveBeenCalled();
      expect(findButton(tree!.root, 'Track on both')).toBeTruthy();
    } finally {
      spies.forEach(spy => spy.mockRestore());
    }
  });
});
