import {parseLinkIdentity} from '../utils/providerLinks';
import type * as DocumentPickerType from 'expo-document-picker';
import type * as FileSystemType from 'expo-file-system/legacy';
import {
  extensionStorage,
  type ProviderExtension,
  type ProviderModule,
  type ProviderSource,
} from '../storage/extensionStorage';
import {createProviderSource, isValidProviderPath} from '../utils/helpers';
import {
  extractManifestArrayItems,
  normalizeSourceName,
} from '../providers/providerSources';
import {
  getRequiredProviderModuleFiles,
  normalizeProviderCapabilities,
  type ProviderCapability,
} from '../providers/capabilities';
import {validateProviderModuleSet} from './providerVersion';

const getFileSystem = (): typeof FileSystemType | null => {
  try {
    return require('expo-file-system/legacy');
  } catch {
    return null;
  }
};

const getDocumentPicker = (): typeof DocumentPickerType =>
  require('expo-document-picker');

export const LOCAL_FILE_SOURCE_SCHEME = 'local-file://';
export const MAX_BUNDLE_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_MODULE_BYTES = 2 * 1024 * 1024;

const REQUIRED_MODULE_FILES = ['posts', 'meta', 'stream', 'catalog'] as const;
const OPTIONAL_MODULE_FILES = ['episodes', 'settings'] as const;
const ALL_MODULE_FILES = [
  ...REQUIRED_MODULE_FILES,
  ...OPTIONAL_MODULE_FILES,
] as const;

type ModuleKey = (typeof ALL_MODULE_FILES)[number];
type ProviderModulesMap = Partial<Record<ModuleKey, string>>;

const VALID_PROVIDER_TYPES = new Set<ProviderExtension['type']>([
  'global',
  'english',
  'india',
  'italy',
  'anime',
  'drama',
]);

const VALID_PROVIDER_VALUE = /^[A-Za-z0-9_.-]+$/;

export interface ParsedProviderBundle {
  source: ProviderSource;
  providers: ProviderExtension[];
  modulesByValue: Record<string, ProviderModulesMap>;
  isRemoteBacked: boolean;
}

export interface LocalProviderImportResult {
  source: ProviderSource;
  providers: ProviderExtension[];
  bundledCount: number;
  autoInstalledProvider?: ProviderExtension;
  isRemoteBacked: boolean;
}

interface StoredBundledModules {
  capabilities?: ProviderCapability[];
  value: string;
  version: string;
  modules: ProviderModulesMap;
}

export const isLocalFileSourceUrl = (url?: string | null): boolean =>
  typeof url === 'string' && url.startsWith(LOCAL_FILE_SOURCE_SCHEME);

const fnv1aHex = (input: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
};

const slugify = (input: string): string => {
  const cleaned = input
    .trim()
    .toLowerCase()
    .replace(/\.json$/i, '')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-._]+|[-._]+$/g, '')
    .slice(0, 48);
  return cleaned || 'local-providers';
};

const authorDirName = (author: string): string =>
  `${slugify(author).slice(0, 32)}-${fnv1aHex(author)}`;

const getBundlesRootDir = (): string => {
  const FileSystem = getFileSystem();
  if (!FileSystem?.documentDirectory) {
    throw new Error('Local storage directory is unavailable');
  }
  return `${FileSystem.documentDirectory}local-provider-bundles`;
};

const getAuthorBundleDir = (sourceAuthor: string): string =>
  `${getBundlesRootDir()}/${authorDirName(sourceAuthor)}`;

const getProviderModulesFile = (
  sourceAuthor: string,
  providerValue: string,
): string => {
  if (!VALID_PROVIDER_VALUE.test(providerValue)) {
    throw new Error(`Invalid provider value: ${providerValue}`);
  }
  return `${getAuthorBundleDir(sourceAuthor)}/modules/${providerValue}.json`;
};

const deriveLocalSource = (fileName?: string, customAuthor?: string): ProviderSource => {
  const baseName = (customAuthor || fileName || 'local-providers')
    .trim()
    .replace(/\.json$/i, '')
    .trim();
  const displayBase = baseName || 'local-providers';
  const author = /\(local\)$/i.test(displayBase)
    ? displayBase
    : `${displayBase} (local)`;
  const slug = slugify(displayBase);
  return {
    author,
    url: `${LOCAL_FILE_SOURCE_SCHEME}${slug}`,
    isDefault: false,
  };
};

const resolveBundleSource = (
  data: Record<string, unknown>,
  fileName?: string,
): {source: ProviderSource; isRemoteBacked: boolean} => {
  const rawSource = data.source;
  const topLevelName = normalizeSourceName(data.name);

  if (typeof rawSource === 'string' && rawSource.trim()) {
    const created = createProviderSource(rawSource);
    return {
      source: topLevelName ? {...created, name: topLevelName} : created,
      isRemoteBacked: true,
    };
  }

  if (rawSource && typeof rawSource === 'object' && !Array.isArray(rawSource)) {
    const obj = rawSource as Record<string, unknown>;
    const sourceName = normalizeSourceName(obj.name) ?? topLevelName;
    const rawUrl =
      typeof obj.manifestUrl === 'string' && obj.manifestUrl.trim()
        ? obj.manifestUrl.trim()
        : typeof obj.url === 'string'
          ? obj.url.trim()
          : '';
    const customAuthor =
      typeof obj.author === 'string' && obj.author.trim()
        ? obj.author.trim()
        : undefined;

    if (rawUrl && !isLocalFileSourceUrl(rawUrl)) {
      const normalized = createProviderSource(rawUrl);
      const manifestUrl =
        typeof obj.manifestUrl === 'string' && obj.manifestUrl.trim()
          ? obj.manifestUrl.trim()
          : normalized.manifestUrl;
      return {
        source: {
          ...normalized,
          author: customAuthor || normalized.author,
          ...(manifestUrl ? {manifestUrl} : {}),
          ...(sourceName ? {name: sourceName} : {}),
        },
        isRemoteBacked: true,
      };
    }

    const local = deriveLocalSource(fileName, customAuthor);
    return {
      source: sourceName ? {...local, name: sourceName} : local,
      isRemoteBacked: false,
    };
  }

  const topLevelUrl =
    typeof data.manifestUrl === 'string' && data.manifestUrl.trim()
      ? data.manifestUrl.trim()
      : typeof data.sourceUrl === 'string' && data.sourceUrl.trim()
        ? data.sourceUrl.trim()
        : typeof data.url === 'string' && data.url.trim()
          ? data.url.trim()
          : '';
  const topLevelAuthor =
    typeof data.author === 'string' && data.author.trim()
      ? data.author.trim()
      : undefined;

  if (topLevelUrl && !isLocalFileSourceUrl(topLevelUrl)) {
    const normalized = createProviderSource(topLevelUrl);
    return {
      source: {
        ...normalized,
        author: topLevelAuthor || normalized.author,
        ...(topLevelName ? {name: topLevelName} : {}),
      },
      isRemoteBacked: true,
    };
  }

  const local = deriveLocalSource(fileName, topLevelAuthor);
  return {
    source: topLevelName ? {...local, name: topLevelName} : local,
    isRemoteBacked: false,
  };
};

const validateModulesObject = (
  rawModules: unknown,
  providerValue: string,
  version: string,
  capabilities?: readonly ProviderCapability[],
): ProviderModulesMap => {
  if (!rawModules || typeof rawModules !== 'object' || Array.isArray(rawModules)) {
    throw new Error(`Provider "${providerValue}" has invalid modules format`);
  }

  const record = rawModules as Record<string, unknown>;
  const modules: ProviderModulesMap = {};

  for (const key of ALL_MODULE_FILES) {
    const value = record[key];
    if (value === undefined || value === null) {
      continue;
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(
        `Provider "${providerValue}" has an empty or invalid "${key}" module`,
      );
    }
    if (value.length > MAX_MODULE_BYTES) {
      throw new Error(
        `Provider "${providerValue}" module "${key}" exceeds the 2 MB limit`,
      );
    }
    modules[key] = value;
  }

  const required = getRequiredProviderModuleFiles(capabilities);
  const missing = required.filter(key => !modules[key as ModuleKey]);
  if (missing.length > 0) {
    throw new Error(
      `Provider "${providerValue}" is missing required modules: ${missing.join(', ')}`,
    );
  }

  validateProviderModuleSet(
    modules as Record<string, string>,
    providerValue,
    version,
  );
  return modules;
};

const normalizeProviderEntry = (
  raw: unknown,
  source: ProviderSource,
  fallbackModules?: unknown,
): {extension: ProviderExtension; modules?: ProviderModulesMap} => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid provider entry in JSON file');
  }

  const item = raw as Record<string, unknown>;
  const value = typeof item.value === 'string' ? item.value.trim() : '';
  if (!value || !VALID_PROVIDER_VALUE.test(value)) {
    throw new Error(
      `Invalid provider value "${String(item.value ?? '')}". Use letters, numbers, "_", "-", or "." only.`,
    );
  }

  const displayName =
    typeof item.display_name === 'string' && item.display_name.trim()
      ? item.display_name.trim()
      : value;
  const version =
    typeof item.version === 'string' && item.version.trim()
      ? item.version.trim()
      : '1.0';
  const rawType = typeof item.type === 'string' ? item.type.trim() : 'global';
  const type = VALID_PROVIDER_TYPES.has(rawType as ProviderExtension['type'])
    ? (rawType as ProviderExtension['type'])
    : 'global';

  if (
    item.path !== undefined &&
    item.path !== null &&
    item.path !== '' &&
    !isValidProviderPath(item.path)
  ) {
    throw new Error(`Provider "${value}" has an invalid path`);
  }

  const capabilities = normalizeProviderCapabilities(item.capabilities);
  const rawModules = item.modules !== undefined ? item.modules : fallbackModules;
  const modules =
    rawModules !== undefined
      ? validateModulesObject(rawModules, value, version, capabilities)
      : undefined;

  const extension: ProviderExtension = {
    value,
    display_name: displayName,
    disabled: Boolean(item.disabled),
    adult: item.adult === true,
    ...(item.disableCache === true ? {disableCache: true} : {}),
    ...(capabilities ? {capabilities} : {}),
    linkIdentity: parseLinkIdentity(item.linkIdentity),
    source: {author: source.author, url: source.url},
    version,
    icon: typeof item.icon === 'string' ? item.icon : '',
    type,
    hasSettings: Boolean(item.hasSettings || modules?.settings),
    ...(typeof item.path === 'string' && item.path ? {path: item.path} : {}),
    installed: false,
  };

  return {extension, modules};
};

export const parseProviderBundleJson = (
  rawText: string,
  fileName?: string,
): ParsedProviderBundle => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Selected file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid provider JSON format.');
  }

  if (Array.isArray(parsed)) {
    const {items, name: manifestName} = extractManifestArrayItems(parsed);
    const baseSource = deriveLocalSource(fileName);
    const source = manifestName
      ? {...baseSource, name: manifestName}
      : baseSource;
    const providers: ProviderExtension[] = [];
    const modulesByValue: Record<string, ProviderModulesMap> = {};
    for (const entry of items) {
      const {extension, modules} = normalizeProviderEntry(entry, source);
      providers.push(extension);
      if (modules) {
        modulesByValue[extension.value] = modules;
      }
    }
    const enabledWithModules = providers.filter(
      p => !p.disabled && modulesByValue[p.value],
    );
    if (enabledWithModules.length === 0) {
      throw new Error(
        'This JSON manifest has no source URL and no inline provider modules.',
      );
    }
    return {source, providers, modulesByValue, isRemoteBacked: false};
  }

  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.backupVersion === 'number' &&
    obj.providers &&
    !Array.isArray(obj.providers)
  ) {
    throw new Error(
      'This is a Vega backup file. Import it from Settings -> Backup & Restore.',
    );
  }

  const {source: resolvedSource, isRemoteBacked} = resolveBundleSource(
    obj,
    fileName,
  );
  let source = resolvedSource;
  const providers: ProviderExtension[] = [];
  const modulesByValue: Record<string, ProviderModulesMap> = {};
  const seenValues = new Set<string>();

  let metaName: string | undefined;
  let rawList: unknown[];
  if (Array.isArray(obj.providers)) {
    const extracted = extractManifestArrayItems(obj.providers);
    rawList = extracted.items;
    metaName = extracted.name;
  } else if (obj.provider && typeof obj.provider === 'object') {
    rawList = [obj.provider];
  } else if (typeof obj.value === 'string') {
    rawList = [obj];
  } else {
    rawList = [];
  }

  if (!source.name && metaName) {
    source = {...source, name: metaName};
  }

  for (const entry of rawList) {
    const fallbackModules =
      rawList.length === 1 && obj.modules !== undefined
        ? obj.modules
        : undefined;
    const {extension, modules} = normalizeProviderEntry(
      entry,
      source,
      fallbackModules,
    );
    if (seenValues.has(extension.value)) {
      throw new Error(`Duplicate provider "${extension.value}" in JSON file.`);
    }
    seenValues.add(extension.value);
    providers.push(extension);
    if (modules) {
      modulesByValue[extension.value] = modules;
    }
  }

  if (!isRemoteBacked) {
    const enabledWithModules = providers.filter(
      p => !p.disabled && modulesByValue[p.value],
    );
    if (enabledWithModules.length === 0) {
      throw new Error(
        'JSON file must include either a remote source URL or at least one provider with inline modules.',
      );
    }
  } else if (providers.length === 0 && !obj.source && !obj.url && !obj.sourceUrl && !obj.manifestUrl) {
    throw new Error('JSON file has no source URL or providers.');
  }

  return {source, providers, modulesByValue, isRemoteBacked};
};

export const saveLocalProviderBundle = async (
  sourceAuthor: string,
  providers: ProviderExtension[],
  modulesByValue: Record<string, ProviderModulesMap>,
): Promise<void> => {
  const FileSystem = getFileSystem();
  if (!FileSystem) {
    throw new Error('Local storage directory is unavailable');
  }
  const rootDir = getBundlesRootDir();
  const targetDir = getAuthorBundleDir(sourceAuthor);
  const tempDir = `${targetDir}.tmp-${Date.now()}`;

  await FileSystem.makeDirectoryAsync(`${tempDir}/modules`, {
    intermediates: true,
  });

  try {
    await FileSystem.writeAsStringAsync(
      `${tempDir}/manifest.json`,
      JSON.stringify(providers),
    );

    const byValue = new Map(providers.map(p => [p.value, p]));
    for (const [value, modules] of Object.entries(modulesByValue)) {
      const payload: StoredBundledModules = {
        value,
        capabilities: byValue.get(value)?.capabilities,
        version: byValue.get(value)?.version || '1.0',
        modules,
      };
      await FileSystem.writeAsStringAsync(
        `${tempDir}/modules/${value}.json`,
        JSON.stringify(payload),
      );
    }

    await FileSystem.makeDirectoryAsync(rootDir, {intermediates: true});
    await FileSystem.deleteAsync(targetDir, {idempotent: true});
    await FileSystem.moveAsync({from: tempDir, to: targetDir});
  } catch (error) {
    await FileSystem.deleteAsync(tempDir, {idempotent: true}).catch(() => {});
    throw error;
  }
};

export const readLocalBundledManifest = async (
  sourceAuthor: string,
): Promise<ProviderExtension[]> => {
  const FileSystem = getFileSystem();
  if (!FileSystem) {
    throw new Error('Local storage directory is unavailable');
  }
  const filePath = `${getAuthorBundleDir(sourceAuthor)}/manifest.json`;
  const info = await FileSystem.getInfoAsync(filePath);
  if (!info.exists) {
    throw new Error('Local provider file data is missing. Re-import the JSON file.');
  }
  const text = await FileSystem.readAsStringAsync(filePath);
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error('Invalid local provider manifest.');
  }
  return parsed as ProviderExtension[];
};

export const readLocalBundledModules = async (
  sourceAuthor: string,
  providerValue: string,
  expectedVersion?: string,
): Promise<ProviderModule | null> => {
  try {
    const FileSystem = getFileSystem();
    if (!FileSystem) {
      return null;
    }
    const filePath = getProviderModulesFile(sourceAuthor, providerValue);
    const info = await FileSystem.getInfoAsync(filePath);
    if (!info.exists) {
      return null;
    }
    const text = await FileSystem.readAsStringAsync(filePath);
    const parsed = JSON.parse(text) as StoredBundledModules;
    if (!parsed || typeof parsed.modules !== 'object') {
      return null;
    }
    if (expectedVersion && parsed.version !== expectedVersion) {
      return null;
    }
    validateModulesObject(parsed.modules, providerValue, parsed.version, normalizeProviderCapabilities(parsed.capabilities));
    return {
      value: providerValue,
      sourceAuthor,
      version: parsed.version,
      modules: {
        posts: parsed.modules.posts,
        meta: parsed.modules.meta,
        stream: parsed.modules.stream,
        catalog: parsed.modules.catalog,
        episodes: parsed.modules.episodes,
        settings: parsed.modules.settings,
      },
      cachedAt: Date.now(),
    };
  } catch {
    return null;
  }
};

export const readLocalBundledModuleFile = async (
  sourceAuthor: string,
  providerValue: string,
  fileName: ModuleKey,
): Promise<string | null> => {
  const bundled = await readLocalBundledModules(sourceAuthor, providerValue);
  return bundled?.modules[fileName] ?? null;
};

export const deleteLocalProviderBundle = async (
  sourceAuthor: string,
): Promise<void> => {
  try {
    const FileSystem = getFileSystem();
    if (!FileSystem) {
      return;
    }
    await FileSystem.deleteAsync(getAuthorBundleDir(sourceAuthor), {
      idempotent: true,
    });
  } catch {
    // Best-effort cleanup when removing a source.
  }
};

export const importLocalProviderBundle = async (
  rawText: string,
  fileName?: string,
): Promise<LocalProviderImportResult> => {
  const parsed = parseProviderBundleJson(rawText, fileName);
  const {source, providers, modulesByValue, isRemoteBacked} = parsed;

  const bundledValues = Object.keys(modulesByValue);
  if (providers.length > 0) {
    await saveLocalProviderBundle(source.author, providers, modulesByValue);
  }

  extensionStorage.addProviderSources(
    source.author,
    source.url,
    source.manifestUrl,
    source.name,
  );
  extensionStorage.setDefaultProviderSource(source.author);

  if (providers.length > 0) {
    extensionStorage.setManifestCache(providers, source.author);
    extensionStorage.setAvailableProviders(source.author, providers);
  }

  // Refresh any already-installed providers from this source whose modules are in the file.
  const installed = extensionStorage.getInstalledProviders();
  for (const provider of providers) {
    const inlineModules = modulesByValue[provider.value];
    if (!inlineModules) {
      continue;
    }
    const alreadyInstalled = installed.some(
      item =>
        item.value === provider.value &&
        item.source?.author === source.author,
    );
    if (alreadyInstalled) {
      extensionStorage.cacheProviderModules({
        value: provider.value,
        sourceAuthor: source.author,
        version: provider.version,
        modules: {
          posts: inlineModules.posts,
          meta: inlineModules.meta,
          stream: inlineModules.stream,
          catalog: inlineModules.catalog,
          episodes: inlineModules.episodes,
          settings: inlineModules.settings,
        },
        cachedAt: Date.now(),
      });
      extensionStorage.installProvider(provider);
    }
  }

  let autoInstalledProvider: ProviderExtension | undefined;
  const enabledBundled = providers.filter(
    p => !p.disabled && modulesByValue[p.value],
  );
  if (enabledBundled.length === 1) {
    const single = enabledBundled[0];
    const inlineModules = modulesByValue[single.value];
    extensionStorage.cacheProviderModules({
      value: single.value,
      sourceAuthor: source.author,
      version: single.version,
      modules: {
        posts: inlineModules.posts,
        meta: inlineModules.meta,
        stream: inlineModules.stream,
        catalog: inlineModules.catalog,
        episodes: inlineModules.episodes,
        settings: inlineModules.settings,
      },
      cachedAt: Date.now(),
    });
    extensionStorage.installProvider(single);
    autoInstalledProvider = single;
  }

  return {
    source,
    providers,
    bundledCount: bundledValues.length,
    autoInstalledProvider,
    isRemoteBacked,
  };
};

export const pickAndImportLocalProviderFile = async (): Promise<
  LocalProviderImportResult | undefined
> => {
  const DocumentPicker = getDocumentPicker();
  const FileSystem = getFileSystem();
  if (!FileSystem) {
    throw new Error('Local storage directory is unavailable');
  }
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'application/octet-stream', 'text/plain'],
    multiple: false,
    copyToCacheDirectory: true,
  });

  if (result.canceled || !result.assets?.[0]) {
    return undefined;
  }

  const asset = result.assets[0];
  const info = await FileSystem.getInfoAsync(asset.uri);
  if (
    info.exists &&
    typeof info.size === 'number' &&
    info.size > MAX_BUNDLE_FILE_BYTES
  ) {
    throw new Error('Selected file exceeds the 25 MB limit.');
  }

  const text = await FileSystem.readAsStringAsync(asset.uri);
  return importLocalProviderBundle(text, asset.name);
};
