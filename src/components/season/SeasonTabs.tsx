import React, {useMemo, useState} from 'react';
import {Pressable, ScrollView, View} from 'react-native';
import type {Link} from '../../lib/providers/types';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import Text from '../ui/Text';
import FullNamePickerModal, {
  extractStreamBadges,
  type FullNamePickerOption,
} from './FullNamePickerModal';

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
  /\b(2160p|4k|1080p|720p|480p|360p|hevc|x265|x264|h\.?265|h\.?264|avc|av1|hdr10\+?|hdr|sdr|dolby\s*vision|dovi|dv|web-?dl|webrip|bluray|blu-ray|bdrip|remux|10bit|aac|ac3|eac3|dts|atmos|truehd|dual\s*audio|multi\s*audio|subbed|dubbed|sub|dub)\b/gi;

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

  let cleanedTitle = rawTitle
    .replace(FORMAT_TOKEN_REGEX, '')
    .replace(/\(\s*[-•|/,.\s]*\)/g, '')
    .replace(/\[\s*[-•|/,.\s]*\]/g, '')
    .replace(/(?:\s*[-•|/,.:]\s*)+/g, ' ')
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
 * Series season & format selector matching the responsive iPhone/iPad layout:
 * - Single season, single format: minimal season label only
 * - Single season, multiple formats: minimal season label + tappable Format button
 * - Multiple seasons: clean horizontal Seasons tabs + Choose button + conditional Format button
 */
const SeasonTabs: React.FC<SeasonTabsProps> = ({
  items,
  activeItem,
  onSelect,
  label = 'Seasons',
  focusBorderColor,
}) => {
  const colors = useM3Colors();
  const [formatModalVisible, setFormatModalVisible] = useState(false);
  const [seasonModalVisible, setSeasonModalVisible] = useState(false);

  const groups = useMemo<SeasonGroup[]>(() => {
    if (!items || items.length === 0) return [];
    const fallbackPrefix = label.endsWith('s') ? label.slice(0, -1) : label;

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

  const isMultiSeason = groups.length > 1;
  const hasMultipleFormats = activeGroup.entries.length > 1;
  const activeEntry =
    activeGroup.entries.find(entry => isSameLinkItem(entry.item, activeItem)) ??
    activeGroup.entries[0];

  const allSeasonOptions: FullNamePickerOption[] = items.map((item, idx) => {
    const fullTitle =
      item.title?.trim() || `${label.endsWith('s') ? label.slice(0, -1) : label} ${idx + 1}`;
    const selected = isSameLinkItem(item, activeItem);
    return {
      key: getLinkKey(item, idx),
      fullTitle,
      badges: extractStreamBadges(fullTitle, item.quality),
      selected,
      actionLabel: selected ? 'Selected ✓' : 'Select ›',
    };
  });

  const formatOptions: FullNamePickerOption[] = activeGroup.entries.map(
    (entry, idx) => {
      const fullTitle =
        entry.item.title?.trim() ||
        entry.formatLabel ||
        `Format ${idx + 1}`;
      const selected = isSameLinkItem(entry.item, activeItem);
      return {
        key: getLinkKey(entry.item, idx),
        fullTitle,
        badges: extractStreamBadges(fullTitle, entry.item.quality),
        selected,
        actionLabel: selected ? 'Selected ✓' : 'Select ›',
      };
    },
  );

  const formatButtonContent = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
      }}>
      <View style={{flex: 1, minWidth: 0, gap: 3}}>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
          <Text
            role="labelLarge"
            style={{color: colors.onSurface, fontWeight: '700'}}>
            Format
          </Text>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 999,
              backgroundColor: colors.surfaceContainerHigh,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
            }}>
            <Text
              role="labelSmall"
              style={{color: colors.onSurfaceVariant, fontWeight: '600'}}>
              {activeGroup.entries.length} available
            </Text>
          </View>
        </View>
        <Text
          role="bodySmall"
          numberOfLines={1}
          ellipsizeMode="tail"
          style={{color: colors.onSurfaceVariant}}>
          {activeEntry.item.title?.trim() ||
            activeEntry.formatLabel ||
            'Select format'}
        </Text>
      </View>
      <View
        style={{
          paddingHorizontal: 12,
          paddingVertical: 6,
          borderRadius: 999,
          backgroundColor: colors.surfaceContainerHigh,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
        }}>
        <Text
          role="labelMedium"
          style={{color: colors.onSurface, fontWeight: '600'}}>
          Change ›
        </Text>
      </View>
    </View>
  );

  const formatButtonStyle = {
    marginTop: isMultiSeason ? 10 : 0,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainer,
  };

  return (
    <View style={{marginBottom: 12}}>
      {isMultiSeason ? (
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              marginBottom: 8,
            }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
              }}>
              <Text
                role="titleSmall"
                style={{
                  color: colors.onSurface,
                  fontWeight: '700',
                  letterSpacing: 0.2,
                }}>
                {label}
              </Text>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 2,
                  borderRadius: 999,
                  backgroundColor: colors.surfaceContainerHigh,
                  borderWidth: 1,
                  borderColor: colors.outlineVariant,
                }}>
                <Text
                  role="labelSmall"
                  style={{color: colors.onSurfaceVariant, fontWeight: '700'}}>
                  {items.length}
                </Text>
              </View>
            </View>

            {!isTV && items.length > 1 && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Choose ${label.toLowerCase()}`}
                onPress={() => setSeasonModalVisible(true)}>
                {({pressed}) => (
                  <View
                    style={{
                      paddingHorizontal: 12,
                      paddingVertical: 5,
                      borderRadius: 999,
                      backgroundColor: pressed
                        ? colors.surfaceContainerHighest
                        : colors.surfaceContainerHigh,
                      borderWidth: 1,
                      borderColor: colors.outlineVariant,
                      flexShrink: 0,
                    }}>
                    <Text
                      role="labelMedium"
                      style={{color: colors.onSurface, fontWeight: '600'}}>
                      Choose ›
                    </Text>
                  </View>
                )}
              </Pressable>
            )}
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
              const pillContent = (
                <Text
                  role="labelLarge"
                  numberOfLines={1}
                  ellipsizeMode="tail"
                  style={{
                    color: selected ? colors.onPrimary : colors.onSurface,
                    fontWeight: selected ? '700' : '500',
                  }}>
                  {group.seasonTitle}
                </Text>
              );

              const pillStyle = {
                maxWidth: 180,
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: selected
                  ? colors.primary
                  : colors.outlineVariant,
                backgroundColor: selected
                  ? colors.primary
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
                  onPress={handlePress}>
                  {({pressed}) => (
                    <View
                      style={{
                        ...pillStyle,
                        ...(pressed && !selected
                          ? {backgroundColor: colors.surfaceContainerHighest}
                          : {}),
                      }}>
                      {pillContent}
                    </View>
                  )}
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : (
        <Text
          role="titleSmall"
          style={{
            color: colors.onSurface,
            fontWeight: '700',
            marginBottom: hasMultipleFormats ? 8 : 0,
          }}>
          {activeGroup.seasonTitle}
        </Text>
      )}

      {hasMultipleFormats ? (
        isTV ? (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Change format"
            borderRadius={16}
            focusScale={1.01}
            focusBorderColor={focusBorderColor}
            onPress={() => setFormatModalVisible(true)}
            style={formatButtonStyle}>
            {formatButtonContent}
          </TVFocusable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change format"
            onPress={() => setFormatModalVisible(true)}>
            {({pressed}) => (
              <View
                style={{
                  ...formatButtonStyle,
                  ...(pressed ? {backgroundColor: colors.surfaceContainerHighest} : {}),
                }}>
                {formatButtonContent}
              </View>
            )}
          </Pressable>
        )
      ) : null}

      <FullNamePickerModal
        visible={seasonModalVisible}
        title={label === 'Seasons' ? 'All Seasons' : `All ${label}`}
        options={allSeasonOptions}
        focusBorderColor={focusBorderColor}
        onSelect={(_, index) => {
          const picked = items[index];
          if (picked) {
            onSelect(picked);
          }
          setSeasonModalVisible(false);
        }}
        onClose={() => setSeasonModalVisible(false)}
      />

      <FullNamePickerModal
        visible={formatModalVisible}
        title="Available Formats"
        options={formatOptions}
        focusBorderColor={focusBorderColor}
        onSelect={(_, index) => {
          const picked = activeGroup.entries[index];
          if (picked) {
            onSelect(picked.item);
          }
          setFormatModalVisible(false);
        }}
        onClose={() => setFormatModalVisible(false)}
      />
    </View>
  );
};

export default SeasonTabs;
