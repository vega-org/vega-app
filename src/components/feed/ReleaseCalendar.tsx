import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useIsFocused} from '@react-navigation/native';
import {useInfiniteQuery, useQueries} from '@tanstack/react-query';
import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, FlatList, Image, View} from 'react-native';
import {fetchAnimeReleases} from '../../lib/feed/aniListCatalogApi';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {
  calendarDays,
  countdown,
  localDay,
  offsetDay,
  shiftMonth,
  calendarReleases,
  sortCalendarReleases,
  streamingOnDay,
  releaseSubtitle,
  type FollowIdentity,
  type Release,
  type ReleaseSort,
} from '../../lib/feed/releaseCalendar';
import {fetchTmdbReleases} from '../../lib/feed/tmdbCatalogApi';
import {fetchStreamingReleases} from '../../lib/feed/tvmazeSchedule';
import {indexProviderImports} from '../../lib/library/externalListTypes';
import {isTV} from '../../lib/tv';
import {tvScrollAnimationEnabled} from '../../lib/tv/performance';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useExternalListStore from '../../lib/zustand/externalListStore';
import useMetadataOverrideStore, {
  metadataOverrideKey,
} from '../../lib/zustand/metadataOverrideStore';
import useFollowedShowsStore from '../../lib/zustand/followedShowsStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';
import SettingsChoiceDialog from '../ui/SettingsChoiceDialog';

const filters = ['All', 'Movies', 'TV', 'Anime', 'Following'] as const;
type Filter = (typeof filters)[number];
type Source = 'movie' | 'tv' | 'anime';
const labels = {movie: 'Movies', tv: 'TV', anime: 'Anime'};
const sortChoices = [
  {value: 'recommended', label: 'Recommended', description: 'Followed shows first'},
  {value: 'time', label: 'Release time', description: 'Earliest first. Releases without a time appear last.'},
  {value: 'popular', label: 'Most popular', description: 'Top-ranked releases from each source'},
  {value: 'title', label: 'Title A–Z', description: 'Alphabetical by title'},
] as const;

function useSchedule(source: Source, date: Date, enabled: boolean) {
  const day = localDay(date);
  const start = offsetDay(date, 0).getTime();
  const end = offsetDay(date, 1).getTime();
  return useInfiniteQuery({
    queryKey: ['feed-releases', source, day, start, end],
    initialPageParam: 1,
    enabled,
    staleTime: 15 * 60 * 1000,
    retry: 1,
    queryFn: async ({
      pageParam,
      signal,
    }): Promise<{items: Release[]; hasNextPage: boolean}> =>
      source === 'anime'
        ? fetchAnimeReleases(start, end, pageParam, signal)
        : fetchTmdbReleases(source, day, pageParam, signal),
    getNextPageParam: (last, _, page) =>
      last.hasNextPage ? page + 1 : undefined,
  });
}

function ReleaseCalendar({
  active: visible,
  bottom,
  onOpen,
}: {
  active: boolean;
  bottom: number;
  onOpen: (entry: FeedItem) => void;
}) {
  const focused = useIsFocused();
  const active = focused && visible;
  const c = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const [date, setDate] = useState(() => new Date());
  const [filter, setFilter] = useState<Filter>('All');
  const [sort, setSort] = useState<ReleaseSort>('recommended');
  const [now, setNow] = useState(Date.now);
  const shows = useFollowedShowsStore(state => state.shows);
  const overrides = useMetadataOverrideStore(state => state.overrides);
  const attachments = useExternalListStore(state => state.attachments);
  const following = useMemo<FollowIdentity[]>(() => {
    if (!shows.length) return [];
    const lookup = indexProviderImports(attachments);
    return shows.map(show => {
      const manual = overrides[metadataOverrideKey(show.provider, show.link)];
      if (manual)
        return {
          title: manual.title,
          altTitle: show.title,
          imdbId: manual.imdbId,
          year: Number(manual.year) || undefined,
        };
      const linked = lookup(show.provider, show.link);
      return {
        title: linked?.title ?? show.title,
        altTitle: linked?.altTitle ?? show.title,
        imdbId: linked?.imdbId,
        tmdbId:
          linked?.tmdbId ??
          (linked?.service === 'tmdb' ? Number(linked.remoteId) : undefined),
        anilistId:
          linked?.anilistId ??
          (linked?.service === 'anilist' ? Number(linked.remoteId) : undefined),
        malId:
          linked?.malId ??
          (linked?.service === 'myanimelist'
            ? Number(linked.remoteId)
            : undefined),
        year:
          linked?.year ??
          (Number(show.title.match(/\((\d{4})\)\s*$/)?.[1]) || undefined),
      };
    });
  }, [shows, overrides, attachments]);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, [active]);
  const selected = localDay(date);
  const today = localDay(new Date(now));
  const enabled = (source: Source) =>
    filter === 'All' ||
    filter === labels[source] ||
    (filter === 'Following' && following.length > 0 && source !== 'movie');
  const movies = useSchedule('movie', date, active && enabled('movie'));
  const tv = useSchedule('tv', date, active && enabled('tv'));
  const anime = useSchedule('anime', date, active && enabled('anime'));
  const sources = (['anime', 'tv', 'movie'] as const)
    .filter(enabled)
    .map(source => ({source, query: {movie: movies, tv, anime}[source]}));
  // TVmaze indexes by the network's air date. Nearby dates can cross local midnight.
  const streaming = useQueries({
    queries: [-1, 0, 1].map(offset => {
      const day = localDay(offsetDay(date, offset));
      return {
        queryKey: ['feed-streaming-releases', day],
        queryFn: ({signal}: {signal: AbortSignal}) =>
          fetchStreamingReleases(day, signal),
        enabled: active && enabled('tv'),
        staleTime: 15 * 60 * 1000,
        retry: 1,
      };
    }),
  });
  const streams = enabled('tv') ? streaming : [];
  // Query result objects change with fetch status. Reuse the underlying page data.
  const [previous, current, next] = streams.map(query => query.data);
  const timed = useMemo(
    () =>
      streamingOnDay(
        [...(previous ?? []), ...(current ?? []), ...(next ?? [])],
        selected,
      ),
    [previous, current, next, selected],
  );
  const animePages = enabled('anime') ? anime.data?.pages : undefined;
  const tvPages = enabled('tv') ? tv.data?.pages : undefined;
  const moviePages = enabled('movie') ? movies.data?.pages : undefined;
  const listings = useMemo(
    () =>
      [animePages, tvPages, moviePages].flatMap(
        pages => pages?.flatMap(page => page.items) ?? [],
      ),
    [animePages, tvPages, moviePages],
  );
  const releases = useMemo(
    () => calendarReleases(timed, listings, following, filter === 'Following'),
    [timed, listings, following, filter],
  );
  const availableSorts = useMemo(() => sortChoices.filter(choice => {
    if (choice.value === 'time') return releases.some(entry => Boolean(entry.airingAt));
    if (choice.value === 'popular') return releases.some(entry => Number.isFinite(entry.popularity));
    return true;
  }), [releases]);
  const activeSort = availableSorts.some(choice => choice.value === sort) ? sort : 'recommended';
  const entries = useMemo(() => sortCalendarReleases(releases, activeSort), [releases, activeSort]);
  const loading =
    sources.some(({query}) => query.isFetching) ||
    streams.some(query => query.isFetching);
  const failedStreams = streams.filter(query => query.isError);
  const failedSources = sources.filter(
    ({query}) => query.isError && !query.isFetching,
  );
  const searchingFollowing =
    active &&
    filter === 'Following' &&
    entries.length === 0 &&
    sources.some(({query}) => query.hasNextPage && !query.isError);
  const showLoading = loading || searchingFollowing;
  const loadMore = () => {
    if (!active) return;
    for (const {query} of sources) {
      if (query.hasNextPage && !query.isFetching && !query.isError) {
        void query.fetchNextPage({cancelRefetch: false});
      }
    }
  };
  useEffect(() => {
    // An empty filtered list has no rows to scroll through. Keep checking
    // schedule pages before deciding there are no followed releases.
    if (searchingFollowing && !loading) loadMore();
  }, [searchingFollowing, loading, loadMore]);
  const renderItem = React.useCallback(
    ({item: entry}: {item: Release}) => {
      const {item, airingAt} = entry;
      const subtitle = releaseSubtitle(entry);
      return (
        <TVFocusable
          accessibilityRole="button"
          onPress={() => onOpen(entry)}
          borderRadius={12}
          focusScale={1.02}
          focusBorderColor={focusBorderColor}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingVertical: 8,
            paddingHorizontal: isTV ? 10 : 0,
            borderRadius: 12,
          }}>
          <View
            style={{
              width: 54,
              height: 80,
              borderRadius: 9,
              overflow: 'hidden',
              backgroundColor: c.surfaceContainerHigh,
            }}>
            {item.poster && (
              <Image
                source={{uri: item.poster}}
                style={{width: 54, height: 80}}
              />
            )}
          </View>
          <View style={{flex: 1, gap: 5}}>
            <AppText
              role="titleSmall"
              numberOfLines={2}
              style={{color: c.onSurface}}>
              {item.title}
            </AppText>
            <AppText role="bodySmall" style={{color: c.onSurfaceVariant}}>
              {subtitle}
            </AppText>
            {airingAt ? (
              <AppText role="labelMedium" style={{color: c.primary}}>
                {countdown(airingAt, now)}
              </AppText>
            ) : null}
          </View>
          <MaterialCommunityIcons
            name="chevron-right"
            size={18}
            color={c.onSurfaceVariant}
          />
        </TVFocusable>
      );
    },
    [c, focusBorderColor, now, onOpen],
  );
  return (
    <FlatList
      initialNumToRender={isTV ? 10 : 7}
      maxToRenderPerBatch={isTV ? 10 : 5}
      windowSize={isTV ? 21 : 7}
      scrollAnimationEnabled={tvScrollAnimationEnabled}
      contentContainerStyle={{
        paddingHorizontal: isTV ? 48 : 16,
        paddingBottom: bottom + 32,
      }}
      data={entries}
      keyExtractor={entry => entry.key}
      onEndReached={
        filter === 'Following' && entries.length === 0 ? undefined : loadMore
      }
      onEndReachedThreshold={0.4}
      ListHeaderComponent={
        <CalendarHeader
          date={date}
          today={today}
          filter={filter}
          sort={activeSort}
          availableSorts={availableSorts}
          setSort={setSort}
          showSort={entries.length > 1}
          setDate={setDate}
          setFilter={setFilter}
        />
      }
      ListEmptyComponent={
        active &&
        !showLoading &&
        !failedStreams.length &&
        !sources.some(({query}) => query.isError) ? (
          <AppText
            style={{
              color: c.onSurfaceVariant,
              paddingVertical: 20,
              textAlign: 'center',
            }}>
            {filter === 'Following'
              ? following.length
                ? 'No matching followed shows in these results.'
                : 'Follow shows to see their releases here.'
              : 'No releases scheduled for this date.'}
          </AppText>
        ) : null
      }
      ListFooterComponent={
        (active && showLoading) ||
        failedStreams.length > 0 ||
        failedSources.length > 0 ? (
          <View>
            {active && showLoading && (
              <ActivityIndicator style={{margin: 16}} color={c.primary} />
            )}
            {failedStreams.length > 0 && (
              <TVFocusable
                accessibilityRole="button"
                borderRadius={12}
                focusScale={1.03}
                focusBorderColor={focusBorderColor}
                style={{
                  paddingVertical: 14,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                }}
                onPress={() =>
                  failedStreams.forEach(query => void query.refetch())
                }>
                <AppText role="labelLarge" style={{color: c.primary}}>
                  Retry streaming schedule
                </AppText>
              </TVFocusable>
            )}
            {failedSources.map(({source, query}) => (
              <TVFocusable
                key={source}
                accessibilityRole="button"
                borderRadius={12}
                focusScale={1.03}
                focusBorderColor={focusBorderColor}
                style={{
                  paddingVertical: 14,
                  paddingHorizontal: 8,
                  borderRadius: 12,
                }}
                onPress={() => void query.refetch()}>
                <AppText style={{color: c.onSurfaceVariant}}>
                  {query.error?.message}
                </AppText>
                <AppText role="labelLarge" style={{color: c.primary}}>
                  Retry {labels[source]}
                </AppText>
              </TVFocusable>
            ))}
          </View>
        ) : null
      }
      renderItem={renderItem}
    />
  );
}

export default React.memo(ReleaseCalendar);

const CalendarHeader = React.memo(function CalendarHeader({
  date,
  today,
  filter,
  sort,
  availableSorts,
  setSort,
  showSort,
  setDate,
  setFilter,
}: {
  date: Date;
  today: string;
  filter: Filter;
  sort: ReleaseSort;
  availableSorts: ReadonlyArray<(typeof sortChoices)[number]>;
  setSort: (sort: ReleaseSort) => void;
  showSort: boolean;
  setDate: (date: Date) => void;
  setFilter: (filter: Filter) => void;
}) {
  const c = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const [expanded, setExpanded] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const selected = localDay(date);
  const days = calendarDays(date, expanded);
  const move = (direction: number) =>
    setDate(
      expanded ? shiftMonth(date, direction) : offsetDay(date, direction * 7),
    );
  const arrow = (direction: number) => (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={`${direction < 0 ? 'Previous' : 'Next'} ${expanded ? 'month' : 'week'}`}
      onPress={() => move(direction)}
      borderRadius={22}
      focusScale={1.08}
      focusBorderColor={focusBorderColor}
      style={{padding: 10, borderRadius: 22}}>
      <MaterialCommunityIcons
        name={direction < 0 ? 'chevron-left' : 'chevron-right'}
        size={24}
        color={c.onSurface}
      />
    </TVFocusable>
  );
  const dayCircleSize = isTV ? 40 : 36;
  return (
    <View style={{paddingBottom: 10}}>
      <View
        style={{flexDirection: 'row', alignItems: 'center', gap: isTV ? 8 : 0}}>
        <TVFocusable
          accessibilityRole="button"
          accessibilityState={{expanded}}
          accessibilityLabel="Month view"
          onPress={() => setExpanded(!expanded)}
          borderRadius={12}
          focusScale={1.03}
          focusBorderColor={focusBorderColor}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingVertical: 10,
            paddingHorizontal: isTV ? 10 : 0,
            borderRadius: 12,
          }}>
          <AppText role="titleMedium" style={{color: c.onSurface}}>
            {date.toLocaleDateString(undefined, {
              month: 'long',
              year: 'numeric',
            })}
          </AppText>
          <MaterialCommunityIcons
            name={expanded ? 'chevron-up' : 'chevron-down'}
            color={c.primary}
            size={20}
          />
        </TVFocusable>
        <View style={{flex: 1}} />
        <TVFocusable
          accessibilityRole="button"
          onPress={() => setDate(new Date())}
          borderRadius={18}
          focusScale={1.06}
          focusBorderColor={focusBorderColor}
          style={{paddingHorizontal: 10, paddingVertical: 8, borderRadius: 18}}>
          <AppText role="labelLarge" style={{color: c.primary}}>
            Today
          </AppText>
        </TVFocusable>
        {arrow(-1)}
        {arrow(1)}
      </View>
      <View style={{flexDirection: 'row'}}>
        {days.slice(0, 7).map(d => (
          <AppText
            key={d.getDay()}
            role="labelSmall"
            style={{flex: 1, textAlign: 'center', color: c.onSurfaceVariant}}>
            {d.toLocaleDateString(undefined, {weekday: 'short'})}
          </AppText>
        ))}
      </View>
      {Array.from({length: days.length / 7}, (_, week) => (
        <View key={week} style={{flexDirection: 'row'}}>
          {days.slice(week * 7, week * 7 + 7).map(d => {
            const id = localDay(d);
            const chosen = id === selected;
            return (
              <View
                key={id}
                style={{flex: 1, alignItems: 'center', paddingVertical: 4}}>
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel={id}
                  accessibilityState={{selected: chosen}}
                  onPress={() => setDate(d)}
                  borderRadius={dayCircleSize / 2}
                  focusScale={1.08}
                  focusBorderColor={focusBorderColor}
                  style={{
                    width: dayCircleSize,
                    height: dayCircleSize,
                    borderRadius: dayCircleSize / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: chosen ? c.primary : 'transparent',
                    borderWidth: id === today ? 1 : 0,
                    borderColor: c.primary,
                  }}>
                  <AppText
                    role="titleSmall"
                    style={{
                      color: chosen ? c.onPrimary : c.onSurface,
                      opacity:
                        expanded && d.getMonth() !== date.getMonth() ? 0.45 : 1,
                    }}>
                    {d.getDate()}
                  </AppText>
                </TVFocusable>
              </View>
            );
          })}
        </View>
      ))}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: isTV ? 10 : 6,
          marginVertical: 10,
        }}>
        {filters.map(label => (
          <TVFocusable
            key={label}
            accessibilityRole="button"
            accessibilityState={{selected: label === filter}}
            onPress={() => setFilter(label)}
            borderRadius={20}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              paddingHorizontal: isTV ? 14 : 11,
              paddingVertical: 9,
              borderRadius: 20,
              backgroundColor:
                label === filter ? c.primaryContainer : c.surfaceContainerHigh,
            }}>
            <AppText
              role="labelMedium"
              style={{
                color:
                  label === filter ? c.onPrimaryContainer : c.onSurfaceVariant,
              }}>
              {label}
            </AppText>
          </TVFocusable>
        ))}
      </View>
      <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8}}>
        <AppText role="titleMedium" style={{color: c.onSurface, flexShrink: 1}}>
          {date.toLocaleDateString(undefined, {
            weekday: 'long',
            month: 'short',
            day: 'numeric',
          })}
        </AppText>
        {showSort && (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={`Sort releases, ${availableSorts.find(choice => choice.value === sort)?.label}`}
            onPress={() => setSortOpen(true)}
            borderRadius={20}
            focusBorderColor={focusBorderColor}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: 4,
              paddingHorizontal: 10, minHeight: 44, borderRadius: 20,
            }}>
            <MaterialCommunityIcons name="sort" size={19} color={c.primary} />
            <AppText role="labelLarge" style={{color: c.primary}}>Sort</AppText>
          </TVFocusable>
        )}
      </View>
      {sortOpen && showSort && (
        <SettingsChoiceDialog
          title="Sort releases"
          choices={availableSorts}
          selected={sort}
          onSelect={value => {
            setSort(value);
            setSortOpen(false);
          }}
          onDismiss={() => setSortOpen(false)}
        />
      )}
    </View>
  );
});
