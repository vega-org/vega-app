import type {ProviderSource} from '../storage/extensionStorage';

/** Returns a trimmed non-empty source name, or undefined when absent. */
export const normalizeSourceName = (name: unknown): string | undefined => {
  if (typeof name !== 'string') {
    return undefined;
  }
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

/** Returns the display label for a provider source, falling back to author or URL. */
export const getProviderSourceDisplayName = (
  source?: Pick<ProviderSource, 'name' | 'author' | 'url'> | null,
): string =>
  normalizeSourceName(source?.name) ||
  source?.author?.trim() ||
  source?.url?.trim() ||
  '';

/** Resolves selected provider sources, falling back to legacy default when unselected flags are absent. */
export const resolveSelectedProviderSources = (
  sources: ProviderSource[],
): ProviderSource[] => {
  if (sources.length === 0) {
    return [];
  }
  if (sources.some(s => typeof s.selected === 'boolean')) {
    return sources.filter(s => s.selected === true);
  }
  return [sources.find(s => s.isDefault) || sources[0]];
};

/** Returns true when a manifest array entry holds source metadata rather than a provider. */
export const isManifestSourceMetadataEntry = (
  entry: unknown,
): entry is Record<string, unknown> => {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return false;
  }
  const record = entry as Record<string, unknown>;
  const hasProviderValue =
    typeof record.value === 'string' && record.value.trim().length > 0;
  return (
    !hasProviderValue &&
    typeof record.type === 'string' &&
    record.type.trim().toLowerCase() === 'source'
  );
};

/** Splits provider items from any source metadata entries in a manifest array. */
export const extractManifestArrayItems = (
  entries: unknown[],
): {items: unknown[]; name?: string} => {
  const items: unknown[] = [];
  let name: string | undefined;
  for (const entry of entries) {
    if (isManifestSourceMetadataEntry(entry)) {
      name ??= normalizeSourceName(entry.name);
      continue;
    }
    items.push(entry);
  }
  return {
    items,
    ...(name ? {name} : {}),
  };
};

/** Parses legacy array manifests and object manifests with an optional display name. */
export const parseManifestPayload = (
  data: unknown,
): {items: unknown[]; name?: string} => {
  if (Array.isArray(data)) {
    return extractManifestArrayItems(data);
  }
  if (
    data &&
    typeof data === 'object' &&
    !Array.isArray(data) &&
    Array.isArray((data as Record<string, unknown>).providers)
  ) {
    const raw = data as Record<string, unknown>;
    const nestedSource =
      raw.source && typeof raw.source === 'object' && !Array.isArray(raw.source)
        ? (raw.source as Record<string, unknown>)
        : undefined;
    const {items, name: metaName} = extractManifestArrayItems(
      raw.providers as unknown[],
    );
    const name =
      normalizeSourceName(raw.name) ??
      normalizeSourceName(nestedSource?.name) ??
      metaName;
    return {
      items,
      ...(name ? {name} : {}),
    };
  }
  throw new Error('Invalid manifest format');
};
