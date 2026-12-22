import type {SQLiteDatabase} from 'expo-sqlite';
import type {SyncedHistory} from './manifest';

export interface BaselineHistoryRow {
  provider: string;
  id: string;
  title: string;
  updatedAt: number;
  positionMs: number | null;
  durationMs: number | null;
  progressOnly: number;
}

export type HistoryCursor = Pick<
  BaselineHistoryRow,
  'provider' | 'id' | 'updatedAt'
>;

function milliseconds(seconds?: number): number | null {
  const value = Math.round((seconds ?? NaN) * 1000);
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function projectHistoryBaseline(
  entries: Iterable<SyncedHistory>,
  clearedAt: number,
): BaselineHistoryRow[] {
  const rows: BaselineHistoryRow[] = [];
  for (const entry of entries) {
    if (
      !entry ||
      typeof entry.id !== 'string' ||
      !entry.id ||
      typeof entry.title !== 'string' ||
      !entry.title.trim() ||
      !Number.isSafeInteger(entry.updatedAt) ||
      entry.updatedAt < 0
    ) {
      continue;
    }
    const progressCleared = clearedAt > 0 && entry.updatedAt <= clearedAt;
    const progressOnly = entry.duration === 1;
    if (progressOnly && progressCleared) continue;
    rows.push({
      provider: typeof entry.provider === 'string' ? entry.provider : '',
      id: entry.id,
      title: entry.title,
      updatedAt: entry.updatedAt,
      positionMs: progressCleared
        ? null
        : milliseconds(entry.progress ?? entry.currentTime),
      durationMs: progressCleared ? null : milliseconds(entry.duration),
      progressOnly: Number(progressOnly),
    });
  }
  return rows;
}

const PAGE_SIZE = 250;
const SCHEMA = `
  CREATE TABLE history_baseline (
    provider TEXT NOT NULL,
    id TEXT NOT NULL,
    title TEXT NOT NULL,
    updated_at INTEGER NOT NULL CHECK(updated_at >= 0),
    position_ms INTEGER CHECK(position_ms >= 0),
    duration_ms INTEGER CHECK(duration_ms >= 0),
    progress_only INTEGER NOT NULL CHECK(progress_only IN (0, 1)),
    PRIMARY KEY (provider, id)
  ) WITHOUT ROWID;
  CREATE INDEX history_baseline_recency ON history_baseline(updated_at DESC, provider DESC, id DESC);
  PRAGMA user_version = 1;
`;

const UPSERT = `
  INSERT INTO history_baseline VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(provider, id) DO UPDATE SET title = excluded.title,
    updated_at = excluded.updated_at, position_ms = excluded.position_ms,
    duration_ms = excluded.duration_ms, progress_only = excluded.progress_only
  WHERE excluded.updated_at >= history_baseline.updated_at
`;

async function withDatabase<T>(
  operation: (db: SQLiteDatabase) => Promise<T>,
): Promise<T> {
  const {openDatabaseAsync} =
    require('expo-sqlite') as typeof import('expo-sqlite');
  const db = await openDatabaseAsync('sync-history-baseline.sqlite', {
    useNewConnection: true,
  });
  try {
    await db.execAsync('PRAGMA busy_timeout = 5000');
    return await operation(db);
  } finally {
    await db.closeAsync();
  }
}

async function initialize(db: SQLiteDatabase): Promise<void> {
  const version = await db.getFirstAsync<{user_version: number}>(
    'PRAGMA user_version',
  );
  if (version?.user_version === 0) {
    await db.execAsync(SCHEMA);
  } else if (version?.user_version !== 1) {
    throw new Error('Unsupported sync history baseline version');
  }
}

export async function replaceHistoryBaseline(
  rows: BaselineHistoryRow[],
): Promise<number> {
  return withDatabase(async db => {
    await db.execAsync('BEGIN IMMEDIATE');
    try {
      await initialize(db);
      await db.runAsync('DELETE FROM history_baseline');
      const insert = await db.prepareAsync(UPSERT);
      try {
        for (const row of rows) {
          await insert.executeAsync(
            row.provider,
            row.id,
            row.title,
            row.updatedAt,
            row.positionMs,
            row.durationMs,
            row.progressOnly,
          );
        }
      } finally {
        await insert.finalizeAsync();
      }
      const result = await db.getFirstAsync<{count: number}>(
        'SELECT count(*) AS count FROM history_baseline',
      );
      if (!result) throw new Error('Could not count staged history');
      await db.execAsync('COMMIT');
      return result.count;
    } catch (error) {
      await db.execAsync('ROLLBACK');
      throw error;
    }
  });
}

export async function readHistoryBaselinePage(
  after?: HistoryCursor,
): Promise<BaselineHistoryRow[]> {
  return withDatabase(async db => {
    const version = await db.getFirstAsync<{user_version: number}>(
      'PRAGMA user_version',
    );
    if (version?.user_version === 0) return [];
    if (version?.user_version !== 1)
      throw new Error('Unsupported sync history baseline version');

    const filter = after ? 'WHERE (updated_at, provider, id) < (?, ?, ?)' : '';
    const bounds = after
      ? [after.updatedAt, after.provider, after.id, PAGE_SIZE]
      : [PAGE_SIZE];
    return db.getAllAsync<BaselineHistoryRow>(
      `SELECT provider, id, title, updated_at AS updatedAt, position_ms AS positionMs,
              duration_ms AS durationMs, progress_only AS progressOnly
        FROM history_baseline ${filter}
        ORDER BY updated_at DESC, provider DESC, id DESC LIMIT ?`,
      bounds,
    );
  });
}
