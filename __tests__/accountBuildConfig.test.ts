import {execFileSync} from 'node:child_process';
import {describe, expect, it, jest} from '@jest/globals';

describe('optional Vega account backend', () => {
  function build(overrides: Record<string, string> = {}) {
    // Expo evaluates app.config.js in Node, before Metro transforms public env references.
    const env = {...process.env};
    for (const key of ['ACCOUNT_API_URL', 'ACCOUNT_WEB_URL', 'EXPO_PUBLIC_ACCOUNT_API_URL', 'EXPO_PUBLIC_ACCOUNT_WEB_URL']) {
      delete env[key];
    }
    const output = execFileSync(process.execPath, ['-e', `
      const {vegaAccountApiUrl, vegaAccountWebUrl} = require('./app.config.js')().expo.extra;
      console.log(JSON.stringify({vegaAccountApiUrl, vegaAccountWebUrl}));
    `], {encoding: 'utf8', env: {...env, ...overrides}});
    const {vegaAccountApiUrl, vegaAccountWebUrl} = JSON.parse(output);
    jest.isolateModules(() => {
      const native = require('expo-modules-core').requireOptionalNativeModule;
      native.mockReturnValue({manifest: {extra: {vegaAccountApiUrl, vegaAccountWebUrl}}});
      const config = require('../src/lib/account/config') as typeof import('../src/lib/account/config');
      const {searchSettings} = require('../src/screens/settings/settingsSearch') as typeof import('../src/screens/settings/settingsSearch');
      const platform = {isPlayStore: false, isTV: false};
      const routes = (term: string) => searchSettings(term, platform).map(entry => entry.route);
      expect(routes('cloud sync').includes('AccountSync')).toBe(config.accountBackendEnabled);
      const profileTabMatches = searchSettings('profile picture', platform).filter(
        entry => entry.label === 'Profile picture on Settings tab' && entry.route === 'Appearance',
      );
      expect(profileTabMatches.length > 0).toBe(config.accountBackendEnabled);
      expect(routes('trakt')).toContain('DiscordPresence');
      expect(routes('sync')).toContain('DataManagement');
      expect(config.accountBackendEnabled).toBe(Boolean(vegaAccountApiUrl));
      if (config.accountBackendEnabled) {
        expect(config.getDefaultAccountUrls()).toMatchObject({apiUrl: vegaAccountApiUrl});
      } else {
        expect(config.getDefaultAccountUrls()).toEqual({apiUrl: '', webUrl: ''});
      }
    });
    return {vegaAccountApiUrl, vegaAccountWebUrl};
  }

  it('defaults to local mode with no API URL, a web URL alone or whitespace', () => {
    const local = {vegaAccountApiUrl: '', vegaAccountWebUrl: ''};
    expect(build()).toEqual(local);
    expect(build({ACCOUNT_WEB_URL: 'https://web.example.org'})).toEqual(local);
    expect(build({ACCOUNT_API_URL: '   '})).toEqual(local);
  });

  it('enables accounts with an explicit API and honors public URL overrides', () => {
    const api = {ACCOUNT_API_URL: '  https://api.example.org/v1-base///  '};
    expect(build(api).vegaAccountApiUrl).toBe('https://api.example.org/v1-base');
    const result = build({
      ...api,
      EXPO_PUBLIC_ACCOUNT_API_URL: 'https://custom.example.org/',
      EXPO_PUBLIC_ACCOUNT_WEB_URL: 'https://login.example.org/',
    });
    expect(result).toEqual({
      vegaAccountApiUrl: 'https://custom.example.org',
      vegaAccountWebUrl: 'https://login.example.org',
    });
  });
});
