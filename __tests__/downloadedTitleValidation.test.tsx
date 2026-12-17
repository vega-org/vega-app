import React from 'react';
import renderer, {act} from 'react-test-renderer';
import DownloadedDetails from '../src/screens/downloads/DownloadedDetails';
import {beginUIInteraction, endUIInteraction} from '../src/lib/performance/idleWork';
import {downloadOutputExists} from '../src/lib/downloadDestination';
import {reconcileCompletedDownloadOutputs} from '../src/lib/downloadReconciliation';

jest.mock('@react-navigation/native', () => {
  const ReactRuntime = require('react');
  const FocusContext = ReactRuntime.createContext(false);
  return {
    FocusContext,
    useFocusEffect: (callback: () => void | (() => void)) => {
      const focused = ReactRuntime.useContext(FocusContext);
      ReactRuntime.useEffect(() => focused ? callback() : undefined, [focused, callback]);
    },
  };
});
jest.mock('../src/lib/downloadReconciliation', () => ({reconcileCompletedDownloadOutputs: jest.fn()}));
jest.mock('../src/lib/downloadDestination', () => ({downloadOutputExists: jest.fn()}));
jest.mock('../src/lib/zustand/downloadsStore', () => ({
  __esModule: true,
  default: (selector: any) => selector(mockState),
  selectCompletedDownloads: (state: typeof mockState) => state.items,
}));
const mockStorageMap = new Map<string, string>();
jest.mock('../src/lib/storage', () => ({
  mainStorage: {
    getString: (key: string) => mockStorageMap.get(key),
    setString: (key: string, value: string) => {
      mockStorageMap.set(key, value);
    },
  },
  settingsStorage: {isAlwaysCastMode: () => false},
  watchProgressStorage: {},
}));
jest.mock('../src/lib/hooks/useHomePageData', () => ({
  useArtworkShape: () => ({ready: true, posterLike: false}),
}));
jest.mock('../src/lib/tv', () => ({isTV: false}));
jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({useTVFocusBorderColor: () => '#fff'}));
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => 'Icon');
jest.mock('../src/components/tv', () => ({TVFocusGuide: 'TVFocusGuide'}));
jest.mock('../src/components/ManagedEpisodeSelectionBar', () => 'SelectionBar');
jest.mock('../src/components/AppDialog', () => 'Dialog');
jest.mock('../src/components/ui/DropdownField', () => 'SeasonPicker');
jest.mock('../src/screens/downloads/components/ImportedFileDetails', () => 'Imported');
jest.mock('../src/screens/downloads/components/DetailsHero', () => 'Hero');
jest.mock('../src/screens/downloads/components/DownloadedEpisodeRow', () => 'EpisodeRow');
jest.mock('../src/screens/downloads/components/DownloadedEpisodeControls', () => 'Controls');
jest.mock('../src/screens/downloads/utils/deleteDownloadedItem', () => ({}));

const FocusContext = require('@react-navigation/native').FocusContext;
const reconcile = reconcileCompletedDownloadOutputs as jest.Mock;
const defaultItems = [1, 2].map(season => ({
  id: 'episode-' + season,
  title: 'Show',
  seasonTitle: 'Season ' + season,
  episodeName: 'Episode 1',
  filePath: 'content://downloads/' + season,
  totalBytes: 11 * 1024 ** 3,
  status: 'completed',
}));
const mockState = {
  items: [...defaultItems] as Array<Record<string, any>>,
  markMissing: jest.fn(),
};
const navigation = {navigate: jest.fn(), goBack: jest.fn()};
const route = {params: {groupId: 'media:show'}};
const screen = (focused: boolean) => (
  <FocusContext.Provider value={focused}>
    <DownloadedDetails navigation={navigation as any} route={route as any} />
  </FocusContext.Provider>
);
let tree: renderer.ReactTestRenderer;
const row = () => tree.root.findByType('EpisodeRow' as any).props;
const startValidation = async () => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(1000);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockStorageMap.clear();
  mockState.items = [...defaultItems];
  // A storage provider can leave its query pending indefinitely.
  reconcile.mockImplementation(() => new Promise(() => {}));
});
afterEach(() => {
  act(() => tree?.unmount());
  endUIInteraction('held-gesture');
  jest.useRealTimers();
});

it('shows and plays the saved episode even when the idle queue and file scan stall', async () => {
  beginUIInteraction('held-gesture');
  act(() => {tree = renderer.create(screen(true));});
  expect(row().item).toBe(mockState.items[0]);
  expect(reconcile).not.toHaveBeenCalled();
  await startValidation();
  expect([...reconcile.mock.calls[0][1]]).toEqual(['episode-1']);
  (downloadOutputExists as jest.Mock).mockResolvedValue(true);
  await act(async () => {await row().onPlay(row().item);});
  expect(navigation.navigate).toHaveBeenCalledWith('Player', expect.objectContaining({
    directUrl: 'content://downloads/1',
  }));
});

it('switches rows immediately and cancels stale checks on season changes and blur', async () => {
  act(() => {tree = renderer.create(screen(true));});
  await startValidation();
  const firstSignal = reconcile.mock.calls[0][0];
  act(() => tree.root.findByType('SeasonPicker' as any).props.onChange({title: 'Season 2'}));
  expect(firstSignal.aborted).toBe(true);
  expect(row().item).toBe(mockState.items[1]);
  await startValidation();
  expect([...reconcile.mock.calls[1][1]]).toEqual(['episode-2']);
  act(() => tree.update(screen(false)));
  expect(reconcile.mock.calls[1][0].aborted).toBe(true);
  act(() => tree.update(screen(true)));
  expect(row().item).toBe(mockState.items[1]);
  await startValidation();
  expect(reconcile).toHaveBeenCalledTimes(3);
});

it('checks the tapped file before playback even while validation is pending', async () => {
  act(() => {tree = renderer.create(screen(true));});
  (downloadOutputExists as jest.Mock).mockResolvedValue(false);
  await act(async () => {await row().onPlay(row().item);});
  expect(mockState.markMissing).toHaveBeenCalledWith('episode-1');
  expect(navigation.navigate).not.toHaveBeenCalled();
});

it('does not show sort controls when the selected season only has one episode', () => {
  act(() => {tree = renderer.create(screen(true));});
  expect(tree.root.findAllByType('Controls' as any)).toHaveLength(0);
});

it('shows and persists episode sort order for 2+ episodes while keeping playback chronological', async () => {
  mockState.items = [
    {
      id: 'episode-e5',
      title: 'Show',
      seasonTitle: 'Season 2',
      episodeName: 'S2 E5 · Panick Attack',
      episodeIndex: 0,
      filePath: 'content://downloads/e5',
      totalBytes: 9.7 * 1024 ** 3,
      createdAt: 100,
      status: 'completed',
    },
    {
      id: 'episode-e4',
      title: 'Show',
      seasonTitle: 'Season 2',
      episodeName: 'S2 E4 · Live Free and Die',
      episodeIndex: 1,
      filePath: 'content://downloads/e4',
      totalBytes: 11 * 1024 ** 3,
      createdAt: 200,
      status: 'completed',
    },
  ];
  (downloadOutputExists as jest.Mock).mockResolvedValue(true);

  act(() => {tree = renderer.create(screen(true));});
  const rowsAsc = () =>
    tree.root.findAllByType('EpisodeRow' as any).map(node => node.props.item.id);
  const controls = () => tree.root.findByType('Controls' as any).props;

  expect(controls().sortOrder).toBe('asc');
  expect(rowsAsc()).toEqual(['episode-e4', 'episode-e5']);

  act(() => {
    controls().onToggleSort();
  });
  expect(controls().sortOrder).toBe('desc');
  expect(rowsAsc()).toEqual(['episode-e5', 'episode-e4']);
  expect(mockStorageMap.get('downloadedEpisodeSortOrder:media:show')).toBe('desc');

  act(() => {
    tree.unmount();
  });
  act(() => {
    tree = renderer.create(screen(true));
  });
  expect(controls().sortOrder).toBe('desc');
  expect(rowsAsc()).toEqual(['episode-e5', 'episode-e4']);

  const e4Row = tree.root
    .findAllByType('EpisodeRow' as any)
    .find(node => node.props.item.id === 'episode-e4')!.props;
  await act(async () => {
    await e4Row.onPlay(e4Row.item);
  });
  expect(navigation.navigate).toHaveBeenCalledWith(
    'Player',
    expect.objectContaining({
      directUrl: 'content://downloads/e4',
      linkIndex: 0,
      episodeList: [
        expect.objectContaining({id: 'episode-e4'}),
        expect.objectContaining({id: 'episode-e5'}),
      ],
    }),
  );
});
