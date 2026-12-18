import React, {useEffect, useState} from 'react';
import {Image, View} from 'react-native';
import {useInfiniteQuery} from '@tanstack/react-query';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {accountKey} from '../../lib/tracking/storage';
import type {Content, Match, Tracker} from '../../lib/tracking/types';
import {TVFocusable} from '../tv';
import {Button, Field, Label, Loading} from './Controls';

export function TitleSummary({match, kind, expanded}: {
  match: Match; kind: Content['kind']; expanded?: boolean;
}) {
  const colors = useM3Colors();
  return <View style={{gap: 10}}>
    <View style={{flexDirection: 'row', gap: 14, alignItems: 'center'}}>
      {match.poster ? (
        <Image source={{uri: match.poster}} resizeMode="cover"
          style={{width: 76, height: 114, borderRadius: 10, backgroundColor: colors.surfaceContainerHighest}}/>
      ) : (
        <View style={{width: 76, height: 114, borderRadius: 10, backgroundColor: colors.surfaceContainerHighest}}/>
      )}
      <View style={{flex: 1, gap: 4}}>
        <Label bold>{match.title}</Label>
        <Label>{[kind === 'movie' ? 'Movie' : 'TV show', match.year, match.status].filter(Boolean).join(' · ')}</Label>
        {!!match.genres?.length && <Label>{match.genres.slice(0, 3).join(' · ')}</Label>}
        {!!match.rating && <Label>★ {match.rating.toFixed(1)} / 10</Label>}
      </View>
    </View>
    {expanded && !!match.overview && <Label>{match.overview.slice(0, 190)}{match.overview.length > 190 ? '…' : ''}</Label>}
  </View>;
}

export function TitleSearch({tracker, content, onSelect}: {
  tracker: Tracker; content: Content; onSelect: (match: Match) => void;
}) {
  const colors = useM3Colors();
  const [text, setText] = useState(content.title.replace(/\s*\((?:19|20)\d{2}\)\s*$/, '').trim());
  const [query, setQuery] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 350);
    return () => clearTimeout(timer);
  }, [text]);
  const results = useInfiniteQuery({
    queryKey: ['tracking', accountKey(tracker), 'search', content.kind, query],
    queryFn: ({pageParam}) => tracker.search(query, content.kind, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => last.length === 10 ? pages.length + 1 : undefined,
    enabled: !!query,
    retry: false,
  });
  const matches = results.data?.pages.flat().filter(item => !item.kind || item.kind === content.kind);
  return <>
    <Field label="Search by title" value={text} onChange={setText} clearable/>
    {text.trim() !== query || results.isLoading ? <Loading label="Searching…"/> : !!query && <>
      {results.error && <Label error>{results.error.message}</Label>}
      {matches?.length === 0 && !results.hasNextPage && <Label>No matches. Try a different title.</Label>}
      {matches?.map(match =>
        <TVFocusable key={match.id} accessibilityLabel={match.title} onPress={() => onSelect(match)}
          style={{paddingVertical: 14, paddingHorizontal: 6, borderBottomWidth: 1, borderColor: colors.outlineVariant}}>
          <TitleSummary match={match} kind={content.kind} expanded/>
        </TVFocusable>)}
      {results.hasNextPage && (results.isFetchingNextPage
        ? <Loading compact label="Loading more results…"/>
        : <Button label="More results" onPress={() => { results.fetchNextPage().catch(() => {}); }}/>)}
    </>}
  </>;
}
