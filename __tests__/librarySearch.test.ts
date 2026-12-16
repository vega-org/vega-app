import {
  matchesLibraryQuery,
  normalizeLibrarySearchText,
  splitLibrarySearchQuery,
} from '../src/lib/library/search';

describe('library search', () => {
  it('matches every title when the query is empty', () => {
    expect(splitLibrarySearchQuery('')).toEqual([]);
    expect(splitLibrarySearchQuery('   ')).toEqual([]);
    expect(matchesLibraryQuery('The Office', [])).toBe(true);
  });

  it('ignores case and accents', () => {
    expect(normalizeLibrarySearchText('  Amélie ')).toBe('amelie');
    expect(matchesLibraryQuery('Amélie', splitLibrarySearchQuery('AMELIE'))).toBe(
      true,
    );
  });

  it('matches words in any order', () => {
    const tokens = splitLibrarySearchQuery('office us');
    expect(matchesLibraryQuery('The Office (US)', tokens)).toBe(true);
    expect(matchesLibraryQuery('The Office (UK)', tokens)).toBe(false);
  });

  it('requires every word to appear', () => {
    const tokens = splitLibrarySearchQuery('dark knight');
    expect(matchesLibraryQuery('The Dark Knight', tokens)).toBe(true);
    expect(matchesLibraryQuery('Dark City', tokens)).toBe(false);
  });

  it('folds letters NFD cannot decompose', () => {
    expect(
      matchesLibraryQuery('The Łožo', splitLibrarySearchQuery('lo')),
    ).toBe(true);
    expect(
      matchesLibraryQuery('The Straße', splitLibrarySearchQuery('strasse')),
    ).toBe(true);
    expect(matchesLibraryQuery('The Zoo', splitLibrarySearchQuery('ož'))).toBe(
      false,
    );
  });

  it('treats a curly apostrophe like a straight one', () => {
    expect(
      matchesLibraryQuery(
        'Ma Rainey’s',
        splitLibrarySearchQuery("rainey's"),
      ),
    ).toBe(true);
  });

  it('matches partial words', () => {
    expect(
      matchesLibraryQuery('Interstellar', splitLibrarySearchQuery('stell')),
    ).toBe(true);
  });
});
