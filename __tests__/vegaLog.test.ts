import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockWriteBatch = jest.fn();
let mockPlatformOS: 'android' | 'ios' = 'android';

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
  },
  NativeModules: {
    VegaLog: {
      writeBatch: (...args: unknown[]) => mockWriteBatch(...args),
      setDetailed: jest.fn(),
      share: jest.fn(async () => undefined),
      clear: jest.fn(async () => undefined),
    },
  },
}));

jest.mock('../src/lib/storage/StorageService', () => ({
  mainStorage: {getNumber: () => 0, setNumber: jest.fn()},
}));

import {installVegaLog, shareLogs} from '../src/lib/logging/vegaLog';

const written = (): string[] =>
  mockWriteBatch.mock.calls.flatMap(
    call => (call[0] as Array<[number, string, string]>).map(entry => entry[2]),
  );

describe('vegaLog', () => {
  beforeEach(() => {
    mockWriteBatch.mockClear();
  });

  it('drops library deprecation noise and collapses repeated lines', async () => {
    installVegaLog(false);
    console.warn(
      'This method is deprecated (as well as all React Native Firebase namespaced API) and will be removed',
    );
    console.warn('InteractionManager has been deprecated and will be removed');
    console.error('Error in posts function: timed out');
    console.error('Error in posts function: timed out');
    console.error('Error in posts function: timed out');
    console.warn('something else');
    await shareLogs();

    expect(written()).toEqual([
      'Error in posts function: timed out',
      '(previous line repeated 2 more times)',
      'something else',
    ]);
  });

  it('shortens long error stacks', async () => {
    installVegaLog(false);
    const error = new Error('boom');
    error.stack = ['Error: boom', ...Array.from({length: 20}, (_, i) => `    at f${i}`)].join('\n');
    console.error(error);
    await shareLogs();

    const line = written().find(text => text.startsWith('Error: boom'))!;
    expect(line.split('\n')).toHaveLength(7);
    expect(line).toContain('… 15 more frames');
  });

  it('installs on iOS and redacts URLs and credentials before writing logs', async () => {
    const savedConsole = {
      log: console.log,
      debug: console.debug,
      info: console.info,
      warn: console.warn,
      error: console.error,
    };
    mockPlatformOS = 'ios';
    try {
      await new Promise<void>((resolve, reject) => {
        jest.isolateModules(() => {
          const iosLog = require('../src/lib/logging/vegaLog');
          iosLog.installVegaLog(false);
          console.warn(
            'GET https://cdn.example.com/secret/token?auth=123 failed {"authorization":"Bearer secret","cookie":"sid=abc"}',
          );
          iosLog.shareLogs().then(() => resolve(), reject);
        });
      });

      const line = written()[0];
      expect(line).toContain('https://cdn.example.com/[redacted]');
      expect(line).not.toContain('secret/token?auth=123');
      expect(line).toContain('"authorization":"[redacted]"');
      expect(line).toContain('"cookie":"[redacted]"');
      expect(line).not.toContain('Bearer secret');
      expect(line).not.toContain('sid=abc');
    } finally {
      mockPlatformOS = 'android';
      Object.assign(console, savedConsole);
    }
  });
});
