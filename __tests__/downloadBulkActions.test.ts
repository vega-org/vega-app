import {beforeEach, describe, expect, it} from '@jest/globals';

import {
  pausableDownloadIds,
  resumableDownloadIds,
} from '../src/lib/downloadBulkActions';

const item = (status: string, canPause = true, canResume = true) => ({
  id: status,
  title: status,
  status: status as any,
  canPause,
  canResume,
});

describe('download bulk actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('pauses only downloading or starting downloads that allow pausing', () => {
    const items = [
      item('downloading'),
      item('starting'),
      item('paused'),
      item('downloading', false),
    ];
    expect(pausableDownloadIds(items as any)).toEqual(['downloading', 'starting']);
  });

  it('resumes only paused downloads that allow resume', () => {
    const items = [
      item('paused'),
      item('downloading'),
      item('paused', true, false),
    ];
    expect(resumableDownloadIds(items as any)).toEqual(['paused']);
  });

  it('returns nothing when nothing applies', () => {
    expect(pausableDownloadIds([] as any)).toEqual([]);
    expect(resumableDownloadIds([] as any)).toEqual([]);
  });
});
