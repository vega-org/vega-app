jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('@expo/vector-icons/Feather', () => 'Feather');
jest.mock('../src/lib/externalApps', () => ({openExternalApp: jest.fn().mockResolvedValue(null)}));
import React from 'react';
import {FlatList} from 'react-native';
import renderer, {act} from 'react-test-renderer';
const mockNavigate = jest.fn();
const mockProgress = new Map<string, {position: number; duration: number}>();
const mockProgressListeners = new Set<() => void>();
const mockMark = jest.fn(
  (_title: unknown, uris: string[], watched: boolean) => {
    for (const uri of uris) {
      mockProgress.set(uri, {position: watched ? 1 : 0, duration: 1});
    }
  },
);
const mockExternal = jest.fn().mockResolvedValue({});
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
  useFocusEffect: jest.fn(),
}));
jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: (...args: any[]) => mockExternal(...args),
}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({primary: '#fff', onSurface: '#fff'}),
}));
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#fff',
}));
jest.mock('../src/components/season/SeasonSearchSortBar', () => ({
  SeasonSearchSortBar: 'SeasonSearchSortBar',
}));
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isAlwaysCastMode: () => false,
    getWatchedPercent: () => 85,
  },
  watchProgressStorage: {
    getProgress: (uri: string) => mockProgress.get(uri) ?? null,
    subscribe: (listener: () => void) => {
      mockProgressListeners.add(listener);
      return () => {
        mockProgressListeners.delete(listener);
      };
    },
  },
}));
jest.mock('../src/lib/localContent/progress', () => ({
  markLocalEpisodesWatched: (
    titleArg: unknown,
    uris: string[],
    watched: boolean,
  ) => mockMark(titleArg, uris, watched),
  readLocalProgress: (uri: string) =>
    mockProgress.get(uri) ?? {position: 0, duration: 0},
}));
jest.mock('../src/components/SeasonList', () => ({
  EpisodeCardRow: 'EpisodeCardRow',
}));
jest.mock('../src/components/tv', () => ({TVFocusable: 'TVFocusable'}));
jest.mock('../src/components/ui/DropdownField', () => 'DropdownField');
jest.mock('../src/components/ui/Text', () => 'AppText');
jest.mock('../src/components/ui/MaterialDialogSurface', () => {
  const React = require('react');
  return (props: any) =>
    props.visible ? React.createElement('Dialog', props, props.children) : null;
});
jest.mock(
  '../src/components/local-content/LocalVideoThumbnail',
  () => 'LocalVideoThumbnail',
);
jest.mock(
  '../src/components/local-content/LocalResumeCard',
  () => 'LocalResumeCard',
);
import LocalEpisodeList from '../src/components/local-content/LocalEpisodeList';
const title = {
  id: 'show',
  name: 'Show',
  rootUri: 'root',
  folderUri: 'folder',
  useMetadataTitles: false,
  episodes: [1, 2, 3].map(index => ({
    uri: `content://episode/${index}`,
    name: `Episode ${index}`,
    folder: 'Season 1',
  })),
};
let tree: renderer.ReactTestRenderer;
const row = (index: number) =>
  tree.root.findAllByType('EpisodeCardRow' as any)[index];
const press = (label: string) =>
  act(() =>
    tree.root
      .findAllByType('TVFocusable' as any)
      .find(node => node.props.accessibilityLabel === label)!
      .props.onPress(),
  );
beforeEach(() => {
  jest.clearAllMocks();
  mockProgress.clear();
  mockProgressListeners.clear();
  act(() => {
    tree = renderer.create(<LocalEpisodeList title={title} />);
  });
});
afterEach(() => act(() => tree.unmount()));
it('uses provider episode cards and opens the imported video with local playback params', () => {
  expect(tree.root.findAllByType('EpisodeCardRow' as any)).toHaveLength(3);
  act(() => row(1).props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith(
    'Player',
    expect.objectContaining({
      localContent: true,
      providerValue: 'local',
      linkIndex: 1,
    }),
  );
  expect(
    tree.root.findAllByProps({accessibilityLabel: 'Delete Episode 1'}),
  ).toHaveLength(0);
});
it('offers watched actions in episode order even when the display is reversed', () => {
  act(() =>
    tree.root.findByType('SeasonSearchSortBar' as any).props.toggleSortOrder(),
  );
  act(() => row(0).props.onLongPress());
  press('Mark previous as watched');
  expect(mockMark).toHaveBeenCalledWith(
    title,
    title.episodes.map(episode => episode.uri),
    true,
  );
});
it('marks only selected episodes and exposes cast without invoking provider extraction', () => {
  act(() => row(0).props.onLongPress());
  press('Select episodes');
  act(() => row(2).props.onPress());
  press('Mark selected as watched');
  expect(mockMark).toHaveBeenCalledWith(
    title,
    [title.episodes[0].uri, title.episodes[2].uri],
    true,
  );
  act(() => row(1).props.onLongPress());
  press('Cast');
  expect(mockNavigate).toHaveBeenCalledWith(
    'Player',
    expect.objectContaining({
      localContent: true,
      alwaysCast: true,
      linkIndex: 1,
    }),
  );
});

it('keeps episode action icons beside their labels in horizontal rows', () => {
  act(() => row(0).props.onLongPress());
  const actions = tree.root.findAllByType('TVFocusable' as any).filter(node =>
    ['Mark as watched', 'Mark all as watched', 'External player', 'Cast'].includes(node.props.accessibilityLabel));
  expect(actions).toHaveLength(4);
  for (const action of actions) {
    expect(action.props.style).toMatchObject({flexDirection: 'row', alignItems: 'center', gap: 12});
  }
});

it('updates row isCompleted and FlatList extraData when marking watched and unwatched', () => {
  const flatList = () => tree.root.findByType(FlatList);
  const initialExtraData = flatList().props.extraData;
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    false,
    false,
    false,
  ]);

  act(() => row(0).props.onLongPress());
  press('Mark as watched');
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    true,
    false,
    false,
  ]);
  expect(flatList().props.extraData).not.toBe(initialExtraData);

  const afterWatchExtraData = flatList().props.extraData;
  act(() => row(0).props.onLongPress());
  press('Mark as unwatched');
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    false,
    false,
    false,
  ]);
  expect(flatList().props.extraData).not.toBe(afterWatchExtraData);
});

it('marks previous, selected, and all episodes as completed on only targeted rows', () => {
  act(() => row(1).props.onLongPress());
  press('Mark previous as watched');
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    true,
    true,
    false,
  ]);

  act(() => row(2).props.onLongPress());
  press('Select episodes');
  act(() => row(0).props.onPress());
  press('Mark selected as unwatched');
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    false,
    true,
    false,
  ]);

  act(() => row(0).props.onLongPress());
  press('Mark all as watched');
  expect([0, 1, 2].map(i => row(i).props.isCompleted)).toEqual([
    true,
    true,
    true,
  ]);
});

it('updates row isCompleted and FlatList extraData when watchProgressStorage notifies listeners', () => {
  const flatList = () => tree.root.findByType(FlatList);
  const beforeExtraData = flatList().props.extraData;
  expect(row(1).props.isCompleted).toBe(false);

  mockProgress.set(title.episodes[1].uri, {position: 90, duration: 100});
  act(() => {
    mockProgressListeners.forEach(listener => listener());
  });

  expect(row(1).props.isCompleted).toBe(true);
  expect(row(0).props.isCompleted).toBe(false);
  expect(flatList().props.extraData).not.toBe(beforeExtraData);
});
