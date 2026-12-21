import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState} from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';
import {useMutation, useQueries, useQuery, useQueryClient} from '@tanstack/react-query';
import {customListsQuery} from '../../lib/tracking/customLists';
import {defaultListName, isShown, listKey} from '../../lib/tracking/listVisibility';
import {matchQueryKey, progressKey} from '../../lib/tracking/ratingPrefetch';
import {resolveMatch} from '../../lib/tracking/storage';
import type {Content, Match, OnlineList, Tracker} from '../../lib/tracking/types';
import {Button, Label, Loading, Panel} from '../tracking/Controls';
import {TitleSearch, TitleSummary} from '../tracking/TitleSearch';
import {TrackerLogo} from '../tracking/TrackerLogo';

export type ListSelection = {tracker: Tracker; account: string; list?: OnlineList};

export function ListSectionHeader({tracker, onManage}: {tracker?: Tracker; onManage?: () => void}) {
  const colors = useM3Colors();
  const title = tracker?.name ?? 'Vega Library';
  return <View
    style={{flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4}}>
    {tracker ? <TrackerLogo id={tracker.id} size={18}/> :
      <Image source={require('../../../assets/vega-icon.png')} style={{height: 18, width: 18, borderRadius: 4, overflow: 'hidden'}}/>}
    <AppText accessibilityRole="header" role="labelLarge" style={{color: colors.onSurfaceVariant}}>{title}</AppText>
    <View style={{flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.outlineVariant}}/>
    {onManage && (
      <TVFocusable
        accessibilityRole="button"
        accessibilityLabel={'Manage ' + title + ' lists'}
        onPress={onManage}
        registerScreenFocus={false}
        borderRadius={16}
        focusScale={1.08}
        style={{
          alignItems: 'center',
          backgroundColor: colors.surfaceContainerHighest,
          borderRadius: 16,
          height: 32,
          justifyContent: 'center',
          width: 32,
        }}>
        <MaterialCommunityIcons name="playlist-edit" size={18} color={colors.primary} />
      </TVFocusable>
    )}
  </View>;
}

export function OnlineListSections({trackers, onSelect, onManage}: {
  trackers: readonly Tracker[]; onSelect: (selection: ListSelection) => void;
  onManage?: (selection: ListSelection) => void;
}) {
  const accounts = trackers.map(tracker => tracker.account());
  const queries = useQueries({
    queries: trackers.map((tracker, index) => customListsQuery(tracker, accounts[index])),
  });

  return <>
    {trackers.map((tracker, index) => {
      const account = accounts[index];
      if (!account) return null;
      const lists = queries[index];
      const showDefault = isShown(listKey(tracker, account));
      const custom = lists.data?.filter(list => isShown(listKey(tracker, account, list.id)));
      if (!showDefault && !custom?.length && !(lists.isError && !lists.data)) return null;
      const button = (list?: OnlineList) => {
        const name = list?.name ?? defaultListName(tracker);
        return <Button key={list ? 'custom:' + list.id : 'default'}
          label={name} accessibilityLabel={tracker.name + ' · ' + name} onPress={() => {
            if (tracker.account() === account) onSelect({tracker, account, list});
          }}/>;
      };
      return <React.Fragment key={tracker.id}>
        <ListSectionHeader tracker={tracker} onManage={tracker.changeList && onManage
          ? () => onManage({tracker, account}) : undefined}/>
        {showDefault && button()}
        {custom?.map(list => button(list))}
        {lists.isError && !lists.data && (
          <Button label={'Retry loading ' + tracker.name + ' lists'} onPress={() => void lists.refetch()}/>
        )}
      </React.Fragment>;
    })}
    {queries.some(query => query.isLoading) && <Label>Loading custom lists…</Label>}
  </>;
}

export function SaveToOnlineList({tracker, content, list, account, onClose}: {
  tracker: Tracker; content: Content; list?: OnlineList; account: string; onClose: () => void;
}) {
  const client = useQueryClient();
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Match>();
  const lookup = useQuery({
    queryKey: matchQueryKey(tracker, content),
    queryFn: async () => (await resolveMatch(tracker, content)) ?? null,
    enabled: tracker.account() === account && !searching && !selected,
    retry: false,
  });
  const match = selected ?? lookup.data;
  const save = useMutation({
    scope: {id: JSON.stringify([tracker.id, account, content.kind, match?.id])},
    mutationFn: async (entry: Match) => {
      if (!account || tracker.account() !== account || !tracker.addToList) {
        throw new Error('Your account changed. Reopen the library picker.');
      }
      return tracker.addToList({id: entry.id, kind: content.kind}, list?.id);
    },
    onSuccess: (_, entry) => {
      void client.invalidateQueries({queryKey: ['external-list', 'connected:' + tracker.id, account]});
      if (list && tracker.id === 'trakt') {
        void client.invalidateQueries({queryKey: ['external-list-tab', 'connected:trakt']});
      }
      void client.invalidateQueries({queryKey: ['feed-catalog', 'personal']});
      void client.invalidateQueries({queryKey: progressKey(tracker, {id: entry.id, kind: content.kind})});
    },
    retry: false,
  });
  const destination = list?.name ?? defaultListName(tracker);
  return <Panel title={tracker.name + ' · ' + destination} leading={<TrackerLogo id={tracker.id}/>}
    onClose={() => { if (!save.isPending) onClose(); }}>
    {save.isSuccess ? <>
      <Label>{save.data === 'existing' ? 'Already on your list' : 'Saved to ' + destination}{' · '}{match?.title}</Label>
      <Button label="Done" primary preferredFocus onPress={onClose}/>
    </> : !searching && match ? <>
      <TitleSummary match={match} kind={content.kind}/>
      <Button primary preferredFocus label={'Save to ' + destination} loading={save.isPending}
        onPress={() => save.mutate(match)}/>
      {save.error && <Label error>{save.error.message}</Label>}
      <Button label="Choose a different title" disabled={save.isPending}
        onPress={() => { save.reset(); setSearching(true); }}/>
    </> : !searching && lookup.isLoading ? <Loading label="Finding title…"/> :
      <TitleSearch tracker={tracker} content={content} onSelect={entry => {
        setSelected(entry);
        setSearching(false);
      }}/>}
  </Panel>;
}
