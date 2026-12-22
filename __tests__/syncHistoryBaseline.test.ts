import {projectHistoryBaseline} from '../src/lib/sync/historyBaseline';
import type {SyncedHistory} from '../src/lib/sync/manifest';

const entry: SyncedHistory = {
  id: 'episode-1',
  title: 'Example series',
  link: '/series/1',
  provider: 'example',
  updatedAt: 100,
  progress: 12.345,
  duration: 30,
  cachedInfoData: {private: 'unused'},
};

test('projects a narrow history row and converts playback seconds to milliseconds', () => {
  expect(projectHistoryBaseline([entry], 0)).toEqual([
    {
      id: 'episode-1',
      provider: 'example',
      title: 'Example series',
      updatedAt: 100,
      positionMs: 12345,
      durationMs: 30000,
      progressOnly: 0,
    },
  ]);
});

test('keeps history after a progress clear and drops cleared progress-only markers', () => {
  const marker = {...entry, id: 'episode-2', duration: 1, progress: 1};
  expect(projectHistoryBaseline([entry, marker], 100)).toEqual([
    expect.objectContaining({id: entry.id, positionMs: null, durationMs: null}),
  ]);
  expect(projectHistoryBaseline([marker], 99)).toEqual([
    expect.objectContaining({id: marker.id, positionMs: 1000, progressOnly: 1}),
  ]);
});
