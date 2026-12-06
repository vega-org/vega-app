import React from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import type {Link} from '../../lib/providers/types';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import Text from '../ui/Text';

interface SeasonTabsProps {
  items: Link[];
  activeItem: Link;
  onSelect: (item: Link) => void;
  label?: string;
  focusBorderColor: string;
}

const getLinkKey = (item: Link, index: number): string =>
  item.episodesLink || item.directLinks?.[0]?.link || `${item.title}-${index}`;

/**
 * Horizontal pill tab bar for switching between seasons (series) or
 * stream groups (when a movie exposes multiple lazy-loaded sources).
 */
const SeasonTabs: React.FC<SeasonTabsProps> = ({
  items,
  activeItem,
  onSelect,
  label = 'Seasons',
  focusBorderColor,
}) => {
  const colors = useM3Colors();
  if (!items || items.length === 0) return null;

  const activeKey =
    activeItem.episodesLink ||
    activeItem.directLinks?.[0]?.link ||
    activeItem.title;

  return (
    <View style={{marginBottom: 10}}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 8,
        }}>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
          <Text
            role="titleSmall"
            style={{
              color: colors.onSurface,
              fontWeight: '700',
              letterSpacing: 0.2,
            }}>
            {label}
          </Text>
          {items.length > 1 ? (
            <View
              style={{
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: colors.surfaceContainerHighest,
                borderWidth: 1,
                borderColor: colors.outlineVariant,
              }}>
              <Text
                role="labelSmall"
                style={{color: colors.onSurfaceVariant, fontWeight: '600'}}>
                {items.length}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: 8,
          paddingVertical: 2,
          paddingRight: 4,
        }}>
        {items.map((item, index) => {
          const itemKey = getLinkKey(item, index);
          const selected =
            item === activeItem ||
            (activeKey &&
              (item.episodesLink ||
                item.directLinks?.[0]?.link ||
                item.title) === activeKey);
          const title = item.title?.trim() || `${label.slice(0, -1)} ${index + 1}`;
          const quality = item.quality?.trim();
          const showQuality =
            Boolean(quality) &&
            !title.toLowerCase().includes(quality!.toLowerCase());

          const pillContent = (
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
              <Text
                role="labelLarge"
                numberOfLines={1}
                style={{
                  color: selected
                    ? colors.onSecondaryContainer
                    : colors.onSurfaceVariant,
                  fontWeight: selected ? '700' : '500',
                }}>
                {title}
              </Text>
              {showQuality ? (
                <View
                  style={{
                    paddingHorizontal: 6,
                    paddingVertical: 1,
                    borderRadius: 6,
                    backgroundColor: selected
                      ? 'rgba(255,255,255,0.16)'
                      : colors.surfaceContainerHighest,
                  }}>
                  <Text
                    role="labelSmall"
                    style={{
                      color: selected
                        ? colors.onSecondaryContainer
                        : colors.onSurfaceVariant,
                      fontWeight: '700',
                      fontSize: 10,
                    }}>
                    {quality}
                  </Text>
                </View>
              ) : null}
            </View>
          );

          const pillStyle = {
            paddingHorizontal: 16,
            paddingVertical: 9,
            borderRadius: 999,
            borderWidth: 1,
            borderColor: selected ? colors.primary : colors.outlineVariant,
            backgroundColor: selected
              ? colors.secondaryContainer
              : colors.surfaceContainer,
          };

          if (isTV) {
            return (
              <TVFocusable
                key={itemKey}
                accessibilityRole="tab"
                accessibilityState={{selected}}
                borderRadius={999}
                focusScale={1.03}
                focusBorderColor={focusBorderColor}
                onPress={() => onSelect(item)}
                style={pillStyle}>
                {pillContent}
              </TVFocusable>
            );
          }

          return (
            <Pressable
              key={itemKey}
              accessibilityRole="tab"
              accessibilityState={{selected}}
              onPress={() => onSelect(item)}
              style={({pressed}) => [
                pillStyle,
                pressed && !selected
                  ? {backgroundColor: colors.surfaceContainerHighest}
                  : null,
              ]}>
              {pillContent}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
};

export default SeasonTabs;
