import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockValues = new Map<string, unknown>();
const mockFiles = new Map<string, string>();
const mockDirs = new Set<string>(['file:///docs/']);
const mockTokens = new Map<string, string>();
const mockAxiosGet = jest.fn<any>();
const mockContentState = {
  provider: {value: ''} as any,
  setProvider: jest.fn((provider: any) => {
    mockContentState.provider = provider;
  }),
  setInstalledProviders: jest.fn(),
};

const normalizePath = (value: string) => value.replace(/\/+$/, '');

jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {
    hasKey: (key: string) => mockValues.has(key),
    getBool: (key: string, defaultValue = false) =>
      mockValues.has(key) ? mockValues.get(key) : defaultValue,
    setBool: (key: string, value: boolean) => mockValues.set(key, value),
    getString: (key: string) => mockValues.get(key),
    setString: (key: string, value: string) => mockValues.set(key, value),
    getNumber: (key: string) => mockValues.get(key),
    setNumber: (key: string, value: number) => mockValues.set(key, value),
    getArray: (key: string) => mockValues.get(key),
    setArray: (key: string, value: unknown[]) => mockValues.set(key, value),
    delete: (key: string) => mockValues.delete(key),
  },
}));

jest.mock('../src/lib/storage/sourceTokenStorage', () => ({
  sourceTokenStorage: {
    has: (author: string) => mockTokens.has(author),
    delete: (author: string) => mockTokens.delete(author),
  },
  getSourceAuthHeaders: () => ({}),
}));

jest.mock('axios', () => ({
  __esModule: true,
  default: {get: (...args: unknown[]) => mockAxiosGet(...args)},
}));

jest.mock('../src/lib/zustand/contentStore', () => ({
  __esModule: true,
  default: {getState: () => mockContentState},
}));

jest.mock('../src/lib/zustand/themeStore', () => ({
  __esModule: true,
  default: {setState: jest.fn()},
}));

jest.mock('../src/lib/zustand/watchListStore', () => ({
  __esModule: true,
  default: {setState: jest.fn()},
}));

jest.mock('../src/lib/zustand/continueWatchingStore', () => ({
  __esModule: true,
  default: {getState: () => ({items: []}), setState: jest.fn()},
}));

jest.mock('../src/lib/zustand/followedShowsStore', () => ({
  __esModule: true,
  default: {getState: () => ({reloadFromStorage: jest.fn()})},
  syncEpisodeCheckSchedule: jest.fn(async () => {}),
}));

jest.mock('../src/lib/storage/WatchProgressStorage', () => ({
  watchProgressStorage: {
    getProgress: () => null,
    getAllProgress: () => ({}),
    setAllProgress: jest.fn(),
  },
}));

jest.mock('../src/lib/downloadLocation', () => ({
  getDownloadLocationDisplayValue: () => 'Not selected',
  parseDownloadLocation: () => null,
  serializeDownloadLocation: () => '',
}));

jest.mock('expo-document-picker', () => ({getDocumentAsync: jest.fn()}));
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///docs/',
  makeDirectoryAsync: jest.fn(async (dir: string) => {
    mockDirs.add(normalizePath(dir));
  }),
  writeAsStringAsync: jest.fn(async (filePath: string, content: string) => {
    mockFiles.set(normalizePath(filePath), content);
  }),
  readAsStringAsync: jest.fn(async (filePath: string) => {
    const key = normalizePath(filePath);
    if (!mockFiles.has(key)) throw new Error(`File not found: ${key}`);
    return mockFiles.get(key)!;
  }),
  getInfoAsync: jest.fn(async (filePath: string) => {
    const key = normalizePath(filePath);
    if (mockFiles.has(key)) {
      return {exists: true, size: mockFiles.get(key)!.length, isDirectory: false};
    }
    if (mockDirs.has(key)) {
      return {exists: true, isDirectory: true};
    }
    return {exists: false};
  }),
  deleteAsync: jest.fn(async () => undefined),
  moveAsync: jest.fn(async () => undefined),
}));

import {
  getProviderSourceDisplayName,
  parseManifestPayload,
  resolveSelectedProviderSources,
} from '../src/lib/providers/providerSources';
import {
  ExtensionKeys,
  ExtensionStorage,
  extensionStorage,
} from '../src/lib/storage/extensionStorage';
import {extensionManager} from '../src/lib/services/ExtensionManager';
import {importLocalProviderBundle} from '../src/lib/services/localProviderBundle';
import {createBackup, parseBackup, restoreBackup} from '../src/lib/backup';

const manifestItem = (value: string, version = '1.0') => ({
  value,
  display_name: value,
  version,
  icon: '',
  type: 'global',
  disabled: false,
});

describe('provider source helpers & manifest parsing', () => {
  beforeEach(() => {
    mockValues.clear();
    mockFiles.clear();
    mockDirs.clear();
    mockDirs.add('file:///docs');
    mockTokens.clear();
    mockAxiosGet.mockReset();
  });

  it('resolves display names with name -> author -> url fallback', () => {
    expect(
      getProviderSourceDisplayName({
        author: 'author-a',
        url: 'https://example.com',
        name: '  Official Vega  ',
      }),
    ).toBe('Official Vega');
    expect(
      getProviderSourceDisplayName({
        author: 'author-a',
        url: 'https://example.com',
        name: '   ',
      }),
    ).toBe('author-a');
    expect(
      getProviderSourceDisplayName({
        author: '',
        url: 'https://example.com',
      }),
    ).toBe('https://example.com');
  });

  it('parses legacy array manifests and object manifests with optional name', () => {
    expect(parseManifestPayload([manifestItem('one')])).toEqual({
      items: [manifestItem('one')],
    });
    expect(
      parseManifestPayload({
        name: '  My Custom Source  ',
        providers: [manifestItem('two')],
      }),
    ).toEqual({
      name: 'My Custom Source',
      items: [manifestItem('two')],
    });
    expect(
      parseManifestPayload({
        source: {name: 'Nested Source Name'},
        providers: [manifestItem('three')],
      }),
    ).toEqual({
      name: 'Nested Source Name',
      items: [manifestItem('three')],
    });
    expect(
      parseManifestPayload({
        name: '   ',
        providers: [manifestItem('four')],
      }),
    ).toEqual({
      items: [manifestItem('four')],
    });
    expect(() => parseManifestPayload(null)).toThrow('Invalid manifest format');
    expect(() => parseManifestPayload({name: 'No Providers'})).toThrow(
      'Invalid manifest format',
    );
  });

  it('fetches object manifests, saves manifest name, and clears name if manifest drops it', async () => {
    extensionStorage.addProviderSources('repo-a', 'https://example.com/repo-a');
    const source = extensionStorage.getProviderSources()[0];

    mockAxiosGet.mockResolvedValueOnce({
      data: {
        name: 'Community Pack',
        providers: [manifestItem('alpha')],
      },
    });
    const providers = await extensionManager.fetchManifest(source, true);
    expect(providers.map(p => p.value)).toEqual(['alpha']);
    expect(extensionStorage.getProviderSources()[0].name).toBe('Community Pack');

    mockAxiosGet.mockResolvedValueOnce({
      data: [manifestItem('alpha')],
    });
    await extensionManager.fetchManifest(source, true);
    expect(extensionStorage.getProviderSources()[0].name).toBeUndefined();
  });

  it('supports legacy sources without selected flags and multi-select operations', () => {
    const storage = new ExtensionStorage();
    mockValues.set(ExtensionKeys.PROVIDER_SOURCES, [
      {author: 'legacy-1', url: 'https://one.test', isDefault: false},
      {author: 'legacy-2', url: 'https://two.test', isDefault: true},
    ]);

    expect(storage.getSelectedProviderSources().map(s => s.author)).toEqual([
      'legacy-2',
    ]);
    expect(
      resolveSelectedProviderSources(storage.getProviderSources()).map(
        s => s.author,
      ),
    ).toEqual(['legacy-2']);

    // Adding a third source keeps legacy-2 selected and selects the new source, while legacy-1 stays unselected.
    storage.addProviderSources('new-3', 'https://three.test');
    expect(storage.getSelectedProviderSources().map(s => s.author)).toEqual([
      'legacy-2',
      'new-3',
    ]);

    // Selecting multiple sources updates getProviderSource default compatibly.
    storage.setSelectedProviderSources(['legacy-1', 'new-3']);
    expect(storage.getSelectedProviderSources().map(s => s.author)).toEqual([
      'legacy-1',
      'new-3',
    ]);
    expect(storage.getProviderSource()?.author).toBe('legacy-1');

    // Empty selection is allowed.
    storage.setSelectedProviderSources([]);
    expect(storage.getSelectedProviderSources()).toEqual([]);

    // Removing the only selected source falls back to remaining source.
    storage.setSelectedProviderSources(['new-3']);
    storage.removeProviderSource('new-3');
    expect(storage.getSelectedProviderSources().map(s => s.author)).toEqual([
      'legacy-1',
    ]);

    // Removing an unselected source preserves existing selection.
    storage.addProviderSources('extra', 'https://extra.test');
    storage.setSelectedProviderSources(['extra']);
    storage.removeProviderSource('legacy-1');
    expect(storage.getSelectedProviderSources().map(s => s.author)).toEqual([
      'extra',
    ]);
  });

  it('leaves legacy URLs stored without adding a source or changing installed providers at startup', async () => {
    mockValues.set('customProviderBaseUrl', 'https://legacy.example.com');
    const installed = [manifestItem('existing')];
    mockValues.set(ExtensionKeys.INSTALLED_PROVIDERS, installed);
    await extensionManager.initialize();
    expect(extensionStorage.getProviderSources()).toEqual([]);
    expect(mockValues.get('customProviderBaseUrl')).toBe('https://legacy.example.com');
    expect(mockValues.get(ExtensionKeys.INSTALLED_PROVIDERS)).toEqual(installed);
    expect(mockAxiosGet).not.toHaveBeenCalled();
  });

  it('initializes and checks updates across all selected sources', async () => {
    extensionStorage.addProviderSources('source-a', 'https://a.test');
    extensionStorage.addProviderSources('source-b', 'https://b.test');
    extensionStorage.setSelectedProviderSources(['source-a', 'source-b']);

    mockAxiosGet.mockImplementation(async (url: string) => {
      if (url.startsWith('https://a.test')) {
        return {
          data: {name: 'Alpha Repo', providers: [manifestItem('p1', '2.0')]},
        };
      }
      throw new Error('offline b');
    });

    await extensionManager.initialize();

    const sources = extensionStorage.getProviderSources();
    expect(sources.find(s => s.author === 'source-a')?.name).toBe('Alpha Repo');
    expect(
      extensionStorage.getAvailableProviders('source-a').map(p => p.value),
    ).toEqual(['p1']);
  });

  it('preserves manifest source.name during local JSON bundle import', async () => {
    const bundle = {
      name: 'Local Named Bundle',
      source: {
        author: 'Zenda-Cross',
        url: 'https://raw.githubusercontent.com/Zenda-Cross/vega-providers/refs/heads/main',
      },
      providers: [manifestItem('demo')],
    };

    const result = await importLocalProviderBundle(
      JSON.stringify(bundle),
      'bundle.json',
    );
    expect(result.source.name).toBe('Local Named Bundle');
    expect(extensionStorage.getProviderSources()[0].name).toBe(
      'Local Named Bundle',
    );
  });

  it('round-trips source name and selected in backup and restores legacy backups', () => {
    const sourcesWithMetadata = [
      {
        author: 'a',
        url: 'https://a.test',
        name: 'Alpha Name',
        selected: true,
        isDefault: true,
      },
      {
        author: 'b',
        url: 'https://b.test',
        selected: true,
      },
    ];
    mockValues.set(ExtensionKeys.PROVIDER_SOURCES, sourcesWithMetadata);
    mockValues.set(ExtensionKeys.INSTALLED_PROVIDERS, []);
    mockValues.set(ExtensionKeys.PROVIDER_MODULES, []);

    const serialized = JSON.stringify(
      createBackup({
        settings: false,
        library: false,
        providers: true,
        history: false,
        progress: false,
      }),
    );
    mockValues.clear();
    restoreBackup(parseBackup(serialized));
    expect(mockValues.get(ExtensionKeys.PROVIDER_SOURCES)).toEqual(
      sourcesWithMetadata,
    );

    // Legacy backup without name or selected fields still restores cleanly.
    const legacyBackup = {
      app: 'vega',
      version: 2,
      createdAt: '',
      providers: {
        installed: [],
        sources: [{author: 'legacy', url: 'https://legacy.test', isDefault: true}],
        modules: [],
      },
    };
    mockValues.clear();
    restoreBackup(parseBackup(JSON.stringify(legacyBackup)));
    expect(mockValues.get(ExtensionKeys.PROVIDER_SOURCES)).toEqual([
      {author: 'legacy', url: 'https://legacy.test', isDefault: true},
    ]);
  });

  it('parses array source metadata entries, strips them from providers, and gives top-level name priority', () => {
    expect(
      parseManifestPayload([
        {type: 'source', name: '  My Provider Source  ', disabled: true},
        manifestItem('alpha'),
      ]),
    ).toEqual({
      name: 'My Provider Source',
      items: [manifestItem('alpha')],
    });

    expect(
      parseManifestPayload([
        {type: 'source', name: '   ', disabled: true},
        manifestItem('alpha'),
      ]),
    ).toEqual({
      items: [manifestItem('alpha')],
    });

    // An entry with a non-empty provider value is kept as a real provider.
    const providerTypedSource = {
      type: 'source',
      value: 'real-provider',
      name: 'Should Not Strip',
      display_name: 'Real Provider',
      version: '1.0',
    };
    expect(parseManifestPayload([providerTypedSource])).toEqual({
      items: [providerTypedSource],
    });

    // Top-level object name takes priority over metadata entry inside providers.
    expect(
      parseManifestPayload({
        name: 'Top Level Name',
        providers: [
          {type: 'source', name: 'Array Meta Name', disabled: true},
          manifestItem('beta'),
        ],
      }),
    ).toEqual({
      name: 'Top Level Name',
      items: [manifestItem('beta')],
    });
  });

  it('fetches array manifests with source metadata entries and clears name when removed', async () => {
    extensionStorage.addProviderSources('repo-meta', 'https://example.com/meta');
    const source = extensionStorage.getProviderSources()[0];

    mockAxiosGet.mockResolvedValueOnce({
      data: [
        {type: 'source', name: 'Array Source Name', disabled: true},
        manifestItem('alpha'),
      ],
    });
    const providers = await extensionManager.fetchManifest(source, true);
    expect(providers.map(p => p.value)).toEqual(['alpha']);
    expect(extensionStorage.getProviderSources()[0].name).toBe('Array Source Name');
    expect(
      extensionStorage.getAvailableProviders('repo-meta').map(p => p.value),
    ).toEqual(['alpha']);

    mockAxiosGet.mockResolvedValueOnce({
      data: [manifestItem('alpha')],
    });
    await extensionManager.fetchManifest(source, true);
    expect(extensionStorage.getProviderSources()[0].name).toBeUndefined();
  });

  it('imports JSON array bundles containing a source metadata entry', async () => {
    const inlineModules = {
      catalog: '// @vega-provider demo\n// @vega-version 1.0\nexports.catalog = [];',
      posts: '// @vega-provider demo\n// @vega-version 1.0\nexports.getPosts = async () => [];',
      meta: '// @vega-provider demo\n// @vega-version 1.0\nexports.getMeta = async () => ({});',
      stream: '// @vega-provider demo\n// @vega-version 1.0\nexports.getStream = async () => [];',
    };
    const bundle = [
      {type: 'source', name: 'Local Array Source', disabled: true},
      {...manifestItem('demo'), modules: inlineModules},
    ];

    const result = await importLocalProviderBundle(
      JSON.stringify(bundle),
      'local-array.json',
    );
    expect(result.source.name).toBe('Local Array Source');
    expect(result.providers.map(p => p.value)).toEqual(['demo']);
    expect(extensionStorage.getProviderSources()[0].name).toBe(
      'Local Array Source',
    );
  });
});
