import type {ContinueWatchingItem} from '../zustand/continueWatchingStore';
import {sameTitleLink} from '../utils/providerLinks';

export function matchesHistoryTitle(
  item: ContinueWatchingItem,
  provider: string,
  infoUrl: string,
  episodeLink?: string,
): boolean {
  return (
    item.providerValue === provider &&
    sameTitleLink(
      item.infoUrl,
      infoUrl,
      provider,
      item.episode?.sourceLink || item.episode?.link,
      episodeLink,
    )
  );
}

// Preserve distinct IDs for ordinary links. Only collapse alternate links
// when the provider's structured identifiers establish the same title.
export function sameHistoryItem(
  a: ContinueWatchingItem,
  b: ContinueWatchingItem,
) {
  return (
    a.id === b.id ||
    (a.infoUrl !== b.infoUrl &&
      a.type === b.type &&
      matchesHistoryTitle(
        a,
        b.providerValue,
        b.infoUrl,
        b.episode?.sourceLink || b.episode?.link,
      ))
  );
}

// Keep the most recent resume point. Individual episodes remain in progress
// storage and synced history, including those played via another link.
export function latestHistoryTitles(items: ContinueWatchingItem[]) {
  const result: ContinueWatchingItem[] = [];
  for (const item of [...items].sort((a, b) => b.updatedAt - a.updatedAt)) {
    if (!result.some(other => sameHistoryItem(other, item))) {
      result.push(item);
      if (result.length === 30) break;
    }
  }
  return result;
}
