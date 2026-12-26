jest.mock('../src/lib/appBuildConfig', () => ({
  ...jest.requireActual('../src/lib/appBuildConfig'),
  getEmbeddedAppExtra: () => ({vegaAccountApiUrl: 'https://api.example.org'}),
}));
jest.mock('@dr.pogodin/react-native-fs', () => ({}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-crypto', () => {
  const nodeCrypto = require('node:crypto');
  return {
    CryptoDigestAlgorithm: {SHA256: 'SHA-256'},
    getRandomBytesAsync: async (count: number) => new Uint8Array(nodeCrypto.randomBytes(count)),
    digest: async (_alg: string, data: Uint8Array) => {
      const hash = nodeCrypto.createHash('sha256').update(Buffer.from(data)).digest();
      return hash.buffer.slice(hash.byteOffset, hash.byteOffset + hash.byteLength);
    },
    digestStringAsync: async (_alg: string, input: string) =>
      nodeCrypto.createHash('sha256').update(input, 'utf8').digest('hex'),
  };
});

jest.mock('react-native-mmkv-storage', () => {
  return {
    MMKVLoader: class {
      private id = 'default';
      withInstanceID(id: string) {
        this.id = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        const data = new Map<string, string>();
        return {
          getString: (k: string) => data.get(k),
          setString: (k: string, v: string) => {
            data.set(k, v);
          },
          getBool: (k: string) => (data.has(k) ? data.get(k) === 'true' : undefined),
          setBool: (k: string, v: boolean) => {
            data.set(k, String(v));
          },
          getInt: (k: string) => (data.has(k) ? Number(data.get(k)) : undefined),
          setInt: (k: string, v: number) => {
            data.set(k, String(v));
          },
          removeItem: (k: string) => {
            data.delete(k);
          },
          clearStore: () => {
            data.clear();
          },
          indexer: {
            hasKey: (k: string) => data.has(k),
            getKeys: async () => [...data.keys()],
          },
          __id: this.id,
        };
      }
    },
  };
});

import {
  accountFetch,
  compareSemver,
  normalizeServerUrl,
  setAccountFetchForTests,
  verifyAccountServer,
} from '../src/lib/account/apiClient';
import {
  computeS256Challenge,
  generateCodeVerifier,
  parsePkceCallbackUrl,
  parseQrActivationPayload,
  resolveSignInOrigin,
} from '../src/lib/account/authFlow';
import {
  buildAnimatedAvatarHtml,
  computeGravatarUrl,
  DICEBEAR_STYLE_OPTIONS,
  getDiceBearSvg,
  isAnimatedDiceBearStyle,
  parseDiceBearPresetId,
  PRESET_ICONS,
  sanitizeDiceBearSeed,
  validatePublicAvatarUrl,
} from '../src/lib/account/iconPresets';
import {parse as parseSvgXml} from 'react-native-svg';
import {
  accountScopeKey,
  clearAccountAuthStorage,
  getActiveAccountKey,
  getAccountSession,
  listSavedAccounts,
  removeAccountSession,
  saveAccountSession,
  setActiveAccountKey,
} from '../src/lib/account/secureStore';
import {PRESET_ICON_IDS} from '../src/lib/account/types';

afterEach(() => {
  setAccountFetchForTests(undefined);
  clearAccountAuthStorage();
});

describe('profile icon presets, URL validation, and Gravatar', () => {
  it('defines all 12 preset IDs matching @vega/sync-contract and generates valid static + animated DiceBear v11 SVGs', () => {
    expect(PRESET_ICONS).toHaveLength(12);
    expect(PRESET_ICONS.map(p => p.id)).toEqual([...PRESET_ICON_IDS]);
    expect(DICEBEAR_STYLE_OPTIONS).toHaveLength(14);
    expect(DICEBEAR_STYLE_OPTIONS.filter(s => s.animated)).toHaveLength(8);
    expect(parseDiceBearPresetId('vega-orbit')).toEqual({style: 'thumbs', seed: 'orbit'});
    expect(sanitizeDiceBearSeed('  <bad>/name!  ')).toBe('badname');
    for (const style of DICEBEAR_STYLE_OPTIONS) {
      const staticSvg = getDiceBearSvg(`${style.id}:vega-test`, {animated: false});
      expect(staticSvg).toMatch(/^<svg\b/);
      expect(staticSvg).not.toContain('<style>');
      expect(() => parseSvgXml(staticSvg)).not.toThrow();
      if (isAnimatedDiceBearStyle(style.id)) {
        const animSvg = getDiceBearSvg(`${style.id}:vega-test`, {
          animated: true,
          respectReducedMotion: false,
        });
        expect(animSvg).toContain('@keyframes');
        expect(animSvg).not.toContain('prefers-reduced-motion');
        const html = buildAnimatedAvatarHtml(animSvg);
        expect(html).toContain('border-radius:50%');
        expect(html).toContain(animSvg);
      }
    }
    for (const preset of PRESET_ICONS) {
      const svg = getDiceBearSvg(preset.id, {animated: false});
      expect(svg).toMatch(/^<svg\b/);
      expect(() => parseSvgXml(svg)).not.toThrow();
    }
  });

  it('accepts public HTTPS avatar URLs and rejects unsafe addresses', () => {
    expect(validatePublicAvatarUrl('https://cdn.example.com/u/a.png').ok).toBe(true);
    expect(validatePublicAvatarUrl('http://cdn.example.com/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://user:pass@cdn.example.com/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://localhost/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://127.0.0.1/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://192.168.1.5/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://10.0.0.1/a.png').ok).toBe(false);
    expect(validatePublicAvatarUrl('https://[::1]/a.png').ok).toBe(false);
  });

  it('derives Gravatar SHA-256 URL from normalized email without exposing raw email', async () => {
    const url = await computeGravatarUrl('  User@Example.COM ');
    expect(url).toMatch(/^https:\/\/gravatar\.com\/avatar\/[a-f0-9]{64}\?s=256&d=404$/);
    expect(url).not.toContain('example.com');
  });
});

describe('server verification, PKCE S256, QR parsing, and account isolation', () => {
  it('enforces HTTPS server URLs and checks minClientVersion compatibility', async () => {
    expect(normalizeServerUrl('http://evil.example', {allowLoopbackHttp: false}).ok).toBe(false);
    expect(normalizeServerUrl('http://127.0.0.1:8787', {allowLoopbackHttp: true}).ok).toBe(true);
    expect(compareSemver('6.0.1', '6.0.0')).toBeGreaterThan(0);
    expect(compareSemver('5.9.9', '6.0.0')).toBeLessThan(0);

    setAccountFetchForTests(async url => {
      if (url.endsWith('/v1/health')) {
        return new Response(
          JSON.stringify({ok: true, serverId: 'srv-1', apiVersion: 1, timeMs: Date.now()}),
          {status: 200},
        );
      }
      return new Response(
        JSON.stringify({
          serverId: 'srv-1',
          apiVersion: 1,
          minClientVersion: '7.0.0',
          features: {
            multiProfile: false,
            sealedSync: false,
            googleOAuth: false,
            appleOAuth: false,
            qrLogin: true,
            liveSync: true,
          },
          categories: ['settings'],
          presetIconIds: [...PRESET_ICON_IDS],
        }),
        {status: 200},
      );
    });

    const check = await verifyAccountServer('https://sync.example.com', '6.0.1');
    expect(check.compatible).toBe(false);
    expect(check.reason).toContain('7.0.0');
  });

  it('computes RFC 7636 PKCE S256 challenge and validates redirect callbacks', async () => {
    const verifier = await generateCodeVerifier();
    const challenge = await computeS256Challenge(verifier);
    expect(verifier.length).toBeGreaterThanOrEqual(43);
    expect(challenge).not.toContain('=');
    expect(challenge).not.toContain('+');
    expect(challenge).not.toContain('/');

    expect(
      parsePkceCallbackUrl(
        'vega://auth/callback?code=abc123&state=st_1',
        'vega://auth/callback',
        'st_1',
      ),
    ).toEqual({code: 'abc123'});

    expect(
      parsePkceCallbackUrl(
        'vega://auth/callback?code=abc123&state=wrong',
        'vega://auth/callback',
        'st_1',
      ),
    ).toBeNull();

    expect(
      parsePkceCallbackUrl(
        'vega://auth/callback-evil?code=abc123&state=st_1',
        'vega://auth/callback',
        'st_1',
      ),
    ).toBeNull();
  });

  it('keeps browser sign-in on the website of the chosen server', () => {
    const api = 'https://custom-api.example.com';
    const site = 'https://custom.example.com';
    expect(resolveSignInOrigin(api, site, 'https://vega-app.in')).toBe(site);
    expect(() => resolveSignInOrigin(api, undefined, 'https://vega-app.in')).toThrow('sign-in website');
    expect(() => resolveSignInOrigin(api, 'https://vega-app.in', 'https://vega-app.in')).toThrow();
    expect(() => resolveSignInOrigin(api, 'http://custom.example.com', 'https://vega-app.in')).toThrow();
  });

  it('parses QR activation URLs and raw codes safely', () => {
    expect(parseQrActivationPayload('https://vega-app.in/activate?code=ab12-cd34')).toEqual({
      userCode: 'AB12-CD34',
      origin: 'https://vega-app.in',
    });
    expect(parseQrActivationPayload('ab12cd34')).toEqual({
      userCode: 'AB12-CD34',
      origin: null,
    });
    expect(parseQrActivationPayload('invalid')).toBeNull();
    expect(parseQrActivationPayload('https://vega-app.in/unrelated?code=AB12-CD34')).toBeNull();
  });

  it('isolates saved accounts across servers and accounts', () => {
    const k1 = saveAccountSession({
      serverUrl: 'https://api-a.example.com',
      serverId: 'srv-a',
      webOrigin: 'https://web-a.example.com',
      accountId: 'acc-1',
      username: 'alice',
      primaryProfileId: 'prof-1',
      deviceId: 'dev-1',
      deviceName: 'Phone',
      platform: 'android',
      accessToken: 'tok-1',
      accessTokenExpiresAtMs: Date.now() + 60_000,
      refreshToken: 'ref-1',
      refreshTokenExpiresAtMs: Date.now() + 600_000,
    });
    const k2 = saveAccountSession({
      serverUrl: 'https://api-b.example.com',
      serverId: 'srv-b',
      webOrigin: 'https://web-b.example.com',
      accountId: 'acc-1',
      username: 'alice-selfhost',
      primaryProfileId: 'prof-2',
      deviceId: 'dev-2',
      deviceName: 'Phone',
      platform: 'android',
      accessToken: 'tok-2',
      accessTokenExpiresAtMs: Date.now() + 60_000,
      refreshToken: 'ref-2',
      refreshTokenExpiresAtMs: Date.now() + 600_000,
    });

    expect(k1).not.toBe(k2);
    expect(k1).toBe(accountScopeKey('srv-a', 'acc-1'));
    expect(listSavedAccounts()).toHaveLength(2);
    setActiveAccountKey(k1);
    expect(getActiveAccountKey()).toBe(k1);
    removeAccountSession(k1);
    expect(getActiveAccountKey()).toBe(k2);
  });
});

it('ignores late token refreshes from a replaced sign-in and rejects cross-host ID collisions', async () => {
  const session = {
    serverUrl: 'https://one.example.com', serverId: 'one', webOrigin: 'https://www.example.com',
    accountId: 'user', username: 'alice', primaryProfileId: 'profile', deviceId: 'old-device',
    deviceName: 'Phone', platform: 'android' as const, accessToken: 'old-access',
    accessTokenExpiresAtMs: 0, refreshToken: 'old-refresh', refreshTokenExpiresAtMs: Date.now() + 600000,
  };
  const key = saveAccountSession(session);
  let deliver!: (response: Response) => void;
  setAccountFetchForTests(() => new Promise<Response>(resolve => {deliver = resolve;}));
  const request = accountFetch('/me', {scopeKey: key});
  saveAccountSession({...session, deviceId: 'new-device', refreshToken: 'new-refresh'});
  deliver(new Response(JSON.stringify({...session, refreshToken: 'late-refresh'}), {status: 200}));
  await expect(request).rejects.toMatchObject({code: 'session_changed'});
  expect(getAccountSession(key)?.refreshToken).toBe('new-refresh');
  removeAccountSession(key);
  expect(() => saveAccountSession({...session, serverUrl: 'https://two.example.com'})).toThrow('another server URL');
});
