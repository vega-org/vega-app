import React, {useState} from 'react';
import {Linking, View} from 'react-native';
import {useMutation, useQueries, useQuery, useQueryClient} from '@tanstack/react-query';
import {findAnimePair} from '../../lib/tracking/anime';
import {animeServices, combinedAnime, combinedSetting, updatePair, type PairAction} from '../../lib/tracking/combined';
import {cancelPending, submit} from '../../lib/tracking/queue';
import {accountKey, matchKey, savedMatch, setTitleEnabled, titleEnabled, visibleFor, write} from '../../lib/tracking/storage';
import type {Content, ListStatus, Match, Suggestion} from '../../lib/tracking/types';
import {Button, IconAction, Label, Loading, Panel, Stepper} from './Controls';
import {StarSlider} from './Ratings';
import {TitleSearch} from './TitleSearch';
import {TrackerLogo} from './TrackerLogo';

type Props = {
  content: Content;
  confirmation?: Suggestion;
  onClose: () => void;
  openSwitcher?: () => void;
};
const labels = ['MAL', 'AniList'];
const statuses: ListStatus[] = ['Watching', 'Completed', 'On hold', 'Dropped', 'Plan to watch', 'Rewatching'];

export function CombinedDialog({content, confirmation, onClose, openSwitcher}: Props) {
  const client = useQueryClient();
  const [account] = useState(combinedAnime.account);
  const [editing, setEditing] = useState<number>();
  const [choosingStatus, setChoosingStatus] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [selected, setSelected] = useState<number | null | undefined>(confirmation?.episode);
  const [matches, setMatches] = useState(() => animeServices.map(service => savedMatch(service, content)));
  const [enabled, setEnabled] = useState(() => animeServices.map(service => titleEnabled(service, content) && visibleFor(service, content)));
  const [webError, setWebError] = useState(false);
  const movie = content.kind === 'movie';
  const existing = matches[0] ?? matches[1];
  const missing = matches[0] ? 1 : 0;
  const pair = useQuery({
    queryKey: ['tracking', account, 'anime-pair', missing, existing?.id],
    enabled: !!existing && !matches[missing],
    queryFn: async () => (await findAnimePair(existing!, missing === 1)) ?? null,
    retry: false,
  });
  const entries = matches.map((match, i) => match ?? (missing === i ? pair.data : undefined));
  const targets = entries.map(match => ({kind: content.kind, id: match?.id ?? ''}));
  const ready = entries.every(Boolean);
  const progress = useQueries({queries: animeServices.map((service, i) => ({
    queryKey: ['tracking', accountKey(service), 'progress', targets[i]],
    queryFn: () => service.progress(targets[i]),
    enabled: ready, retry: false, staleTime: 0,
  }))});
  function saveMatch(i: number, match: Match) {
    const service = animeServices[i];
    const key = matchKey(service, content);
    if (matches[i] && matches[i]?.id !== match.id) cancelPending(service, content);
    write(key, match);
    client.removeQueries({queryKey: ['tracking', accountKey(service), 'match', key]});
    setMatches(old => old.map((value, index) => index === i ? match : value));
  }
  function rememberPair() {
    entries.forEach((match, i) => {
      if (match && !matches[i]) saveMatch(i, match);
    });
  }
  const change = useMutation({
    mutationFn: async ({action, retry}: {action: PairAction; retry?: number[]}) => {
      if (!combinedSetting() || combinedAnime.account() !== account) throw new Error('Accounts changed. Reopen tracking.');
      rememberPair();
      return updatePair(targets, action, retry);
    },
    onSuccess: async failed => {
      await Promise.all(animeServices.map(async (service, i) => {
        if (failed.includes(i)) return;
        client.removeQueries({queryKey: ['tracking', accountKey(service), 'ratings', targets[i]]});
        await progress[i].refetch();
      }));
      setChoosingStatus(false);
    },
  });
  const counts = progress.map(query => movie ? Number(!!query.data?.movieWatched) : query.data?.watched.length ?? 0);
  const totals = progress.map(query => query.data?.total).filter((n): n is number => !!n);
  const limit = totals.length ? Math.min(...totals) : undefined;
  const high = Math.max(...counts);
  const differs = counts[0] !== counts[1];
  const episode = selected === undefined
    ? Math.min(high + (differs ? 0 : 1), limit ?? Infinity) : selected ?? undefined;
  const valid = movie || (!!episode && episode > 0 && (!limit || episode <= limit));
  const loaded = ready && progress.every(query => query.isSuccess);
  const busy = change.isPending || progress.some(query => query.isFetching);
  const canUpdate = loaded && valid && !busy;
  const tracking = enabled.every(Boolean) && matches.every(Boolean);
  const failed = change.data ?? [];
  const rated = progress.map(query => query.data?.personal);
  const close = () => {
    if (change.isPending) return;
    if (editing !== undefined) setEditing(undefined);
    else if (choosingStatus) setChoosingStatus(false);
    else if (removing) setRemoving(false);
    else onClose();
  };
  const search = editing ?? (!existing ? 1 : !ready && !pair.isLoading ? missing : undefined);
  const confirm = () => {
    if (!canUpdate || !combinedSetting() || combinedAnime.account() !== account) return;
    rememberPair();
    animeServices.forEach((service, i) => submit(service, {
      content, match: entries[i]!, action: 'watched', percent: 100, at: new Date().toISOString(),
      episode: !movie && episode ? {season: 1, episode} : undefined,
    }));
    onClose();
  };
  return <Panel title={combinedAnime.name} leading={<TrackerLogo id={combinedAnime.id} size={20}/>}
    onTitlePress={change.isPending ? undefined : openSwitcher} onClose={close}
    actions={!confirmation && ready && editing === undefined ?
      <IconAction icon="trash-can-outline" label="Remove tracking" disabled={busy} onPress={() => setRemoving(true)}/> : undefined}
    footer={confirmation && search === undefined ? <View style={{flexDirection: 'row', gap: 8}}>
      <View style={{flex: 1}}><Button label="Skip" onPress={onClose}/></View>
      <View style={{flex: 1}}><Button primary label="Update" disabled={!canUpdate} onPress={confirm}/></View>
    </View> : undefined}>
    {search !== undefined ? <>
      <Label bold>{'Search ' + labels[search]}</Label>
      {existing && editing === undefined && <Label>Choose the matching entry for {existing.title}.</Label>}
      <TitleSearch key={search} tracker={animeServices[search]} content={content} onSelect={match => {
        saveMatch(search, match);
        setEditing(undefined);
        change.reset();
        setSelected(confirmation?.episode);
      }}/>
    </> : removing ? <>
      <Label>Remove both matches and pending updates from Vega? Your online lists will stay unchanged.</Label>
      <Button label="Remove both matches" onPress={() => {
        for (const service of animeServices) {
          cancelPending(service, content);
          setTitleEnabled(service, content, false);
          const key = matchKey(service, content);
          write(key, undefined);
          client.removeQueries({queryKey: ['tracking', accountKey(service), 'match', key]});
        }
        onClose();
      }}/>
      <Button label="Cancel" onPress={close}/>
    </> : <>
      {entries.map((match, i) => match && <View key={i} style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
        <TrackerLogo id={animeServices[i].id} size={22}/>
        <View style={{flex: 1}}>
          <Label bold>{match.title}</Label>
          {progress[i].data && <Label>{[labels[i], progress[i].data?.listStatus,
            movie ? (counts[i] ? 'Watched' : 'Unwatched') : counts[i] + '/' + (progress[i].data?.total ?? '?') + ' episodes',
            rated[i] ? '★ ' + rated[i] : undefined].filter(Boolean).join(' · ')}</Label>}
        </View>
        <IconAction icon="web" label={'Open on ' + labels[i]} onPress={() => {
          animeServices[i].resolveUrl!(targets[i]).then(url => url && Linking.openURL(url)).catch(() => setWebError(true));
        }}/>
        <IconAction icon="pencil-outline" label={'Change ' + labels[i] + ' match'} disabled={busy} onPress={() => setEditing(i)}/>
      </View>)}
      {webError && <Label error>Could not open the title.</Label>}
      {(busy || pair.isLoading) && <Loading compact/>}
      {progress.map((query, i) => query.isError && <Button key={i} label={'Retry ' + labels[i] + ' progress'}
        onPress={() => query.refetch()}/>)}
      {loaded && differs && <Label>Progress differs. Updating advances each list up to your selection without lowering progress.</Label>}
      {change.error && <Label error>{change.error.message}</Label>}
      {!!failed.length && !change.isPending && <Label error>
        {failed.map(i => labels[i]).join(' & ')} could not be updated.
      </Label>}
      {!!failed.length && !change.isPending && <Button label={'Retry ' + failed.map(i => labels[i]).join(' & ')}
        onPress={() => change.mutate({action: change.variables!.action, retry: failed})}/>}
      {!confirmation && <>
        {enabled[0] !== enabled[1] && <Label>{labels[enabled.indexOf(true)]} tracking is on.</Label>}
        <Button label={tracking ? 'Stop tracking both' : 'Track on both'} primary={!tracking} disabled={busy} onPress={() => {
          if (!tracking) rememberPair();
          animeServices.forEach(service => {
            setTitleEnabled(service, content, !tracking);
            if (tracking) cancelPending(service, content);
          });
          setEnabled([!tracking, !tracking]);
        }}/>
      </>}
      {loaded && !movie && <View style={{flexDirection: 'row'}}>
        <Stepper label="Episode" minimum={1} value={episode} onChange={value => setSelected(value ?? null)}
          options={limit ? Array.from({length: limit}, (_, i) => i + 1) : undefined}/>
      </View>}
      {loaded && !confirmation && <>
        <Button primary label={movie ? 'Mark watched' : 'Set progress'} disabled={!canUpdate || (movie ? !differs && high > 0 : episode! <= Math.min(...counts))}
          onPress={() => change.mutate({action: {kind: 'progress', watched: true, episode: movie ? undefined : episode}})}/>
        {!differs && high > 0 && (movie || episode === high) && <Button label="Mark unwatched" disabled={busy}
          onPress={() => change.mutate({action: {kind: 'progress', watched: false, episode: movie ? undefined : high}})}/>}
        <Button label="List status" disabled={busy} onPress={() => setChoosingStatus(!choosingStatus)}/>
        {choosingStatus && <>
          <Label>Completed marks all known episodes watched on both lists.</Label>
          {statuses.map(status => <Button key={status} label={status} disabled={busy}
            onPress={() => change.mutate({action: {kind: 'status', status}})}/>)}
        </>}
        <Label>Slide to rate. MAL rounds half stars up.</Label>
        <StarSlider score={rated[1] ?? rated[0] ?? 0} disabled={busy}
          onRate={score => change.mutate({action: {kind: 'rate', score}})}/>
        {rated.some(Boolean) && <Button label="Remove rating" disabled={busy}
          onPress={() => change.mutate({action: {kind: 'rate'}})}/>}
      </>}
    </>}
  </Panel>;
}
