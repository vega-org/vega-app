jest.mock('react-native-mmkv-storage', () => {
  const stores = new Map<string, Map<string, string>>();
  return {
    MMKVLoader: class {
      private id = 'default';
      withInstanceID(id: string) {
        this.id = id;
        return this;
      }
      withEncryption() {
        return this;
      }
      initialize() {
        if (!stores.has(this.id)) stores.set(this.id, new Map());
        const data = stores.get(this.id)!;
        return {
          getString: (k: string) => data.get(k),
          setString: (k: string, v: string) => {
            data.set(k, v);
          },
          getBool: (k: string) => (data.has(k) ? data.get(k) === 'true' : undefined),
          setBool: (k: string, v: boolean) => {
            data.set(k, String(v));
          },
          getInt: (k: string) => (data.has(k) ? Number(data.get(k)) : undefined),
          setInt: (k: string, v: number) => {
            data.set(k, String(v));
          },
          removeItem: (k: string) => {
            data.delete(k);
          },
          clearStore: () => {
            data.clear();
          },
          indexer: {
            hasKey: (k: string) => data.has(k),
            getKeys: async () => [...data.keys()],
          },
        };
      }
    },
  };
});

import {
  attachManualImdbMatch,
  buildMediaBundleForIds,
  findPossibleMatches,
  getMediaTitle,
  isSafeProviderExternalId,
  promoteTitleToSeries,
  removeManualImdbMatch,
  resetMediaRegistryScope,
  resolveOrCreateTitle,
  setMediaRegistryScope,
  upsertLocalEpisode,
} from '../src/lib/account/mediaRegistry';
import usePersonalTrackingStore, {
  setPersonalChangeListener,
  type PersonalChangeEvent,
} from '../src/lib/account/personalTrackingStore';
import {extensionStorage} from '../src/lib/storage/extensionStorage';
import useMetadataOverrideStore from '../src/lib/zustand/metadataOverrideStore';

beforeEach(() => {
  setMediaRegistryScope('test_scope');
  resetMediaRegistryScope('test_scope');
  usePersonalTrackingStore.getState().switchScope('test_scope');
  usePersonalTrackingStore.getState().resetScope('test_scope');
  useMetadataOverrideStore.setState({overrides: {}});
  extensionStorage.setInstalledProviders([
    {
      value: 'provA',
      display_name: 'Provider A',
      source: {author: 'authorA', url: 'https://a.example.com'},
      version: '1.0.0',
      icon: '',
      disabled: false,
      type: 'global',
      installed: true,
    },
    {
      value: 'provB',
      display_name: 'Provider B',
      source: {author: 'authorB', url: 'https://b.example.com'},
      version: '1.0.0',
      icon: '',
      disabled: false,
      type: 'global',
      installed: true,
    },
  ]);
  setPersonalChangeListener(undefined);
});

describe('media registry and manual IMDb matching', () => {
  it('assigns persistent vg_ IDs when a provider supplies no external IDs and keeps remakes separate', () => {
    const first = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/shows/dune-1984',
      kind: 'movie',
      title: 'Dune',
      releaseYear: 1984,
    });
    const remake = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/shows/dune-2021',
      kind: 'movie',
      title: 'Dune',
      releaseYear: 2021,
    });
    expect(first.id).toMatch(/^vg_/);
    expect(remake.id).toMatch(/^vg_/);
    expect(first.id).not.toBe(remake.id);

    const suggestion = findPossibleMatches({
      kind: 'movie',
      title: 'Dune',
      releaseYear: 2021,
    });
    expect(suggestion.status).toBe('ambiguous');
    expect(suggestion.matchedTitleId).toBeNull();
    expect(suggestion.candidates.map(c => c.id)).toEqual([remake.id]);
  });

  it('rejects raw URLs and signed tokens as provider aliases', () => {
    expect(isSafeProviderExternalId('show-123')).toBe(true);
    expect(isSafeProviderExternalId('https://a.example.com/watch/123')).toBe(false);
    expect(isSafeProviderExternalId('item?token=secret')).toBe(false);
  });

  it('attaches manual IMDb match, preserves rating/status across providers, and allows removal without data loss', () => {
    const unidentified = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/movie/7',
      kind: 'movie',
      title: 'Mystery Film',
    });
    usePersonalTrackingStore.getState().setWatchStatus(unidentified.id, 'watching');
    usePersonalTrackingStore.getState().setPersonalRating(unidentified.id, 7);

    const attached = attachManualImdbMatch({
      providerValue: 'provA',
      link: 'https://a.example.com/movie/7',
      imdbId: 'tt1234567',
      kind: 'movie',
      title: 'Mystery Film',
    });
    expect(attached.ok).toBe(true);

    // Same IMDb ID on another provider resolves to the exact same Vega ID and personal rating.
    const crossProvider = resolveOrCreateTitle({
      providerValue: 'provB',
      link: 'https://b.example.com/other/99',
      kind: 'movie',
      title: 'Mystery Film (HD)',
      imdbId: 'tt1234567',
    });
    expect(crossProvider.id).toBe(unidentified.id);
    expect(usePersonalTrackingStore.getState().ratings[crossProvider.id].score).toBe(7);
    expect(usePersonalTrackingStore.getState().statuses[crossProvider.id].state).toBe('watching');

    // Manual alias is protected against overwrite from provider refresh.
    const refreshed = resolveOrCreateTitle({
      providerValue: 'provB',
      link: 'https://b.example.com/other/99',
      kind: 'movie',
      title: 'Mystery Film (HD)',
      imdbId: 'tt9999999',
      externalOrigin: 'provider',
    });
    expect(refreshed.aliases.find(a => a.namespace === 'imdb')?.externalId).toBe('tt1234567');

    // Removing IMDb match preserves Vega ID, rating, and status.
    const removed = removeManualImdbMatch(unidentified.id);
    expect(removed?.aliases.some(a => a.namespace === 'imdb')).toBe(false);
    expect(getMediaTitle(unidentified.id)?.manualImdbRemoved).toBe(true);
    expect(usePersonalTrackingStore.getState().ratings[unidentified.id].score).toBe(7);
    expect(usePersonalTrackingStore.getState().statuses[unidentified.id].state).toBe('watching');
  });

  it('migrates personal rating and status when merging two titles via manual IMDb match', () => {
    const target = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/movie/target',
      kind: 'movie',
      title: 'Existing Movie',
      imdbId: 'tt5555555',
    });
    const source = resolveOrCreateTitle({
      providerValue: 'provB',
      link: 'https://b.example.com/movie/source',
      kind: 'movie',
      title: 'Unmatched Copy',
    });
    usePersonalTrackingStore.getState().setPersonalRating(source.id, 9);
    usePersonalTrackingStore.getState().setWatchStatus(source.id, 'watched');

    const conflict = attachManualImdbMatch({
      providerValue: 'provB',
      link: 'https://b.example.com/movie/source',
      imdbId: 'tt5555555',
      kind: 'movie',
      title: 'Unmatched Copy',
    });
    expect(conflict.ok).toBe(false);

    const merged = attachManualImdbMatch({
      providerValue: 'provB',
      link: 'https://b.example.com/movie/source',
      imdbId: 'tt5555555',
      kind: 'movie',
      title: 'Unmatched Copy',
      allowMerge: true,
    });
    expect(merged.ok).toBe(true);
    if (merged.ok) {
      expect(merged.title.id).toBe(target.id);
      expect(usePersonalTrackingStore.getState().ratings[target.id].score).toBe(9);
      expect(usePersonalTrackingStore.getState().statuses[target.id].state).toBe('watched');
      expect(usePersonalTrackingStore.getState().ratings[source.id]).toBeUndefined();
    }
  });
});

describe('personal tracking, incognito, and exclusions', () => {
  it('enforces movie/series-only integer ratings 1-10 and clear/re-rate emissions', () => {
    const events: PersonalChangeEvent[] = [];
    setPersonalChangeListener(e => events.push(e));
    const store = usePersonalTrackingStore.getState();

    expect(() => store.setPersonalRating('vg_ep', 8, {targetIsEpisode: true})).toThrow();
    expect(() => store.setPersonalRating('vg_m', 11)).toThrow();
    expect(() => store.setPersonalRating('vg_m', 7.5)).toThrow();

    store.setPersonalRating('vg_m', 8);
    store.setPersonalRating('vg_m', null);
    store.setPersonalRating('vg_m', 9);
    expect(events.map(e => [e.kind, e.deleted, e.payload])).toEqual([
      ['rating', false, {score: 8}],
      ['rating', true, null],
      ['rating', false, {score: 9}],
    ]);
  });

  it('suppresses all queued events during incognito mode and for excluded titles', () => {
    const events: PersonalChangeEvent[] = [];
    setPersonalChangeListener(e => events.push(e));
    const store = usePersonalTrackingStore.getState();

    store.setIncognitoMode(true);
    expect(
      store.recordViewing({
        id: 'vw_incog',
        titleId: 'vg_secret',
        atMs: Date.now(),
        title: 'Secret',
      }),
    ).toBe(false);
    store.setPersonalRating('vg_secret', 10);
    store.setIncognitoMode(false);
    expect(events).toHaveLength(0);

    store.setTitleExcluded('vg_priv', true);
    expect(
      store.recordViewing({
        id: 'vw_priv',
        titleId: 'vg_priv',
        atMs: Date.now(),
        title: 'Private',
      }),
    ).toBe(false);
    store.setWatchStatus('vg_priv', 'watched');
    expect(events).toHaveLength(0);
  });

  it('promotes movie titles to series, never demotes them, and bundles episodes once promoted', () => {
    const initial = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/show/42',
      kind: 'movie',
      title: 'Saved Show',
    });
    expect(initial.kind).toBe('movie');

    upsertLocalEpisode({id: `${initial.id}_ep_1`, seriesId: initial.id, label: 'Ep 1'});
    expect(buildMediaBundleForIds([initial.id], [`${initial.id}_ep_1`]).episodes).toEqual([]);

    const promoted = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/show/42',
      kind: 'series',
      title: 'Saved Show',
    });
    expect(promoted.id).toBe(initial.id);
    expect(promoted.kind).toBe('series');

    const neverDemoted = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/show/42',
      kind: 'movie',
      title: 'Saved Show',
    });
    expect(neverDemoted.kind).toBe('series');

    const direct = resolveOrCreateTitle({
      providerValue: 'provA',
      link: 'https://a.example.com/show/99',
      kind: 'movie',
      title: 'Stuck Show',
    });
    upsertLocalEpisode({id: `${direct.id}_ep_1`, seriesId: direct.id, label: 'Ep 1'});
    expect(promoteTitleToSeries(direct.id)?.kind).toBe('series');
    const bundle = buildMediaBundleForIds([direct.id], [`${direct.id}_ep_1`]);
    expect(bundle.titles.find(t => t.id === direct.id)?.kind).toBe('series');
    expect(bundle.episodes).toEqual([
      {
        id: `${direct.id}_ep_1`,
        seriesId: direct.id,
        seasonNumber: null,
        episodeNumber: null,
        label: 'Ep 1',
      },
    ]);
  });
});
