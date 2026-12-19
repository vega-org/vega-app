import type {Post} from '../providers/types';

export type Entry = Post & {source: string; sourceName: string};
export const facets = [
  'type',
  'genre',
  'sourceName',
  'language',
  'region',
  'year',
] as const;
export type Facet = (typeof facets)[number];
export type Filters = Partial<Record<Facet, string>>;

export function valuesFor(post: Entry, field: Facet): string[] {
  const extra = post as Entry & Record<string, unknown>;
  const value =
    extra[field] ??
    (field === 'genre'
      ? extra.genres
      : field === 'region'
        ? extra.country
        : field === 'language'
          ? extra.languages
          : field === 'year'
            ? post.title.match(/\b(?:19|20)\d{2}\b/)?.[0]
            : undefined);
  return (Array.isArray(value) ? value : [value]).flatMap(v =>
    typeof v === 'string' || typeof v === 'number'
      ? String(v)
          .split(/[,|]/)
          .map(x => x.trim())
          .filter(Boolean)
      : [],
  );
}

export function filterCatalog(
  posts: Entry[],
  filters: Filters,
  order: 'Default' | 'A–Z' | 'Newest',
) {
  const result = posts.filter(p =>
    facets.every(k => !filters[k] || valuesFor(p, k).includes(filters[k]!)),
  );
  if (order === 'A–Z') result.sort((a, b) => a.title.localeCompare(b.title));
  if (order === 'Newest')
    result.sort((a, b) =>
      (valuesFor(b, 'year')[0] || '').localeCompare(
        valuesFor(a, 'year')[0] || '',
      ),
    );
  return result;
}
