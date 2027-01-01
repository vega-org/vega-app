import {defaults, resumeAt, subtitleReplayStatus} from '../src/lib/player/extras';

it('waits for the replay seek before restoring subtitles at the original position', () => {
  const replay = {start: 90, end: 100};
  expect(subtitleReplayStatus(replay, 100.5, false)).toBe('waiting');
  expect(subtitleReplayStatus(replay, 98, false)).toBe('waiting');
  expect(subtitleReplayStatus(replay, 91, false)).toBe('playing');
  expect(subtitleReplayStatus(replay, 99, true)).toBe('playing');
  expect(subtitleReplayStatus(replay, 100, true)).toBe('finished');
});

it('rewinds only after a break and clamps positions to the start', () => {
  const now = 100_000_000;
  expect(resumeAt(120, now - 29_999, now)).toBe(120);
  expect(resumeAt(120, now - 30_000, now)).toBe(115);
  expect(resumeAt(120, now - 86_400_000, now)).toBe(105);
  expect(resumeAt(3, now - 86_400_000, now)).toBe(0);
});
import {activeChapterFor, chaptersFor, timestamp} from '../src/lib/player/chapters';
import {readPlayerUiOptions, savePlayerUiOption} from '../src/lib/player/playerUiOptions';
const mockStorage = new Map<string, string>();
jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {
    getString: (k: string) => mockStorage.get(k),
    setString: (k: string, v: string) => mockStorage.set(k, v),
  },
}));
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

it('defaults border opacity to 0, migrates legacy outline=true to 1, and preserves explicit 0', () => {
  mockStorage.clear();
  expect(readPlayerUiOptions().outlineOpacity).toBe(0);

  mockStorage.set('player-options', JSON.stringify({outline: true}));
  expect(readPlayerUiOptions().outlineOpacity).toBe(1);

  savePlayerUiOption('outlineOpacity', 0);
  expect(readPlayerUiOptions().outlineOpacity).toBe(0);
});
