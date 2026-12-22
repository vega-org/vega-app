import {hlcReceive} from './hlc';
import {loadHlcState, saveHlcState, type SqliteDriver} from './schema';
import {
  applyAssetDelete,
  applyAssetUpsert,
  applyCollectionDelete,
  applyCollectionUpsert,
  applyFeedCatalogDelete,
  applyFeedCatalogUpsert,
  applyFeedSettingsUpsert,
  applyHistoryDelete,
  applyHistoryUpsert,
  applyMembershipDelete,
  applyMembershipUpsert,
  applyProgressClear,
  applyProgressUpsert,
  applyProviderStateUpsert,
  applyRawDeletion,
  applyWatchlistDelete,
  applyWatchlistUpsert,
  isForbiddenLocal,
  type ApplyOutcome,
} from './sqliteMutations';
import type {
  ApplyBatchResult,
  AssetInput,
  ClearMarkerInput,
  CollectionInput,
  FeedCatalogInput,
  FeedSettingsInput,
  HistoryInput,
  MembershipInput,
  ProgressInput,
  ProviderStateInput,
  SyncChange,
  WatchlistInput,
} from './types';

interface DeletePayload {
  deletedAtMs?: number;
  watchlistLink?: string;
  collectionId?: string;
}

function matchesCategory(category: string, kind: string): boolean {
  switch (category) {
    case 'history': return ['history', 'progress', 'clear_marker'].includes(kind);
    case 'watchlist': return ['watchlist', 'collection', 'membership'].includes(kind);
    case 'assets': return kind === 'asset';
    case 'feed': return kind === 'feed_catalog' || kind === 'feed_settings';
    case 'providers': return kind === 'provider_state' || kind === 'provider_source';
    default: return false;
  }
}

function payloadKey(kind: string, payload: Record<string, unknown>): unknown {
  switch (kind) {
    case 'history': return payload.entryKey;
    case 'progress': return payload.playableKey;
    case 'clear_marker': return payload.scope === 'progress' ? 'progress' : null;
    case 'watchlist': return payload.link;
    case 'collection':
    case 'feed_catalog': return payload.id;
    case 'membership': return JSON.stringify([payload.watchlistLink, payload.collectionId]);
    case 'asset': return payload.mediaKey;
    case 'feed_settings': return 'display';
    case 'provider_source': return payload.author;
    case 'provider_state': return String(payload.sourceAuthor) + '::' + String(payload.providerValue);
    default: return null;
  }
}

async function dispatchChange(
  driver: SqliteDriver,
  change: SyncChange,
  nowMs: number,
): Promise<ApplyOutcome> {
  const key = `${change.entityKind}:${change.opType}`;
  const payload = JSON.parse(change.payloadJson) as Record<string, unknown>;
  if (change.opType !== 'delete' && payloadKey(change.entityKind, payload) !== change.entityKey) {
    throw new Error('entity_key_mismatch');
  }
  switch (key) {
    case 'history:upsert':
      return applyHistoryUpsert(driver, payload as unknown as HistoryInput, change.versionHlc);
    case 'history:delete': {
      const del = payload as DeletePayload;
      return applyHistoryDelete(driver, change.entityKey, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'progress:upsert':
      return applyProgressUpsert(driver, payload as unknown as ProgressInput, change.versionHlc);
    case 'progress:delete': {
      const del = payload as DeletePayload;
      return applyRawDeletion(driver, {
        entityKind: 'progress',
        entityKey: change.entityKey,
        deletedAtMs: del.deletedAtMs ?? nowMs,
        versionHlc: change.versionHlc,
      });
    }
    case 'clear_marker:clear': {
      const marker = payload as unknown as ClearMarkerInput;
      return applyProgressClear(driver, {...marker, versionHlc: change.versionHlc});
    }
    case 'watchlist:upsert':
      return applyWatchlistUpsert(driver, payload as unknown as WatchlistInput, change.versionHlc);
    case 'watchlist:delete': {
      if (isForbiddenLocal(null, change.entityKey)) return 'rejected_forbidden';
      const del = payload as DeletePayload;
      return applyWatchlistDelete(driver, change.entityKey, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'collection:upsert':
      return applyCollectionUpsert(driver, payload as unknown as CollectionInput, change.versionHlc);
    case 'collection:delete': {
      const del = payload as DeletePayload;
      return applyCollectionDelete(driver, change.entityKey, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'membership:upsert':
      return applyMembershipUpsert(driver, payload as unknown as MembershipInput, change.versionHlc);
    case 'membership:delete': {
      const del = payload as DeletePayload;
      let wlLink = del.watchlistLink;
      let colId = del.collectionId;
      if (!wlLink || !colId) {
        const pair = JSON.parse(change.entityKey) as [string, string];
        wlLink = pair[0];
        colId = pair[1];
      }
      if (JSON.stringify([wlLink, colId]) !== change.entityKey) throw new Error('entity_key_mismatch');
      return applyMembershipDelete(driver, wlLink, colId, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'asset:upsert':
      return applyAssetUpsert(driver, payload as unknown as AssetInput, change.versionHlc);
    case 'asset:delete': {
      const del = payload as DeletePayload;
      return applyAssetDelete(driver, change.entityKey, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'feed_catalog:upsert':
      return applyFeedCatalogUpsert(driver, payload as unknown as FeedCatalogInput, change.versionHlc);
    case 'feed_catalog:delete': {
      const del = payload as DeletePayload;
      return applyFeedCatalogDelete(driver, change.entityKey, del.deletedAtMs ?? nowMs, change.versionHlc);
    }
    case 'feed_settings:upsert':
      return applyFeedSettingsUpsert(driver, payload as unknown as FeedSettingsInput, change.versionHlc);
    case 'provider_source:upsert':
    case 'provider_source:delete':
      return 'stale';
    case 'provider_state:upsert':
      return applyProviderStateUpsert(
        driver,
        payload as unknown as ProviderStateInput,
        change.versionHlc,
      );
    default:
      throw new Error(`unsupported_op: ${key}`);
  }
}

async function recordRejectedOp(
  driver: SqliteDriver,
  peerDeviceId: string,
  category: string,
  change: SyncChange,
  reason: string,
  retryable: boolean,
  nowMs: number,
): Promise<void> {
  await driver.run(
    `INSERT INTO rejected_ops (
       peer_device_id, category, op_id, entity_kind, entity_key,
       reason, retryable, rejected_at_ms
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(peer_device_id, op_id) DO UPDATE SET
       reason = excluded.reason,
       retryable = excluded.retryable,
       rejected_at_ms = excluded.rejected_at_ms`,
    [
      peerDeviceId,
      category,
      change.opId || '',
      change.entityKind || '',
      change.entityKey || '',
      reason,
      retryable ? 1 : 0,
      Math.max(0, Math.trunc(nowMs)),
    ],
  );
}

export async function applyRemoteChangesTx(
  driver: SqliteDriver,
  peerDeviceId: string,
  category: string,
  changes: SyncChange[],
  nextCursor: number | undefined,
  nowMs: number,
  maxDriftMs: number,
): Promise<ApplyBatchResult> {
  const hlcState = await loadHlcState(driver);
  const result: ApplyBatchResult = {
    applied: 0,
    skippedDuplicate: 0,
    skippedStale: 0,
    rejected: [],
  };

  for (const change of changes) {
    if (
      !change.opId?.trim() ||
      !change.category?.trim() ||
      !change.entityKind?.trim() ||
      !change.entityKey?.trim() ||
      !change.opType?.trim() ||
      !change.versionHlc?.trim()
    ) {
      const reason = 'missing_required_field';
      await recordRejectedOp(driver, peerDeviceId, category, change, reason, false, nowMs);
      if (change.opId?.trim()) {
        await driver.run(
          'INSERT OR IGNORE INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
          [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
        );
      }
      result.rejected.push({opId: change.opId || '', reason, retryable: false});
      continue;
    }
    if (change.category !== category || !matchesCategory(category, change.entityKind)) {
      const reason = 'category_mismatch';
      await recordRejectedOp(driver, peerDeviceId, category, change, reason, false, nowMs);
      await driver.run(
        'INSERT OR IGNORE INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
        [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
      );
      result.rejected.push({opId: change.opId, reason, retryable: false});
      continue;
    }

    const existing = await driver.getFirst<{one: number}>(
      'SELECT 1 AS one FROM applied_ops WHERE op_id = ?',
      [change.opId],
    );
    if (existing) {
      result.skippedDuplicate += 1;
      continue;
    }

    if (change.entityKind === 'provider_source') {
      await driver.run(
        'INSERT INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
        [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
      );
      result.skippedStale += 1;
      continue;
    }

    try {
      hlcReceive(hlcState, change.versionHlc, nowMs, maxDriftMs);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const reason = msg.startsWith('clock_skew:') ? 'clock_skew' : msg;
      const retryable = reason === 'clock_skew';
      await recordRejectedOp(driver, peerDeviceId, category, change, reason, retryable, nowMs);
      if (!retryable) {
        await driver.run(
          'INSERT OR IGNORE INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
          [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
        );
      }
      result.rejected.push({opId: change.opId, reason, retryable});
      continue;
    }

    let outcome: ApplyOutcome;
    try {
      outcome = await dispatchChange(driver, change, nowMs);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await recordRejectedOp(driver, peerDeviceId, category, change, reason, false, nowMs);
      await driver.run(
        'INSERT OR IGNORE INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
        [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
      );
      result.rejected.push({opId: change.opId, reason, retryable: false});
      continue;
    }

    if (outcome === 'rejected_forbidden') {
      const reason = 'forbidden_local_record';
      await recordRejectedOp(driver, peerDeviceId, category, change, reason, false, nowMs);
      await driver.run(
        'INSERT OR IGNORE INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
        [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
      );
      result.rejected.push({opId: change.opId, reason, retryable: false});
      continue;
    }

    await driver.run(
      'INSERT INTO applied_ops (op_id, peer_device_id, applied_at_ms) VALUES (?, ?, ?)',
      [change.opId, peerDeviceId, Math.max(0, Math.trunc(nowMs))],
    );
    await driver.run(
      'DELETE FROM rejected_ops WHERE peer_device_id = ? AND op_id = ?',
      [peerDeviceId, change.opId],
    );
    if (outcome === 'applied') {
      result.applied += 1;
      // Forward applied remote ops with original op_id/version_hlc (is_remote = 1)
      // so multi-peer hubs converge without minting fake local edits or echoing back.
      if (change.entityKind !== 'provider_source') {
        await driver.run(
          `INSERT OR IGNORE INTO changes (
             op_id, category, entity_kind, entity_key, op_type, version_hlc,
             payload_json, created_at_ms, is_remote, origin_peer_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
          [
            change.opId,
            category,
            change.entityKind,
            change.entityKey,
            change.opType,
            change.versionHlc,
            change.payloadJson,
            Math.max(0, Math.trunc(nowMs)),
            peerDeviceId,
          ],
        );
        const seqRow = await driver.getFirst<{seq: number}>(
          'SELECT seq FROM changes WHERE op_id = ?',
          [change.opId],
        );
        if (seqRow && Number.isSafeInteger(seqRow.seq)) {
          await driver.run(
            `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
             VALUES (?, ?, 0, 0, 0)
             ON CONFLICT(category) DO UPDATE SET
               latest_seq = MAX(category_state.latest_seq, excluded.latest_seq)`,
            [category, seqRow.seq],
          );
        }
      }
    }
    else result.skippedStale += 1;
  }

  await saveHlcState(driver, hlcState);

  if (result.applied > 0) {
    await driver.run(
      `INSERT INTO category_state (category, latest_seq, compacted_through_seq, view_revision, hydrated_revision)
       VALUES (?, 0, 0, 1, 0)
       ON CONFLICT(category) DO UPDATE SET view_revision = category_state.view_revision + 1`,
      [category],
    );
  }

  const hasRetryable = result.rejected.some(r => r.retryable);
  if (nextCursor !== undefined && !hasRetryable) {
    await driver.run(
      `INSERT INTO peer_state (peer_device_id, category, receive_cursor, acked_send_cursor, updated_at_ms)
       VALUES (?, ?, ?, 0, ?)
       ON CONFLICT(peer_device_id, category) DO UPDATE SET
         receive_cursor = MAX(peer_state.receive_cursor, excluded.receive_cursor),
         updated_at_ms = excluded.updated_at_ms`,
      [peerDeviceId, category, Math.max(0, Math.trunc(nextCursor)), Math.max(0, Math.trunc(nowMs))],
    );
  }

  return result;
}
