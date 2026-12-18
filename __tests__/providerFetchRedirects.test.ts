import {beforeEach, describe, expect, it, jest} from '@jest/globals';

const mockNativeFetch = jest.fn<(url: string, options: any) => Promise<any>>();

jest.mock('react-native', () => ({
  Platform: {OS: 'android'},
  NativeModules: {
    ProviderHttpModule: {
      fetch: (url: string, options: any) => mockNativeFetch(url, options),
      cancel: (id: string) => mockNativeCancel(id),
    },
  },
}));

jest.mock('../src/lib/sandbox/rateLimiter', () => ({
  providerRateLimiter: {
    acquire: jest.fn(async () => jest.fn()),
  },
}));

const mockNativeCancel = jest.fn();

jest.mock('react-native-mmkv-storage', () => {
  const mockStorageMap = new Map<string, unknown>();
  return {
    mockStorageMap,
    MMKVLoader: class {
      private instanceId = 'default';

      withInstanceID(instanceId: string) {
        this.instanceId = instanceId;
        return this;
      }

      initialize() {
        const prefix = `${this.instanceId}::`;
        return {
          clearStore: () => mockStorageMap.clear(),
          getString: (key: string) => mockStorageMap.get(prefix + key),
          setString: (key: string, value: string) =>
            mockStorageMap.set(prefix + key, value),
          removeItem: (key: string) => mockStorageMap.delete(prefix + key),
          getBool: jest.fn(),
          getInt: (key: string) => mockStorageMap.get(prefix + key),
          setBool: jest.fn(),
          setInt: (key: string, value: number) =>
            mockStorageMap.set(prefix + key, value),
        };
      }
    },
  };
});
const {mockStorageMap} = jest.requireMock('react-native-mmkv-storage') as {
  mockStorageMap: Map<string, unknown>;
};

import {providerFetch} from '../src/lib/sandbox/providerFetch';
import {storeSetCookies} from '../src/lib/sandbox/providerCookieJar';

const redirectTo = (url: string, location: string, status = 302) => ({
  status,
  statusText: 'Found',
  url,
  headers: [['Location', location]],
  bodyBase64: '',
  cookies: [],
});

const ok = (url: string) => ({
  status: 200,
  statusText: 'OK',
  url,
  headers: [],
  bodyBase64: '',
  cookies: [],
});

const getRequest = {
  method: 'GET',
  headers: [] as Array<[string, string]>,
  body: {kind: 'none' as const},
};

const calledUrls = () => mockNativeFetch.mock.calls.map(call => call[0]);
const calledOptions = (index: number) => mockNativeFetch.mock.calls[index][1];

describe('providerFetch redirects (android)', () => {
  beforeEach(() => {
    mockStorageMap.clear();
    mockNativeFetch.mockReset();
    mockNativeCancel.mockReset();
  });

  it('cancels the native call and ignores its late redirect and cookies', async () => {
    let resolve!: (value: unknown) => void;
    mockNativeFetch.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const controller = new AbortController();
    const request = providerFetch('alice', 'https://a.example/', getRequest, controller.signal);
    const rejection = expect(request).rejects.toMatchObject({name: 'AbortError'});
    await Promise.resolve(); await Promise.resolve();
    const id = calledOptions(0).requestId;
    controller.abort();
    expect(mockNativeCancel).toHaveBeenCalledWith(id);
    resolve({...redirectTo('https://a.example/', 'https://cdn.example/'), cookies: [['https://a.example/', 'session=obsolete']]});
    await rejection;
    expect(calledUrls()).toEqual(['https://a.example/']);
    expect(mockStorageMap.size).toBe(0);
  });

  it('never lets native follow redirects itself', async () => {
    mockNativeFetch.mockResolvedValueOnce(ok('https://a.example/'));

    await providerFetch('alice', 'https://a.example/', getRequest);

    expect(calledOptions(0).redirect).toBe('manual');
  });

  it('refuses a redirect hop into the local network', async () => {
    mockNativeFetch.mockResolvedValueOnce(
      redirectTo('https://a.example/', 'http://127.0.0.1:8080/admin'),
    );
    mockNativeFetch.mockResolvedValue(ok('https://cdn.example/'));

    await expect(
      providerFetch('alice', 'https://a.example/', getRequest),
    ).rejects.toThrow('blocked host');
    expect(calledUrls()).toEqual(['https://a.example/']);
  });

  it('refuses a private hop even when the chain ends on a public host', async () => {
    mockNativeFetch
      .mockResolvedValueOnce(
        redirectTo('https://a.example/', 'http://192.168.1.1/reboot'),
      )
      .mockResolvedValueOnce(
        redirectTo('http://192.168.1.1/reboot', 'https://b.example/'),
      )
      .mockResolvedValueOnce(ok('https://b.example/'));

    await expect(
      providerFetch('alice', 'https://a.example/', getRequest),
    ).rejects.toThrow('blocked host');
    expect(calledUrls()).not.toContain('http://192.168.1.1/reboot');
  });

  it('follows public redirects, resolving relative locations', async () => {
    mockNativeFetch
      .mockResolvedValueOnce(redirectTo('https://a.example/x/', '../y'))
      .mockResolvedValueOnce(
        redirectTo('https://a.example/y', 'https://b.example/z', 301),
      )
      .mockResolvedValueOnce(ok('https://b.example/z'));

    const res = await providerFetch(
      'alice',
      'https://a.example/x/',
      getRequest,
    );

    expect(calledUrls()).toEqual([
      'https://a.example/x/',
      'https://a.example/y',
      'https://b.example/z',
    ]);
    expect(res.status).toBe(200);
    expect(res.url).toBe('https://b.example/z');
  });

  it('returns the redirect untouched when the provider asked for manual', async () => {
    mockNativeFetch.mockResolvedValueOnce(
      redirectTo('https://a.example/', 'http://127.0.0.1/'),
    );

    const res = await providerFetch('alice', 'https://a.example/', {
      ...getRequest,
      redirect: 'manual',
    });

    expect(res.status).toBe(302);
    expect(calledUrls()).toEqual(['https://a.example/']);
  });

  it('turns POST into GET on 302 and keeps it on 307', async () => {
    mockNativeFetch
      .mockResolvedValueOnce(redirectTo('https://a.example/', '/b', 307))
      .mockResolvedValueOnce(redirectTo('https://a.example/b', '/c', 302))
      .mockResolvedValueOnce(ok('https://a.example/c'));

    await providerFetch('alice', 'https://a.example/', {
      method: 'POST',
      headers: [],
      body: {kind: 'text', value: 'q=1'},
    });

    expect(calledOptions(1).method).toBe('POST');
    expect(calledOptions(1).bodyText).toBe('q=1');
    expect(calledOptions(2).method).toBe('GET');
    expect(calledOptions(2).bodyText).toBeUndefined();
  });

  it('sends jar cookies for each hop host only', async () => {
    storeSetCookies('alice', 'https://a.example/', ['a=1']);
    storeSetCookies('alice', 'https://b.example/', ['b=2']);
    mockNativeFetch
      .mockResolvedValueOnce(
        redirectTo('https://a.example/', 'https://b.example/'),
      )
      .mockResolvedValueOnce(ok('https://b.example/'));

    await providerFetch('alice', 'https://a.example/', getRequest);

    const cookieOf = (index: number) =>
      (calledOptions(index).headers as Array<[string, string]>).find(
        ([key]) => key.toLowerCase() === 'cookie',
      )?.[1];
    expect(cookieOf(0)).toBe('a=1');
    expect(cookieOf(1)).toBe('b=2');
  });

  it('gives up after too many redirects', async () => {
    mockNativeFetch.mockImplementation(async (url: string) =>
      redirectTo(url, url + 'x'),
    );

    await expect(
      providerFetch('alice', 'https://a.example/', getRequest),
    ).rejects.toThrow('Too many');
    expect(mockNativeFetch.mock.calls.length).toBe(11);
  });

  it('keeps each mirror selection through concurrent same-host redirects', async () => {
    let finishFirst!: (response: any) => void;
    mockNativeFetch.mockImplementation(async (url: string) => {
      if (url.endsWith('/nf')) return new Promise(resolve => { finishFirst = resolve; });
      return ok(url);
    });
    const nf = providerFetch('alice', 'https://mirror.example/nf', {
      ...getRequest, headers: [['Cookie', 't_hash_t=verified; ott=nf']],
    });
    // Let the first request enter native before the second updates the jar.
    await Promise.resolve();
    await providerFetch('alice', 'https://mirror.example/pv', {
      ...getRequest, headers: [['Cookie', 't_hash_t=verified; ott=pv']],
    });
    finishFirst(redirectTo('https://mirror.example/nf', '/home'));
    await nf;
    const cookie = calledOptions(2).headers.find(([key]: [string, string]) => key === 'Cookie')[1];
    expect(cookie).toContain('ott=nf');
    expect(cookie).not.toContain('ott=pv');
  });

  it('applies the redirect response cookie rotation and deletion', async () => {
    mockNativeFetch.mockResolvedValueOnce({
      ...redirectTo('https://mirror.example/', '/home'),
      cookies: [
        ['https://mirror.example/', 't_hash_t=new; Path=/'],
        ['https://mirror.example/', 'temporary=; Max-Age=0'],
      ],
    }).mockResolvedValueOnce(ok('https://mirror.example/home'));
    await providerFetch('alice', 'https://mirror.example/', {
      ...getRequest, headers: [['Cookie', 't_hash_t=old; temporary=1; ott=dp']],
    });
    const cookie = calledOptions(1).headers.find(([key]: [string, string]) => key === 'Cookie')[1];
    expect(cookie).toContain('t_hash_t=new');
    expect(cookie).toContain('ott=dp');
    expect(cookie).not.toContain('temporary=');
  });
});
