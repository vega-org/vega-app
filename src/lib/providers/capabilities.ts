export type ProviderCapability = 'catalog' | 'stream' | 'search';

export const DEFAULT_PROVIDER_CAPABILITIES: readonly ProviderCapability[] = [
  'catalog',
  'stream',
  'search',
];

const VALID_CAPABILITIES = new Set<ProviderCapability>([
  'catalog',
  'stream',
  'search',
]);

export function normalizeProviderCapabilities(
  value: unknown,
): ProviderCapability[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const seen = new Set<ProviderCapability>();
  for (const entry of value) {
    if (typeof entry !== 'string') {
      continue;
    }
    const normalized = entry.trim().toLowerCase() as ProviderCapability;
    if (VALID_CAPABILITIES.has(normalized)) {
      seen.add(normalized);
    }
  }
  return seen.size > 0 ? Array.from(seen) : undefined;
}

export function getProviderCapabilities(
  provider?: {capabilities?: readonly ProviderCapability[]} | null,
): readonly ProviderCapability[] {
  if (provider?.capabilities && provider.capabilities.length > 0) {
    return provider.capabilities;
  }
  return DEFAULT_PROVIDER_CAPABILITIES;
}

export function hasProviderCapability(
  provider: {capabilities?: readonly ProviderCapability[]} | null | undefined,
  capability: ProviderCapability,
): boolean {
  return getProviderCapabilities(provider).includes(capability);
}

export function isCatalogOnlyProvider(
  provider?: {capabilities?: readonly ProviderCapability[]} | null,
): boolean {
  return (
    hasProviderCapability(provider, 'catalog') &&
    !hasProviderCapability(provider, 'stream')
  );
}

export function canBrowseProviderOnHome(
  provider?: {capabilities?: readonly ProviderCapability[]} | null,
): boolean {
  return (
    hasProviderCapability(provider, 'catalog') &&
    hasProviderCapability(provider, 'stream')
  );
}

export function canStreamFromProvider(
  provider?: {capabilities?: readonly ProviderCapability[]} | null,
): boolean {
  return hasProviderCapability(provider, 'stream');
}

export function canSearchStreamingProvider(
  provider?: {capabilities?: readonly ProviderCapability[]} | null,
): boolean {
  return (
    hasProviderCapability(provider, 'search') &&
    hasProviderCapability(provider, 'stream')
  );
}

export function getRequiredProviderModuleFiles(
  capabilities?: readonly ProviderCapability[],
): string[] {
  if (!capabilities || capabilities.length === 0) {
    return ['posts', 'meta', 'stream', 'catalog'];
  }
  const hasCatalog = capabilities.includes('catalog');
  const hasStream = capabilities.includes('stream');
  const required = new Set<string>();
  if (hasCatalog) {
    required.add('catalog');
  }
  if (hasStream) {
    required.add('posts');
    required.add('meta');
    required.add('stream');
    if (hasCatalog) {
      required.add('catalog');
    }
  }
  if (required.size === 0) {
    return ['posts', 'meta', 'stream', 'catalog'];
  }
  return Array.from(required);
}
