jest.mock('../src/lib/externalApps', () => ({usesExternalApp: () => false, openExternalApp: jest.fn().mockResolvedValue(null)}));
jest.mock('../src/lib/torrentOwnership', () => ({releaseTorrent: jest.fn().mockResolvedValue(undefined)}));
jest.mock('../src/lib/storage/StorageService', () => ({createZustandStorage: () => ({getItem: () => null, setItem: jest.fn(), removeItem: jest.fn()})}));
import React from 'react';
import {View} from 'react-native';
jest.mock('../src/lib/quickDownload', () => ({queueQuickDownload: jest.fn()}));
jest.mock('../src/lib/downloadLocation', () => ({ensureDownloadLocationAccess: jest.fn()}));
import renderer, {act} from 'react-test-renderer';

jest.mock('react-native-reanimated', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {View},
    useAnimatedStyle: () => ({}),
    useSharedValue: (value: unknown) => ({value}),
    withRepeat: (value: unknown) => value,
    withTiming: (value: unknown) => value,
    cancelAnimation: jest.fn(),
  };
});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: jest.fn()}),
  useFocusEffect: jest.fn(),
}));
let mockIsTV = false;
const mockParts = [
  {title: 'Part 1', link: 'https://example.com/1'},
  {title: 'Part 2', link: 'https://example.com/2'},
];
jest.mock('../src/lib/tv', () => ({
  get isTV() {
    return mockIsTV;
  },
}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#FFFFFF',
}));
jest.mock('../src/components/tv', () => {
  const {View} = require('react-native');
  return {TVFocusable: View, TVFocusGuide: View, TVTouchable: View};
});
jest.mock('../src/components/season/SeasonSearchSortBar', () => () => null);
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('@expo/vector-icons/Feather', () => 'Feather');
jest.mock('expo-intent-launcher', () => ({}));
jest.mock('react-native/Libraries/Lists/FlatList', () => {
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: ({data, renderItem}: any) => (
      <View>
        {data.map((item: unknown, index: number) => renderItem({item, index}))}
      </View>
    ),
  };
});
jest.mock('react-native-haptic-feedback', () => ({trigger: jest.fn()}));
jest.mock('../src/components/Downloader', () => () => null);
jest.mock('../src/components/Skeleton', () => () => null);
jest.mock('../src/components/ui/DropdownField', () => () => null);
jest.mock(
  '../src/components/ui/MaterialDialogSurface',
  () =>
    ({visible, children}: {visible: boolean; children: React.ReactNode}) =>
      visible ? children : null,
);
jest.mock('../src/components/ui/LoadingIndicator', () => () => null);
jest.mock('../src/components/EpisodeRowContent', () => ({
  __esModule: true,
  default: () => null,
  getValidImageUri: () => undefined,
}));
jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});
const mockCacheMap = new Map<string, string>();
const mockMainMap = new Map<string, string>();
const mockProgressMap = new Map<string, {position: number; duration: number}>();
const mockRefetchEpisodes = jest.fn();

jest.mock('../src/lib/storage', () => ({
  cacheStorage: {
    getString: (key: string) => mockCacheMap.get(key),
    setString: jest.fn((key: string, value: string) => mockCacheMap.set(key, value)),
  },
  mainStorage: {
    getString: (key: string) => mockMainMap.get(key),
    setString: jest.fn((key: string, value: string) => mockMainMap.set(key, value)),
  },
  watchProgressStorage: {
    getProgress: (key: string) => mockProgressMap.get(key) ?? null,
    setProgress: jest.fn((key: string, position: number, duration: number) =>
      mockProgressMap.set(key, {position, duration}),
    ),
  },
  settingsStorage: {
    isHapticFeedbackEnabled: () => false,
    getExcludedQualities: () => [],
  },
}));
jest.mock('../src/lib/file/ifExists', () => ({ifExists: jest.fn()}));
jest.mock('../src/lib/hooks/useEpisodes', () => ({
  useEpisodes: (link?: string) => ({
    data: link ? mockParts : [],
    isLoading: false,
    refetch: mockRefetchEpisodes,
  }),
  useStreamData: () => ({fetchStreams: jest.fn()}),
}));
jest.mock('../src/lib/zustand/downloadsStore', () => ({
  __esModule: true,
  default: (selector: (state: object) => unknown) => selector({downloads: {}}),
}));
const mockMarkContinueWatching = jest.fn();
jest.mock('../src/lib/zustand/continueWatchingStore', () => {
  const store = (selector: (state: object) => unknown) =>
    selector({items: []});
  store.getState = () => ({
    items: [],
    markEpisodesWatched: (...args: unknown[]) =>
      mockMarkContinueWatching(...args),
  });
  return {
    __esModule: true,
    default: store,
  };
});
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({}),
}));
jest.mock('../src/lib/sync/syncService', () => ({
  setSyncedEpisodeProgress: jest.fn(),
}));

import SeasonList, {EpisodeCardRow} from '../src/components/SeasonList';
import Downloader from '../src/components/Downloader';

const props = {
  poster: {},
  type: 'series',
  metaTitle: 'Show',
  providerValue: 'vega',
  refreshing: false,
  routeParams: {link: 'https://example.com/show', provider: 'vega'},
} as any;

describe('SeasonList', () => {
  it.each([
    ['series', undefined, false, 'series'],
    ['movie', undefined, false, 'movie'],
    ['movie', undefined, true, 'movie'],
    ['movie', 'series', false, 'movie'],
    ['series', 'movie', false, 'series'],
  ])('classifies direct downloads for %s with link type %s on TV=%s', async (type, linkType, tv, expected) => {
    mockIsTV = tv;
    let tree: renderer.ReactTestRenderer | undefined;
    try {
      await act(async () => {
        tree = renderer.create(
          <SeasonList
            {...props}
            type={type}
            LinkList={[{title: 'Season 2', directLinks: [{title: 'S2 E1 · Risky Business', link: 'https://example.com/episode', type: linkType}]}]}
          />,
        );
      });
      const download = tree!.root.findByType(Downloader);
      expect(download.props.mediaType).toBe(expected);
      if (expected === 'series') {
        expect(download.props.fileName).toContain('Risky Business');
      }
    } finally {
      mockIsTV = false;
      await act(async () => tree?.unmount());
    }
  });

  it('renders seasons after an empty list is refreshed', async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      tree = renderer.create(<SeasonList {...props} LinkList={[]} />);
    });

    await act(async () => {
      tree!.update(
        <SeasonList
          {...props}
          LinkList={[
            {title: 'Season 1', episodesLink: 'https://example.com/s1'},
          ]}
        />,
      );
    });

    expect(JSON.stringify(tree!.toJSON())).not.toContain(
      'No Streams Available',
    );
  });

  describe.each([
    ['phone', 'episode', false, {episodesLink: 'https://example.com/s1'}],
    ['phone', 'direct link', false, {directLinks: mockParts}],
    ['TV', 'episode', true, {episodesLink: 'https://example.com/s1'}],
    ['TV', 'direct link', true, {directLinks: mockParts}],
  ])('select mode on %s %s rows', (_layout, _rows, tv, season) => {
    afterEach(() => {
      mockIsTV = false;
    });

    const findRows = (tree: renderer.ReactTestRenderer) =>
      tree.root.findAll(
        node =>
          typeof node.type !== 'string' &&
          node.props.accessibilityRole === 'button' &&
          typeof node.props.onLongPress === 'function',
        {deep: false},
      );

    it('labels rows with the selection action and state', async () => {
      mockIsTV = tv;
      let tree: renderer.ReactTestRenderer | undefined;
      await act(async () => {
        tree = renderer.create(
          <SeasonList {...props} LinkList={[{title: 'Season 1', ...season}]} />,
        );
      });

      const [first] = findRows(tree!);
      if (tv) {
        expect(first.props.accessibilityLabel).toBe('Play Part 1');
      }
      expect(first.props.accessibilityState).toBeUndefined();

      await act(async () => {
        first.props.onLongPress();
      });
      const selectButton = tree!.root.find(
        node =>
          typeof node.props.onPress === 'function' &&
          node.findAll(child => child.children.includes('Select episodes'))
            .length > 0,
        {deep: false},
      );
      await act(async () => {
        selectButton.props.onPress();
      });

      let rows = findRows(tree!);
      expect(rows.map(row => row.props.accessibilityLabel)).toEqual([
        'Deselect Part 1',
        'Select Part 2',
      ]);
      expect(rows.map(row => row.props.accessibilityState)).toEqual([
        {selected: true},
        {selected: false},
      ]);

      await act(async () => {
        rows[1].props.onPress();
      });
      rows = findRows(tree!);
      expect(rows[1].props.accessibilityLabel).toBe('Deselect Part 2');
      expect(rows[1].props.accessibilityState).toEqual({selected: true});
    });
  });

  it('updates Continue Watching when marking an episode watched from the long-press menu', async () => {
    mockMarkContinueWatching.mockClear();
    let tree: renderer.ReactTestRenderer | undefined;
    try {
      await act(async () => {
        tree = renderer.create(
          <SeasonList
            {...props}
            LinkList={[{title: 'Season 1', episodesLink: 'https://example.com/s1'}]}
          />,
        );
      });

      const [first] = tree!.root.findAll(
        node =>
          typeof node.type !== 'string' &&
          node.props.accessibilityRole === 'button' &&
          typeof node.props.onLongPress === 'function',
        {deep: false},
      );
      await act(async () => {
        first.props.onLongPress();
      });

      const markWatchedButton = tree!.root.find(
        node =>
          typeof node.props.onPress === 'function' &&
          node.findAll(child => child.children.includes('Mark as watched'))
            .length > 0,
        {deep: false},
      );
      await act(async () => {
        markWatchedButton.props.onPress();
      });

      expect(mockMarkContinueWatching).toHaveBeenCalledTimes(1);
      expect(mockMarkContinueWatching).toHaveBeenCalledWith(
        expect.objectContaining({
          id: props.routeParams.link,
          infoUrl: props.routeParams.link,
          providerValue: props.providerValue,
          watched: true,
          markedEpisodes: [expect.objectContaining({link: mockParts[0].link})],
          seasonEpisodes: [
            expect.objectContaining({link: mockParts[0].link}),
            expect.objectContaining({link: mockParts[1].link}),
          ],
        }),
      );
    } finally {
      await act(async () => tree?.unmount());
    }
  });

  it('uses fresh LinkList season over stale ActiveSeason cache on initial mount', async () => {
    mockCacheMap.clear();
    mockProgressMap.clear();
    const staleSeason = {
      title: 'Season 2 • 2160p',
      directLinks: [
        {title: 'S2 E4 · Live Free and Die', link: 'https://example.com/e4'},
      ],
    };
    const freshSeason = {
      title: 'Season 2 • 2160p',
      directLinks: [
        {title: 'S2 E5 · Panick Attack', link: 'https://example.com/e5'},
        {title: 'S2 E4 · Live Free and Die', link: 'https://example.com/e4'},
      ],
    };
    mockCacheMap.set(
      `ActiveSeason${props.metaTitle + props.providerValue}`,
      JSON.stringify(staleSeason),
    );
    mockProgressMap.set('https://example.com/e4', {position: 100, duration: 100});

    let tree: renderer.ReactTestRenderer | undefined;
    try {
      await act(async () => {
        tree = renderer.create(
          <SeasonList {...props} LinkList={[freshSeason]} />,
        );
      });

      const downloaders = tree!.root.findAllByType(Downloader);
      expect(downloaders.map(d => d.props.episodeName)).toEqual([
        'S2 E5 · Panick Attack',
        'S2 E4 · Live Free and Die',
      ]);
      expect(downloaders.map(d => d.props.downloadId)).toEqual([
        'Show_SSeason 2 • 2160p_E5',
        'Show_SSeason 2 • 2160p_E4',
      ]);

      const {View} = require('react-native');
      const rows = tree!.root.findAllByType(EpisodeCardRow);
      expect(rows.map(r => r.props.isCompleted)).toEqual([false, true]);
      const rowOpacities = rows.map(
        row =>
          row.find(
            node =>
              node.type === View && typeof node.props.style?.opacity === 'number',
          ).props.style.opacity,
      );
      expect(rowOpacities).toEqual([1, 0.6]);
    } finally {
      mockCacheMap.clear();
      mockProgressMap.clear();
      await act(async () => tree?.unmount());
    }
  });

  it('refetches episodes silently when refreshVersion increments without pull-to-refresh', async () => {
    mockRefetchEpisodes.mockClear();
    let tree: renderer.ReactTestRenderer | undefined;
    try {
      await act(async () => {
        tree = renderer.create(
          <SeasonList
            {...props}
            refreshVersion={0}
            refreshing={false}
            LinkList={[{title: 'Season 1', episodesLink: 'https://example.com/s1'}]}
          />,
        );
      });
      expect(mockRefetchEpisodes).not.toHaveBeenCalled();

      await act(async () => {
        tree!.update(
          <SeasonList
            {...props}
            refreshVersion={1}
            refreshing={false}
            LinkList={[{title: 'Season 1', episodesLink: 'https://example.com/s1'}]}
          />,
        );
      });
      expect(mockRefetchEpisodes).toHaveBeenCalledTimes(1);
    } finally {
      await act(async () => tree?.unmount());
    }
  });

  describe.each([
    ['default display order', undefined],
    ['desc sortOrder display', 'desc'],
  ] as const)(
    'newest-first season progression (%s)',
    (_label, savedSortOrder) => {
      const e5 = {title: 'S2 E5 · Panick Attack', link: 'https://example.com/s2e5'};
      const e4 = {title: 'S2 E4 · Live Free and Die', link: 'https://example.com/s2e4'};
      const e3 = {title: 'S2 E3 · Young Blood', link: 'https://example.com/s2e3'};
      const e2 = {title: 'S2 E2 · Fallen', link: 'https://example.com/s2e2'};
      const e1 = {title: 'S2 E1 · Risky Business', link: 'https://example.com/s2e1'};
      const newestFirstSeason = {
        title: 'Season 2 • 2160p • WEB-DL • H265',
        directLinks: [e5, e4, e3, e2, e1],
      };

      const findRows = (tree: renderer.ReactTestRenderer) =>
        tree.root.findAll(
          node =>
            typeof node.type !== 'string' &&
            node.props.accessibilityRole === 'button' &&
            typeof node.props.onLongPress === 'function',
          {deep: false},
        );

      const hasAction = (tree: renderer.ReactTestRenderer, label: string) =>
        tree.root.findAll(
          node =>
            typeof node.props.onPress === 'function' &&
            node.findAll(child => child.children.includes(label)).length > 0,
          {deep: false},
        );

      beforeEach(() => {
        mockCacheMap.clear();
        mockMainMap.clear();
        mockProgressMap.clear();
        mockMarkContinueWatching.mockClear();
        if (savedSortOrder) {
          mockMainMap.set(
            `episodeSortOrder:${props.providerValue}:${props.routeParams.link}`,
            savedSortOrder,
          );
        }
      });

      afterEach(() => {
        mockCacheMap.clear();
        mockMainMap.clear();
        mockProgressMap.clear();
      });

      it('marks E1-E4 watched on "Mark previous as watched" for E4, leaves E5 unwatched, and hides button on E1', async () => {
        let tree: renderer.ReactTestRenderer | undefined;
        try {
          await act(async () => {
            tree = renderer.create(
              <SeasonList {...props} LinkList={[newestFirstSeason]} />,
            );
          });

          const startCard = tree!.root.findAll(
            node =>
              node.props.accessibilityRole === 'button' &&
              node.props.accessibilityLabel === `Start watching ${e1.title}`,
          );
          expect(startCard.length).toBeGreaterThan(0);

          const rows = findRows(tree!);
          const e4Row = savedSortOrder === 'desc' ? rows[3] : rows[1];
          await act(async () => {
            e4Row.props.onLongPress();
          });

          const [markPrevBtn] = hasAction(tree!, 'Mark previous as watched');
          expect(markPrevBtn).toBeDefined();
          await act(async () => {
            markPrevBtn.props.onPress();
          });

          expect(mockProgressMap.get(e1.link)).toEqual({position: 1, duration: 1});
          expect(mockProgressMap.get(e2.link)).toEqual({position: 1, duration: 1});
          expect(mockProgressMap.get(e3.link)).toEqual({position: 1, duration: 1});
          expect(mockProgressMap.get(e4.link)).toEqual({position: 1, duration: 1});
          expect(mockProgressMap.get(e5.link)).toBeUndefined();

          expect(mockMarkContinueWatching).toHaveBeenCalledTimes(1);
          expect(mockMarkContinueWatching).toHaveBeenCalledWith(
            expect.objectContaining({
              watched: true,
              seasonEpisodes: [e1, e2, e3, e4, e5].map(ep =>
                expect.objectContaining({link: ep.link}),
              ),
              markedEpisodes: [e1, e2, e3, e4].map(ep =>
                expect.objectContaining({link: ep.link}),
              ),
            }),
          );

          // Long-pressing chronological E1 hides "Mark previous as watched"
          const e1Row = savedSortOrder === 'desc' ? rows[0] : rows[4];
          await act(async () => {
            e1Row.props.onLongPress();
          });
          expect(hasAction(tree!, 'Mark previous as watched')).toHaveLength(0);

          // Long-pressing chronological E5 shows "Mark previous as watched"
          const e5Row = savedSortOrder === 'desc' ? rows[4] : rows[0];
          await act(async () => {
            e5Row.props.onLongPress();
          });
          expect(hasAction(tree!, 'Mark previous as watched')).toHaveLength(1);
        } finally {
          await act(async () => tree?.unmount());
        }
      });
    },
  );

  it('uses quality title in movie stream picker while preserving provider directLinks title on the card', async () => {
    let tree: renderer.ReactTestRenderer | undefined;
    try {
      await act(async () => {
        tree = renderer.create(
          <SeasonList
            {...props}
            type="movie"
            metaTitle="Bad Day"
            LinkList={[
              {
                title: 'Bad Day (2026) {Hindi-English} 480p NF WEB-DL',
                directLinks: [{title: 'Movie', link: 'https://example.com/480p', type: 'movie'}],
              },
              {
                title: 'Bad Day (2026) {Hindi-English} 1080p NF WEB-DL',
                directLinks: [{title: 'Movie', link: 'https://example.com/1080p', type: 'movie'}],
              },
            ]}
          />,
        );
      });

      const row = tree!.root.findByType(EpisodeCardRow);
      expect(row.props.displayTitle).toBe('Movie');
      expect(row.props.compactThumbnail).toBe(true);
      const cardView = row.findAllByType(View).find(
        node => node.props.style?.borderRadius === 14 && node.props.style?.borderWidth === 1,
      );
      expect(cardView?.props.style?.minHeight).toBe(70);
      expect(JSON.stringify(tree!.toJSON())).toContain(
        'Bad Day (2026) {Hindi-English} 480p NF WEB-DL',
      );
    } finally {
      await act(async () => tree?.unmount());
    }
  });

  it('keeps full 70px card minHeight for a no-image season when compactThumbnail is enabled', async () => {
    let tree: renderer.ReactTestRenderer | null = null;
    try {
      await act(async () => {
        tree = renderer.create(
          <EpisodeCardRow
            item={{title: 'Episode 1', link: 'https://example.com/ep1'}}
            index={0}
            isCompleted={false}
            isSticky={false}
            onPress={jest.fn()}
            onLongPress={jest.fn()}
            displayTitle="Episode 1"
            primary="#8AB4F8"
            compactThumbnail
          />,
        );
      });

      const cardView = tree!.root.findAllByType(View).find(
        node => node.props.style?.borderRadius === 14 && node.props.style?.borderWidth === 1,
      );
      expect(cardView?.props.style?.minHeight).toBe(70);
    } finally {
      await act(async () => tree?.unmount());
    }
  });
});
