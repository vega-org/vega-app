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

  it('defaults theme mode to dark, background style to default, and info-only ambient fluid to false', () => {
    const store = loadStores();

    expect(store.useThemeStore.getState().mode).toBe('dark');
    expect(store.useThemeStore.getState().backgroundStyle).toBe('default');
    expect(store.useThemeStore.getState().ambientFluidInfoOnly).toBe(false);
  });

  it('persists theme mode and background style changes across reloads', () => {
    const first = loadStores();
    first.useThemeStore.getState().setMode('system');
    first.useThemeStore.getState().setBackgroundStyle('dusk');

    const next = loadStores();
    expect(next.useThemeStore.getState().mode).toBe('system');
    expect(next.useThemeStore.getState().backgroundStyle).toBe('dusk');

    next.useThemeStore.getState().setMode('light');
    next.useThemeStore.getState().setBackgroundStyle('slate');

    const reloaded = loadStores();
    expect(reloaded.useThemeStore.getState().mode).toBe('light');
    expect(reloaded.useThemeStore.getState().backgroundStyle).toBe('slate');

    reloaded.useThemeStore.getState().setMode('dark');
    reloaded.useThemeStore.getState().setBackgroundStyle('ambient-fluid');
    reloaded.useThemeStore.getState().setAmbientFluidInfoOnly(true);
    const infoOnlyEnabled = loadStores();
    expect(infoOnlyEnabled.useThemeStore.getState().backgroundStyle).toBe(
      'ambient-fluid',
    );
    expect(infoOnlyEnabled.useThemeStore.getState().ambientFluidInfoOnly).toBe(
      true,
    );

    infoOnlyEnabled.useThemeStore.getState().setAmbientFluidInfoOnly(false);
    expect(loadStores().useThemeStore.getState().ambientFluidInfoOnly).toBe(
      false,
    );
  });
});
