import {deduplicatePosts} from '../providers/deduplicatePosts';
import {providerManager} from '../services/ProviderManager';
import useContentStore from '../zustand/contentStore';
import type {
  FeedCatalogPage,
  FeedCatalogSource,
  FeedItem,
} from './feedTypes';

export async function fetchProviderCatalogPage(
  source: Extract<FeedCatalogSource, {kind: 'provider-catalog'}>,
  page: number,
  signal?: AbortSignal,
): Promise<FeedCatalogPage> {
  const installed = useContentStore
    .getState()
    .installedProviders.find(item => item.value === source.providerValue);
  if (!installed || installed.installed === false) {
    throw new Error(
      `Install ${source.providerName} in Extensions to load this catalog.`,
    );
  }
  if (installed.disabled) {
    throw new Error(
      `${installed.display_name || source.providerName} is disabled in Extensions.`,
    );
  }

  const posts = await providerManager.getPosts({
    filter: source.filter,
    page,
    providerValue: source.providerValue,
    signal: signal ?? new AbortController().signal,
  });

  const deduplicated = deduplicatePosts(posts);
  const items: FeedItem[] = deduplicated.map(post => {
    const postProvider = post.provider || source.providerValue;
    return {
      kind: 'provider',
      key: `provider:${postProvider}:${post.link}`,
      title: post.title,
      poster: post.image || undefined,
      link: post.link,
      provider: postProvider,
      aspectRatio: post.aspectRatio,
      borderRadius: post.borderRadius,
      cornerTag: post.cornerTag || post.tag,
    };
  });

  return {
    items,
    page,
    hasNextPage: items.length > 0,
  };
}
