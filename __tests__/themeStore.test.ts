import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockStorageValues = new Map<string, unknown>();

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }

    initialize() {
      return {
        getString: (key: string) => mockStorageValues.get(key),
        setString: (key: string, value: string) =>
          mockStorageValues.set(key, value),
        getBool: (key: string) => mockStorageValues.get(key),
        setBool: (key: string, value: boolean) =>
          mockStorageValues.set(key, value),
        getInt: (key: string) => mockStorageValues.get(key),
        setInt: (key: string, value: number) =>
          mockStorageValues.set(key, value),
        getItem: (key: string) => mockStorageValues.get(key) ?? null,
        setItem: (key: string, value: string) =>
          mockStorageValues.set(key, value),
        removeItem: (key: string) => mockStorageValues.delete(key),
        clearStore: () => mockStorageValues.clear(),
      };
    }
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

const loadStores = () => {
  let stores: {
    useContentStore: typeof import('../src/lib/zustand/contentStore').default;
    useThemeStore: typeof import('../src/lib/zustand/themeStore').default;
  };
  jest.isolateModules(() => {
    stores = {
      useContentStore: require('../src/lib/zustand/contentStore').default,
      useThemeStore: require('../src/lib/zustand/themeStore').default,
    };
  });
  return stores!;
};

const provider = {
  value: 'vega',
  display_name: 'Vega',
  type: 'global',
  installed: true,
  disabled: false,
  version: '1.0.0',
  icon: '',
  source: {author: 'vega', url: 'https://example.com'},
  installedAt: 1,
  lastUpdated: 1,
};

describe('theme store', () => {
  beforeEach(() => {
    mockStorageValues.clear();
  });

  it('keeps the selected provider after changing the accent color', () => {
    const first = loadStores();
    first.useContentStore.getState().setProvider(provider);
    first.useThemeStore.getState().setSource('custom');
    first.useThemeStore.getState().setPrimary('#FF0000');

    const next = loadStores();

    expect(next.useContentStore.getState().provider.value).toBe('vega');
    expect(next.useThemeStore.getState().primary).toBe('#FF0000');
    expect(next.useThemeStore.getState().source).toBe('custom');
  });

  it('defaults theme mode to dark, background style to default, and ambient fluid mode to off', () => {
    const store = loadStores();

    expect(store.useThemeStore.getState().mode).toBe('dark');
    expect(store.useThemeStore.getState().backgroundStyle).toBe('default');
    expect(store.useThemeStore.getState().ambientFluidMode).toBe('off');
  });

  it('persists theme mode, base background style, and ambient fluid mode across reloads', () => {
    const first = loadStores();
    first.useThemeStore.getState().setMode('system');
    first.useThemeStore.getState().setBackgroundStyle('dusk');

    const next = loadStores();
    expect(next.useThemeStore.getState().mode).toBe('system');
    expect(next.useThemeStore.getState().backgroundStyle).toBe('dusk');

    next.useThemeStore.getState().setMode('light');
    next.useThemeStore.getState().setBackgroundStyle('slate');
    next.useThemeStore.getState().setAmbientFluidMode('info');

    const withInfo = loadStores();
    expect(withInfo.useThemeStore.getState().mode).toBe('light');
    expect(withInfo.useThemeStore.getState().backgroundStyle).toBe('slate');
    expect(withInfo.useThemeStore.getState().ambientFluidMode).toBe('info');

    withInfo.useThemeStore.getState().setAmbientFluidMode('all');
    const withAll = loadStores();
    expect(withAll.useThemeStore.getState().backgroundStyle).toBe('slate');
    expect(withAll.useThemeStore.getState().ambientFluidMode).toBe('all');

    withAll.useThemeStore.getState().setAmbientFluidMode('off');
    const withOff = loadStores();
    expect(withOff.useThemeStore.getState().backgroundStyle).toBe('slate');
    expect(withOff.useThemeStore.getState().ambientFluidMode).toBe('off');
  });

  it('migrates legacy ambient-fluid storage and persisted Zustand state cleanly', () => {
    mockStorageValues.set('themeBackground', 'ambient-fluid');
    const fromAllLegacy = loadStores();
    expect(fromAllLegacy.useThemeStore.getState().backgroundStyle).toBe(
      'default',
    );
    expect(fromAllLegacy.useThemeStore.getState().ambientFluidMode).toBe('all');

    mockStorageValues.clear();
    mockStorageValues.set('themeBackground', 'slate');
    mockStorageValues.set('ambientFluidInfoOnly', true);
    const fromInfoLegacy = loadStores();
    expect(fromInfoLegacy.useThemeStore.getState().backgroundStyle).toBe(
      'slate',
    );
    expect(fromInfoLegacy.useThemeStore.getState().ambientFluidMode).toBe(
      'info',
    );

    mockStorageValues.clear();
    mockStorageValues.set(
      'theme-storage',
      JSON.stringify({
        state: {
          backgroundStyle: 'ambient-fluid',
          ambientFluidInfoOnly: false,
        },
        version: 0,
      }),
    );
    const fromZustandLegacy = loadStores();
    expect(fromZustandLegacy.useThemeStore.getState().backgroundStyle).toBe(
      'default',
    );
    expect(fromZustandLegacy.useThemeStore.getState().ambientFluidMode).toBe(
      'all',
    );
  });
});
