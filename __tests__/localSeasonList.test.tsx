const mockProgress = new Map<string, {position: number; duration: number}>();
const mockProgressListeners = new Set<() => void>();
const mockFocusCallbacks: Array<() => void> = [];

jest.mock('@react-navigation/native', () => {
  const ReactMod = require('react');
  return {
    NavigationContext: ReactMod.createContext(null),
    useNavigation: () => ({navigate: jest.fn()}),
    useFocusEffect: (cb: () => void) => {
      mockFocusCallbacks.push(cb);
    },
  };
});

jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/lib/tv/useTVRemote', () => ({useTVRemote: jest.fn()}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#ffffff',
}));
jest.mock('../src/components/tv', () => {
  const {View} = require('react-native');
  return {TVFocusable: View};
});
jest.mock('../src/components/EpisodeRowContent', () => 'EpisodeRowContent');
jest.mock('../src/components/ui/Text', () => {
  const {Text} = require('react-native');
  return {__esModule: true, default: Text};
});
jest.mock('../src/components/ui/DropdownField', () => 'DropdownField');
jest.mock('../src/components/ScreenOverlayHost', () => ({
  useScreenOverlay: () => null,
}));
jest.mock(
  '../src/components/ManagedEpisodeSelectionBar',
  () => 'ManagedEpisodeSelectionBar',
);
jest.mock('../src/components/ui/MaterialDialogSurface', () => {
  return ({visible, children}: any) => (visible ? children : null);
});
jest.mock(
  '../src/components/local-content/LocalVideoThumbnail',
  () => 'LocalVideoThumbnail',
);
jest.mock(
  '../src/components/local-content/LocalResumeCard',
  () => 'LocalResumeCard',
);
jest.mock('../src/lib/localContent/delete', () => ({
  deleteLocalEpisodes: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../src/lib/zustand/appDialogStore', () => ({
  showAppDialog: jest.fn(),
}));
jest.mock('../src/lib/storage/StorageService', () => ({
  createZustandStorage: () => ({
    getItem: () => null,
    setItem: jest.fn(),
    removeItem: jest.fn(),
  }),
}));
jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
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
jest.mock('../src/theme/M3PaletteContext', () => ({
  useM3Colors: () => ({
    primary: '#8AB4F8',
    onSurface: '#FFFFFF',
    onSurfaceVariant: '#AAAAAA',
    surfaceContainer: '#171717',
    surfaceContainerHigh: '#222222',
    surfaceContainerHighest: '#333333',
    outlineVariant: '#444444',
    error: '#CF6679',
  }),
}));

import {beforeEach, describe, expect, it, jest} from '@jest/globals';
import React from 'react';
import {FlatList, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import ManagedEpisodeRow from '../src/components/ManagedEpisodeRow';
import LocalSeasonList from '../src/components/local-content/LocalSeasonList';
import type {LocalTitle} from '../src/lib/localContent/model';

const title: LocalTitle = {
  id: 'local-show',
  name: 'Local Show',
  rootUri: 'root',
  folderUri: 'folder',
  useMetadataTitles: false,
  episodes: [
    {uri: 'content://ep/1', name: 'Episode 1.mkv', folder: 'Season 1'},
    {uri: 'content://ep/2', name: 'Episode 2.mkv', folder: 'Season 1'},
  ],
};

describe('LocalSeasonList', () => {
  beforeEach(() => {
    mockProgress.clear();
    mockProgressListeners.clear();
    mockFocusCallbacks.length = 0;
  });

  it('dims watched episodes to opacity 0.6 and leaves unwatched at opacity 1', () => {
    mockProgress.set('content://ep/1', {position: 1, duration: 1});
    mockProgress.set('content://ep/2', {position: 20, duration: 100});

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <LocalSeasonList title={title} onEditMetadata={jest.fn()} />,
      );
    });

    const rows = tree.root.findAllByType(ManagedEpisodeRow);
    expect(rows).toHaveLength(2);
    expect(rows[0].props.isCompleted).toBe(true);
    expect(rows[1].props.isCompleted).toBe(false);
    expect(rows[0].findAllByType(View)[0].props.style.opacity).toBe(0.6);
    expect(rows[1].findAllByType(View)[0].props.style.opacity).toBe(1);

    act(() => tree.unmount());
  });

  it('updates row opacity and FlatList extraData on progress subscription and focus refresh', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <LocalSeasonList title={title} onEditMetadata={jest.fn()} />,
      );
    });

    const flatList = () => tree.root.findByType(FlatList);
    const getRows = () => tree.root.findAllByType(ManagedEpisodeRow);
    const initialExtraData = flatList().props.extraData;

    expect(getRows()[0].findAllByType(View)[0].props.style.opacity).toBe(1);
    expect(getRows()[1].findAllByType(View)[0].props.style.opacity).toBe(1);

    mockProgress.set('content://ep/1', {position: 95, duration: 100});
    act(() => {
      mockProgressListeners.forEach(listener => listener());
    });

    expect(getRows()[0].props.isCompleted).toBe(true);
    expect(getRows()[0].findAllByType(View)[0].props.style.opacity).toBe(0.6);
    expect(getRows()[1].findAllByType(View)[0].props.style.opacity).toBe(1);
    expect(flatList().props.extraData).not.toBe(initialExtraData);

    const afterSubExtraData = flatList().props.extraData;
    mockProgress.set('content://ep/2', {position: 1, duration: 1});
    act(() => {
      mockFocusCallbacks.forEach(cb => cb());
    });

    expect(getRows()[1].props.isCompleted).toBe(true);
    expect(getRows()[1].findAllByType(View)[0].props.style.opacity).toBe(0.6);
    expect(flatList().props.extraData).not.toBe(afterSubExtraData);

    act(() => tree.unmount());
  });
});
