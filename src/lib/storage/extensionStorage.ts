import {syncCachePolicy} from '../providers/cachePolicy';
import type {LinkIdentity} from '../utils/providerLinks';
import {mainStorage} from './StorageService';
import {sourceTokenStorage} from './sourceTokenStorage';
import {
  normalizeSourceName,
  resolveSelectedProviderSources,
} from '../providers/providerSources';
import type {ProviderCapability} from '../providers/capabilities';

/**
 * Provider Source
 */
export interface ProviderSource {
  author: string;
  /** Folder that provider paths resolve against. */
  url: string;
  /** Custom sources only; others use `${url}/manifest.json`. */
  manifestUrl?: string;
  name?: string;
  selected?: boolean;
  isDefault?: boolean;
}

/**
 * Provider extension metadata
 */
export interface ProviderExtension {
  value: string;
  display_name: string;
  source: {author: string; url: string};
  version: string;
  icon: string;
  disabled: boolean;
  adult?: boolean;
  disableCache?: boolean;
  capabilities?: ProviderCapability[];
  linkIdentity?: LinkIdentity;
  type: 'global' | 'english' | 'india' | 'italy' | 'anime' | 'drama';
  installed: boolean;
  hasSettings?: boolean;
  /** Folder of the provider's files under the source; dist/{value} if unset. */
  path?: string;
  installedAt?: number;
  lastUpdated?: number;
}

/**
 * Provider module cache
 */
export interface ProviderModule {
  value: string;
  sourceAuthor?: string;
  version: string;
  modules: {
    posts?: string;
    meta?: string;
    stream?: string;
    catalog?: string;
    episodes?: string;
    settings?: string;
  };
  cachedAt: number;
}

/**
 * Storage keys for extensions
 */
export enum ExtensionKeys {
  INSTALLED_PROVIDERS = 'installedProviders',
  AVAILABLE_PROVIDERS = 'availableProviders',
  PROVIDER_SOURCES = 'providerSources',
  PROVIDER_MODULES = 'providerModules',
  MANIFEST_CACHE = 'manifestCache',
  LAST_MANIFEST_FETCH = 'lastManifestFetch',
}

/**
 * Extension storage manager
 */
export class ExtensionStorage {
  private modulesRevision: number | undefined;
  private readonly modulesByProvider = new Map<string, ProviderModule[]>();

  private getIndexedModules(providerValue: string): ProviderModule[] {
    const revision = mainStorage.getRevision?.(ExtensionKeys.PROVIDER_MODULES);
    // Unknown storage implementations retain their original read semantics.
    if (revision === undefined || revision !== this.modulesRevision) {
      this.modulesByProvider.clear();
      const modules =
        mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
        [];
      for (const module of modules) {
        const matches = this.modulesByProvider.get(module.value);
        if (matches) matches.push(module);
        else this.modulesByProvider.set(module.value, [module]);
      }
      this.modulesRevision = revision;
    }
    return this.modulesByProvider.get(providerValue) || [];
  }

  private normalizeUrl(url: string): string {
    return url.trim().replace(/\/+$/, '');
  }

  private scopedKey(baseKey: string, author?: string): string {
    if (!author) {
      return baseKey;
    }
    return `${baseKey}_${author}`;
  }

  private isProviderMatch(
    provider: ProviderExtension,
    providerValue: string,
    sourceAuthor?: string,
  ): boolean {
    if (provider.value !== providerValue) {
      return false;
    }
    if (!sourceAuthor) {
      return true;
    }
    return provider.source?.author === sourceAuthor;
  }

  private isModuleMatch(
    module: ProviderModule,
    providerValue: string,
    sourceAuthor?: string,
  ): boolean {
    if (module.value !== providerValue) {
      return false;
    }
    if (!sourceAuthor) {
      return true;
    }
    return module.sourceAuthor === sourceAuthor;
  }

  /**
   * Add provider sources
   */
  addProviderSources(
    author: string,
    url: string,
    manifestUrl?: string,
    name?: string,
  ): void {
    const normalizedAuthor = author.trim();
    const normalizedUrl = this.normalizeUrl(url);
    if (!normalizedAuthor || !normalizedUrl) {
      return;
    }

    const normalizedName = normalizeSourceName(name);
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];

    if (
      sources.length > 0 &&
      !sources.some(s => typeof s.selected === 'boolean')
    ) {
      const defaultAuthor = (sources.find(s => s.isDefault) || sources[0])
        .author;
      for (let i = 0; i < sources.length; i += 1) {
        sources[i] = {
          ...sources[i],
          selected: sources[i].author === defaultAuthor,
        };
      }
    }

    const existingIndex = sources.findIndex(s => s.author === normalizedAuthor);
    if (existingIndex >= 0) {
      const updated: ProviderSource = {
        ...sources[existingIndex],
        url: normalizedUrl,
        selected: true,
      };
      if (manifestUrl) {
        updated.manifestUrl = manifestUrl;
      } else {
        delete updated.manifestUrl;
      }
      if (normalizedName !== undefined) {
        updated.name = normalizedName;
      }
      sources[existingIndex] = updated;
    } else {
      sources.push({
        author: normalizedAuthor,
        url: normalizedUrl,
        ...(manifestUrl ? {manifestUrl} : {}),
        ...(normalizedName ? {name: normalizedName} : {}),
        isDefault: sources.length === 0,
        selected: true,
      });
    }

    if (!sources.some(s => s.isDefault) && sources.length > 0) {
      sources[0].isDefault = true;
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, sources);
  }

  /**
   * Get provider sources
   */
  getProviderSource(getDefault = true): ProviderSource | undefined {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    if (sources.length === 0) {
      return undefined;
    }
    return getDefault
      ? sources.find(s => s.isDefault) || sources[0]
      : sources[0];
  }

  /**
   * Get all provider sources
   */
  getProviderSources(): ProviderSource[] {
    return (
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) || []
    );
  }

  /**
   * Get selected provider sources
   */
  getSelectedProviderSources(): ProviderSource[] {
    return resolveSelectedProviderSources(this.getProviderSources());
  }

  /**
   * Set selected provider sources
   */
  setSelectedProviderSources(authors: string[]): ProviderSource[] {
    const sources = this.getProviderSources();
    if (sources.length === 0) {
      return [];
    }

    const selectedSet = new Set(authors);
    const updated = sources.map(s => ({
      ...s,
      selected: selectedSet.has(s.author),
    }));

    const hasSelectedDefault = updated.some(s => s.selected && s.isDefault);
    if (!hasSelectedDefault) {
      const firstSelectedIndex = updated.findIndex(s => s.selected);
      if (firstSelectedIndex >= 0) {
        for (let i = 0; i < updated.length; i += 1) {
          updated[i] = {...updated[i], isDefault: i === firstSelectedIndex};
        }
      } else if (!updated.some(s => s.isDefault)) {
        updated[0] = {...updated[0], isDefault: true};
      }
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, updated);
    return updated.filter(s => s.selected);
  }

  /**
   * Update manifest display name for a stored source
   */
  setProviderSourceName(author: string, name?: string): boolean {
    const sources = this.getProviderSources();
    const index = sources.findIndex(s => s.author === author);
    if (index < 0) {
      return false;
    }

    const nextName = normalizeSourceName(name);
    if ((sources[index].name ?? undefined) === nextName) {
      return false;
    }

    const updated = [...sources];
    const nextSource: ProviderSource = {...updated[index]};
    if (nextName !== undefined) {
      nextSource.name = nextName;
    } else {
      delete nextSource.name;
    }
    updated[index] = nextSource;

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, updated);
    return true;
  }

  /**
   * Remove Provider source
   */
  removeProviderSource(author: string): void {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    const removedDefault = sources.find(s => s.author === author)?.isDefault;
    const removedWasSelected = resolveSelectedProviderSources(sources).some(
      s => s.author === author,
    );
    const filtered = sources.filter(s => s.author !== author);

    if (
      filtered.length > 0 &&
      (removedDefault || !filtered.some(s => s.isDefault))
    ) {
      filtered[0] = {...filtered[0], isDefault: true};
      for (let i = 1; i < filtered.length; i += 1) {
        filtered[i] = {...filtered[i], isDefault: false};
      }
    }

    if (
      removedWasSelected &&
      filtered.length > 0 &&
      filtered.some(s => typeof s.selected === 'boolean') &&
      !filtered.some(s => s.selected)
    ) {
      filtered[0] = {...filtered[0], selected: true};
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, filtered);
    sourceTokenStorage.delete(author);
  }

  /**
   * Set default provider source
   */
  setDefaultProviderSource(author: string): void {
    const sources =
      mainStorage.getArray<ProviderSource>(ExtensionKeys.PROVIDER_SOURCES) ||
      [];
    if (!sources.some(s => s.author === author)) {
      return;
    }

    const hasExplicitSelection = sources.some(
      s => typeof s.selected === 'boolean',
    );
    const updated = sources.map(s => ({
      ...s,
      isDefault: s.author === author,
      ...(hasExplicitSelection && s.author === author ? {selected: true} : {}),
    }));
    mainStorage.setArray(ExtensionKeys.PROVIDER_SOURCES, updated);
  }

  /**
   * Get installed providers
   */
  getInstalledProviders(): ProviderExtension[] {
    const providers = mainStorage.getArray<ProviderExtension>(ExtensionKeys.INSTALLED_PROVIDERS) || [];
    syncCachePolicy(providers);
    return providers;
  }

  /**
   * Set installed providers
   */
  setInstalledProviders(providers: ProviderExtension[]): void {
    mainStorage.setArray(ExtensionKeys.INSTALLED_PROVIDERS, providers);
    syncCachePolicy(providers);
  }

  /**
   * Get available providers
   */
  getAvailableProviders(author = ''): ProviderExtension[] {
    return (
      mainStorage.getArray<ProviderExtension>(
        this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, author),
      ) || []
    );
  }

  /**
   * Set available providers
   */
  setAvailableProviders(author: string, providers: ProviderExtension[]): void {
    mainStorage.setArray(
      this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, author),
      providers,
    );
    const availableByValue = new Map(
      providers.map(provider => [provider.value, provider]),
    );
    const installed = this.getInstalledProviders();
    let changed = false;
    const updated = installed.map(provider => {
      if (provider.source?.author !== author) return provider;
      const available = availableByValue.get(provider.value);
      if (!available) return provider;
      const adult = available.adult === true;
      // Older app builds did not retain link rules. Backfill only from
      // the manifest matching the code the user already installed.
      const linkIdentity = provider.linkIdentity ??
        (available.version === provider.version ? available.linkIdentity : undefined);
      const disableCache = available.version === provider.version
        ? available.disableCache === true : provider.disableCache === true;
      if (adult === (provider.adult === true) && linkIdentity === provider.linkIdentity &&
          disableCache === (provider.disableCache === true)) return provider;
      changed = true;
      return {...provider, adult, linkIdentity, disableCache};
    });
    if (changed) this.setInstalledProviders(updated);
  }

  /**
   * Install a provider
   */
  installProvider(provider: ProviderExtension): void {
    const installed = this.getInstalledProviders();
    const existing = installed.find(
      p =>
        p.value === provider.value &&
        p.source?.author === provider.source?.author,
    );

    if (existing) {
      // Update existing provider
      existing.version = provider.version;
      existing.disableCache = provider.disableCache === true;
      existing.capabilities = provider.capabilities;
      existing.linkIdentity = provider.linkIdentity;
      existing.source = provider.source;
      existing.hasSettings = provider.hasSettings ?? existing.hasSettings;
      existing.adult = provider.adult ?? existing.adult;
      existing.path = provider.path;
      existing.lastUpdated = Date.now();
    } else {
      // Add new provider
      installed.push({
        ...provider,
        source: {
          author: provider.source.author,
          url: provider.source.url,
        },
        installed: true,
        installedAt: Date.now(),
      });
    }

    this.setInstalledProviders(installed);
  }

  /**
   * Uninstall a provider
   */
  uninstallProvider(providerValue: string, sourceAuthor?: string): void {
    const installed = this.getInstalledProviders();
    const filtered = installed.filter(
      p => !this.isProviderMatch(p, providerValue, sourceAuthor),
    );
    this.setInstalledProviders(filtered);

    // Also remove cached modules
    this.removeProviderModules(providerValue, sourceAuthor);
  }

  /**
   * Check if provider is installed
   */
  isProviderInstalled(providerValue: string, sourceAuthor?: string): boolean {
    const installed = this.getInstalledProviders();
    return installed.some(p =>
      this.isProviderMatch(p, providerValue, sourceAuthor),
    );
  }

  /**
   * Get provider modules cache
   */
  getProviderModules(
    providerValue: string,
    sourceAuthor?: string,
  ): ProviderModule | undefined {
    const providerMatches = this.getIndexedModules(providerValue);

    if (providerMatches.length === 0) {
      return undefined;
    }

    if (sourceAuthor) {
      const exactMatch = providerMatches.find(
        m => m.sourceAuthor === sourceAuthor,
      );
      if (exactMatch) {
        return exactMatch;
      }

      return providerMatches.find(m => !m.sourceAuthor);
    }

    const activeSourceAuthor = this.getProviderSource()?.author;
    if (activeSourceAuthor) {
      const activeSourceMatch = providerMatches.find(
        m => m.sourceAuthor === activeSourceAuthor,
      );
      if (activeSourceMatch) {
        return activeSourceMatch;
      }
    }

    // Prefer source-scoped cache over legacy unscoped entries.
    const scopedMatches = providerMatches.filter(m => !!m.sourceAuthor);
    if (scopedMatches.length > 0) {
      return scopedMatches.reduce((latest, current) =>
        current.cachedAt > latest.cachedAt ? current : latest,
      );
    }

    return providerMatches.reduce((latest, current) =>
      current.cachedAt > latest.cachedAt ? current : latest,
    );
  }

  /**
   * Cache provider modules
   */
  cacheProviderModules(modules: ProviderModule): void {
    const allModules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];

    const existingIndex = allModules.findIndex(
      m =>
        m.value === modules.value &&
        (m.sourceAuthor || '') === (modules.sourceAuthor || ''),
    );

    if (existingIndex >= 0) {
      allModules[existingIndex] = modules;
    } else {
      allModules.push(modules);
    }

    mainStorage.setArray(ExtensionKeys.PROVIDER_MODULES, allModules);
  }

  /**
   * Remove provider modules from cache
   */
  removeProviderModules(providerValue: string, sourceAuthor?: string): void {
    const allModules =
      mainStorage.getArray<ProviderModule>(ExtensionKeys.PROVIDER_MODULES) ||
      [];

    const filtered = allModules.filter(
      m => !this.isModuleMatch(m, providerValue, sourceAuthor),
    );
    mainStorage.setArray(ExtensionKeys.PROVIDER_MODULES, filtered);
  }

  /**
   * Get manifest cache
   */
  getManifestCache(author?: string): ProviderExtension[] {
    return (
      mainStorage.getArray<ProviderExtension>(
        this.scopedKey(ExtensionKeys.MANIFEST_CACHE, author),
      ) || []
    );
  }

  /**
   * Set manifest cache
   */
  setManifestCache(manifest: ProviderExtension[], author?: string): void {
    mainStorage.setArray(
      this.scopedKey(ExtensionKeys.MANIFEST_CACHE, author),
      manifest,
    );
    mainStorage.setNumber(
      this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, author),
      Date.now(),
    );
  }

  /**
   * Get last manifest fetch time
   */
  getLastManifestFetch(author?: string): number {
    return (
      mainStorage.getNumber(
        this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, author),
      ) || 0
    );
  }

  /**
   * Check if manifest cache is expired (24 hours)
   */
  isManifestCacheExpired(author?: string): boolean {
    const lastFetch = this.getLastManifestFetch(author);
    const now = Date.now();
    const twentyFourHours = 24 * 60 * 60 * 1000;
    return now - lastFetch > twentyFourHours;
  }

  /**
   * Get providers that need updates
   */
  getProvidersNeedingUpdate(author: string): ProviderExtension[] {
    const installed = this.getInstalledProviders().filter(
      p => p.source?.author === author,
    );
    const available = this.getAvailableProviders(author);

    return installed.filter(installedProvider => {
      const availableProvider = available.find(
        p => p.value === installedProvider.value,
      );
      return (
        availableProvider &&
        availableProvider.version !== installedProvider.version
      );
    });
  }

  /**
   * Clear all extension data
   */
  clearAll(): void {
    const sources = this.getProviderSources();

    mainStorage.delete(ExtensionKeys.INSTALLED_PROVIDERS);
    mainStorage.delete(ExtensionKeys.AVAILABLE_PROVIDERS);
    mainStorage.delete(ExtensionKeys.PROVIDER_MODULES);
    mainStorage.delete(ExtensionKeys.MANIFEST_CACHE);
    mainStorage.delete(ExtensionKeys.LAST_MANIFEST_FETCH);

    sources.forEach(source => {
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.AVAILABLE_PROVIDERS, source.author),
      );
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.MANIFEST_CACHE, source.author),
      );
      mainStorage.delete(
        this.scopedKey(ExtensionKeys.LAST_MANIFEST_FETCH, source.author),
      );
    });

    mainStorage.delete(ExtensionKeys.PROVIDER_SOURCES);
    syncCachePolicy([]);
  }
}

/**
 * Global extension storage instance
 */
export const extensionStorage = new ExtensionStorage();
