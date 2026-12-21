import React from 'react';
import renderer, {act} from 'react-test-renderer';
import Home from '../src/screens/home/Home';

jest.mock('@react-navigation/native', () => ({useIsFocused: () => true, useFocusEffect: jest.fn()}));
jest.mock('../src/lib/zustand/contentStore', () => ({__esModule: true, default: (select: any) => select({provider: {value: 'test'}, installedProviders: [{}]})}));
jest.mock('../src/lib/zustand/herostore', () => ({__esModule: true, default: (select: any) => select({setHeroes: jest.fn()})}));
let mockDisableDrawer = false;
jest.mock('../src/lib/zustand/navigationPreferencesStore', () => ({
  __esModule: true,
  default: (select: any) =>
    select({showContinueWatching: false, disableDrawer: mockDisableDrawer}),
}));
jest.mock('../src/lib/hooks/useHomePageData', () => ({useHomePageData: () => ({data: [], catalog: [], isLoading: false}), getRandomHeroPosts: () => [], clearHeroCache: jest.fn()}));
jest.mock('../src/lib/hooks/useStagedHomeRows', () => ({useStagedHomeRows: (rows: any) => ({rows})}));
jest.mock('../src/lib/storage', () => ({mainStorage: {getBool: () => false}}));
jest.mock('../src/lib/sync/syncService', () => ({syncFromSharedFolder: jest.fn(), syncFromSharedFolderIfDue: jest.fn()}));
jest.mock('../src/theme/M3PaletteContext', () => ({useM3Colors: () => ({})}));
jest.mock('../src/lib/tv/constants', () => ({isTV: false}));
jest.mock('react-native-drawer-layout', () => ({Drawer: 'Drawer'}));
jest.mock('react-native-gesture-handler', () => ({GestureHandlerRootView: require('react-native').View}));
jest.mock('@shopify/flash-list', () => ({FlashList: (props: any) => require('react').createElement('List', props, props.ListHeaderComponent)}));
jest.mock('react-native-linear-gradient', () => 'LinearGradient');
jest.mock('../src/components/ui/SoftTopBlur', () => 'SoftTopBlur');
jest.mock('../src/components/HomeProviderSearch', () => 'HomeProviderSearch');
jest.mock('react-native-safe-area-context', () => ({useSafeAreaInsets: () => ({top: 0, right: 0, bottom: 0, left: 0})}));
jest.mock('react-native-reanimated', () => ({
  __esModule: true,
  default: {View: require('react-native').View},
  useSharedValue: (v: number) => ({value: v}),
  useAnimatedStyle: () => ({}),
}));
jest.mock('../src/lib/zustand/titlePreviewStore', () => ({
  __esModule: true,
  default: (select: (state: object) => unknown) => select({activePreview: null}),
}));
jest.mock('../src/components/Hero', () => 'Hero');
jest.mock('../src/components/feed/CatalogEditorModal', () => 'CatalogEditorModal');
jest.mock('../src/components/Slider', () => 'Slider');
jest.mock('../src/components/ProviderDrawer', () => 'ProviderDrawer');
jest.mock('../src/components/ContinueWatching', () => 'ContinueWatching');
jest.mock('../src/components/ui/StatusBarScrim', () => 'Scrim');
jest.mock('../src/components/ui/Text', () => require('react-native').Text);
jest.mock('../src/components/Touturial', () => 'Tutorial');
jest.mock('../src/components/ErrorBoundary', () => ({QueryErrorBoundary: ({children}: any) => children}));
jest.mock('expo-status-bar', () => ({StatusBar: 'StatusBar'}));

beforeEach(() => {
  mockDisableDrawer = false;
});

it('keeps hero controls paused through closing and enables reopening after completion', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => {tree = renderer.create(<Home {...({} as any)} />);});
  const hero = () => tree.root.findByType('Hero');
  const drawer = () => tree.root.findByType('Drawer');
  act(() => hero().props.onOpenDrawer());
  expect(drawer().props.open).toBe(true);
  expect(hero().props.isDrawerOpen).toBe(true);
  act(() => drawer().props.onClose());
  expect(drawer().props.open).toBe(false);
  expect(hero().props.isDrawerOpen).toBe(true);
  act(() => drawer().props.onTransitionEnd(true));
  expect(hero().props.isDrawerOpen).toBe(false);
  expect(drawer().props.open).toBe(false);
  act(() => hero().props.onOpenDrawer());
  expect(drawer().props.open).toBe(true);
  act(() => tree.unmount());
});

it('disables swipe gestures while keeping drawer opening and content available when disableDrawer is true', () => {
  mockDisableDrawer = true;
  let tree!: renderer.ReactTestRenderer;
  act(() => {
    tree = renderer.create(<Home {...({} as any)} />);
  });
  const hero = () => tree.root.findByType('Hero');
  const drawer = () => tree.root.findByType('Drawer');
  expect(drawer().props.swipeEnabled).toBe(false);
  expect(drawer().props.swipeEdgeWidth).toBe(0);
  expect(drawer().props.renderDrawerContent()).not.toBeNull();
  act(() => hero().props.onOpenDrawer());
  expect(drawer().props.open).toBe(true);
  act(() => tree.unmount());
});
