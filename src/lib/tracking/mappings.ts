import type {SQLiteDatabase} from 'expo-sqlite';
import {read, write} from './storage';
import type {Content, Episode, Match} from './types';

const cdn = 'https://cdn.jsdelivr.net/gh/vega-org/vega-app@';
const cacheKey = 'anime-index-v1';
const day = 86400000;
type Manifest = {schema: number; sha256: string; bytes: number; unpacked: number; rows: number; commit?: string};
type Cache = Manifest & {checked: number};
let db: SQLiteDatabase | undefined;
let task: Promise<void> | undefined;
let generation = 0;
let lastAttempt = 0;
export const mappingCache = () => read<Cache>(cacheKey);
export const mappingEnabled = () => read<boolean>('anime-mapping') !== false;
export const mappingUpdates = () => read<boolean>('anime-mapping-updates') !== false;
const connected = () => !!(read('anilist:session') || read('myanimelist:session'));

export function validateManifest(data: Manifest) {
  if (data?.schema !== 1 || !/^[a-f0-9]{64}$/.test(data.sha256) ||
    (data.commit !== undefined && !/^[a-f0-9]{40}$/.test(data.commit)) ||
    !Number.isSafeInteger(data.bytes) || data.bytes <= 0 || data.bytes > 2000000 ||
    !Number.isSafeInteger(data.unpacked) || data.unpacked <= 0 || data.unpacked > 8000000 ||
    !Number.isSafeInteger(data.rows) || data.rows < 30000) {
    throw new Error('Invalid anime mapping manifest.');
  }
  return data;
}

function file(hash: string) {
  const {File, Paths} = require('expo-file-system') as typeof import('expo-file-system');
  return new File(Paths.document, 'anime-' + hash + '.sqlite.gz');
}

async function open(bytes: Uint8Array, meta: Manifest) {
  const crypto = require('expo-crypto') as typeof import('expo-crypto');
  if (bytes.length !== meta.bytes) throw new Error('Incomplete mapping download.');
  const digest = await crypto.digest(crypto.CryptoDigestAlgorithm.SHA256, bytes);
  const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  if (hash !== meta.sha256) throw new Error('Mapping checksum mismatch.');
  const {gunzipSync} = require('fflate') as typeof import('fflate');
  const raw = gunzipSync(bytes, {out: new Uint8Array(meta.unpacked)});
  const sqlite = require('expo-sqlite') as typeof import('expo-sqlite');
  const next = await sqlite.deserializeDatabaseAsync(raw, {useNewConnection: true});
  try {
    await next.execAsync('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    const version = await next.getFirstAsync<{user_version: number}>('PRAGMA user_version');
    const count = await next.getFirstAsync<{n: number}>('SELECT count(*) AS n FROM mappings');
    const check = await next.getFirstAsync<{quick_check: string}>('PRAGMA quick_check');
    if (version?.user_version !== 1 || count?.n !== meta.rows || check?.quick_check !== 'ok') {
      throw new Error('Invalid mapping database.');
    }
    return next;
  } catch (error) {
    await next.closeAsync();
    throw error;
  }
}

async function download(path: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(cdn + path, {signal: controller.signal});
    if (!response.ok) throw new Error('Mapping download failed (' + response.status + ').');
    return new Uint8Array(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
  }
}

async function refresh(force: boolean, token: number) {
  const cached = mappingCache();
  if (!db && cached) {
    try {
      validateManifest(cached);
      const loaded = await open(await file(cached.sha256).bytes(), cached);
      if (generation !== token) return loaded.closeAsync();
      db = loaded;
      write('anime-index-ready', cached.sha256);
    } catch {
      // Missing or damaged file. Retry the download even if its version is unchanged.
    }
  }
  if (token !== generation || !connected() || !mappingEnabled()) return;
  const now = Date.now();
  if (!force && (!mappingUpdates() || now - lastAttempt < 3600000 ||
    (db && cached && now - cached.checked < day))) return;
  lastAttempt = now;
  const {strFromU8} = require('fflate') as typeof import('fflate');
  // The scheduled job publishes to the unprotected `mappings` branch. Older data on main is the fallback.
  const manifest = await download('mappings/mappings/manifest.json')
    .catch(() => download('main/mappings/manifest.json'));
  const meta = validateManifest(JSON.parse(strFromU8(manifest)));
  if (generation !== token || !connected() || !mappingEnabled()) return;
  if (db && meta.sha256 === cached?.sha256) {
    write(cacheKey, {...meta, checked: now});
    return;
  }
  const bytes = await download((meta.commit ?? 'main') + '/mappings/anime.sqlite.gz');
  const next = await open(bytes, meta);
  if (token !== generation || !connected() || !mappingEnabled()) return next.closeAsync();
  const previous = db;
  try {
    file(meta.sha256).write(bytes);
    db = next;
    write(cacheKey, {...meta, checked: now});
  } catch (error) {
    db = previous;
    await next.closeAsync();
    throw error;
  }
  await previous?.closeAsync();
  if (cached && /^[a-f0-9]{64}$/.test(cached.sha256) && cached.sha256 !== meta.sha256) {
    const old = file(cached.sha256);
    if (old.exists) old.delete();
  }
}

export async function refreshMappings(force = false): Promise<void> {
  if (!connected() || !mappingEnabled()) return Promise.resolve();
  task ??= refresh(force, generation).finally(() => { task = undefined; });
  return task;
}

export function clearMappings() {
  generation++;
  const cached = mappingCache();
  db?.closeSync();
  db = undefined;
  lastAttempt = Date.now();
  write(cacheKey, undefined);
  if (cached && /^[a-f0-9]{64}$/.test(cached.sha256)) {
    const old = file(cached.sha256);
    if (old.exists) old.delete();
  }
}

type Row = {service: string; target: number; input: string; output: string};
type Mapping = {id: string; episode: number; review: boolean};
const interval = (range: string) => {
  const [start, end] = range.split('-');
  return [Number(start), end === undefined ? Number(start) : end === '' ? Infinity : Number(end)];
};

export function convertEpisode(rows: Row[], service: string, number: number): Mapping | undefined {
  const results: Mapping[] = [];
  for (const row of rows) {
    if (row.service !== service) continue;
    const [start, end] = interval(row.input);
    if (number < start || number > end) continue;
    const [ranges, ratioText] = row.output.split('|');
    const ratio = Number(ratioText ?? 1);
    if (!Number.isSafeInteger(ratio) || !ratio) continue;
    let offset = ratio > 0 ? (number - start + 1) * ratio - 1 : Math.floor((number - start) / -ratio);
    for (const segment of ranges.split(',')) {
      const [first, last] = interval(segment);
      if (first + offset <= last) {
        results.push({id: String(row.target), episode: first + offset, review: ratio !== 1});
        break;
      }
      offset -= last - first + 1;
    }
  }
  return results.length === 1 ? results[0] : undefined;
}

function source(content: Content) {
  const imdb = content.imdbId?.trim();
  const tmdb = content.tmdbId || (imdb && read<number>('anime-tmdb:' + content.kind + ':' + imdb));
  if (tmdb && /^\d+$/.test(String(tmdb))) return ['tmdb', String(tmdb)];
  if (imdb && /^tt\d+$/.test(imdb)) return ['imdb', imdb];
}

export async function resolveAnimeImdb(content: Content) {
  const imdb = content.imdbId?.trim();
  if (!connected() || !mappingEnabled() || !imdb || source(content)?.[0] !== 'imdb' || content.kind !== 'series') return;
  const {getOptionalTmdbApiKey} = require('../feed/tmdbCatalogApi') as typeof import('../feed/tmdbCatalogApi');
  const key = getOptionalTmdbApiKey();
  if (!key) return;
  const result = await fetch('https://api.themoviedb.org/3/find/' + imdb +
    '?external_source=imdb_id&api_key=' + encodeURIComponent(key));
  if (!result.ok) return;
  const {tv_results: shows} = await result.json();
  if (shows?.length === 1 && Number.isSafeInteger(shows[0].id)) write('anime-tmdb:series:' + imdb, shows[0].id);
}

export async function mappedTmdbId(
  service: 'myanimelist' | 'anilist',
  remoteId: string,
  kind: 'movie' | 'series',
): Promise<number | undefined> {
  if (!db || !mappingEnabled() || !connected() || !/^\d+$/.test(remoteId)) return;
  const scope = kind === 'movie' ? 'season=-1' : 'season>=0';
  const rows = await db.getAllAsync<{source: string}>(
    "SELECT DISTINCT source FROM mappings WHERE db='tmdb' AND service=? AND target=? AND " +
      scope + ' LIMIT 2',
    [service === 'myanimelist' ? 'mal' : service, Number(remoteId)],
  );
  const id = rows.length === 1 ? Number(rows[0].source) : 0;
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function mappedAnime(content: Content) {
  if (!db || !mappingEnabled() || !connected()) return false;
  const ids = source(content);
  if (!ids) return false;
  const scope = content.kind === 'movie' ? 'season=-1' : 'season>=0';
  return !!db.getFirstSync('SELECT 1 FROM mappings WHERE db=? AND source=? AND ' + scope + ' LIMIT 1', ids);
}

export function mappedEpisodes(content: Content, episode?: Episode) {
  if (!db || !mappingEnabled() || !connected()) return;
  const ids = source(content);
  const movie = content.kind === 'movie';
  if (!ids || (!movie && !episode)) return;
  const rows = db.getAllSync<Row>('SELECT service,target,input,output FROM mappings WHERE db=? AND source=? AND season=?',
    [...ids, movie ? -1 : episode!.season]);
  const number = movie ? 1 : episode!.episode;
  const result: Record<string, Mapping | undefined> = {
    anilist: convertEpisode(rows, 'anilist', number),
    myanimelist: convertEpisode(rows, 'mal', number),
  };
  return result;
}

export function belongsToShow(content: Content, service: string, id: string) {
  const ids = source(content);
  if (!db || !ids || content.kind !== 'series') return false;
  return !!db.getFirstSync(
    'SELECT 1 FROM mappings WHERE db=? AND source=? AND season>=0 AND service=? AND target=? LIMIT 1',
    [...ids, service === 'myanimelist' ? 'mal' : service, Number(id)]);
}

export function mappedMatch(content: Content, mapping: Mapping): Match {
  return {id: mapping.id, title: content.title + ' (#' + mapping.id + ')', kind: content.kind};
}
