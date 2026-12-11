import {describe, expect, it} from '@jest/globals';

jest.mock('react-native-mmkv-storage', () => ({
  MMKVLoader: class {
    withInstanceID() {
      return this;
    }
    initialize() {
      return {
        getString: () => undefined,
        setString: () => undefined,
        getBool: () => undefined,
        setBool: () => undefined,
        getInt: () => undefined,
        setInt: () => undefined,
        removeItem: () => undefined,
        clearStore: () => undefined,
      };
    }
  },
}));

import {
  pausableDownloadIds,
  queuedDownloadIds,
  resumableDownloadIds,
} from '../src/lib/downloadBulkActions';

const item = (id: string, status: string, canPause = true, canResume = true) => ({
  id,
  title: status,
  status: status as any,
  canPause,
  canResume,
});

describe('download bulk actions', () => {
  it('pauses only live downloads that allow pausing', () => {
    const items = [
      item('a', 'downloading'),
      item('b', 'starting'),
      item('c', 'paused'),
      item('d', 'downloading', false),
    ];
    expect(pausableDownloadIds(items as any)).toEqual(['a', 'b']);
  });

  it('collects queued downloads separately', () => {
    const items = [item('q', 'queued'), item('d', 'downloading')];
    expect(queuedDownloadIds(items as any)).toEqual(['q']);
  });

  it('resumes only paused downloads that allow resume', () => {
    const items = [
      item('p', 'paused'),
      item('d', 'downloading'),
      item('r', 'paused', true, false),
    ];
    expect(resumableDownloadIds(items as any)).toEqual(['p']);
  });

  it('returns empty lists when nothing applies', () => {
    expect(pausableDownloadIds([] as any)).toEqual([]);
    expect(queuedDownloadIds([] as any)).toEqual([]);
    expect(resumableDownloadIds([] as any)).toEqual([]);
  });
});
