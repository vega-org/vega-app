import {beforeEach, describe, expect, it, jest} from '@jest/globals';

jest.mock('react-native-mmkv-storage', () => {
  const stores = new Map<string, Map<string, string | boolean | number>>();

  class MockMMKVLoader {
    private instanceId = 'default';

    withInstanceID(id: string): this {
      this.instanceId = id;
      return this;
    }

    initialize() {
      let store = stores.get(this.instanceId);
      if (!store) {
        store = new Map<string, string | boolean | number>();
        stores.set(this.instanceId, store);
      }
      return {
        getString: (key: string): string | null => {
          const value = store.get(key);
          return typeof value === 'string' ? value : null;
        },
        setString: (key: string, value: string): void => {
          store.set(key, value);
        },
        getBool: (key: string): boolean | null => {
          const value = store.get(key);
          return typeof value === 'boolean' ? value : null;
        },
        setBool: (key: string, value: boolean): void => {
          store.set(key, value);
        },
        getInt: (key: string): number | null => {
          const value = store.get(key);
          return typeof value === 'number' ? value : null;
        },
        setInt: (key: string, value: number): void => {
          store.set(key, value);
        },
        removeItem: (key: string): void => {
          store.delete(key);
        },
        clearStore: (): void => {
          store.clear();
        },
        indexer: {
          hasKey: (key: string): boolean => store.has(key),
          getKeys: async (): Promise<string[]> => Array.from(store.keys()),
        },
      };
    }
  }

  return {MMKVLoader: MockMMKVLoader};
});

jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

import {StorageService} from '../src/lib/storage/StorageService';
import {
  REMOTE_DEFAULTS_VALUES_KEY,
  getDefaultOverride,
  setDefaultOverrides,
} from '../src/lib/storage/defaultOverrides';
import {mainStorage} from '../src/lib/storage';
import useNavigationPreferencesStore from '../src/lib/zustand/navigationPreferencesStore';

describe('StorageService defaultOverrides', () => {
  let withOverrides: StorageService;
  let withoutOverrides: StorageService;

  beforeEach(() => {
    setDefaultOverrides({});
    withOverrides = new StorageService(undefined, {defaultOverrides: true});
    withoutOverrides = new StorageService('plain');
    withOverrides.clearAll();
    withoutOverrides.clearAll();
  });

  it('handles getBool with remote defaults, user overrides, and fallback defaultValue', () => {
    expect(withOverrides.getBool('hapticFeedback')).toBe(false);
    expect(withOverrides.getBool('hapticFeedback', true)).toBe(true);

    setDefaultOverrides({hapticFeedback: true});
    expect(withOverrides.getBool('hapticFeedback')).toBe(true);
    expect(withOverrides.getBool('hapticFeedback', false)).toBe(true);

    withOverrides.setBool('hapticFeedback', false);
    expect(withOverrides.getBool('hapticFeedback', true)).toBe(false);
  });

  it('handles getString with remote defaults, user overrides, and missing fallback', () => {
    expect(withOverrides.getString('primaryColor')).toBeUndefined();

    setDefaultOverrides({primaryColor: '#123456'});
    expect(withOverrides.getString('primaryColor')).toBe('#123456');

    withOverrides.setString('primaryColor', '#ABCDEF');
    expect(withOverrides.getString('primaryColor')).toBe('#ABCDEF');
  });

  it('handles getNumber with remote defaults, user overrides, and missing fallback', () => {
    expect(withOverrides.getNumber('seekInterval')).toBeUndefined();

    setDefaultOverrides({seekInterval: 30});
    expect(withOverrides.getNumber('seekInterval')).toBe(30);

    withOverrides.setNumber('seekInterval', 10);
    expect(withOverrides.getNumber('seekInterval')).toBe(10);
  });

  it('keeps hasKey false when only a remote default exists', () => {
    setDefaultOverrides({
      hapticFeedback: true,
      primaryColor: '#123456',
      seekInterval: 30,
    });

    expect(withOverrides.hasKey('hapticFeedback')).toBe(false);
    expect(withOverrides.hasKey('primaryColor')).toBe(false);
    expect(withOverrides.hasKey('seekInterval')).toBe(false);

    withOverrides.setBool('hapticFeedback', true);
    expect(withOverrides.hasKey('hapticFeedback')).toBe(true);
  });

  it('ignores default overrides when constructed without defaultOverrides option', () => {
    setDefaultOverrides({
      hapticFeedback: true,
      primaryColor: '#123456',
      seekInterval: 30,
    });

    expect(withoutOverrides.getBool('hapticFeedback')).toBe(false);
    expect(withoutOverrides.getBool('hapticFeedback', false)).toBe(false);
    expect(withoutOverrides.getString('primaryColor')).toBeUndefined();
    expect(withoutOverrides.getNumber('seekInterval')).toBeUndefined();
  });

  it('hydrates cached remote defaults immediately during StorageService construction', () => {
    withOverrides.setString(
      REMOTE_DEFAULTS_VALUES_KEY,
      JSON.stringify({
        hapticFeedback: true,
        primaryColor: '#123456',
        seekInterval: 30,
      }),
    );
    setDefaultOverrides({});

    const coldStart = new StorageService(undefined, {defaultOverrides: true});

    expect(coldStart.getBool('hapticFeedback')).toBe(true);
    expect(coldStart.getString('primaryColor')).toBe('#123456');
    expect(coldStart.getNumber('seekInterval')).toBe(30);
  });

  it('clears in-memory overrides when clearAll is called on override-enabled storage', () => {
    withOverrides.setString(
      REMOTE_DEFAULTS_VALUES_KEY,
      JSON.stringify({hapticFeedback: true}),
    );
    setDefaultOverrides({hapticFeedback: true});

    withoutOverrides.clearAll();
    expect(getDefaultOverride('hapticFeedback')).toBe(true);

    withOverrides.clearAll();
    expect(getDefaultOverride('hapticFeedback')).toBeUndefined();
    expect(withOverrides.getBool('hapticFeedback')).toBe(false);
  });

  it('syncs navigation preferences from remote defaults while keeping user-set values', () => {
    mainStorage.clearAll();
    useNavigationPreferencesStore.getState().syncFromStorage();
    expect(useNavigationPreferencesStore.getState().glassTabBar).toBe(true);
    expect(useNavigationPreferencesStore.getState().hideAdultProviders).toBe(false);

    useNavigationPreferencesStore.getState().setHideDownloadsTab(true);
    setDefaultOverrides({
      glassTabBar: false,
      hideDownloadsTab: false,
      hideAdultProviders: true,
      showHamburgerMenu: false,
      disableDrawer: true,
    });

    useNavigationPreferencesStore.getState().syncFromStorage();

    expect(useNavigationPreferencesStore.getState().glassTabBar).toBe(false);
    expect(useNavigationPreferencesStore.getState().hideAdultProviders).toBe(true);
    expect(useNavigationPreferencesStore.getState().showHamburgerMenu).toBe(false);
    expect(useNavigationPreferencesStore.getState().disableDrawer).toBe(true);
    expect(useNavigationPreferencesStore.getState().hideDownloadsTab).toBe(true);

    mainStorage.clearAll();
    useNavigationPreferencesStore.getState().syncFromStorage();
    expect(useNavigationPreferencesStore.getState().showHamburgerMenu).toBe(true);
    expect(useNavigationPreferencesStore.getState().disableDrawer).toBe(false);
  });
});
