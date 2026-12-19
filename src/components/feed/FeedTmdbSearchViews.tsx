import React, {memo, useCallback, useRef, useState} from 'react';
import {View, findNodeHandle} from 'react-native';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import MediaPosterCard from '../MediaPosterCard';
import {TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

export function chunkSearchItems(
  items: readonly FeedItem[],
  numColumns: number,
): FeedItem[][] {
  const cols = Math.max(1, numColumns);
  const rows: FeedItem[][] = [];
  for (let i = 0; i < items.length; i += cols) {
    rows.push(items.slice(i, i + cols));
  }
  return rows;
}

const FeedSearchGridCard = memo(
  ({
    item,
    itemWidth,
    isLast,
    getCardDisplay,
    onPressItem,
    onMenuItem,
  }: {
    item: FeedItem;
    itemWidth: number;
    isLast: boolean;
    getCardDisplay: (item: FeedItem) => {
      title: string;
      poster?: string;
      subtitle?: string;
      borderRadius?: number;
      cornerTag?: string;
    };
    onPressItem: (item: FeedItem) => void;
    onMenuItem: (item: FeedItem) => void;
  }) => {
    const cardRef = useRef<View | null>(null);
    const [cardHandle, setCardHandle] = useState<number | null>(null);
    const setCardNodeRef = useCallback(
      (node: View | null) => {
        cardRef.current = node;
        if (!isTV || !isLast) return;
        const h = node ? findNodeHandle(node) : null;
        setCardHandle(prev => (prev === h ? prev : h));
      },
      [isLast],
    );
    const onCardLayout = useCallback(() => {
      if (!isTV || !isLast) return;
      const h = cardRef.current ? findNodeHandle(cardRef.current) : null;
      setCardHandle(prev => (prev === h ? prev : h));
    }, [isLast]);
    const display = getCardDisplay(item);
    return (
      <MediaPosterCard
        ref={isTV && isLast ? setCardNodeRef : undefined}
        onLayout={isTV && isLast ? onCardLayout : undefined}
        nextFocusRight={isTV && isLast ? (cardHandle ?? undefined) : undefined}
        title={display.title}
        poster={display.poster}
        subtitle={display.subtitle}
        borderRadius={display.borderRadius}
        cornerTag={display.cornerTag}
        width={itemWidth}
        onPress={() => onPressItem(item)}
        onLongPress={() => onMenuItem(item)}
      />
    );
  },
);

export function FeedTmdbSearchGridRow({
  items,
  itemWidth,
  itemSpacing,
  horizontalInset,
  getCardDisplay,
  onPressItem,
  onMenuItem,
}: {
  items: readonly FeedItem[];
  itemWidth: number;
  itemSpacing: number;
  horizontalInset: number;
  getCardDisplay: (item: FeedItem) => {
    title: string;
    poster?: string;
    subtitle?: string;
    borderRadius?: number;
    cornerTag?: string;
  };
  onPressItem: (item: FeedItem) => void;
  onMenuItem: (item: FeedItem) => void;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        gap: itemSpacing,
        paddingHorizontal: horizontalInset,
        paddingTop: 12,
      }}>
      {items.map((item, index) => (
        <FeedSearchGridCard
          key={item.key}
          item={item}
          itemWidth={itemWidth}
          isLast={index === items.length - 1}
          getCardDisplay={getCardDisplay}
          onPressItem={onPressItem}
          onMenuItem={onMenuItem}
        />
      ))}
    </View>
  );
}

export function FeedTmdbSearchStatus({
  query,
  isLoading,
  isFetchingNextPage,
  hasItems,
  error,
  horizontalInset,
  onRetry,
  onOpenPreferences,
}: {
  query: string;
  isLoading: boolean;
  isFetchingNextPage: boolean;
  hasItems: boolean;
  error: Error | null;
  horizontalInset: number;
  onRetry: () => void;
  onOpenPreferences: () => void;
}) {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const errorMessage = error?.message || '';
  const needsTmdbKey = /tmdb api key/i.test(errorMessage);

  if (isLoading) {
    return (
      <View style={{alignItems: 'center', gap: 10, paddingVertical: 36}}>
        <LoadingIndicator size={36} />
        <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
          Searching TMDB…
        </AppText>
      </View>
    );
  }

  if (error && !hasItems) {
    return (
      <View
        style={{
          backgroundColor: colors.surfaceContainerHigh,
          borderRadius: 18,
          gap: 10,
          marginHorizontal: horizontalInset,
          marginTop: 16,
          padding: 16,
        }}>
        <AppText role="bodyMedium" style={{color: colors.onSurface}}>
          {errorMessage || 'Could not search TMDB'}
        </AppText>
        <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Retry TMDB search"
            onPress={onRetry}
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
              <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                Preferences
              </AppText>
            </TVFocusable>
          ) : null}
        </View>
      </View>
    );
  }

  if (!hasItems && query) {
    return (
      <View style={{alignItems: 'center', paddingHorizontal: 24, paddingVertical: 40}}>
        <AppText role="titleMedium" style={{color: colors.onSurface}}>
          No TMDB results
        </AppText>
        <AppText
          role="bodySmall"
          style={{color: colors.onSurfaceVariant, marginTop: 4, textAlign: 'center'}}>
          Nothing matched "{query}".
        </AppText>
      </View>
    );
  }

  if (isFetchingNextPage) {
    return (
      <View style={{alignItems: 'center', paddingVertical: 20}}>
        <LoadingIndicator size={28} />
      </View>
    );
  }

  return null;
}
