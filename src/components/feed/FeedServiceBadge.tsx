import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import type {
  FeedCatalog,
  FeedCatalogDraft,
  FeedService,
} from '../../lib/feed/feedTypes';
import useContentStore from '../../lib/zustand/contentStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import ProviderIcon from '../ProviderIcon';
import {TrackerLogo} from '../tracking/TrackerLogo';

export function FeedServiceBadge({
  service,
  catalog,
  size = 18,
}: {
  service: FeedService;
  catalog?: Pick<FeedCatalog, 'source'> | Pick<FeedCatalogDraft, 'source'>;
  size?: number;
}) {
  const colors = useM3Colors();
  const installedProviders = useContentStore(state => state.installedProviders);

  if (service === 'library') {
    return (
      <MaterialCommunityIcons
        name="bookmark"
        size={size}
        color={colors.primary}
      />
    );
  }

  if (service === 'provider') {
    const source =
      catalog?.source.kind === 'provider-catalog' ? catalog.source : undefined;
    const live = source
      ? installedProviders.find(p => p.value === source.providerValue)
      : undefined;
    return (
      <ProviderIcon
        uri={live?.icon || source?.providerIcon}
        name={live?.display_name || source?.providerName || 'Provider'}
        size={size}
        background={colors.secondaryContainer}
        color={colors.onSecondaryContainer}
      />
    );
  }

  return <TrackerLogo id={service} size={size} />;
}
