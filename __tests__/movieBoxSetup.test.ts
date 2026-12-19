import {installMovieBox} from '../src/lib/providers/movieBoxSetup';

const mockSource = {author: 'Zenda-Cross', url: 'https://example.org/zenda'};
const plugin = {value: 'movieBoxWeb', source: mockSource};
const mockStore = {setInstalledProviders: jest.fn(), setProvider: jest.fn()};
const mockStorage = {
  getProviderSources: jest.fn(),
  addProviderSources: jest.fn(),
  getInstalledProviders: jest.fn(),
};
const mockManager = {fetchManifest: jest.fn(), installProvider: jest.fn()};

jest.mock('../src/lib/utils/helpers', () => ({
  createProviderSource: (author: string) => ({...mockSource, author}),
}));
jest.mock('../src/lib/services/ExtensionManager', () => ({
  get extensionManager() {
    return mockManager;
  },
}));
jest.mock('../src/lib/storage/extensionStorage', () => ({
  get extensionStorage() {
    return mockStorage;
  },
}));
jest.mock('../src/lib/zustand/contentStore', () => ({
  getState: () => mockStore,
}));

beforeEach(() => {
  jest.clearAllMocks();
  mockStorage.getProviderSources.mockReturnValue([]);
  mockManager.fetchManifest.mockResolvedValue([plugin]);
  mockStorage.getInstalledProviders.mockReturnValue([plugin]);
});

it('installs and selects the stored MovieBox Web provider on first run', async () => {
  await installMovieBox();
  expect(mockStorage.addProviderSources).toHaveBeenCalledWith(
    'Zenda-Cross',
    mockSource.url,
  );
  expect(mockManager.fetchManifest).toHaveBeenCalledWith(mockSource, true);
  expect(mockManager.installProvider).toHaveBeenCalledWith(plugin);
  expect(mockStore.setInstalledProviders).toHaveBeenCalledWith([plugin]);
  expect(mockStore.setProvider).toHaveBeenCalledWith(plugin);
});

it('preserves an existing source with a conflicting location', async () => {
  mockStorage.getProviderSources.mockReturnValue([
    {...mockSource, url: 'https://example.org/custom'},
  ]);
  await expect(installMovieBox()).rejects.toThrow('existing Zenda-Cross');
  expect(mockStorage.addProviderSources).not.toHaveBeenCalled();
  expect(mockManager.fetchManifest).not.toHaveBeenCalled();
});

it.each([
  {disabled: true},
  {adult: true},
  {source: {...mockSource, author: 'Another'}},
  {value: 'movieBoxApp'},
])('skips an ineligible manifest entry %j', async entry => {
  mockManager.fetchManifest.mockResolvedValue([{...plugin, ...entry}]);
  await expect(installMovieBox()).rejects.toThrow('unavailable');
  expect(mockManager.installProvider).not.toHaveBeenCalled();
  expect(mockStore.setProvider).not.toHaveBeenCalled();
});

it('keeps the current provider if installation did not persist', async () => {
  mockStorage.getInstalledProviders.mockReturnValue([]);
  await expect(installMovieBox()).rejects.toThrow('Could not save');
  expect(mockStore.setProvider).not.toHaveBeenCalled();
});
