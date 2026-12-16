/**
 * Title matching for the Library search field.
 *
 * Matching is case and accent insensitive, and every word of the query must
 * appear in the title in any order, so "office us" finds "The Office (US)".
 */

/** Combining marks left behind by NFD, e.g. the accent on "é". */
const COMBINING_MARKS = /[\u0300-\u036f]/g;

/** Letters that NFD never decomposes into a base letter plus a mark. */
const LETTER_FOLDS: Record<string, string> = {
  ł: 'l',
  ø: 'o',
  ß: 'ss',
};

export const normalizeLibrarySearchText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/[łøß]/g, ch => LETTER_FOLDS[ch] ?? ch)
    .replace(/’/g, "'")
    .trim();

export const splitLibrarySearchQuery = (query: string): string[] =>
  normalizeLibrarySearchText(query).split(/\s+/).filter(Boolean);

/**
 * True when every token of `query` occurs in `title`. An empty query matches
 * everything, which keeps the unfiltered Library list intact.
 */
export const matchesLibraryQuery = (title: string, tokens: string[]): boolean => {
  if (tokens.length === 0) return true;
  const normalizedTitle = normalizeLibrarySearchText(title);
  return tokens.every(token => normalizedTitle.includes(token));
};
