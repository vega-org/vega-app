import {accountKey, autoUpdateToast, markEarlier, read, resolveMatch, write} from './storage';
import {Toast} from '../../platform/feedback';
import type {Content, Episode, Tracker, PlaybackUpdate, Target} from './types';

type UpdateFailure = (tracker: Tracker, willRetry: boolean) => void;
const failures = new Set<UpdateFailure>();
export function onWatchedUpdateFailure(listener: UpdateFailure) {
  failures.add(listener);
  return () => { failures.delete(listener); };
}

const running = new Map<string, Promise<void>>();
const keyFor = (tracker: Tracker) => 'pending:' + accountKey(tracker);
const pending = (key: string) => read<PlaybackUpdate[]>(key) ?? [];
export const pendingCount = (tracker: Tracker) => pending(keyFor(tracker)).length;

export function cancelPending(tracker: Tracker, content: Content, id?: string) {
  const key = keyFor(tracker);
  const kept = pending(key).filter(item => {
    if (item.content.kind !== content.kind) return true;
    if (id && item.match?.id === id) return false;
    return item.content.provider !== content.provider || item.content.link !== content.link;
  });
  write(key, kept);
  return running.get(key);
}

export function submit(tracker: Tracker, update: PlaybackUpdate) {
  if (!tracker.account()) return;
  const key = keyFor(tracker);
  // Replace stale checkpoints while preserving distinct completed viewings.
  const items = pending(key).filter(item =>
    item.action === 'watched' ||
    item.content.provider !== update.content.provider ||
    item.content.link !== update.content.link ||
    item.episode?.season !== update.episode?.season ||
    item.episode?.episode !== update.episode?.episode);
  write(key, [...items, update]);
  drain(tracker).catch(() => {});
}

// With "Mark earlier episodes" on, also add unwatched regular episodes up to
// this one, like "Mark through here". Falls back to the single episode.
async function earlierBatch(tracker: Tracker, target: Target): Promise<Episode[] | undefined> {
  const episode = target.episode;
  if (!episode || target.kind === 'movie' || tracker.cumulative || !markEarlier(tracker)) return undefined;
  try {
    const progress = await tracker.progress({kind: target.kind, id: target.id});
    const seen = new Set(progress.watched.map(item => item.season + ':' + item.episode));
    const batch = (progress.available ?? []).filter(item => item.season > 0 &&
      (item.season < episode.season || (item.season === episode.season && item.episode < episode.episode)) &&
      !seen.has(item.season + ':' + item.episode));
    return batch.length ? [...batch, episode] : undefined;
  } catch {
    return undefined;
  }
}

async function processUpdates(tracker: Tracker, key: string) {
  const attempted = new Set<string>();
  while (key === keyFor(tracker)) {
    const items = pending(key);
    const next = items.find(item => !attempted.has(JSON.stringify(item)));
    if (!next) return;
    const identity = JSON.stringify(next);
    attempted.add(identity);
    try {
      const match = next.match ?? await resolveMatch(tracker, next.content);
      if (key !== keyFor(tracker)) continue;
      if (!pending(key).some(item => JSON.stringify(item) === identity)) continue;
      if (!match) {
        write(key, pending(key).filter(item => JSON.stringify(item) !== identity));
        continue;
      }
      const target: Target = {kind: next.content.kind, id: match.id, episode: next.episode};
      if (next.action === 'watched') {
        await tracker.setWatched(target, true, await earlierBatch(tracker, target), next.at);
        if (!next.confirmed && autoUpdateToast()) {
          const name = tracker.shortName ?? tracker.name;
          const what = next.content.kind === 'movie' || !next.episode ? next.content.title
            : next.content.title + ' · ' + (tracker.cumulative ? 'Episode ' + next.episode.episode
              : 'S' + next.episode.season + 'E' + next.episode.episode);
          Toast.show(name + ' updated: ' + what);
        }
      } else if (next.action !== 'start' || Date.now() - Date.parse(next.at) < 60000) {
        await tracker.scrobble?.(target, next.action, next.percent);
      }
      write(key, pending(key).filter(item => JSON.stringify(item) !== identity));
    } catch (error) {
      const status = typeof error === 'object' && error !== null && 'status' in error
        ? (error as {status?: unknown}).status
        : undefined;
      if (key !== keyFor(tracker) || !pending(key).some(item => JSON.stringify(item) === identity)) continue;
      const permanent = status === 404 || status === 422;
      if (next.action === 'watched') {
        for (const listener of failures) listener(tracker, !permanent);
      }
      if (permanent) {
        write(key, pending(key).filter(item => JSON.stringify(item) !== identity));
      }
      // Transient failures stay queued for retry on foreground or next submit.
    }
  }
}

export function drain(tracker: Tracker) {
  const key = keyFor(tracker);
  const active = running.get(key);
  if (active) return active;
  const job = processUpdates(tracker, key).finally(() => running.delete(key));
  running.set(key, job);
  return job;
}
