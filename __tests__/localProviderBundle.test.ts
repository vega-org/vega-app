import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockValues = new Map<string, unknown>();
const mockFiles = new Map<string, string>();
const mockDirs = new Set<string>(['file:///docs/']);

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
    has: () => false,
    delete: jest.fn(),
  },
  getSourceAuthHeaders: () => ({}),
}));

const mockAxiosGet = jest.fn<any>();
jest.mock('axios', () => ({
  __esModule: true,
  default: {get: (...args: unknown[]) => mockAxiosGet(...args)},
}));

const mockGetDocumentAsync = jest.fn<any>();
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (...args: unknown[]) => mockGetDocumentAsync(...args),
}));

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
    if (!mockFiles.has(key)) {
      throw new Error(`File not found: ${key}`);
    }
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
  deleteAsync: jest.fn(async (target: string) => {
    const prefix = normalizePath(target);
    mockFiles.delete(prefix);
    mockDirs.delete(prefix);
    for (const key of Array.from(mockFiles.keys())) {
      if (key.startsWith(`${prefix}/`)) {
        mockFiles.delete(key);
      }
    }
    for (const key of Array.from(mockDirs.keys())) {
      if (key.startsWith(`${prefix}/`)) {
        mockDirs.delete(key);
      }
    }
  }),
  moveAsync: jest.fn(async ({from, to}: {from: string; to: string}) => {
    const fromPrefix = normalizePath(from);
    const toPrefix = normalizePath(to);
    mockDirs.add(toPrefix);
    for (const [key, value] of Array.from(mockFiles.entries())) {
      if (key === fromPrefix || key.startsWith(`${fromPrefix}/`)) {
        const suffix = key.slice(fromPrefix.length);
        mockFiles.delete(key);
        mockFiles.set(`${toPrefix}${suffix}`, value);
      }
    }
    for (const key of Array.from(mockDirs.values())) {
      if (key === fromPrefix || key.startsWith(`${fromPrefix}/`)) {
        const suffix = key.slice(fromPrefix.length);
        mockDirs.delete(key);
        mockDirs.add(`${toPrefix}${suffix}`);
      }
    }
  }),
}));

import {sameTitleLink, sameEpisodeLink} from '../src/lib/utils/providerLinks';
import {extensionManager} from '../src/lib/services/ExtensionManager';
import {
  deleteLocalProviderBundle,
  importLocalProviderBundle,
  isLocalFileSourceUrl,
  parseProviderBundleJson,
  pickAndImportLocalProviderFile,
  readLocalBundledModules,
} from '../src/lib/services/localProviderBundle';
import {extensionStorage} from '../src/lib/storage/extensionStorage';

const makeModules = (value: string, version: string) => ({
  catalog: `// @vega-provider ${value}\n// @vega-version ${version}\nexports.catalog = [];`,
  posts: `// @vega-provider ${value}\n// @vega-version ${version}\nexports.getPosts = async () => [];`,
  meta: `// @vega-provider ${value}\n// @vega-version ${version}\nexports.getMeta = async () => ({});`,
  stream: `// @vega-provider ${value}\n// @vega-version ${version}\nexports.getStream = async () => [];`,
});

describe('localProviderBundle', () => {
  beforeEach(() => {
    mockValues.clear();
    mockFiles.clear();
    mockDirs.clear();
    mockDirs.add('file:///docs');
    mockAxiosGet.mockReset();
    mockGetDocumentAsync.mockReset();
  });

  it('applies link identity only to the installed provider version', async () => {
    const rule = {titleField: 'show', titlePrefix: 'show:', episodeField: 'video', episodePrefix: 'v:'};
    const bundle = await importLocalProviderBundle(JSON.stringify({
      providers: ['alpha', 'beta'].map(value => ({
        value, version: '1.0', display_name: value, modules: makeModules(value, '1.0'),
        linkIdentity: rule,
      })),
    }), 'identity.json');
    const provider = bundle.providers[0];
    expect(provider.linkIdentity).toMatchObject(rule);
    const old = JSON.stringify({show: '42', poster: 'old'});
    const matches = () => sameTitleLink(old, 'show:42', provider.value);
    expect(matches()).toBe(false);
    extensionStorage.installProvider({...provider, linkIdentity: undefined});
    extensionStorage.setAvailableProviders(bundle.source.author, [{...provider, version: '2.0'}]);
    expect(matches()).toBe(false);
    extensionStorage.setAvailableProviders(bundle.source.author, [provider]);
    expect(matches()).toBe(true);
    expect(sameTitleLink(old, 'show:42', 'beta')).toBe(false);
    expect(sameEpisodeLink('{"video":"v:7"}', '{"video":"v:7","title":"new"}', provider.value)).toBe(true);
    extensionStorage.installProvider({...provider, version: '2.0', linkIdentity: undefined});
    expect(matches()).toBe(false);
  });

  it('installs saved single-file catalogs and keeps capabilities until update', async () => {
    const result = await importLocalProviderBundle(JSON.stringify({
      providers: ['charts', 'charts2'].map(value => ({
        value, display_name: value, capabilities: ['catalog'], version: '1.0',
        modules: {catalog: 'exports.catalog=[];exports.getPosts=async()=>[];'},
      })),
    }), 'charts.json');
    const provider = result.providers[0];
    await extensionManager.installProvider(provider);
    const next = {...provider, version: '2.0', capabilities: undefined};
    extensionStorage.setAvailableProviders(result.source.author, [next]);
    const installed = () => extensionStorage.getInstalledProviders().find(p => p.value === provider.value);
    expect(installed()?.capabilities).toEqual(['catalog']);
    extensionStorage.installProvider(next);
    expect(installed()?.capabilities).toBeUndefined();
  });

  it('imports hybrid JSON with remote update URL, loads bundled version locally, and fetches newer versions remotely', async () => {
    const bundle = {
      format: 'vega-provider-bundle',
      version: 1,
      source: {
        author: 'Zenda-Cross',
        url: 'https://raw.githubusercontent.com/Zenda-Cross/vega-providers/refs/heads/main',
      },
      providers: [
        {
          value: 'anikoto',
          display_name: 'Anikoto',
          version: '2.3',
          type: 'anime',
          modules: makeModules('anikoto', '2.3'),
        },
        {
          value: 'extra',
          display_name: 'Extra',
          version: '1.0',
          type: 'global',
          modules: makeModules('extra', '1.0'),
        },
      ],
    };

    const result = await importLocalProviderBundle(
      JSON.stringify(bundle),
      'vega-pack.json',
    );

    expect(result.isRemoteBacked).toBe(true);
    expect(result.source.author).toBe('Zenda-Cross');
    expect(result.source.url).toBe(
      'https://raw.githubusercontent.com/Zenda-Cross/vega-providers/refs/heads/main',
    );
    expect(result.bundledCount).toBe(2);
    expect(result.autoInstalledProvider).toBeUndefined();

    // Installing the bundled version (2.3) loads locally with zero HTTP requests.
    await extensionManager.installProvider(result.providers[0]);
    expect(mockAxiosGet).not.toHaveBeenCalled();
    expect(extensionStorage.isProviderInstalled('anikoto', 'Zenda-Cross')).toBe(
      true,
    );

    // Updating to a newer remote version (2.4) fetches from the remote URL.
    const v24 = makeModules('anikoto', '2.4');
    mockAxiosGet.mockImplementation(async (url: string) => {
      if (url.includes('/catalog.js')) return {data: v24.catalog};
      if (url.includes('/posts.js')) return {data: v24.posts};
      if (url.includes('/meta.js')) return {data: v24.meta};
      if (url.includes('/stream.js')) return {data: v24.stream};
      const error: any = new Error('Not found');
      error.response = {status: 404};
      throw error;
    });

    const updated = await extensionManager.updateProvider({
      ...result.providers[0],
      version: '2.4',
    });
    expect(updated).toBe(true);
    expect(mockAxiosGet).toHaveBeenCalled();
    const cached = extensionStorage.getProviderModules('anikoto', 'Zenda-Cross');
    expect(cached?.version).toBe('2.4');
  });

  it('auto-installs a single-provider offline JSON and reads manifest without HTTP', async () => {
    const singleBundle = {
      provider: {
        value: 'myprov',
        display_name: 'My Provider',
        version: '1.2',
        type: 'global',
      },
      modules: makeModules('myprov', '1.2'),
    };

    const result = await importLocalProviderBundle(
      JSON.stringify(singleBundle),
      'myprov.json',
    );

    expect(result.isRemoteBacked).toBe(false);
    expect(isLocalFileSourceUrl(result.source.url)).toBe(true);
    expect(result.autoInstalledProvider?.value).toBe('myprov');
    expect(
      extensionStorage.isProviderInstalled('myprov', result.source.author),
    ).toBe(true);

    const manifest = await extensionManager.fetchManifest(result.source, true);
    expect(manifest).toHaveLength(1);
    expect(manifest[0].value).toBe('myprov');
    expect(mockAxiosGet).not.toHaveBeenCalled();

    // Deleting local bundle cleans up stored files.
    await deleteLocalProviderBundle(result.source.author);
    const missing = await readLocalBundledModules(
      result.source.author,
      'myprov',
      '1.2',
    );
    expect(missing).toBeNull();
  });

  it('accepts a source-only JSON config with remote URL', async () => {
    const result = await importLocalProviderBundle(
      JSON.stringify({source: 'https://github.com/Zenda-Cross/vega-providers'}),
      'source.json',
    );
    expect(result.isRemoteBacked).toBe(true);
    expect(result.providers).toHaveLength(0);
    expect(result.source.author).toBe('Zenda-Cross');
  });

  it('rejects backup files, missing modules, path traversal, and mismatched version headers', () => {
    expect(() =>
      parseProviderBundleJson(
        JSON.stringify({backupVersion: 2, providers: {installed: []}}),
      ),
    ).toThrow(/Backup & Restore/);

    expect(() =>
      parseProviderBundleJson(
        JSON.stringify({
          provider: {value: 'bad', display_name: 'Bad', version: '1.0'},
          modules: {catalog: 'exports.catalog = [];'},
        }),
      ),
    ).toThrow(/missing required modules/);

    expect(() =>
      parseProviderBundleJson(
        JSON.stringify({
          provider: {
            value: 'bad',
            display_name: 'Bad',
            version: '1.0',
            path: '../escape',
          },
          modules: makeModules('bad', '1.0'),
        }),
      ),
    ).toThrow(/invalid path/);

    expect(() =>
      parseProviderBundleJson(
        JSON.stringify({
          provider: {value: 'bad', display_name: 'Bad', version: '2.0'},
          modules: makeModules('bad', '1.0'),
        }),
      ),
    ).toThrow(/not synchronized/);
  });

  it('picks and imports a JSON file via DocumentPicker', async () => {
    const fileUri = 'file:///cache/picked.json';
    mockFiles.set(
      fileUri,
      JSON.stringify({
        source: 'Zenda-Cross',
        provider: {value: 'solo', display_name: 'Solo', version: '1.0'},
        modules: makeModules('solo', '1.0'),
      }),
    );
    mockGetDocumentAsync.mockResolvedValue({
      canceled: false,
      assets: [{uri: fileUri, name: 'picked.json'}],
    });

    const result = await pickAndImportLocalProviderFile();
    expect(result?.source.author).toBe('Zenda-Cross');
    expect(result?.autoInstalledProvider?.value).toBe('solo');
  });
});
