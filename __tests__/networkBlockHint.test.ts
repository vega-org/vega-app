jest.mock('react-native', () => ({
  DeviceEventEmitter: {addListener: jest.fn(() => ({remove: jest.fn()}))},
  Platform: {OS: 'android'},
  ToastAndroid: {show: jest.fn(), LONG: 1},
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isWarpEnabled: jest.fn(() => false),
    isByeDpiEnabled: jest.fn(() => false),
    isDohEnabled: jest.fn(() => true),
    getDohProvider: jest.fn(() => 'cloudflare'),
  },
}));

import {formatNetworkBlockHint} from '../src/lib/services/networkBlockHint';

describe('formatNetworkBlockHint', () => {
  it('suggests WARP or ByeDPI when DoH is already enabled', () => {
    expect(formatNetworkBlockHint('example.com', true)).toBe(
      'example.com may be blocked by your ISP. Try enabling WARP or ByeDPI in Settings > DNS.',
    );
  });

  it('suggests DoH, WARP, or ByeDPI when DoH is disabled', () => {
    expect(formatNetworkBlockHint('example.com', false)).toBe(
      'Connection to example.com failed. Try enabling DoH, WARP, or ByeDPI in Settings > DNS.',
    );
  });
});
