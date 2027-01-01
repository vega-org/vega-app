import type {Stream} from '../providers/types';

export function streamIdentity(stream: Stream): string {
  return JSON.stringify([stream.link, stream.server, stream.type ?? '']);
}

/** Later entries can supply newer headers or metadata without adding another row. */
export function mergeStreamUpdates(...lists: ReadonlyArray<ReadonlyArray<Stream>>): Stream[] {
  const byIdentity = new Map<string, Stream>();
  for (const list of lists) {
    for (const stream of list) byIdentity.set(streamIdentity(stream), stream);
  }
  return [...byIdentity.values()];
}
