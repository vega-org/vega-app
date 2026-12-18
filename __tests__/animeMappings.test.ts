import {afterEach, expect, it, jest} from '@jest/globals';
import {createHash} from 'node:crypto';
import {gzipSync} from 'fflate';
import {clearMappings, convertEpisode, mappedAnime, mappedEpisodes, mappingCache, refreshMappings} from '../src/lib/tracking/mappings';
import {read, write} from '../src/lib/tracking/storage';

const mockStorage = new Map<string, unknown>();
const mockFiles = new Map<string, Uint8Array>();
const mockOpen = jest.fn(async () => ({
  closeAsync: async () => {}, closeSync: () => {}, execAsync: async () => {},
  getFirstAsync: async () => ({user_version: 1, n: 44075, quick_check: 'ok'}),
  getFirstSync: () => ({ok: true}),
  getAllSync: () => [{service: 'mal', target: 38524, input: '13-22', output: '1-10'}],
}));
jest.mock('../src/lib/tracking/storage', () => ({
  read: (key: string) => mockStorage.get(key),
  write: (key: string, value: unknown) => mockStorage.set(key, value),
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: {SHA256: 'sha256'},
  digest: async (_algo: string, data: Uint8Array) => require('node:crypto').createHash('sha256').update(data).digest(),
}));
jest.mock('expo-file-system', () => ({
  Paths: {document: 'test'},
  File: class {
    name: string;
    constructor(_dir: string, path: string) { this.name = path; }
    get exists() { return mockFiles.has(this.name); }
    write(bytes: Uint8Array) { mockFiles.set(this.name, bytes); }
    delete() { mockFiles.delete(this.name); }
    async bytes() { return mockFiles.get(this.name); }
  },
}));
jest.mock('expo-sqlite', () => ({deserializeDatabaseAsync: () => mockOpen()}));

const original = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = original;
  clearMappings();
  mockStorage.clear();
});

it('converts split seasons, gaps, open ranges and ratios, rejecting overlapping matches', () => {
  const row = {service: 'mal', target: 38524, input: '13-22', output: '1-10'};
  expect(convertEpisode([row], 'mal', 15)).toEqual({id: '38524', episode: 3, review: false});
  expect(convertEpisode([row], 'mal', 23)).toBeUndefined();
  expect(convertEpisode([row, row], 'mal', 14)).toBeUndefined();
  expect(convertEpisode([{...row, input: '1-', output: '1-6,8-'}], 'mal', 7)?.episode).toBe(8);
  expect(convertEpisode([{...row, output: '1-20|2'}], 'mal', 14)).toMatchObject({episode: 4, review: true});
  expect(convertEpisode([{...row, output: '1-5|-2'}], 'mal', 16)).toMatchObject({episode: 2, review: true});
});

it('verifies pinned downloads, throttles checks, keeps the good cache on failure and clears it', async () => {
  const raw = new Uint8Array([1, 2, 3]);
  const bytes = gzipSync(raw);
  const manifest = {schema: 1, commit: 'a'.repeat(40), rows: 44075, bytes: bytes.length,
    unpacked: raw.length, sha256: createHash('sha256').update(bytes).digest('hex')};
  const response = (value: Uint8Array) => ({ok: true, arrayBuffer: async () => value.buffer} as Response);
  const fetchMock = jest.fn<typeof fetch>().mockImplementation(async url => String(url).endsWith('manifest.json')
    ? response(Uint8Array.from(Buffer.from(JSON.stringify(manifest)))) : response(bytes));
  globalThis.fetch = fetchMock;
  await refreshMappings(true);
  expect(fetchMock).not.toHaveBeenCalled();
  write('anilist:session', {name: 'viewer'});
  await refreshMappings(true);
  expect(fetchMock.mock.calls[1][0]).toContain('@' + manifest.commit + '/mappings/anime.sqlite.gz');
  const content = {kind: 'series' as const, title: 'Attack on Titan', tmdbId: 1429, link: 'show', provider: 'test'};
  expect(mappedEpisodes(content, {season: 3, episode: 15})?.myanimelist?.episode).toBe(3);
  await refreshMappings();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  await refreshMappings(true);
  expect(fetchMock).toHaveBeenCalledTimes(3);
  const previous = mappingCache();
  manifest.sha256 = 'b'.repeat(64);
  await expect(refreshMappings(true)).rejects.toThrow('checksum');
  expect(mockOpen).toHaveBeenCalledTimes(1);
  expect(mappingCache()).toEqual(previous);
  expect(mockFiles.size).toBe(1);
  expect(mappedAnime(content)).toBe(true);
  clearMappings();
  expect(mockFiles.size).toBe(0);
  expect(read('anime-index-v1')).toBeUndefined();
  expect(mappedAnime(content)).toBe(false);
});
