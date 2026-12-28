import {defaults} from '../src/lib/player/extras';
import {activeChapterFor, chaptersFor, timestamp} from '../src/lib/player/chapters';
jest.mock('../src/lib/storage/StorageService', () => {
  const storage = new Map();
  return {
    mainStorage: {
      getString: (k: string) => storage.get(k),
      setString: (k: string, v: string) => storage.set(k, v),
    },
  };
});
it('enables dialogue boost and chapters by default with Stable volume off', () => {
  expect(defaults).toMatchObject({dialogue: true, night: false, chapters: true, onlineChapters: false});
});
it('sorts chapter sources, skips invalid markers and prefers named chapters over skips', () => {
  expect(
    chaptersFor(
      100,
      [{start_time: '12', tags: {title: 'Act I'}}, {start: 100}, {}],
      [
        {from: 12, title: 'Intro'},
        {from: 0, title: 'Prologue'},
      ],
    ),
  ).toEqual([
    {start: 0, title: 'Prologue'},
    {start: 12, title: 'Act I'},
  ]);
  const list = [
    {start: 10, title: 'Intro'},
    {start: 90, title: 'Act I'},
    {start: 3665, title: 'Finale'},
  ];
  expect(activeChapterFor(list, 5)).toBeUndefined();
  expect(activeChapterFor(list, 10)?.title).toBe('Intro');
  expect(activeChapterFor(list, 95)?.title).toBe('Act I');
  expect(activeChapterFor(list, 3700)?.title).toBe('Finale');
  expect(timestamp(90)).toBe('1:30');
  expect(timestamp(3665)).toBe('1:01:05');
});
