import {animeAuth, encoded, form, type Service} from './animeAuth';
import type {ListStatus, Match, Tracker} from './types';

const aniStatuses: Record<ListStatus, string> = {
  Watching: 'CURRENT', Completed: 'COMPLETED', 'On hold': 'PAUSED',
  Dropped: 'DROPPED', 'Plan to watch': 'PLANNING', Rewatching: 'REPEATING',
};
const malStatuses: Record<ListStatus, string> = {
  Watching: 'watching', Completed: 'completed', 'On hold': 'on_hold',
  Dropped: 'dropped', 'Plan to watch': 'plan_to_watch', Rewatching: 'watching',
};
function statusOf(map: Record<ListStatus, string>, value?: string) {
  return (Object.keys(map) as ListStatus[]).find(key => map[key] === value);
}

type Ani = {
  id: number; idMal?: number; title: {romaji: string; english?: string}; coverImage?: {large: string};
  seasonYear?: number; description?: string; averageScore?: number; episodes?: number;
  mediaListEntry?: {status?: string; progress: number; score: number};
};
type Mal = {
  id: number; title: string; main_picture?: {large: string}; start_date?: string;
  synopsis?: string; mean?: number; num_episodes?: number;
  my_list_status?: {status?: string; is_rewatching?: boolean; num_episodes_watched: number; score: number};
};

function apiError(status: number) {
  return Object.assign(new Error(status === 401
    ? 'Please disconnect and reconnect your account.' : 'Anime list request failed (' + status + ').'),
  {status});
}

async function request<T>(url: string, token: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {...init, headers: {...init?.headers, Authorization: 'Bearer ' + token}});
  if (!response.ok) throw apiError(response.status);
  return response.json();
}

async function graphql<T>(token: string, query: string, variables = {}) {
  const result = await request<{data: T; errors?: {message: string}[]}>('https://graphql.anilist.co', token, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({query, variables}),
  });
  if (result.errors?.length) throw new Error(result.errors[0].message);
  return result.data;
}

export async function findAnimePair(match: Match, fromMal: boolean): Promise<Match | undefined> {
  if (!fromMal && match.malId) {
    return {id: match.malId, title: match.title, poster: match.poster, year: match.year};
  }
  const {Media} = await graphql<{Media?: Ani}>(await getAnimeAccessToken('anilist'),
    `query($id:Int!){Media(${fromMal ? 'idMal' : 'id'}:$id,type:ANIME){id idMal title{english romaji} coverImage{large} seasonYear}}`,
    {id: Number(match.id)});
  if (!Media?.idMal) return;
  return {id: String(fromMal ? Media.id : Media.idMal), title: Media.title.english || Media.title.romaji,
    year: Media.seasonYear, poster: Media.coverImage?.large};
}

const mal = 'https://api.myanimelist.net/v2/';
const range = (n: number) => Array.from({length: n}, (_, i) => ({season: 1, episode: i + 1}));
const accessResolvers = new Map<Service, () => Promise<string>>();

export async function getAnimeAccessToken(id: Service): Promise<string> {
  const access = accessResolvers.get(id);
  if (!access) throw new Error('Please sign in.');
  return access();
}

type AniListSettings = {Viewer: {mediaListOptions: {animeList: {customLists: string[] | null}}}};
const customListSettings = 'Viewer{mediaListOptions{animeList{customLists}}}';

async function addToAniListCustomList(mediaId: number, name: string, token: string) {
  type Membership = {id: number; customLists: Record<string, boolean> | null};
  const {Viewer, Media} = await graphql<AniListSettings & {Media: {mediaListEntry: Membership | null}}>(
    token, `query($id:Int!){${customListSettings} Media(id:$id,type:ANIME){mediaListEntry{id customLists}}}`,
    {id: mediaId});
  if (!Viewer.mediaListOptions.animeList.customLists?.includes(name)) {
    throw new Error('This AniList list was renamed or deleted. Reopen the picker.');
  }
  const entry = Media.mediaListEntry;
  const memberships = Object.entries(entry?.customLists ?? {}).filter(([, active]) => active).map(([key]) => key);
  if (memberships.includes(name)) return 'existing';
  await graphql(token, `mutation($id:Int!,$lists:[String!]!,$status:MediaListStatus){
    SaveMediaListEntry(mediaId:$id,customLists:$lists,status:$status){id}}`,
    {id: mediaId, lists: [...memberships, name], ...(entry ? {} : {status: 'PLANNING'})});
  return 'saved';
}

function animeTracker(id: Service): Tracker {
  const ani = id === 'anilist';
  const auth = animeAuth(id, async token => ani
    ? (await graphql<{Viewer: {name: string}}>(token, '{Viewer{name}}')).Viewer.name
    : (await request<{name: string}>(mal + 'users/@me', token)).name);
  accessResolvers.set(id, auth.access);
  const url = (media: string) => (ani ? 'https://anilist.co/anime/' : 'https://myanimelist.net/anime/') + media;
  async function details(media: string, token: string) {
    if (ani) {
      const {Media: item} = await graphql<{Media: Ani}>(token,
        'query($id:Int!){Media(id:$id,type:ANIME){episodes averageScore mediaListEntry{status progress score(format:POINT_10_DECIMAL)}}}',
        {id: Number(media)});
      return {listStatus: statusOf(aniStatuses, item.mediaListEntry?.status),
        total: item.episodes || undefined, count: item.mediaListEntry?.progress ?? 0,
        community: item.averageScore ? item.averageScore / 10 : undefined, personal: item.mediaListEntry?.score || undefined};
    }
    const item = await request<Mal>(mal + 'anime/' + media + '?fields=num_episodes,mean,my_list_status', token);
    return {listStatus: item.my_list_status?.is_rewatching ? 'Rewatching' as const : statusOf(malStatuses, item.my_list_status?.status),
      total: item.num_episodes || undefined, count: item.my_list_status?.num_episodes_watched ?? 0,
      community: item.mean, personal: item.my_list_status?.score || undefined};
  }

  async function update(media: string, token: string, status: ListStatus, count?: number) {
    if (ani) {
      await graphql(token, `mutation($id:Int!,$progress:Int,$status:MediaListStatus!){
        SaveMediaListEntry(mediaId:$id,progress:$progress,status:$status){id}}`,
      {id: Number(media), progress: count, status: aniStatuses[status]});
    } else {
      await request(mal + 'anime/' + media + '/my_list_status', token, {
        method: 'PATCH', headers: encoded, body: form({
          ...(count === undefined ? {} : {num_watched_episodes: count}),
          status: malStatuses[status], is_rewatching: status === 'Rewatching' ? 'true' : 'false',
        }),
      });
    }
  }

  return {
    animeList: true,
    changeList: ani ? async change => {
      const token = await auth.access();
      if (change.kind === 'rename') throw new Error('AniList does not support renaming here.');
      if (change.kind === 'delete') {
        const result = await graphql<{DeleteCustomList: {deleted: boolean}}>(token,
          'mutation($name:String!){DeleteCustomList(customList:$name,type:ANIME){deleted}}',
          {name: change.list.id});
        if (!result.DeleteCustomList?.deleted) throw new Error('AniList could not delete this list.');
        return;
      }
      // UpdateUser replaces the entire custom list array. Read it fresh before appending.
      const {Viewer} = await graphql<AniListSettings>(token, '{' + customListSettings + '}');
      const names = Viewer.mediaListOptions.animeList.customLists ?? [];
      if (names.some(name => name.toLowerCase() === change.name.toLowerCase())) {
        throw new Error('A list with this name already exists.');
      }
      const result = await graphql<{UpdateUser: AniListSettings['Viewer']}>(token,
        `mutation($names:[String!]!){
          UpdateUser(animeListOptions:{customLists:$names}){mediaListOptions{animeList{customLists}}}}`,
        {names: [...names, change.name]});
      if (!result.UpdateUser.mediaListOptions.animeList.customLists?.includes(change.name)) {
        throw new Error('AniList could not create this list.');
      }
      return {id: change.name, name: change.name};
    } : undefined,
    customLists: ani ? async () => {
      const {Viewer} = await graphql<AniListSettings>(await auth.access(), '{' + customListSettings + '}');
      return (Viewer.mediaListOptions.animeList.customLists ?? []).map(name => ({id: name, name}));
    } : undefined,
    async addToList(target, listId) {
      const token = await auth.access();
      if (listId !== undefined) {
        if (!ani) throw new Error('MyAnimeList does not support custom lists.');
        return addToAniListCustomList(Number(target.id), listId, token);
      }
      const entry = await details(target.id, token);
      if (entry.listStatus) return 'existing';
      await update(target.id, token, 'Plan to watch');
      return 'saved';
    },
    async setStatus(target, status) {
      const token = await auth.access();
      const total = status === 'Completed' ? (await details(target.id, token)).total : undefined;
      await update(target.id, token, status, total ?? (status === 'Completed' && target.kind === 'movie' ? 1 : undefined));
    },
    async scrobble(target, event) {
      if (event !== 'start') return;
      const token = await auth.access();
      const {listStatus, total, count} = await details(target.id, token);
      if (listStatus === 'Completed' || listStatus === 'Watching' || listStatus === 'Rewatching' ||
        (total && count >= total) || (target.episode && total && target.episode.episode > total)) return;
      await update(target.id, token, 'Watching');
    },
    id, name: ani ? 'AniList' : 'MyAnimeList', shortName: ani ? undefined : 'MAL', cumulative: true, wholeRatings: !ani,
    notice: 'Match each anime to its list entry. Progress includes all earlier episodes. Disconnect removes local access. Revoke permission in your account settings.',
    credentials: auth.credentials, account: auth.account, connect: auth.connect, disconnect: auth.disconnect,
    lookup: async () => undefined,
    resolveUrl: async target => url(target.id),
    async search(query, kind, page): Promise<Match[]> {
      const token = await auth.access();
      if (ani) {
        const {Page} = await graphql<{Page: {media: Ani[]}}>(token,
          `query($q:String!,$page:Int!){Page(page:$page,perPage:10){
            media(search:$q,type:ANIME,isAdult:false,${kind === 'movie' ? 'format:MOVIE' : 'format_not:MOVIE'}){
              id idMal title{english romaji} coverImage{large} seasonYear description(asHtml:false) averageScore}}}`,
          {q: query, page});
        return Page.media.map(item => ({id: String(item.id), malId: item.idMal ? String(item.idMal) : undefined, title: item.title.english || item.title.romaji,
          poster: item.coverImage?.large, year: item.seasonYear, overview: item.description?.replace(/<[^>]*>/g, ''),
          rating: item.averageScore ? item.averageScore / 10 : undefined, url: url(String(item.id))}));
      }
      const result = await request<{data: {node: Mal & {media_type: string}}[]}>(mal + 'anime?' +
        form({q: query, limit: 10, offset: (page - 1) * 10, fields: 'media_type,start_date,synopsis,mean'}), token);
      return result.data.map(({node}) => ({kind: node.media_type === 'movie' ? 'movie' : 'series',
          id: String(node.id), title: node.title, poster: node.main_picture?.large,
          year: Number(node.start_date?.slice(0, 4)) || undefined, overview: node.synopsis,
          rating: node.mean, url: url(String(node.id))}));
    },
    async deleteHistory(target) {
      const token = await auth.access();
      if (ani) {
        const {Media} = await graphql<{Media: {mediaListEntry?: {id: number}}}>(token,
          'query($id:Int!){Media(id:$id,type:ANIME){mediaListEntry{id}}}',
          {id: Number(target.id)});
        const entryId = Media.mediaListEntry?.id;
        if (!entryId) return;
        const result = await graphql<{DeleteMediaListEntry?: {deleted: boolean}}>(token,
          'mutation($id:Int!){DeleteMediaListEntry(id:$id){deleted}}',
          {id: entryId});
        if (!result.DeleteMediaListEntry?.deleted) throw new Error('Could not remove AniList entry.');
        return;
      }
      const response = await fetch(mal + 'anime/' + target.id + '/my_list_status', {
        method: 'DELETE',
        headers: {Authorization: 'Bearer ' + token},
      });
      if (response.status === 404) return;
      if (!response.ok) throw apiError(response.status);
    },
    async progress(target) {
      const {count, total, listStatus, personal} = await details(target.id, await auth.access());
      return {personal, listStatus, watched: range(count), total, available: total ? range(total) : undefined, movieWatched: count > 0,
        next: {season: 1, episode: Math.min(count + 1, total || Infinity)}};
    },
    async episodeTitle(target) {
      return 'Episode ' + target.episode?.episode;
    },
    async ratings(target) {
      const {community, personal} = await details(target.id, await auth.access());
      return {community, personal};
    },
    async rate(target, score = 0) {
      const token = await auth.access();
      if (ani) {
        await graphql(token, 'mutation($id:Int!,$score:Int!){SaveMediaListEntry(mediaId:$id,scoreRaw:$score){id}}',
          {id: Number(target.id), score: score * 10});
      } else {
        await request(mal + 'anime/' + target.id + '/my_list_status', token,
          {method: 'PATCH', headers: encoded, body: form({score: Math.round(score)})});
      }
    },
    async setWatched(target, watched) {
      const token = await auth.access();
      const {count, total, listStatus} = await details(target.id, token);
      const movie = target.kind === 'movie';
      const number = movie ? total || 1 : target.episode?.episode;
      if (!number || !Number.isSafeInteger(number) || number < 1 || (total && number > total) ||
        (!movie && target.episode?.season !== 1)) {
        throw Object.assign(new Error('Choose an episode in this entry.'), {status: 422});
      }
      // Playback never lowers progress; only an explicit "Set progress" does.
      if (watched && (movie || !target.exact ? count >= number : count === number)) {
        if ((movie || number === total) && listStatus !== 'Completed') await update(target.id, token, 'Completed', number);
        return;
      }
      if (!watched && !movie && count !== number) throw new Error('Only the latest watched episode can be undone.');
      const next = watched ? number : movie ? 0 : number - 1;
      const status = watched && (movie || next === total) ? 'Completed' :
        !next ? 'Plan to watch' : listStatus === 'Rewatching' ? 'Rewatching' : 'Watching';
      await update(target.id, token, status, next);
    },
  };
}

export const myAnimeList = animeTracker('myanimelist');
export const aniList = animeTracker('anilist');
