import {AxiosStatic} from 'axios';
import * as cheerio from 'cheerio';
import {Content} from '../zustand/contentStore';
import * as Crypto from 'expo-crypto';

export interface ProvidersList {
  name: string;
  value: string;
  type: string;
  flag: string;
}

export interface PostPreview {
  url: string;
  type?: 'video' | 'gif' | 'image';
  headers?: Record<string, string>;
}

export interface PostExternalIds {
  tmdb?: number;
  imdb?: string;
  anilist?: number;
  mal?: number;
}

export interface Post {
  title: string;
  link: string;
  image: string;
  provider?: string;
  aspectRatio?: number | string;
  borderRadius?: number;
  tag?: string;
  cornerTag?: string;
  preview?: string | PostPreview;
  previewVideo?: string;
  previewGif?: string;
  previewHeaders?: Record<string, string>;
  id?: string;
  type?: 'movie' | 'series';
  year?: number;
  rating?: number;
  background?: string;
  logo?: string;
  description?: string;
  genres?: string[];
  isAnime?: boolean;
  ids?: PostExternalIds;
}

export declare enum TextTrackType {
  SUBRIP = 'application/x-subrip',
  TTML = 'application/ttml+xml',
  VTT = 'text/vtt',
}

export type TextTracks = {
  title: string;
  language: ISO639_1;
  type: TextTrackType;
  uri: string;
}[];

export interface SkipInterval {
  title?: string;
  from: number;
  to: number;
}

// getStream
/** JSON-serializable DRM configuration returned by a provider. */
export interface StreamDrm {
  type: 'widevine' | 'playready' | 'clearkey' | 'fairplay';
  licenseServer?: string;
  /** License request headers, separate from stream/manifest headers. */
  headers?: Record<string, string>;
  /** ClearKey key IDs mapped to keys, both 32-character hexadecimal strings. */
  clearKeys?: Record<string, string>;
  multiDrm?: boolean;
  contentId?: string;
  certificateUrl?: string;
  base64Certificate?: boolean;
}

/** Inclusive HTTP byte range (`bytes=start-end`). */
export interface DownloadByteRange {
  start: number;
  end: number;
}

/** Clear, finite fragmented MP4 track, in playback order. Durations are seconds. */
export interface DownloadTrack {
  initUrl?: string;
  initRange?: DownloadByteRange;
  segments: {url: string; duration: number; range?: DownloadByteRange}[];
}

/** One compatible download combination. Keep id stable across signed URL refreshes. */
export interface DownloadOption {
  id: string;
  quality?: string;
  audio?: string;
  /** Self-contained media playlist, master, or complete file. Defaults to Stream.link. */
  link?: string;
  type?: 'm3u8' | 'mp4' | 'mkv';
  /** Select a variant in the master while retaining its default audio group. */
  variantLink?: string;
  /** Separate HLS audio playlist to mux with the video. */
  audioLink?: string;
  /** Provider-resolved DASH/CMAF tracks instead of a playlist. */
  tracks?: {video: DownloadTrack; audio?: DownloadTrack};
}

export interface PlaybackChapter {
  /** Time from the start of the video in seconds. */
  start: number;
  title: string;
}

export interface Stream {
  chapters?: PlaybackChapter[];
  /** Optional for downloads. Stream.link and type remain the legacy fallback. */
  downloadOptions?: DownloadOption[];
  server: string;
  link: string;
  type: string;
  quality?: '360' | '480' | '720' | '1080' | '2160' | string;
  tag?: string;
  tags?: string[];
  subtitles?: TextTracks;
  headers?: any;
  drm?: StreamDrm;
  skip?: SkipInterval[];
}

// getInfo
export interface Info {
  title: string;
  image: string;
  logo?: string;
  poster?: string;
  synopsis: string;
  isAnime?: boolean;
  imdbId?: string;
  tmdbId?: number | string;
  type: string;
  quickDownload?: boolean;
  populateMeta?: boolean;
  webUrl?: string;
  tags?: string[];
  cast?: string[];
  rating?: string;
  trailerUrl?: string;
  linkList: Link[];
}
// getEpisodeLinks
export interface EpisodeLink {
  chapters?: PlaybackChapter[];
  seasonNumber?: number;
  episodeNumber?: number;
  id?: string;
  title: string;
  link: string;
  sourceLink?: string;
  description?: string;
  image?: string;
  quickDownload?: boolean;
  skip?: SkipInterval[];
}

export interface Link {
  seasonNumber?: number;
  title: string;
  quality?: string;
  episodesLink?: string;
  quickDownload?: boolean;
  directLinks?: {
    seasonNumber?: number;
    episodeNumber?: number;
    title: string;
    link: string;
    type?: 'movie' | 'series';
    description?: string;
    image?: string;
    quickDownload?: boolean;
    skip?: SkipInterval[];
  }[];
}

// catalog
export interface CatalogFilterOption {
  label: string;
  value: string;
}

export interface CatalogFilterConfig {
  contentType?: boolean | ('all' | 'movie' | 'series')[];
  genre?: CatalogFilterOption[];
  year?: boolean;
  season?: boolean;
  language?: CatalogFilterOption[];
  timePeriod?: ('day' | 'week' | 'month' | 'year' | 'all')[];
  sortBy?: CatalogFilterOption[];
}

export interface CatalogCustomFilter {
  key: string;
  label: string;
  type: 'select' | 'toggle';
  options?: CatalogFilterOption[];
  default?: string | boolean;
}

export interface Catalog {
  title: string;
  filter: string;
  hero?: boolean;
  filters?: CatalogFilterConfig;
  customFilters?: CatalogCustomFilter[];
}

export interface ProviderDetails {
  title?: string;
  background?: string;
  poster?: string;
  logo?: string;
  description?: string;
  genres?: string[];
  rating?: number;
  year?: number;
  ids?: PostExternalIds;
}

export type CatalogList =
  | Catalog[]
  | ((params?: { signal?: AbortSignal; providerContext?: ProviderContext }) => Promise<Catalog[]> | Catalog[]);

export interface ProviderType {
  searchFilter?: string;
  catalog: CatalogList;
  genres: CatalogList;
  blurImage?: boolean;
  nonStreamableServer?: string[];
  nonDownloadableServer?: string[];
  GetStream: ({
    link,
    type,
    signal,
    providerContext,
    isDownload,
    onStream,
  }: {
    link: string;
    type: string;
    signal?: AbortSignal;
    providerContext: ProviderContext;
    isDownload?: boolean;
    /** Optional early notification. Always return the full stream array. */
    onStream?: (stream: Stream) => void;
  }) => Promise<Stream[]>;
  GetHomePosts: ({
    filter,
    page,
    filters,
    providerValue,
    signal,
    providerContext,
  }: {
    filter: string;
    page: number;
    filters?: Record<string, unknown>;
    providerValue: string;
    signal: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<Post[]>;
  GetDetails?: ({
    id,
    link,
    providerValue,
    signal,
    providerContext,
  }: {
    id?: string;
    link?: string;
    providerValue: string;
    signal?: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<ProviderDetails | undefined>;
  GetEpisodeLinks?: ({
    url,
    providerContext,
  }: {
    url: string;
    providerContext: ProviderContext;
  }) => Promise<EpisodeLink[]>;
  GetMetaData: ({
    link,
    provider,
    providerContext,
  }: {
    link: string;
    provider: Content['provider'];
    providerContext: ProviderContext;
  }) => Promise<Info>;
  GetSearchPosts: ({
    searchQuery,
    page,
    providerValue,
    signal,
    providerContext,
  }: {
    searchQuery: string;
    page: number;
    providerValue: string;
    signal: AbortSignal;
    providerContext: ProviderContext;
  }) => Promise<Post[]>;
}

// Options to customize the WAF-solving WebView dialog.
export interface OpenWebViewOptions {
  // Title shown in the dialog header.
  title?: string;
  // Helper text shown under the title.
  description?: string;

  headers?: Record<string, string>;

  waitForCookie?: string;

  force?: boolean;
  // If set, the dialog auto-cancels (rejects) after this many milliseconds.
  timeoutMs?: number;

  // Custom JavaScript injected into the WebView. Can communicate back via:
  // window.ReactNativeWebView.postMessage(JSON.stringify({ __waf: true, data: ... }))
  injectedJavaScript?: string;
}

// Result returned to the provider after the user solves the challenge.
export interface OpenWebViewResult {
  // The page response after the challenge is solved: the rendered HTML of the
  // document (document.documentElement.outerHTML).
  data: string;
  // Cookie header value, e.g. "cf_clearance=abc; other=def".
  cookies: string;
  // Backward-compatible alias used by older provider modules.
  cookie?: string;
  // Cookies as a name -> value map.
  cookieMap: Record<string, string>;
  // The User-Agent used by the WebView.
  userAgent: string;
  // The URL that was opened.
  url: string;
  // Session expiry timestamp if known
  expires?: number;
}

export type SettingsFieldType =
  | 'text'
  | 'toggle'
  | 'select'
  | 'multiselect'
  | 'number'
  | 'button';

export interface SelectOption {
  label: string;
  value: string;
}

export interface BaseSettingsField {
  key: string;
  label: string;
  description?: string;
  type: SettingsFieldType;
}

export interface TextSettingsField extends BaseSettingsField {
  type: 'text';
  placeholder?: string;
  defaultValue?: string;
}

export interface ToggleSettingsField extends BaseSettingsField {
  type: 'toggle';
  defaultValue?: boolean;
}

export interface SelectSettingsField extends BaseSettingsField {
  type: 'select';
  options: SelectOption[];
  defaultValue?: string;
}

export interface MultiSelectSettingsField extends BaseSettingsField {
  type: 'multiselect';
  options: SelectOption[];
  defaultValue?: string[];
}

export interface NumberSettingsField extends BaseSettingsField {
  type: 'number';
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
}

export interface ButtonSettingsField extends BaseSettingsField {
  type: 'button';
  /** Optional button text; defaults to label. */
  buttonLabel?: string;
  defaultValue?: never;
}

export type SettingsField =
  | ButtonSettingsField
  | TextSettingsField
  | ToggleSettingsField
  | SelectSettingsField
  | MultiSelectSettingsField
  | NumberSettingsField;

export interface ProviderKvStore {
  get: <T = unknown>(key: string) => Promise<T | undefined>;
  set: (key: string, value: unknown) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
  keys: () => Promise<string[]>;
  clear: () => Promise<void>;
}

export type ProviderContext = {
  axios: AxiosStatic;
  Crypto: typeof Crypto;
  getBaseUrl: (providerValue: string) => Promise<string>;
  commonHeaders: Record<string, string>;
  cheerio: typeof cheerio;

  openWebView: (
    url: string,
    options?: OpenWebViewOptions,
  ) => Promise<OpenWebViewResult>;
  kvStore: ProviderKvStore;
  /** Existing cookies for this source author and URL; does not open a browser. */
  getCookies?: (url: string) => Promise<Record<string, string>>;
  /** Toasts are scoped to the calling provider. Older Vega versions may omit this API. */
  toast?: {
    show: (message: string, durationMs?: number) => Promise<number>;
    update: (id: number, message: string, durationMs?: number) => Promise<boolean>;
    dismiss: (id: number) => Promise<boolean>;
  };
};

export type ISO639_1 =
  | 'aa'
  | 'ab'
  | 'ae'
  | 'af'
  | 'ak'
  | 'am'
  | 'an'
  | 'ar'
  | 'as'
  | 'av'
  | 'ay'
  | 'az'
  | 'ba'
  | 'be'
  | 'bg'
  | 'bi'
  | 'bm'
  | 'bn'
  | 'bo'
  | 'br'
  | 'bs'
  | 'ca'
  | 'ce'
  | 'ch'
  | 'co'
  | 'cr'
  | 'cs'
  | 'cu'
  | 'cv'
  | 'cy'
  | 'da'
  | 'de'
  | 'dv'
  | 'dz'
  | 'ee'
  | 'el'
  | 'en'
  | 'eo'
  | 'es'
  | 'et'
  | 'eu'
  | 'fa'
  | 'ff'
  | 'fi'
  | 'fj'
  | 'fo'
  | 'fr'
  | 'fy'
  | 'ga'
  | 'gd'
  | 'gl'
  | 'gn'
  | 'gu'
  | 'gv'
  | 'ha'
  | 'he'
  | 'hi'
  | 'ho'
  | 'hr'
  | 'ht'
  | 'hu'
  | 'hy'
  | 'hz'
  | 'ia'
  | 'id'
  | 'ie'
  | 'ig'
  | 'ii'
  | 'ik'
  | 'io'
  | 'is'
  | 'it'
  | 'iu'
  | 'ja'
  | 'jv'
  | 'ka'
  | 'kg'
  | 'ki'
  | 'kj'
  | 'kk'
  | 'kl'
  | 'km'
  | 'kn'
  | 'ko'
  | 'kr'
  | 'ks'
  | 'ku'
  | 'kv'
  | 'kw'
  | 'ky'
  | 'la'
  | 'lb'
  | 'lg'
  | 'li'
  | 'ln'
  | 'lo'
  | 'lt'
  | 'lu'
  | 'lv'
  | 'mg'
  | 'mh'
  | 'mi'
  | 'mk'
  | 'ml'
  | 'mn'
  | 'mr'
  | 'ms'
  | 'mt'
  | 'my'
  | 'na'
  | 'nb'
  | 'nd'
  | 'ne'
  | 'ng'
  | 'nl'
  | 'nn'
  | 'no'
  | 'nr'
  | 'nv'
  | 'ny'
  | 'oc'
  | 'oj'
  | 'om'
  | 'or'
  | 'os'
  | 'pa'
  | 'pi'
  | 'pl'
  | 'ps'
  | 'pt'
  | 'qu'
  | 'rm'
  | 'rn'
  | 'ro'
  | 'ru'
  | 'rw'
  | 'sa'
  | 'sc'
  | 'sd'
  | 'se'
  | 'sg'
  | 'si'
  | 'sk'
  | 'sl'
  | 'sm'
  | 'sn'
  | 'so'
  | 'sq'
  | 'sr'
  | 'ss'
  | 'st'
  | 'su'
  | 'sv'
  | 'sw'
  | 'ta'
  | 'te'
  | 'tg'
  | 'th'
  | 'ti'
  | 'tk'
  | 'tl'
  | 'tn'
  | 'to'
  | 'tr'
  | 'ts'
  | 'tt'
  | 'tw'
  | 'ty'
  | 'ug'
  | 'uk'
  | 'ur'
  | 'uz'
  | 've'
  | 'vi'
  | 'vo'
  | 'wa'
  | 'wo'
  | 'xh'
  | 'yi'
  | 'yo'
  | 'za'
  | 'zh'
  | 'zu';
