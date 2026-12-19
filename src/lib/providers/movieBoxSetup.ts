import {extensionManager} from '../services/ExtensionManager';
import {extensionStorage} from '../storage/extensionStorage';
import {createProviderSource} from '../utils/helpers';
import useContentStore from '../zustand/contentStore';

// Explicit first-run action. Use the same manifest validation and module
// loader as Provider Manager, without embedding third-party provider code.
export async function installMovieBox() {
  const source = createProviderSource('Zenda-Cross');
  const stored = extensionStorage
    .getProviderSources()
    .find(s => s.author === source.author);
  if (stored && (stored.url !== source.url || stored.manifestUrl)) {
    throw new Error(
      'Check the existing Zenda-Cross source in Provider Manager.',
    );
  }
  if (!stored) extensionStorage.addProviderSources(source.author, source.url);
  const providers = await extensionManager.fetchManifest(source, true);
  const movieBox = providers.find(
    p =>
      p.value === 'movieBoxWeb' &&
      !p.disabled &&
      !p.adult &&
      p.source.author === source.author &&
      p.source.url === source.url,
  );
  if (!movieBox) throw new Error('MovieBox Web is currently unavailable.');
  await extensionManager.installProvider(movieBox);
  const list = extensionStorage.getInstalledProviders();
  const installed = list.find(
    p => p.value === movieBox.value && p.source?.author === source.author,
  );
  if (!installed) throw new Error('Could not save MovieBox Web.');
  const store = useContentStore.getState();
  store.setInstalledProviders(list);
  store.setProvider(installed);
}
