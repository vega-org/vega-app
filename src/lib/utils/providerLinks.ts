// Opt-in metadata from an installed provider, never executable code or regex.
export interface LinkIdentity {
  titleField: string;
  titlePrefix: string;
  episodeField?: string;
  episodePrefix?: string;
  seriesSeparator?: string;
}

export function parseLinkIdentity(value: unknown): LinkIdentity | undefined {
  if (!value || typeof value !== 'object') return;
  const {
    titleField,
    titlePrefix,
    episodeField,
    episodePrefix,
    seriesSeparator,
  } = value as LinkIdentity;
  const field = (s: unknown) =>
    typeof s === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(s);
  const prefix = (s: unknown) =>
    typeof s === 'string' && s.length > 0 && s.length <= 64;
  if (!field(titleField) || !prefix(titlePrefix)) return;
  if (!field(episodeField) || !prefix(episodePrefix))
    return {titleField, titlePrefix};
  return {
    titleField,
    titlePrefix,
    episodeField,
    episodePrefix,
    seriesSeparator:
      typeof seriesSeparator === 'string' && seriesSeparator.length === 1
        ? seriesSeparator
        : undefined,
  };
}

let revision: number | undefined;
const rules = new Map<string, LinkIdentity>();

export function linkIdentity(provider?: string) {
  if (!provider) return;
  const {mainStorage} =
    require('../storage/StorageService') as typeof import('../storage/StorageService');
  const current = mainStorage?.getRevision?.('installedProviders');
  if (current === undefined || current !== revision) {
    rules.clear();
    const installed =
      mainStorage?.getArray?.<{value: string; linkIdentity?: unknown}>(
        'installedProviders',
      ) || [];
    for (const entry of installed) {
      const rule = parseLinkIdentity(entry.linkIdentity);
      if (rule) rules.set(entry.value, rule);
    }
    revision = current;
  }
  return rules.get(provider);
}

function readId(link: string, field: string) {
  if (typeof link !== 'string' || !link.startsWith('{')) return;
  try {
    const data = JSON.parse(link);
    if (!Object.prototype.hasOwnProperty.call(data, field)) return;
    const id = data[field];
    if (typeof id === 'number' && Number.isSafeInteger(id)) return String(id);
    if (typeof id === 'string' && id.trim()) return id;
  } catch {
    // Provider links are opaque by default.
  }
}

function titleId(link: string, rule: LinkIdentity) {
  if (link.startsWith(rule.titlePrefix))
    return link.slice(rule.titlePrefix.length);
  return readId(link, rule.titleField);
}

export function episodeId(link?: string, provider?: string) {
  if (typeof link !== 'string' || !link.startsWith('{')) return;
  const rule = linkIdentity(provider);
  if (!rule?.episodeField || !rule.episodePrefix) return;
  const id = readId(link, rule.episodeField);
  if (!id?.startsWith(rule.episodePrefix)) return;
  const value = id.slice(rule.episodePrefix.length);
  if (!value) return;
  if (rule.seriesSeparator) {
    const split = value.lastIndexOf(rule.seriesSeparator);
    if (split <= 0 || split === value.length - 1) return;
  }
  return id;
}

export function sameEpisodeLink(
  a?: string,
  b?: string,
  provider?: string,
): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const id = episodeId(a, provider);
  return !!id && id === episodeId(b, provider);
}

export function conflictsWithEpisode(
  item: {provider?: string; sourceLink?: string},
  link?: string,
  provider?: string,
) {
  const id = episodeId(link, provider);
  if (!id) return false;
  const other = episodeId(item.sourceLink, provider);
  return (
    !!(item.provider && item.provider !== provider) || !!(other && id !== other)
  );
}

export function sameTitleLink(
  a?: string,
  b?: string,
  provider?: string,
  episodeA?: string,
  episodeB?: string,
): boolean {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return false;
  if (a === b) return true;
  const rule = linkIdentity(provider);
  if (!rule) return false;
  const first = titleId(a, rule);
  const second = titleId(b, rule);
  if (first && second) return first === second;
  // An alternate catalog may use a different title namespace. Only bridge
  // it when both episode payloads identify the same series.
  const sep = rule.seriesSeparator;
  if (!sep || (!first && !second)) return false;
  const left = episodeId(episodeA, provider);
  const right = episodeId(episodeB, provider);
  return (
    !!left &&
    !!right &&
    left.slice(0, left.lastIndexOf(sep)) ===
      right.slice(0, right.lastIndexOf(sep))
  );
}
