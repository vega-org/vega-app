import {
  filterCatalog,
  valuesFor,
  type Entry,
} from '../src/lib/search/catalogFilters';
const post = {
  source: 'a',
  sourceName: 'First',
  title: 'Zero (2020)',
  link: 'one',
  image: '',
};
const next = {
  ...post,
  source: 'b',
  sourceName: 'Second',
  link: 'two',
  title: 'Alpha (2026)',
  genres: ['Drama', 'Action'],
  languages: 'Tamil, Hindi',
};
const posts: Entry[] = [post, next];
it('intersects provider and available metadata without fabricating missing fields', () => {
  expect(valuesFor(post, 'region')).toEqual([]);
  expect(
    filterCatalog(posts, {genre: 'Drama', language: 'Hindi'}, 'Default'),
  ).toEqual([next]);
  expect(
    filterCatalog(posts, {sourceName: 'First', language: 'Hindi'}, 'Default'),
  ).toEqual([]);
});
it('orders by release or name without changing provider order', () => {
  expect(filterCatalog(posts, {}, 'Newest')).toEqual([next, post]);
  expect(filterCatalog(posts, {}, 'A–Z')).toEqual([next, post]);
  expect(filterCatalog(posts, {}, 'Default')).toEqual([post, next]);
});
