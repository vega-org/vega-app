import type {QueryClient} from '@tanstack/react-query';
import {forgetLocalTracking} from '../tracking/storage';
import useExternalListStore from '../zustand/externalListStore';
import useLocalContentStore from '../zustand/localContentStore';
import {localContentLink} from './library';
import {releaseUnusedRoot} from './releaseUnusedRoot';

// Forget only the index and its associations. Never delete the underlying videos.
export async function forgetLocalImports(selected: ReadonlySet<string>, client: QueryClient) {
  const titles = useLocalContentStore.getState().titles.filter(title =>
    selected.has(localContentLink(title.id)));
  if (!titles.length) return;
  const links = new Set(titles.map(title => localContentLink(title.id)));
  const matches = await forgetLocalTracking(links);
  client.removeQueries({
    queryKey: ['tracking'],
    predicate: ({queryKey}) => queryKey[2] === 'match' &&
      typeof queryKey[3] === 'string' && matches.has(queryKey[3]),
  });

  const external = useExternalListStore.getState();
  const keys = Object.keys(external.attachments).filter(key => {
    const attachment = external.attachments[key];
    return attachment.provider === 'local' && links.has(attachment.link);
  });
  if (keys.length) external.detachItem(keys[0], keys.slice(1));

  useLocalContentStore.setState(state => ({
    titles: state.titles.filter(title => !links.has(localContentLink(title.id))),
  }));
  for (const root of new Set(titles.map(title => title.rootUri))) {
    releaseUnusedRoot(root);
  }
}
