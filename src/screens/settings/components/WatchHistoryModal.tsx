import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {ActivityIndicator, FlatList, View} from 'react-native';
import {TVFocusable, TVFocusGuide} from '../../../components/tv';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {usePagedWatchHistory} from '../../../lib/hooks/usePagedWatchHistory';
import type {HistoryRecord} from '../../../lib/sync/v2';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface WatchHistoryModalProps {
  visible: boolean;
  onDismiss: () => void;
}

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms <= 0) return '';
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export const WatchHistoryModal: React.FC<WatchHistoryModalProps> = ({
  visible,
  onDismiss,
}) => {
  const colors = useM3Colors();
  const {items, totalCount, isLoading, isLoadingMore, hasMore, error, loadMore, removeEntry} =
    usePagedWatchHistory({pageSize: 50, enabled: visible});

  const renderItem = ({item}: {item: HistoryRecord}) => {
    const pos = formatDuration(item.positionMs);
    const dur = formatDuration(item.durationMs);
    const progressLabel = pos && dur ? `${pos} / ${dur}` : pos || '';
    const meta = [item.episodeTitle, progressLabel].filter(Boolean).join(' • ');
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingVertical: 10,
          borderBottomWidth: 1,
          borderBottomColor: colors.outlineVariant,
          gap: 10,
        }}>
        <View style={{flex: 1, minWidth: 0}}>
          <AppText
            role="bodyMedium"
            numberOfLines={1}
            style={{color: colors.onSurface, fontWeight: '500'}}>
            {item.title}
          </AppText>
          {Boolean(meta) && (
            <AppText
              role="bodySmall"
              numberOfLines={1}
              style={{color: colors.onSurfaceVariant}}>
              {meta}
            </AppText>
          )}
        </View>
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel={`Remove ${item.title} from watch history`}
          onPress={() => {
            void removeEntry(item);
          }}
          borderRadius={18}
          style={{
            width: 36,
            height: 36,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <MaterialCommunityIcons
            name="delete-outline"
            size={20}
            color={colors.onSurfaceVariant}
          />
        </TVFocusable>
      </View>
    );
  };

  return (
    <MaterialDialogSurface visible={visible} onDismiss={onDismiss}>
      <TVFocusGuide autoFocus style={{gap: 10}}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}>
          <AppText role="titleLarge" style={{color: colors.onSurface}}>
            Watch history ({totalCount})
          </AppText>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Close watch history"
            onPress={onDismiss}
            borderRadius={18}
            style={{
              width: 36,
              height: 36,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <MaterialCommunityIcons name="close" size={22} color={colors.onSurface} />
          </TVFocusable>
        </View>

        {Boolean(error) && (
          <AppText role="bodySmall" style={{color: colors.error}}>
            {error}
          </AppText>
        )}

        <View style={{maxHeight: 360, width: '100%'}}>
          {isLoading && items.length === 0 ? (
            <View style={{paddingVertical: 24, alignItems: 'center'}}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : (
            <FlatList
              data={items}
              keyExtractor={item => item.entryKey}
              renderItem={renderItem}
              onEndReached={() => {
                if (hasMore) void loadMore();
              }}
              onEndReachedThreshold={0.4}
              ListEmptyComponent={
                <AppText
                  role="bodyMedium"
                  style={{
                    color: colors.onSurfaceVariant,
                    paddingVertical: 20,
                    textAlign: 'center',
                  }}>
                  No watch history recorded yet.
                </AppText>
              }
              ListFooterComponent={
                hasMore ? (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel="Load more history"
                    onPress={() => {
                      void loadMore();
                    }}
                    borderRadius={16}
                    style={{
                      marginTop: 8,
                      paddingVertical: 10,
                      alignItems: 'center',
                      backgroundColor: colors.surfaceContainerHighest,
                    }}>
                    <AppText role="labelLarge" style={{color: colors.primary}}>
                      {isLoadingMore ? 'Loading...' : 'Load more'}
                    </AppText>
                  </TVFocusable>
                ) : null
              }
            />
          )}
        </View>
      </TVFocusGuide>
    </MaterialDialogSurface>
  );
};
