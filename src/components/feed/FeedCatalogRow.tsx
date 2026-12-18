import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {memo, useCallback} from 'react';
import {FlatList, View} from 'react-native';
import type {FeedCatalog, FeedItem} from '../../lib/feed/feedTypes';
import {useFeedCatalogPreview} from '../../lib/feed/useFeedCatalog';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import MediaPosterCard from '../MediaPosterCard';
import SkeletonLoader from '../Skeleton';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import {FeedServiceBadge} from './FeedServiceBadge';

interface FeedCatalogRowProps {
  catalog: FeedCatalog;
  enabled: boolean;
  trackingRev: number;
  getCardDisplay: (item: FeedItem) => {
    title: string;
    poster?: string;
    subtitle?: string;
    borderRadius?: number;
    cornerTag?: string;
  };
  onOpenCatalog: (catalog: FeedCatalog) => void;
  onPressItem: (item: FeedItem) => void;
  onMenuItem: (item: FeedItem) => void;
  onOpenPreferences: () => void;
  onOpenSocialTracking: () => void;
  onOpenExtensions?: () => void;
}

const CARD_WIDTH = isTV ? 156 : 124;
const CARD_HEIGHT = Math.round(CARD_WIDTH * 1.5);
const SKELETON_COUNT = 4;

const RowSeparator = () => <View style={{width: 12}} />;

const FeedCatalogRow = memo(
  ({
    catalog,
    enabled,
    trackingRev,
    getCardDisplay,
    onOpenCatalog,
    onPressItem,
    onMenuItem,
    onOpenPreferences,
    onOpenSocialTracking,
    onOpenExtensions,
  }: FeedCatalogRowProps) => {
    const colors = useM3Colors();
    const focusBorderColor = useTVFocusBorderColor();
    const horizontalInset = isTV ? 48 : 20;
    const {items, isLoading, error, hasCachedData, refetch} =
      useFeedCatalogPreview(catalog, enabled, trackingRev);

    const handleHeadingPress = useCallback(() => {
      onOpenCatalog(catalog);
    }, [catalog, onOpenCatalog]);

    const renderPoster = useCallback(
      ({item}: {item: FeedItem}) => {
        const display = getCardDisplay(item);
        return (
          <MediaPosterCard
            title={display.title}
            poster={display.poster}
            subtitle={display.subtitle}
            borderRadius={display.borderRadius}
            cornerTag={display.cornerTag}
            width={CARD_WIDTH}
            onPress={() => onPressItem(item)}
            onLongPress={() => onMenuItem(item)}
          />
        );
      },
      [getCardDisplay, onMenuItem, onPressItem],
    );

    const errorMessage = error?.message || '';
    const needsTmdbKey = /tmdb api key/i.test(errorMessage);
    const needsAccount = /connect .* first|client id|reconnect|sign in/i.test(
      errorMessage,
    );
    const needsExtensions = /extensions/i.test(errorMessage);

    return (
      <TVFocusGuide autoFocus={false} style={{marginTop: 22, gap: 10}}>
        <View style={{paddingHorizontal: horizontalInset}}>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={`Open ${catalog.name}`}
            onPress={handleHeadingPress}
            borderRadius={14}
            focusScale={1.02}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              gap: 8,
              paddingHorizontal: 4,
              paddingVertical: 4,
            }}>
            <FeedServiceBadge service={catalog.service} catalog={catalog} size={18} />
            <AppText
              role="titleMediumEmphasized"
              numberOfLines={1}
              style={{color: colors.onBackground, flex: 1}}>
              {catalog.name}
            </AppText>
            {error && hasCachedData ? (
              <AppText
                role="labelSmall"
                style={{
                  color: colors.onSurfaceVariant,
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: 8,
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                }}>
                Cached
              </AppText>
            ) : null}
            <MaterialCommunityIcons
              name="chevron-right"
              size={22}
              color={colors.onSurfaceVariant}
            />
          </TVFocusable>
        </View>

        {!enabled || (isLoading && items.length === 0) ? (
          <View
            style={{
              flexDirection: 'row',
              gap: 12,
              overflow: 'hidden',
              paddingHorizontal: horizontalInset,
            }}>
            {Array.from({length: SKELETON_COUNT}).map((_, index) => (
              <View key={index} style={{gap: 6}}>
                <SkeletonLoader width={CARD_WIDTH} height={CARD_HEIGHT} />
                <SkeletonLoader width={CARD_WIDTH - 14} height={13} />
              </View>
            ))}
          </View>
        ) : error && items.length === 0 ? (
          <View
            style={{
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 18,
              gap: 10,
              marginHorizontal: horizontalInset,
              padding: 16,
            }}>
            <AppText role="bodyMedium" style={{color: colors.onSurface}}>
              {errorMessage || 'Could not load catalog'}
            </AppText>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Retry ${catalog.name}`}
                onPress={() => {
                  refetch().catch(() => {});
                }}
                borderRadius={14}
                focusBorderColor={focusBorderColor}
                style={{
                  backgroundColor: colors.primaryContainer,
                  borderRadius: 14,
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                }}>
                <AppText
                  role="labelLargeEmphasized"
                  style={{color: colors.onPrimaryContainer}}>
                  Retry
                </AppText>
              </TVFocusable>
              {needsTmdbKey ? (
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel="Open Preferences"
                  onPress={onOpenPreferences}
                  borderRadius={14}
                  focusBorderColor={focusBorderColor}
                  style={{
                    backgroundColor: colors.surfaceContainerHighest,
                    borderRadius: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                  }}>
                  <AppText
                    role="labelLargeEmphasized"
                    style={{color: colors.onSurface}}>
                    Preferences
                  </AppText>
                </TVFocusable>
              ) : null}
              {needsAccount ? (
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel="Open Social & Tracking"
                  onPress={onOpenSocialTracking}
                  borderRadius={14}
                  focusBorderColor={focusBorderColor}
                  style={{
                    backgroundColor: colors.surfaceContainerHighest,
                    borderRadius: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                  }}>
                  <AppText
                    role="labelLargeEmphasized"
                    style={{color: colors.onSurface}}>
                    Social & Tracking
                  </AppText>
                </TVFocusable>
              ) : null}
              {needsExtensions && onOpenExtensions ? (
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel="Open Extensions"
                  onPress={onOpenExtensions}
                  borderRadius={14}
                  focusBorderColor={focusBorderColor}
                  style={{
                    backgroundColor: colors.surfaceContainerHighest,
                    borderRadius: 14,
                    paddingHorizontal: 14,
                    paddingVertical: 8,
                  }}>
                  <AppText
                    role="labelLargeEmphasized"
                    style={{color: colors.onSurface}}>
                    Extensions
                  </AppText>
                </TVFocusable>
              ) : null}
            </View>
          </View>
        ) : items.length === 0 ? (
          <View
            style={{
              alignItems: 'center',
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 16,
              flexDirection: 'row',
              justifyContent: 'space-between',
              marginHorizontal: horizontalInset,
              paddingHorizontal: 16,
              paddingVertical: 14,
            }}>
            <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
              No titles found in this catalog
            </AppText>
            {catalog.service !== 'library' ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Refresh ${catalog.name}`}
                onPress={() => {
                  refetch().catch(() => {});
                }}
                borderRadius={12}
                focusBorderColor={focusBorderColor}
                style={{
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 6,
                }}>
                <AppText role="labelMediumEmphasized" style={{color: colors.primary}}>
                  Refresh
                </AppText>
              </TVFocusable>
            ) : null}
          </View>
        ) : (
          <FlatList
            horizontal
            data={items}
            renderItem={renderPoster}
            keyExtractor={item => item.key}
            ItemSeparatorComponent={RowSeparator}
            contentContainerStyle={{paddingHorizontal: horizontalInset}}
            showsHorizontalScrollIndicator={false}
            initialNumToRender={5}
            maxToRenderPerBatch={6}
            windowSize={5}
          />
        )}
      </TVFocusGuide>
    );
  },
);

export default FeedCatalogRow;
