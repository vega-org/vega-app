import {decode, encode} from '@msgpack/msgpack';
import {fromByteArray, toByteArray} from 'base64-js';
import {VEGA_SYNC_SCHEMA_VERSION, type VegaSyncManifest} from './manifest';

// Keep the snapshot layout compatible with desktop's sync_manifest.rs.
const schema = `
  CREATE TABLE snapshot (
    device_id TEXT NOT NULL,
    revision INTEGER NOT NULL,
    generated_at INTEGER NOT NULL,
    progress_cleared_at INTEGER
  );
  CREATE TABLE records (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    payload BLOB NOT NULL,
    PRIMARY KEY (kind, id)
  ) WITHOUT ROWID;
  PRAGMA user_version = 1;
`;
const kinds = ['downloads', 'history', 'watchlist', 'collections', 'tombstones'] as const;

export async function encodeSyncSnapshot(manifest: VegaSyncManifest): Promise<string> {
  const {openDatabaseAsync} = require('expo-sqlite') as typeof import('expo-sqlite');
  const db = await openDatabaseAsync(':memory:', {useNewConnection: true});
  try {
    await db.withTransactionAsync(async () => {
      await db.execAsync(schema);
      await db.runAsync(
        'INSERT INTO snapshot VALUES (?, ?, ?, ?)',
        manifest.deviceId,
        manifest.revision,
        manifest.generatedAt,
        manifest.progressClearedAt ?? null,
      );
      const insert = await db.prepareAsync('INSERT INTO records VALUES (?, ?, ?)');
      try {
        for (const kind of kinds) {
          for (const [id, item] of Object.entries(manifest[kind] ?? {})) {
            await insert.executeAsync(kind, id, encode(item, {ignoreUndefined: true}));
          }
        }
      } finally {
        await insert.finalizeAsync();
      }
    });
    return fromByteArray(await db.serializeAsync());
  } finally {
    await db.closeAsync();
  }
}

export async function decodeSyncSnapshot(content: string): Promise<VegaSyncManifest> {
  const {deserializeDatabaseAsync} = require('expo-sqlite') as typeof import('expo-sqlite');
  const db = await deserializeDatabaseAsync(toByteArray(content), {useNewConnection: true});
  try {
    await db.execAsync('PRAGMA trusted_schema = OFF; PRAGMA query_only = ON;');
    const version = await db.getFirstAsync<{user_version: number}>('PRAGMA user_version');
    if (version?.user_version !== 1) {
      throw new Error('Unsupported Vega sync snapshot version');
    }
    const header = await db.getFirstAsync<{
      deviceId: string;
      revision: number;
      generatedAt: number;
      progressClearedAt: number | null;
    }>(`SELECT device_id AS deviceId, revision, generated_at AS generatedAt,
      progress_cleared_at AS progressClearedAt FROM snapshot`);
    if (!header || typeof header.deviceId !== 'string' || !header.deviceId ||
      !Number.isSafeInteger(header.revision) || !Number.isSafeInteger(header.generatedAt)) {
      throw new Error('Invalid Vega sync snapshot header');
    }
    const groups = new Map<string, Map<string, unknown>>(kinds.map(kind => [kind, new Map()]));
    for await (const row of db.getEachAsync<{kind: string; id: string; payload: Uint8Array}>(
      'SELECT kind, id, payload FROM records',
    )) {
      groups.get(row.kind)?.set(row.id, decode(row.payload));
    }
    return {
      ...header,
      progressClearedAt: header.progressClearedAt ?? undefined,
      schemaVersion: VEGA_SYNC_SCHEMA_VERSION,
      ...Object.fromEntries(Array.from(groups, ([kind, rows]) => [kind, Object.fromEntries(rows)])),
    } as VegaSyncManifest;
  } finally {
    await db.closeAsync();
  }
}
