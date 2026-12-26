import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState} from 'react';
import {View} from 'react-native';
import type {ResolvedFeedCatalog} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import Button from '../ui/Button';
import AppText from '../ui/Text';

const STATUS_LABELS: Record<string, string> = {
  provider_missing: 'Provider missing',
  provider_disabled: 'Provider disabled',
  account_disconnected: 'Connect account',
  account_mismatch: 'Different account',
  list_missing: 'List missing',
  collection_missing: 'Collection missing',
  unsupported_version: 'Update Vega',
};

export default function FeedSetupBanner({
  blockedCatalogs,
  horizontalInset,
  onOpenExtensions,
  onOpenSocialTracking,
  onOpenAccountSync,
  onManageFeed,
}: {
  blockedCatalogs: Array<ResolvedFeedCatalog<{id: string; name: string}>>;
  horizontalInset: number;
  onOpenExtensions: () => void;
  onOpenSocialTracking: () => void;
  onOpenAccountSync?: () => void;
  onManageFeed: () => void;
}) {
  const colors = useM3Colors();
  const [expanded, setExpanded] = useState(false);

  if (blockedCatalogs.length === 0) return null;

  return (
    <View
      style={{
        marginHorizontal: horizontalInset,
        marginTop: 12,
        borderRadius: 16,
        backgroundColor: colors.surfaceContainerHigh,
        borderWidth: 1,
        borderColor: colors.outlineVariant,
        overflow: 'hidden',
      }}>
      <TVFocusable
        borderRadius={16}
        onPress={() => setExpanded(prev => !prev)}
        style={{
          paddingHorizontal: 14,
          paddingVertical: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}>
        <MaterialCommunityIcons
          name="alert-circle-outline"
          size={20}
          color={colors.primary}
        />
        <View style={{flex: 1}}>
          <AppText role="labelLarge" style={{color: colors.onSurface}}>
            Finish setting up your feed
          </AppText>
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            {`${blockedCatalogs.length} saved row${blockedCatalogs.length === 1 ? '' : 's'} waiting for setup`}
          </AppText>
        </View>
        <MaterialCommunityIcons
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={20}
          color={colors.onSurfaceVariant}
        />
      </TVFocusable>

      {expanded ? (
        <View style={{paddingHorizontal: 14, paddingBottom: 12, gap: 10}}>
          {blockedCatalogs.map(entry => {
            const action = entry.recoveryAction;
            let actionLabel = 'Manage';
            let handleAction = onManageFeed;
            if (action === 'install_provider' || action === 'enable_provider') {
              actionLabel = 'Extensions';
              handleAction = onOpenExtensions;
            } else if (action === 'connect_account' || action === 'rebind_account') {
              actionLabel = 'Accounts';
              handleAction = onOpenSocialTracking;
            } else if (
              onOpenAccountSync &&
              (action === 'enable_library_or_relink' || action === 'enable_lists_or_relink')
            ) {
              actionLabel = 'Sync';
              handleAction = onOpenAccountSync;
            }
            return (
              <View
                key={entry.catalog.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingTop: 6,
                  borderTopWidth: 1,
                  borderTopColor: colors.outlineVariant,
                }}>
                <View style={{flex: 1}}>
                  <AppText role="bodyMedium" numberOfLines={1} style={{color: colors.onSurface}}>
                    {entry.catalog.name}
                  </AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    {STATUS_LABELS[entry.status] || entry.status}
                  </AppText>
                </View>
                <Button variant="tonal" onPress={handleAction}>
                  {actionLabel}
                </Button>
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}
