import React, {useMemo} from 'react';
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

interface ParsedSeasonEntry {
  item: Link;
  seasonTitle: string;
  formatLabel: string;
}

interface SeasonGroup {
  key: string;
  seasonTitle: string;
  entries: ParsedSeasonEntry[];
}

const FORMAT_TOKEN_REGEX =
  /\b(2160p|4k|1080p|720p|480p|360p|hevc|x265|x264|h\.?265|h\.?264|av1|hdr10\+?|hdr|dolby\s*vision|dv|web-?dl|webrip|bluray|blu-ray|bdrip|remux|10bit|dual\s*audio|multi\s*audio|subbed|dubbed|sub|dub)\b/gi;

const getLinkKey = (item: Link, index: number): string =>
  item.episodesLink || item.directLinks?.[0]?.link || `${item.title}-${index}`;

const isSameLinkItem = (a: Link, b: Link): boolean => {
  if (a === b) return true;
  const aKey = a.episodesLink || a.directLinks?.[0]?.link || a.title;
  const bKey = b.episodesLink || b.directLinks?.[0]?.link || b.title;
  return Boolean(aKey && bKey && aKey === bKey && a.title === b.title);
};

const parseSeasonEntry = (
  item: Link,
  index: number,
  fallbackPrefix: string,
): ParsedSeasonEntry => {
  const rawTitle = item.title?.trim() || `${fallbackPrefix} ${index + 1}`;
  const tokens: string[] = [];
  const matches = rawTitle.match(FORMAT_TOKEN_REGEX);
  if (matches) {
    for (const m of matches) {
      const normalized = m.trim();
      if (
        normalized &&
        !tokens.some(t => t.toLowerCase() === normalized.toLowerCase())
      ) {
        tokens.push(normalized);
      }
    }
  }

  const quality = item.quality?.trim();
  if (
    quality &&
    !tokens.some(t => t.toLowerCase() === quality.toLowerCase())
  ) {
    tokens.unshift(quality);
  }

  // Strip recognized format tokens and empty separators/brackets from title.
  let cleanedTitle = rawTitle
    .replace(FORMAT_TOKEN_REGEX, '')
    .replace(/\(\s*[-•|/,.\s]*\)/g, '')
    .replace(/\[\s*[-•|/,.\s]*\]/g, '')
    .replace(/^[\s\-•|/,.:]+|[\s\-•|/,.:]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleanedTitle) {
    cleanedTitle = rawTitle;
  }

  return {
    item,
    seasonTitle: cleanedTitle,
    formatLabel: tokens.join(' • '),
  };
};

/**
 * Horizontal pill tab bar for switching between seasons (series) or
 * stream groups (movies). When a season has multiple formats/qualities,
 * groups them under one season tab and shows a conditional Format row below.
 */
const SeasonTabs: React.FC<SeasonTabsProps> = ({
  items,
  activeItem,
  onSelect,
  label = 'Seasons',
  focusBorderColor,
}) => {
  const colors = useM3Colors();

  const groups = useMemo<SeasonGroup[]>(() => {
    if (!items || items.length === 0) return [];
    const fallbackPrefix = label.endsWith('s') ? label.slice(0, -1) : label;

    // Only group by season + format for Seasons; keep movie stream sources flat.
    if (label !== 'Seasons') {
      return items.map((item, index) => ({
        key: getLinkKey(item, index),
        seasonTitle: item.title?.trim() || `${fallbackPrefix} ${index + 1}`,
        entries: [
          {
            item,
            seasonTitle: item.title?.trim() || `${fallbackPrefix} ${index + 1}`,
            formatLabel: item.quality?.trim() || '',
          },
        ],
      }));
    }

    const bySeason = new Map<string, SeasonGroup>();
    items.forEach((item, index) => {
      const parsed = parseSeasonEntry(item, index, fallbackPrefix);
      const groupKey = parsed.seasonTitle.toLowerCase();
      const existing = bySeason.get(groupKey);
      if (existing) {
        existing.entries.push(parsed);
      } else {
        bySeason.set(groupKey, {
          key: `${groupKey}-${index}`,
          seasonTitle: parsed.seasonTitle,
          entries: [parsed],
        });
      }
    });
    return Array.from(bySeason.values());
  }, [items, label]);

  if (!items || items.length === 0 || groups.length === 0) return null;

  const activeGroup =
    groups.find(group =>
      group.entries.some(entry => isSameLinkItem(entry.item, activeItem)),
    ) ?? groups[0];

  const showFormatRow = activeGroup.entries.length > 1;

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
          {groups.length > 1 ? (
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
                {groups.length}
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
        {groups.map((group, index) => {
          const selected = group.key === activeGroup.key;
          const singleFormat =
            group.entries.length === 1 ? group.entries[0].formatLabel : '';
          const showSingleQuality =
            Boolean(singleFormat) &&
            !group.seasonTitle
              .toLowerCase()
              .includes(singleFormat.toLowerCase());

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
                {group.seasonTitle}
              </Text>
              {group.entries.length > 1 ? (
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
                    {group.entries.length}
                  </Text>
                </View>
              ) : showSingleQuality ? (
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
                    {singleFormat}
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

          const handlePress = () => {
            if (!selected) {
              onSelect(group.entries[0].item);
            }
          };

          if (isTV) {
            return (
              <TVFocusable
                key={`${group.key}-${index}`}
                accessibilityRole="tab"
                accessibilityState={{selected}}
                borderRadius={999}
                focusScale={1.03}
                focusBorderColor={focusBorderColor}
                onPress={handlePress}
                style={pillStyle}>
                {pillContent}
              </TVFocusable>
            );
          }

          return (
            <Pressable
              key={`${group.key}-${index}`}
              accessibilityRole="tab"
              accessibilityState={{selected}}
              onPress={handlePress}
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

      {showFormatRow ? (
        <View style={{marginTop: 10}}>
          <Text
            role="labelMedium"
            style={{
              color: colors.onSurfaceVariant,
              fontWeight: '600',
              marginBottom: 6,
            }}>
            Format
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              gap: 8,
              paddingVertical: 2,
              paddingRight: 4,
            }}>
            {activeGroup.entries.map((entry, idx) => {
              const selected = isSameLinkItem(entry.item, activeItem);
              const chipLabel =
                entry.formatLabel ||
                entry.item.title?.trim() ||
                `Format ${idx + 1}`;
              const chipStyle = {
                paddingHorizontal: 14,
                paddingVertical: 7,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.outlineVariant,
                backgroundColor: selected
                  ? colors.primary
                  : colors.surfaceContainer,
              };
              const chipContent = (
                <Text
                  role="labelMedium"
                  numberOfLines={1}
                  style={{
                    color: selected
                      ? colors.onPrimary
                      : colors.onSurfaceVariant,
                    fontWeight: selected ? '700' : '500',
                  }}>
                  {chipLabel}
                </Text>
              );

              if (isTV) {
                return (
                  <TVFocusable
                    key={getLinkKey(entry.item, idx)}
                    accessibilityRole="radio"
                    accessibilityState={{checked: selected}}
                    borderRadius={999}
                    focusScale={1.03}
                    focusBorderColor={focusBorderColor}
                    onPress={() => onSelect(entry.item)}
                    style={chipStyle}>
                    {chipContent}
                  </TVFocusable>
                );
              }

              return (
                <Pressable
                  key={getLinkKey(entry.item, idx)}
                  accessibilityRole="radio"
                  accessibilityState={{checked: selected}}
                  onPress={() => onSelect(entry.item)}
                  style={({pressed}) => [
                    chipStyle,
                    pressed && !selected
                      ? {backgroundColor: colors.surfaceContainerHighest}
                      : null,
                  ]}>
                  {chipContent}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
    </View>
  );
};

export default SeasonTabs;
