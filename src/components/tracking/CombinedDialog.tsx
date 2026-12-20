import React, {useEffect, useState} from 'react';
import {Linking, View} from 'react-native';
import {useMutation, useQueries, useQuery, useQueryClient} from '@tanstack/react-query';
import {findAnimePair} from '../../lib/tracking/anime';
import {animeServices, combinedAnime, combinedSetting, updatePair, type PairAction} from '../../lib/tracking/combined';
import {isLastEpisode} from '../../lib/tracking/episode';
import {cancelPending, submit} from '../../lib/tracking/queue';
import {accountKey, matchKey, savedMatch, setTitleEnabled, titleEnabled, visibleFor, write} from '../../lib/tracking/storage';
import type {Content, Match, Suggestion, Tracker} from '../../lib/tracking/types';
import {matchQueryKey} from '../../lib/tracking/ratingPrefetch';
import {TVFocusable} from '../tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';
import LoadingIndicator from '../ui/LoadingIndicator';
import {Button, IconAction, Label, Loading, Panel, StatusPanel, Stepper, Title, TrackToggle} from './Controls';
import {RatingBar} from './Ratings';
import {TitleSearch} from './TitleSearch';
import {TrackerLogo} from './TrackerLogo';

type Props = {
  content: Content;
  confirmation?: Suggestion;
  ratingOnly?: Suggestion;
  onClose: () => void;
  openSwitcher?: () => void;
  onOpenService?: (service: Tracker) => void;
};
const labels = ['MAL', 'AniList'];

export function CombinedDialog({content, confirmation, ratingOnly, onClose, openSwitcher, onOpenService}: Props) {
  const colors = useM3Colors();
  const client = useQueryClient();
  const [account] = useState(combinedAnime.account);
  const [editing, setEditing] = useState<number>();
  const [choosingStatus, setChoosingStatus] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [selected, setSelected] = useState<number | null | undefined>((confirmation ?? ratingOnly)?.episode);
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
      if (action.kind === 'delete') {
        await Promise.all((retry ?? [0, 1]).map(i => cancelPending(animeServices[i], content, entries[i]?.id)));
      }
      return updatePair(targets, action, retry);
    },
    onSuccess: async (failed, {action}) => {
      await Promise.all(animeServices.map(async (service, i) => {
        if (failed.includes(i)) return;
        client.removeQueries({queryKey: ['tracking', accountKey(service), 'ratings', targets[i]]});
        await progress[i].refetch();
      }));
      if (action.kind === 'delete') {
        if (!failed.length) {
          setConfirmDelete(false);
          setRemoving(false);
          onClose();
        }
        return;
      }
      if (!failed.length) setChoosingStatus(false);
    },
  });
  const logo = <TrackerLogo id={combinedAnime.id} size={20}/>;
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
  const listStatuses = progress.map(query => query.data?.listStatus);
  const sameStatus = !!listStatuses[0] && listStatuses[0] === listStatuses[1];
  const sharedStatus = sameStatus ? listStatuses[0] : undefined;
  const statusSummary = sharedStatus
    ?? (listStatuses[0] && listStatuses[1]
      ? listStatuses[0] + ' / ' + listStatuses[1]
      : listStatuses[0]
        ? 'MAL ' + listStatuses[0]
        : listStatuses[1]
          ? 'AniList ' + listStatuses[1]
          : 'Choose status');
  const ratingAction = change.isPending && change.variables?.action.kind === 'rate' ? change.variables.action : undefined;
  const ratingPending = !!ratingAction;
  const progressPending = change.isPending && change.variables?.action.kind === 'progress';
  const ratingScore = ratingAction ? ratingAction.score : rated[1] ?? rated[0];
  const ratingNote = rated[0] && rated[1]
    ? (rated[0] !== rated[1] ? 'MAL ' + rated[0] + ' · AL ' + rated[1] : undefined)
    : rated[0] ? 'MAL ' + rated[0] : rated[1] ? 'AL ' + rated[1] : undefined;
  const hasPersonalRating = rated.some(Boolean);
  const isPlayerPrompt = Boolean(confirmation || ratingOnly);
  const isLastOrMovie = loaded && (movie || isLastEpisode(
    episode ? {season: 1, episode} : undefined,
    {watched: [], total: limit},
    undefined,
    true,
  ));
  const [allowRatingPrompt, setAllowRatingPrompt] = useState(false);
  useEffect(() => {
    setAllowRatingPrompt(false);
  }, [episode, movie]);
  useEffect(() => {
    if (isPlayerPrompt && isLastOrMovie && !hasPersonalRating) {
      setAllowRatingPrompt(true);
    }
  }, [isPlayerPrompt, isLastOrMovie, hasPersonalRating]);
  const progressError = progress.some(query => query.isError);
  useEffect(() => {
    if (!ratingOnly) return;
    if (!account || !combinedSetting() || (!existing && !pair.isLoading) || (!ready && !pair.isLoading) || progressError) {
      onClose();
      return;
    }
    if (loaded && (!isLastOrMovie || (hasPersonalRating && !allowRatingPrompt))) {
      onClose();
    }
  }, [ratingOnly, account, existing, pair.isLoading, ready, progressError, loaded, isLastOrMovie, hasPersonalRating, allowRatingPrompt, onClose]);
  const canUndo = !differs && high > 0 && (movie || episode === high);
  const statusFailed = change.variables?.action.kind === 'status' && !change.isPending && failed.length > 0;
  const close = () => {
    if (change.isPending) return;
    if (editing !== undefined) setEditing(undefined);
    else if (choosingStatus) setChoosingStatus(false);
    else if (confirmDelete) {
      change.reset();
      setConfirmDelete(false);
    } else if (removing) {
      change.reset();
      setRemoving(false);
    } else onClose();
  };
  const search = editing ?? (!existing ? 1 : !ready && !pair.isLoading ? missing : undefined);
  const confirm = () => {
    if (!canUpdate || !combinedSetting() || combinedAnime.account() !== account) return;
    rememberPair();
    animeServices.forEach((service, i) => submit(service, {
      content, match: entries[i]!, action: 'watched', percent: 100, at: new Date().toISOString(), confirmed: true,
      episode: !movie && episode ? {season: 1, episode} : undefined,
    }));
    onClose();
  };
  if (choosingStatus && search === undefined) {
    const title = entries[0]?.title === entries[1]?.title
      ? entries[0]?.title ?? ''
      : 'MAL: ' + (entries[0]?.title ?? '–') + ' · AniList: ' + (entries[1]?.title ?? '–');
    const statusNote = !sameStatus && listStatuses.some(Boolean)
      ? 'MAL: ' + (listStatuses[0] ?? 'Not on list') + ' · AniList: ' + (listStatuses[1] ?? 'Not on list')
      : undefined;
    return <StatusPanel
      leading={logo}
      title={title}
      statusNote={statusNote}
      note="Completed marks all known episodes watched on both lists."
      currentStatus={sharedStatus}
      pending={busy}
      error={change.error?.message}
      extra={statusFailed ? <>
        <Label error>{failed.map(i => labels[i]).join(' & ')} could not be updated.</Label>
        <Button label={'Retry ' + failed.map(i => labels[i]).join(' & ')} disabled={busy}
          onPress={() => change.mutate({action: change.variables!.action, retry: failed})}/>
      </> : undefined}
      onSelect={status => change.mutate({action: {kind: 'status', status}})}
      onClose={close}/>;
  }
  if (removing && search === undefined) {
    const deletePending = change.isPending && change.variables?.action.kind === 'delete';
    const deleteFailed = change.variables?.action.kind === 'delete' && !change.isPending && failed.length > 0;
    return <Panel title="Manage tracking" leading={logo} closeLabel="Back" onClose={close}>
      {confirmDelete ? <>
        <Label bold>Remove from MAL & AniList?</Label>
        <Label>This deletes the entry, progress, and rating from both your MyAnimeList and AniList lists and clears pending updates. This cannot be undone.</Label>
        <Button primary
          leading={deletePending ? <LoadingIndicator size={18} color={colors.onPrimary}/> : undefined}
          label="Remove from both lists"
          disabled={deletePending}
          onPress={() => change.mutate({action: {kind: 'delete'}})}/>
        {change.error && <Label error>{change.error.message}</Label>}
        {deleteFailed && <>
          <Label error>{failed.map(i => labels[i]).join(' & ')} could not be removed.</Label>
          <Button label={'Retry ' + failed.map(i => labels[i]).join(' & ')} disabled={deletePending}
            onPress={() => change.mutate({action: {kind: 'delete'}, retry: failed})}/>
        </>}
        <Button label="Cancel" disabled={deletePending} onPress={close}/>
      </> : <>
        <Label bold>Remove tracking in Vega</Label>
        <Label>Clear saved matches and pending updates from Vega only. Your online lists stay unchanged.</Label>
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
        <Label bold>Delete from online lists</Label>
        <Label>Delete this entry, progress, and rating from your MAL and AniList accounts.</Label>
        <Button label="Remove from MAL & AniList…" onPress={() => {
          change.reset();
          setConfirmDelete(true);
        }}/>
        <Button label="Cancel" onPress={close}/>
      </>}
    </Panel>;
  }
  if (ratingOnly && search === undefined) {
    const headerEntry = entries[0] ?? entries[1];
    if (!allowRatingPrompt || !headerEntry) {
      return <Panel title={combinedAnime.name} leading={logo} closeLabel="Skip" onClose={close}
        footer={<Button label="Skip" onPress={close}/>}>
        <Loading compact label="Checking rating…"/>
      </Panel>;
    }
    return <Panel title={'Rate on ' + combinedAnime.name} leading={logo} closeLabel="Skip" onClose={close}
      footer={<Button label={hasPersonalRating ? 'Done' : 'Skip'} preferredFocus onPress={close}/>}>
      <Title match={headerEntry} content={content} compact backdrop={content.background}/>
      {change.error && <Label error>{change.error.message}</Label>}
      {!!failed.length && !change.isPending && <Label error>
        {failed.map(i => labels[i]).join(' & ')} could not be updated.
      </Label>}
      {!!failed.length && !change.isPending && <Button label={'Retry ' + failed.map(i => labels[i]).join(' & ')}
        onPress={() => change.mutate({action: change.variables!.action, retry: failed})}/>}
      <View style={{borderTopWidth: 1, borderColor: colors.outlineVariant, paddingTop: 12}}>
        <RatingBar
          score={ratingScore}
          disabled={busy}
          pending={ratingPending}
          canRemove={hasPersonalRating}
          right={ratingNote ? <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>{ratingNote}</AppText> : undefined}
          caption="MAL rounds half stars up."
          onRate={score => change.mutate({action: {kind: 'rate', score}})}
          onRemove={() => change.mutate({action: {kind: 'rate'}})}/>
      </View>
    </Panel>;
  }
  const headerEntry = entries[0] ?? entries[1];
  return <Panel title={combinedAnime.name} leading={logo}
    onTitlePress={change.isPending ? undefined : openSwitcher}
    closeLabel={editing !== undefined && ready ? 'Back' : 'Close'} onClose={close}
    actions={!confirmation && ready && editing === undefined ?
      <IconAction icon="trash-can-outline" label="Remove tracking" disabled={busy} onPress={() => {
        change.reset();
        setRemoving(true);
      }}/> : undefined}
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
    </> : <>
      {confirmation && headerEntry && <Title match={headerEntry} content={content} compact backdrop={content.background}/>}
      {entries.map((match, i) => match && <View key={i} style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
        <TrackerLogo id={animeServices[i].id} size={22}/>
        <TVFocusable style={{flex: 1}} borderRadius={12} accessibilityRole="button"
          accessibilityLabel={'Open ' + labels[i] + ' tracking'}
          disabled={!onOpenService || !!confirmation || busy}
          onPress={() => {
            // Hand the individual page the entry shown here so it skips its own lookup.
            client.setQueryData(matchQueryKey(animeServices[i], content), match);
            onOpenService?.(animeServices[i]);
          }}>
          {/* The player prompt already shows the title above; keep each row to one line. */}
          {!confirmation && <Label bold>{match.title}</Label>}
          {progress[i].data && <Label lines={confirmation ? 1 : undefined}>{[labels[i], progress[i].data?.listStatus,
            movie ? (counts[i] ? 'Watched' : 'Unwatched') : counts[i] + '/' + (progress[i].data?.total ?? '?') + ' episodes',
            rated[i] ? '★ ' + rated[i] : undefined].filter(Boolean).join(' · ')}</Label>}
        </TVFocusable>
        <IconAction icon="web" label={'Open on ' + labels[i]} onPress={() => {
          animeServices[i].resolveUrl!(targets[i]).then(url => url && Linking.openURL(url)).catch(() => setWebError(true));
        }}/>
        {!confirmation && <IconAction icon="pencil-outline" label={'Change ' + labels[i] + ' match'} disabled={busy} onPress={() => setEditing(i)}/>}
      </View>)}
      {webError && <Label error>Could not open the title.</Label>}
      {!loaded && (pair.isLoading || progress.some(q => q.isFetching)) && <Loading compact/>}
      {progress.map((query, i) => query.isError && <Button key={i} label={'Retry ' + labels[i] + ' progress'}
        onPress={() => query.refetch()}/>)}
      {!confirmation && <>
        <TrackToggle label="Track on both" checked={tracking} disabled={busy} onPress={() => {
          if (!tracking) rememberPair();
          animeServices.forEach(service => {
            setTitleEnabled(service, content, !tracking);
            if (tracking) cancelPending(service, content);
          });
          setEnabled([!tracking, !tracking]);
        }}/>
        {enabled[0] !== enabled[1] && <Label>{labels[enabled.indexOf(true)]} tracking is on.</Label>}
        <Button label={'List status · ' + statusSummary} disabled={!loaded || busy}
          onPress={() => {
            change.reset();
            setChoosingStatus(true);
          }}/>
      </>}
      {loaded && differs && !confirmation && <Label>Progress differs. Updating advances each list up to your selection without lowering progress.</Label>}
      {loaded && !movie && <View style={{flexDirection: 'row'}}>
        <Stepper label="Episode" minimum={1} value={episode} onChange={value => setSelected(value ?? null)}
          options={limit ? Array.from({length: limit}, (_, i) => i + 1) : undefined}/>
      </View>}
      {loaded && !confirmation && <>
        <Button primary
          leading={progressPending ? <LoadingIndicator size={18} color={colors.onPrimary}/> : undefined}
          label={canUndo ? 'Mark unwatched' : movie ? 'Mark watched' : 'Set progress'}
          disabled={canUndo ? busy : !canUpdate || (movie ? !differs && high > 0 : episode! <= Math.min(...counts))}
          onPress={() => change.mutate({action: {kind: 'progress', watched: !canUndo, episode: movie ? undefined : canUndo ? high : episode}})}/>
      </>}
      {change.error && <Label error>{change.error.message}</Label>}
      {!!failed.length && !change.isPending && <Label error>
        {failed.map(i => labels[i]).join(' & ')} could not be updated.
      </Label>}
      {!!failed.length && !change.isPending && <Button label={'Retry ' + failed.map(i => labels[i]).join(' & ')}
        onPress={() => change.mutate({action: change.variables!.action, retry: failed})}/>}
      {((loaded && !confirmation) || allowRatingPrompt) && <View style={{borderTopWidth: 1, borderColor: colors.outlineVariant, paddingTop: 12}}>
        <RatingBar
          score={ratingScore}
          disabled={busy}
          pending={ratingPending}
          canRemove={hasPersonalRating}
          right={ratingNote ? <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>{ratingNote}</AppText> : undefined}
          caption="MAL rounds half stars up."
          onRate={score => change.mutate({action: {kind: 'rate', score}})}
          onRemove={() => change.mutate({action: {kind: 'rate'}})}/>
      </View>}
    </>}
  </Panel>;
}
