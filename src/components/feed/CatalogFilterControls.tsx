import React from 'react';
import {ScrollView, View} from 'react-native';
import {
  CONTENT_TYPE_OPTIONS,
  SEASON_OPTIONS,
  TIME_PERIOD_LABELS,
  getCurrentAnimeSeason,
  getGenreOptionsForService,
  getLanguageOptionsForSource,
  getSortOptionsForService,
  getSupportedFiltersForSource,
} from '../../lib/feed/feedFilterOptions';
import type {
  FeedCatalogFilters,
  FeedCatalogSource,
  FeedService,
  FeedTimePeriod,
} from '../../lib/feed/feedTypes';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import TVTextField from '../tv/TVTextField';
import AppText from '../ui/Text';

interface CatalogFilterControlsProps {
  service: FeedService;
  source: FeedCatalogSource;
  filters: FeedCatalogFilters;
  onChange: (next: FeedCatalogFilters) => void;
}

function defaultSortForSource(
  source: FeedCatalogSource,
  fallbackValue: string | undefined,
): string | undefined {
  if (source.kind === 'tmdb-preset' && source.preset === 'top_rated') {
    return 'vote_average.desc';
  }
  if (source.kind === 'anilist-preset') {
    if (source.preset === 'top_rated') return 'SCORE_DESC';
    if (source.preset === 'popular' || source.preset === 'seasonal') {
      return 'POPULARITY_DESC';
    }
  }
  return fallbackValue;
}

const CatalogFilterControls = ({
  service,
  source,
  filters,
  onChange,
}: CatalogFilterControlsProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const support = getSupportedFiltersForSource(source);
  const genreOptions = getGenreOptionsForService(service, source);
  const languageOptions = getLanguageOptionsForSource(source);
  const sortOptions = getSortOptionsForService(service, source);
  const customFilters =
    source.kind === 'provider-catalog' ? source.customFilters ?? [] : [];
  const currentSeason = getCurrentAnimeSeason();

  const renderChip = (
    key: string,
    label: string,
    selected: boolean,
    onPress: () => void,
  ) => (
    <TVFocusable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{selected}}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1.03}
      focusBorderColor={focusBorderColor}
      style={{
        backgroundColor: selected
          ? colors.secondaryContainer
          : colors.surfaceContainerHighest,
        borderColor: selected ? colors.secondary : colors.outlineVariant,
        borderRadius: 16,
        borderWidth: 1,
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}>
      <AppText
        role="labelLargeEmphasized"
        style={{
          color: selected ? colors.onSecondaryContainer : colors.onSurface,
        }}>
        {label}
      </AppText>
    </TVFocusable>
  );

  const hasAnyFilter =
    support.contentType ||
    support.timePeriod ||
    support.season ||
    (support.genre && genreOptions.length > 0) ||
    support.year ||
    (support.language && languageOptions.length > 0) ||
    (support.sortBy && sortOptions.length > 0) ||
    customFilters.length > 0;

  if (!hasAnyFilter) return null;

  return (
    <View style={{gap: 14}}>
      {support.contentType ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Content type
          </AppText>
          <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
            {CONTENT_TYPE_OPTIONS.filter(
              opt =>
                !support.allowedContentTypes ||
                support.allowedContentTypes.includes(opt.value),
            ).map(opt => {
              const selected = (filters.contentType || 'all') === opt.value;
              return renderChip(`ct-${opt.value}`, opt.label, selected, () =>
                onChange({...filters, contentType: opt.value}),
              );
            })}
          </View>
        </View>
      ) : null}

      {support.timePeriod && support.allowedTimePeriods ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Time period
          </AppText>
          <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
            {support.allowedTimePeriods.map((period: FeedTimePeriod) => {
              const selected = (filters.timePeriod || 'week') === period;
              return renderChip(
                `tp-${period}`,
                TIME_PERIOD_LABELS[period],
                selected,
                () => onChange({...filters, timePeriod: period}),
              );
            })}
          </View>
        </View>
      ) : null}

      {support.season ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Season
          </AppText>
          <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
            {renderChip('sn-current', 'Current', !filters.season, () =>
              onChange({...filters, season: undefined, seasonYear: undefined}),
            )}
            {SEASON_OPTIONS.map(opt => {
              const selected = filters.season === opt.value;
              return renderChip(`sn-${opt.value}`, opt.label, selected, () =>
                onChange({...filters, season: opt.value}),
              );
            })}
          </View>
          <TVTextField
            accessibilityLabel="Season year"
            focusBorderColor={focusBorderColor}
            keyboardType="number-pad"
            maxLength={4}
            placeholder={String(currentSeason.seasonYear)}
            placeholderTextColor={colors.onSurfaceVariant}
            value={filters.seasonYear ? String(filters.seasonYear) : ''}
            onChangeText={text => {
              const digits = text.replace(/\D/g, '');
              const num = digits ? Number(digits) : undefined;
              onChange({...filters, seasonYear: num});
            }}
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              borderColor: colors.outlineVariant,
              borderRadius: 14,
              borderWidth: 1,
              color: colors.onSurface,
              fontSize: 15,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          />
        </View>
      ) : null}

      {support.genre && genreOptions.length > 0 ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Genre
          </AppText>
          <ScrollView
            horizontal
            focusable={false}
            accessible={false}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{gap: 8}}>
            {renderChip('genre-all', 'Any', !filters.genre, () =>
              onChange({...filters, genre: undefined}),
            )}
            {genreOptions.map(opt => {
              const selected = filters.genre === opt.value;
              return renderChip(`genre-${opt.value}`, opt.label, selected, () =>
                onChange({
                  ...filters,
                  genre: selected ? undefined : opt.value,
                }),
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {support.year ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Year (optional)
          </AppText>
          <TVTextField
            accessibilityLabel="Release year"
            focusBorderColor={focusBorderColor}
            keyboardType="number-pad"
            maxLength={4}
            placeholder="e.g. 2024"
            placeholderTextColor={colors.onSurfaceVariant}
            value={filters.year ? String(filters.year) : ''}
            onChangeText={text => {
              const digits = text.replace(/\D/g, '');
              const parsed = digits ? Number(digits) : undefined;
              onChange({...filters, year: parsed});
            }}
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              borderColor: colors.outlineVariant,
              borderRadius: 14,
              borderWidth: 1,
              color: colors.onSurface,
              fontSize: 15,
              paddingHorizontal: 14,
              paddingVertical: 10,
            }}
          />
        </View>
      ) : null}

      {support.language ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Original language
          </AppText>
          <ScrollView
            horizontal
            focusable={false}
            accessible={false}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{gap: 8}}>
            {renderChip('lang-any', 'Any', !filters.language, () =>
              onChange({...filters, language: undefined}),
            )}
            {languageOptions.map(opt => {
              const selected = filters.language === opt.value;
              return renderChip(`lang-${opt.value}`, opt.label, selected, () =>
                onChange({
                  ...filters,
                  language: selected ? undefined : opt.value,
                }),
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {support.sortBy && sortOptions.length > 0 ? (
        <View style={{gap: 8}}>
          <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
            Sort order
          </AppText>
          <ScrollView
            horizontal
            focusable={false}
            accessible={false}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{gap: 8}}>
            {sortOptions.map(opt => {
              const defaultValue = defaultSortForSource(source, sortOptions[0]?.value);
              const selected = (filters.sortBy || defaultValue) === opt.value;
              return renderChip(`sort-${opt.value}`, opt.label, selected, () =>
                onChange({...filters, sortBy: opt.value}),
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {customFilters.map(customFilter => {
        const currentValue =
          filters.custom?.[customFilter.key] ?? customFilter.default;
        if (customFilter.type === 'toggle') {
          const enabled = currentValue === true;
          return (
            <View key={`cf-${customFilter.key}`} style={{gap: 8}}>
              <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                {customFilter.label}
              </AppText>
              <View style={{flexDirection: 'row', gap: 8}}>
                {renderChip(`cf-${customFilter.key}-off`, 'Off', !enabled, () =>
                  onChange({
                    ...filters,
                    custom: {...filters.custom, [customFilter.key]: false},
                  }),
                )}
                {renderChip(`cf-${customFilter.key}-on`, 'On', enabled, () =>
                  onChange({
                    ...filters,
                    custom: {...filters.custom, [customFilter.key]: true},
                  }),
                )}
              </View>
            </View>
          );
        }
        const options = customFilter.options ?? [];
        if (options.length === 0) return null;
        return (
          <View key={`cf-${customFilter.key}`} style={{gap: 8}}>
            <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
              {customFilter.label}
            </AppText>
            <ScrollView
              horizontal
              focusable={false}
              accessible={false}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{gap: 8}}>
              {options.map(opt => {
                const selected = currentValue === opt.value;
                return renderChip(
                  `cf-${customFilter.key}-${opt.value}`,
                  opt.label,
                  selected,
                  () =>
                    onChange({
                      ...filters,
                      custom: {...filters.custom, [customFilter.key]: opt.value},
                    }),
                );
              })}
            </ScrollView>
          </View>
        );
      })}
    </View>
  );
};

export default CatalogFilterControls;
