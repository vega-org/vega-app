import React, {useEffect, useMemo, useState} from 'react';
import {Linking, useWindowDimensions, View} from 'react-native';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {completeEpisode, isLastEpisode} from '../../lib/tracking/episode';
import {cancelPending, submit} from '../../lib/tracking/queue';
import {episodesKey, matchQueryKey, progressKey, ratingsKey} from '../../lib/tracking/ratingPrefetch';
import {trackers as registeredTrackers} from '../../lib/tracking/registry';
import {accountKey, matchKey, resolveMatch, savedMatch, setTitleEnabled, titleEnabled, write} from '../../lib/tracking/storage';
import type {Content, Episode, ListStatus, Match, Progress, Suggestion, Target, Tracker} from '../../lib/tracking/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';
import LoadingIndicator from '../ui/LoadingIndicator';
import {connectedOrAll, trackingChoices, type TrackerChoice} from '../../lib/tracking/combined';
import {CombinedDialog} from './CombinedDialog';
import {Login} from './Account';
import {Button, IconAction, Label, Loading, Panel, StatusPanel, Stepper, Title, TrackToggle} from './Controls';
import {Ratings} from './Ratings';
import {TitleSearch} from './TitleSearch';
import {TrackerLogo} from './TrackerLogo';

type Props = {
  tracker: Tracker;
  content: Content;
  onClose: () => void;
  confirmation?: Suggestion;
  ratingOnly?: Suggestion;
  availableTrackers?: readonly Tracker[];
  onSelectTracker?: (tracker: TrackerChoice) => void;
  onSelectVega?: () => void;
  vegaLabel?: string;
};

type MatchedProps = Props & {
  match: Match;
  onEdit: () => void;
  onSwitchTracker?: () => void;
};
const pad = (value: number) => String(value).padStart(2, '0');
const episodeKey = (item: Episode) => item.season + ':' + item.episode;
const trackerLabel = (tracker: TrackerChoice) => tracker.shortName ?? tracker.name;

function panelHeight({content, confirmation, ratingOnly}: Props) {
  if (confirmation || ratingOnly) return undefined;
  return content.kind === 'movie' ? 460 : 650;
}

function Removal({tracker, content, onClose, match, back}: MatchedProps & {back: () => void}) {
  const client = useQueryClient();
  const [history, setHistory] = useState(false);
  const title = {kind: content.kind, id: match.id};
  const label = trackerLabel(tracker);
  const remove = useMutation({
    mutationFn: async () => {
      await cancelPending(tracker, content, history ? match.id : undefined);
      if (history) {
        await tracker.deleteHistory?.(title);
        client.setQueryData<Progress>(progressKey(tracker, title), old =>
          old && {...old, watched: [], movieWatched: false, listStatus: undefined, personal: undefined});
        client.removeQueries({queryKey: ['tracking', accountKey(tracker), 'ratings', title]});
      } else {
        setTitleEnabled(tracker, content, false);
        write(matchKey(tracker, content), undefined);
        client.removeQueries({queryKey: ['tracking', accountKey(tracker), 'match', matchKey(tracker, content)]});
      }
    },
    onSuccess: onClose,
  });
  return <>
    <Title content={content} match={match} compact={false}/>
    {history ? <>
      <Label bold>
        {tracker.animeList ? `Remove ${match.title} from ${label}?` : `Delete all watch history for ${match.title}?`}
      </Label>
      <Label>
        {tracker.animeList
          ? `This deletes the entry, progress, and rating from your ${tracker.name} list and clears pending updates. This cannot be undone.`
          : `This removes every play of ${content.kind === 'movie' ? 'this movie' : 'all episodes of this show'} from ${tracker.name} and clears pending updates. This cannot be undone.`}
      </Label>
      <Button primary label={tracker.animeList ? 'Remove from list' : 'Delete history'}
        disabled={remove.isPending} loading={remove.isPending} onPress={() => remove.mutate()}/>
      <Button label="Cancel" disabled={remove.isPending} onPress={() => setHistory(false)}/>
    </> : <>
      <Label bold>Remove tracking in Vega</Label>
      <Label>Clear this saved match and pending updates from Vega only. Your {label} list stays unchanged.</Label>
      <Button label="Remove tracking" disabled={remove.isPending} loading={remove.isPending} onPress={() => remove.mutate()}/>
      {tracker.deleteHistory && <>
        <Label bold>{tracker.animeList ? `Delete from ${label}` : `Delete ${label} history`}</Label>
        <Label>
          {tracker.animeList
            ? `Delete this entry, progress, and rating from your ${tracker.name} account.`
            : `Remove all watched plays of this title from ${tracker.name}.`}
        </Label>
        <Button
          label={tracker.animeList ? `Remove from ${label}…` : `Delete ${label} history…`}
          disabled={remove.isPending}
          onPress={() => setHistory(true)}/>
      </>}
      <Button label="Cancel" disabled={remove.isPending} onPress={back}/>
    </>}
    {remove.error && <Label error>{remove.error.message}</Label>}
  </>;
}

function Manage(props: MatchedProps) {
  const {tracker, content, match, confirmation, ratingOnly, onClose, onEdit, onSwitchTracker} = props;
  const label = trackerLabel(tracker);
  const logo = <TrackerLogo id={tracker.id} size={22}/>;
  const colors = useM3Colors();
  const client = useQueryClient();
  const compact = useWindowDimensions().height < 440;
  const movie = content.kind === 'movie';
  const title = {kind: content.kind, id: match.id};
  const initialSuggestion = confirmation ?? ratingOnly;
  const isPlayerPrompt = Boolean(confirmation || ratingOnly);
  const [selection, setSelection] = useState<Partial<Episode> | undefined>(
    initialSuggestion && tracker.cumulative ? {...initialSuggestion, season: 1} : initialSuggestion);
  const [bulk, setBulk] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [openingUrl, setOpeningUrl] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [enabled, setEnabled] = useState(() => titleEnabled(tracker, content));
  const progress = useQuery({
    queryKey: progressKey(tracker, title),
    queryFn: () => tracker.progress(title),
    staleTime: 0, retry: false,
  });
  const [statusOpen, setStatusOpen] = useState(false);
  const statusChange = useMutation({
    mutationFn: (value: ListStatus) => tracker.setStatus!(title, value),
    onSuccess: async () => {
      await progress.refetch();
      setStatusOpen(false);
    },
  });
  const catalog = useQuery({
    queryKey: episodesKey(tracker, match.id),
    queryFn: () => tracker.episodes!(match.id),
    enabled: !movie && !!tracker.episodes,
    staleTime: 30 * 60 * 1000, retry: false,
  });
  const data = progress.data;
  const episodes = catalog.data?.length ? catalog.data : undefined;
  const available = episodes ?? data?.available;
  const seasons = useMemo(() => {
    const groups = new Map<number, number[]>();
    for (const item of available ?? []) {
      const numbers = groups.get(item.season) ?? [];
      numbers.push(item.episode);
      groups.set(item.season, numbers);
    }
    return groups;
  }, [available]);
  const current = selection ?? data?.next ?? data?.watched.at(-1) ??
    available?.find(item => item.season > 0) ?? available?.[0] ?? {season: 1, episode: 1};
  const episode = movie ? undefined : completeEpisode(current);
  const numbers = current.season === undefined ? undefined : seasons.get(current.season);
  const listed = episode && episodes?.find(e => e.season === episode.season && e.episode === episode.episode);
  const target: Target = {...title, episode, episodeId: listed?.id};
  const details = useQuery({
    queryKey: ['tracking', accountKey(tracker), 'episode', target],
    enabled: !ratingOnly && !tracker.cumulative && !!episode && !episodes && !catalog.isLoading && (!!confirmation || !progress.isLoading),
    retry: false, staleTime: 30 * 60 * 1000,
    queryFn: () => tracker.episodeTitle(target),
  });
  const canRate = typeof tracker.rate === 'function';
  const isLast = movie || isLastEpisode(episode, data, episodes, tracker.cumulative);
  const ratingsQuery = useQuery({
    queryKey: ratingsKey(tracker, title),
    queryFn: () => tracker.ratings(title),
    enabled: isPlayerPrompt && isLast && canRate,
    retry: false,
  });
  const [allowRatingPrompt, setAllowRatingPrompt] = useState(false);
  useEffect(() => {
    setAllowRatingPrompt(false);
  }, [match.id, episode?.season, episode?.episode]);
  useEffect(() => {
    if (isPlayerPrompt && isLast && ratingsQuery.isSuccess && !ratingsQuery.data?.personal) {
      setAllowRatingPrompt(true);
    }
  }, [isPlayerPrompt, isLast, ratingsQuery.isSuccess, ratingsQuery.data?.personal]);
  useEffect(() => {
    if (!ratingOnly) return;
    if (!canRate) {
      onClose();
      return;
    }
    if (!movie && (progress.isError || (progress.isSuccess && !catalog.isLoading && !isLast))) {
      onClose();
      return;
    }
    if (isLast && (ratingsQuery.isError || (ratingsQuery.isSuccess && !!ratingsQuery.data?.personal && !allowRatingPrompt))) {
      onClose();
    }
  }, [
    ratingOnly,
    canRate,
    movie,
    progress.isError,
    progress.isSuccess,
    catalog.isLoading,
    isLast,
    ratingsQuery.isError,
    ratingsQuery.isSuccess,
    ratingsQuery.data?.personal,
    allowRatingPrompt,
    onClose,
  ]);
  const status = details.error && 'status' in details.error ? details.error.status : undefined;
  const offline = details.isError && status !== 404 && status !== 401 && status !== 422;
  const valid = movie || (!!episode && (tracker.cumulative ? !!data && (!data.total || episode.episode <= data.total) : episodes ? !!listed : details.isSuccess));
  const watchedSet = useMemo(() => new Set(data?.watched.map(episodeKey)), [data]);
  // Cumulative lists store one count, so only the latest episode reads as watched.
  const watched = movie ? data?.movieWatched : !!episode && (tracker.cumulative
    ? episode.episode === (data?.watched.length ?? 0) : watchedSet.has(episodeKey(episode)));
  const batch = episode ? (data?.available ?? available)?.filter(item =>
    (item.season === episode.season && item.episode <= episode.episode ||
      item.season > 0 && item.season < episode.season) && !watchedSet.has(episodeKey(item))) : undefined;
  const mutation = useMutation({
    mutationFn: async (all: boolean) => {
      await tracker.setWatched(tracker.cumulative ? {...target, exact: true} : target, all || !watched, all ? batch : undefined);
    },
    onSuccess: (_, all) => {
      setBulk(false);
      setSelection(current);
      if (tracker.cumulative) {
        progress.refetch();
        return;
      }
      client.setQueryData<Progress>(progressKey(tracker, title), previous => {
        if (!previous) return previous;
        if (!episode) return {...previous, movieWatched: !watched};
        const updated = all ? [...previous.watched, ...(batch ?? [])] : watched ?
          previous.watched.filter(item => episodeKey(item) !== episodeKey(episode)) : [...previous.watched, episode];
        return {...previous, watched: updated};
      });
    },
  });
  const change = (value: Partial<Episode>) => {
    setBulk(false);
    setSelection({...current, ...value});
  };
  const total = episodes?.length ?? data?.total ?? available?.length;
  const count = data?.watched.length ?? 0;
  const height = panelHeight(props);
  const choices = !movie && <>
    <View style={{flexDirection: 'row', gap: 12}}>
      {!tracker.cumulative && <Stepper label="Season" minimum={0} value={current.season}
        options={seasons.size ? [...seasons.keys()] : undefined}
        onChange={season => change({season, episode: season === undefined ? undefined : seasons.get(season)?.[0] ?? 1})}/>}
      <Stepper label="Episode" minimum={1} value={current.episode} options={numbers}
        onChange={number => change({episode: number})}/>
    </View>
    <View style={{minHeight: compact || confirmation ? 26 : 40, justifyContent: 'center'}}>
      {valid && episode ? <AppText role="bodyMediumEmphasized" numberOfLines={compact ? 1 : 2}
        style={{color: colors.onSurface}}>
        {tracker.cumulative ? 'Through episode ' + episode.episode + (total ? ' of ' + total : '') : `S${pad(episode.season)}E${pad(episode.episode)} · ${listed?.title ?? details.data}`}
      </AppText> : !episode ? <Label>{tracker.cumulative ? 'Enter an episode.' : 'Enter a season and episode.'}</Label> :
        tracker.cumulative && !progress.isLoading ? <Label error>{progress.error?.message || 'Choose an episode in this entry.'}</Label> :
        episodes ? <Label error>Choose an episode in this series.</Label> :
        confirmation && offline ? <Label>Episode title unavailable offline — update will sync when online.</Label> :
        details.error ? <Label error>{details.error.message}</Label> : <Loading compact label="Loading episodes…"/>}
    </View>
  </>;

  const canOpenUrl = Boolean(match.url || tracker.resolveUrl);
  const openWeb = async () => {
    if (openingUrl || !canOpenUrl) return;
    setUrlError('');
    let url = match.url;
    if (!url && tracker.resolveUrl) {
      setOpeningUrl(true);
      try {
        url = await tracker.resolveUrl(title);
        if (url) {
          const updated = {...match, url};
          const key = matchKey(tracker, content);
          if (savedMatch(tracker, content)) write(key, updated);
          client.setQueryData(
            ['tracking', accountKey(tracker), 'match', key, content.imdbId, content.tmdbId],
            updated,
          );
        }
      } catch (reason) {
        setUrlError(reason instanceof Error ? reason.message : String(reason));
        return;
      } finally {
        setOpeningUrl(false);
      }
    }
    if (!url) {
      setUrlError('No ' + label + ' URL available.');
      return;
    }
    Linking.openURL(url).catch(() => setUrlError('Could not open ' + url));
  };
  const web = canOpenUrl ? (
    <IconAction
      icon="web"
      label={'Open on ' + label}
      disabled={openingUrl}
      onPress={() => {
        openWeb().catch(() => {});
      }}
    />
  ) : null;
  const edit = <IconAction icon="pencil-outline" label="Change match" onPress={onEdit}/>;
  if (ratingOnly) {
    if (!allowRatingPrompt) {
      return <Panel title={label} leading={logo} closeLabel="Skip" onClose={onClose}
        footer={<Button label="Skip" onPress={onClose}/>}>
        <Loading compact label="Checking rating…"/>
      </Panel>;
    }
    return <Panel title={'Rate on ' + label} leading={logo} actions={web} closeLabel="Skip" onClose={onClose}
      footer={<Button label={ratingsQuery.data?.personal ? 'Done' : 'Skip'} preferredFocus onPress={onClose}/>}>
      <Title match={match} content={content} compact backdrop={content.background}/>
      <Ratings tracker={tracker} target={title}/>
      {!!urlError && <Label error>{urlError}</Label>}
    </Panel>;
  }
  if (confirmation) {
    const canConfirm = valid || (!!episode && !episodes && offline);
    return <Panel title={'Update ' + label + '?'} leading={logo} actions={web}
      onClose={onClose} footer={<View style={{flexDirection: 'row', gap: 10}}>
        <View style={{flex: 1}}><Button label="Skip" onPress={onClose}/></View>
        <View style={{flex: 1.6}}>
          <Button primary preferredFocus label="Update" disabled={!canConfirm} onPress={() => {
            submit(tracker, {content, match, episode, action: 'watched', at: new Date().toISOString(), percent: 100, confirmed: true});
            onClose();
          }}/>
        </View>
      </View>}>
      <Title match={match} content={content} compact backdrop={content.background}/>
      {tracker.cumulative && !movie && <Label>Check the anime entry. This includes all earlier episodes.</Label>}
      {choices}
      {allowRatingPrompt && <Ratings tracker={tracker} target={title}/>}
      {!!urlError && <Label error>{urlError}</Label>}
    </Panel>;
  }

  if (bulk && episode && batch && batch.length > 1) {
    const cancel = () => {
      if (mutation.isPending) return;
      mutation.reset();
      setBulk(false);
    };
    return <Panel key="confirm-batch" title="Mark episodes watched?" onClose={cancel}
      footer={<View style={{flexDirection: 'row', gap: 10}}>
        <View style={{flex: 1}}>
          <Button label="Cancel" preferredFocus disabled={mutation.isPending} onPress={cancel}/>
        </View>
        <View style={{flex: 1.5}}>
          <Button primary label="Mark watched" disabled={mutation.isPending}
            onPress={() => mutation.mutate(true)}/>
        </View>
      </View>}>
      <Title match={match} content={content} compact/>
      <Label>{`Mark ${batch.length} unwatched episodes through S${pad(episode.season)}E${pad(episode.episode)} as watched on ${label}?`}</Label>
      {mutation.isPending && <Loading compact label="Updating watch history…"/>}
      {(mutation.error || urlError) && <Label error>{mutation.error?.message || urlError}</Label>}
    </Panel>;
  }

  if (statusOpen) {
    const back = () => {if (!statusChange.isPending) setStatusOpen(false);};
    return <StatusPanel leading={logo} title={match.title}
      note="Completed marks all known episodes watched."
      currentStatus={data?.listStatus} pending={statusChange.isPending} error={statusChange.error?.message}
      onSelect={value => statusChange.mutate(value)} onClose={back}/>;
  }

  if (removing) return <Panel title="Manage tracking" leading={logo} height={height} closeLabel="Back" onClose={() => setRemoving(false)}>
    <Removal {...props} back={() => setRemoving(false)}/>
  </Panel>;

  return <Panel title={label} leading={logo} onTitlePress={onSwitchTracker} height={height} onClose={onClose}
    actions={<>{web}{edit}<IconAction icon="trash-can-outline" label="Delete options" onPress={() => setRemoving(true)}/></>}>
    <Title match={match} content={content} compact={false}/>
    <TrackToggle label={movie ? 'Track this movie' : 'Track this show'} checked={enabled} onPress={() => {
      setTitleEnabled(tracker, content, !enabled);
      if (enabled) cancelPending(tracker, content);
      else write(matchKey(tracker, content), match);
      setEnabled(!enabled);
    }}/>
    {tracker.setStatus && <Button label={'List status · ' + (data?.listStatus ?? 'Choose status')}
      disabled={!data || mutation.isPending || progress.isFetching}
      onPress={() => {statusChange.reset(); setStatusOpen(true);}}/>}
    <View style={{gap: 7, minHeight: movie ? 22 : 36}}>
      {progress.isLoading ? <Loading compact label="Loading watch history…"/> : progress.error ?
        <Button label="Retry watch history" onPress={() => progress.refetch()}/> :
        <View style={{flexDirection: 'row', alignItems: 'center'}}>
          <AppText role="labelLargeEmphasized" style={{color: colors.onSurface, flex: 1}}>
            {movie ? (watched ? 'Watched' : 'Unwatched') : count + ' of ' + (total ?? '–') + ' episodes watched'}
          </AppText>
          {!movie && !!total && <Label>{Math.min(100, Math.round(100 * count / total))}%</Label>}
          {(mutation.isPending || catalog.isFetching) && <LoadingIndicator size={18}/>}
        </View>}
      {!movie && <View style={{height: 6, borderRadius: 3, backgroundColor: colors.surfaceContainerHighest}}>
        <View style={{height: 6, borderRadius: 3, width: total ? `${Math.min(100, 100 * count / total)}%` : 0, backgroundColor: colors.primary}}/>
      </View>}
    </View>
    {choices}
    <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
      <View style={{flex: 1}}>
        <Button primary label={tracker.cumulative && !movie && !watched ? 'Set progress' : watched ? 'Mark unwatched' : 'Mark watched'}
          disabled={!valid || !data || mutation.isPending || progress.isFetching ||
            (!!tracker.cumulative && !movie && watched && episode?.episode !== count)}
          onPress={() => {
            if (tracker.cumulative && batch && batch.length > 1) setBulk(true);
            else mutation.mutate(false);
          }}/>
      </View>
      {!tracker.cumulative && valid && !!batch && batch.length > 1 && <View style={{flex: 1}}>
        <Button label="Mark through here" disabled={mutation.isPending || progress.isFetching}
          onPress={() => {
            mutation.reset();
            setBulk(true);
          }}/>
      </View>}
    </View>
    {(mutation.error || urlError) && <Label error>{mutation.error?.message || urlError}</Label>}
    <Ratings tracker={tracker} target={valid ? target : title}/>
  </Panel>;
}

function TrackingDialogBody(
  props: Props & {openSwitcher?: () => void},
) {
  const {tracker, content, confirmation, ratingOnly, onClose, openSwitcher} = props;
  const client = useQueryClient();
  const [connected, setConnected] = useState(!!tracker.account());
  const [editing, setEditing] = useState(false);
  const key = matchKey(tracker, content);
  const queryKey = matchQueryKey(tracker, content);
  const lookup = useQuery({
    queryKey, queryFn: async () => (await resolveMatch(tracker, content)) ?? null,
    enabled: connected, retry: false,
  });
  useEffect(() => {
    if (!ratingOnly) return;
    if (!connected || lookup.isError || (lookup.isSuccess && !lookup.data)) {
      onClose();
    }
  }, [ratingOnly, connected, lookup.isError, lookup.isSuccess, lookup.data, onClose]);
  if (!connected) {
    if (ratingOnly) return null;
    return (
      <Login
        tracker={tracker}
        onConnected={() => setConnected(true)}
        onClose={onClose}
        onTitlePress={openSwitcher}
      />
    );
  }
  const match = lookup.data;
  if (match && !editing) {
    return (
      <Manage
        key={match.id}
        {...props}
        match={match}
        onEdit={() => setEditing(true)}
        onSwitchTracker={openSwitcher}
      />
    );
  }
  if (ratingOnly) {
    const label = trackerLabel(tracker);
    return <Panel title={label} leading={<TrackerLogo id={tracker.id} size={22}/>}
      closeLabel="Skip" onClose={onClose} footer={<Button label="Skip" onPress={onClose}/>}>
      <Loading compact label={'Finding ' + content.title + '…'}/>
    </Panel>;
  }
  const failed = !!lookup.error && !editing;
  const back = editing && match;
  const height = panelHeight(props);
  const label = trackerLabel(tracker);
  return <Panel title={lookup.isLoading || failed ? label : 'Search ' + label}
    leading={<TrackerLogo id={tracker.id} size={22}/>}
    onTitlePress={openSwitcher}
    height={height} closeLabel={back ? 'Back' : confirmation ? 'Skip' : 'Close'}
    onClose={back ? () => setEditing(false) : onClose}>
    {lookup.isLoading ? <Loading label={'Finding ' + content.title + '…'}/> : failed ? <>
      <Label error>{lookup.error?.message}</Label>
      <Button primary label="Retry" onPress={() => lookup.refetch()}/>
      <Button label="Search manually" onPress={() => setEditing(true)}/>
    </> : <TitleSearch tracker={tracker} content={content} onSelect={result => {
      if (match && result.id !== match.id) cancelPending(tracker, content);
      write(key, result);
      client.setQueryData(queryKey, result);
      setEditing(false);
    }}/>}
  </Panel>;
}

export function TrackingDialog(props: Omit<Props, 'tracker'> & {tracker: TrackerChoice}) {
  const [switching, setSwitching] = useState(false);
  const [selected, setSelected] = useState(props.tracker);
  const [individual, setIndividual] = useState<Tracker>();
  useEffect(() => {
    setSelected(props.tracker);
  }, [props.tracker]);
  const current = props.onSelectTracker ? props.tracker : selected;
  const switchTracker = props.onSelectTracker ?? setSelected;
  const choices = trackingChoices(props.availableTrackers ?? connectedOrAll(registeredTrackers));
  const openSwitcher = !props.confirmation && !props.ratingOnly && (choices.length + (props.onSelectVega ? 1 : 0)) > 1 ? () => setSwitching(true) : undefined;
  if (switching) {
    return (
      <Panel title="Switch tracker" closeLabel="Back" onClose={() => setSwitching(false)}>
        {props.onSelectVega ? (
          <Button
            leading={<TrackerLogo id="vega" size={22} />}
            label={props.vegaLabel || 'Vega'}
            onPress={() => {
              setSwitching(false);
              props.onSelectVega?.();
            }}
          />
        ) : null}
        {choices.map(service => (
          <Button
            key={service.id}
            leading={<TrackerLogo id={service.id} size={22} />}
            label={trackerLabel(service)}
            primary={service.id === current.id}
            preferredFocus={service.id === current.id}
            onPress={() => {
              setSwitching(false);
              if (service.id !== current.id) {
                switchTracker(service);
              }
            }}
          />
        ))}
      </Panel>
    );
  }
  if (!('lookup' in current)) {
    if (individual) {
      // Opened from a combined row: closing returns to the combined page.
      return <TrackingDialogBody key={individual.id} {...props} tracker={individual}
        onClose={() => setIndividual(undefined)}/>;
    }
    return <CombinedDialog content={props.content} confirmation={props.confirmation}
      ratingOnly={props.ratingOnly} onClose={props.onClose} openSwitcher={openSwitcher}
      onOpenService={props.confirmation || props.ratingOnly ? undefined : setIndividual}/>;
  }
  return <TrackingDialogBody key={current.id} {...props} tracker={current} openSwitcher={openSwitcher}/>;
}
