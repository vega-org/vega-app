import {SeasonMenu, EpisodeTile, EpisodeSheet} from './season/PhoneEpisodes';
export type SeasonActions = {play: () => void; download: () => void};
import {tvScrollAnimationEnabled} from '../lib/tv/performance';
import {openExternalApp, usesExternalApp} from '../lib/externalApps';
import {applyProviderEpisodeMetadata} from '../lib/providerEpisodeMetadata';
import useMetadataOverrideStore, {
  metadataOverrideKey,
} from '../lib/zustand/metadataOverrideStore';
import React, {useState, useMemo, useCallback, useEffect, useRef} from 'react';
import {
  View,
  TouchableOpacity,
  Pressable,
  FlatList,
  ScrollView,
  BackHandler,
  findNodeHandle,
  UIManager,
  AppState,
} from 'react-native';
import {Toast} from '../platform/feedback';
import {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {useFocusEffect, useNavigation} from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import Feather from '@expo/vector-icons/Feather';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import RNReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {EpisodeLink, Link} from '../lib/providers/types';
import {RootStackParamList} from '../App';
import Downloader from './Downloader';
import {
  cacheStorage,
  mainStorage,
  settingsStorage,
  watchProgressStorage,
} from '../lib/storage';
import {ifExists} from '../lib/file/ifExists';
import {isTV} from '../lib/tv';
import {useEpisodes, useStreamData} from '../lib/hooks/useEpisodes';
import EpisodeListSkeleton from './EpisodeListSkeleton';
import FullNamePickerModal from './season/FullNamePickerModal';
import {
  createDesktopCompatibleFileName,
  createEpisodeDownloadId,
} from '../lib/downloadId';
import {
  findEpisodeDownload,
  resolveEpisodeDownloadId,
} from '../lib/downloadLibrary';
import useDownloadsStore from '../lib/zustand/downloadsStore';
import {useM3Colors} from '../theme/M3PaletteContext';
import MaterialDialogSurface from './ui/MaterialDialogSurface';
import LoadingIndicator from './ui/LoadingIndicator';
import Text from './ui/Text';
import EpisodeRowContent, {getValidImageUri} from './EpisodeRowContent';
import EpisodeDetailsDialog from './EpisodeDetailsDialog';
import {
  episodesUpTo,
  markEpisodesWatched,
  toChronologicalEpisodes,
} from '../lib/utils/episodeProgress';
import {isAdultProvider} from '../lib/providers/adultProvider';
import {TVFocusable, TVFocusGuide, TVTouchable} from './tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import useContinueWatchingStore from '../lib/zustand/continueWatchingStore';
import {
  EpisodeRange,
  buildEpisodeRanges,
  rangeForIndex,
} from '../lib/utils/episodeRanges';
import {
  EpisodeRangeChips,
  EpisodeResumeCard,
  ResumeTarget,
} from './EpisodeResumeCard';
import SeasonSearchSortBar from './season/SeasonSearchSortBar';
import EpisodeDownloadPicker from './season/EpisodeDownloadPicker';
import EpisodeSelectionBar, {
  EpisodeSelectCheck,
} from './season/EpisodeSelectionBar';
import {useEpisodeSelection} from './season/useEpisodeSelection';
import {queueQuickDownload} from '../lib/quickDownload';
import {ensureDownloadLocationAccess} from '../lib/downloadLocation';
import {EpisodeLinkTarget} from '../lib/episodeLinks';
import {Stream} from '../lib/providers/types';
import {CURRENT_DOWNLOAD_STATUSES} from '../lib/zustand/downloadsStore';
import {torrentManager} from '../lib/torrentManager';
import {releaseTorrent} from '../lib/torrentOwnership';
import {splitStreamTags} from '../lib/streamTags';
import {
  TorrentDisabledError,
  isDummyTorrentLink,
  isTorrentStream,
  pickVideoFileIndex,
  resolveTorrentStream,
} from '../lib/torrentStream';
import {ensureTorrentEnabled} from '../lib/zustand/torrentConsentStore';

// const CONTROL_OUTLINE = '#494240';

interface SeasonListProps {
  phoneActions?: React.Ref<SeasonActions>;
  LinkList: Link[];
  poster: {
    logo?: string;
    poster?: string;
    background?: string;
    metaPoster?: string;
  };
  type: string;
  metaTitle: string;
  providerValue: string;
  refreshing?: boolean;
  routeParams: Readonly<{
    link: string;
    provider?: string;
    poster?: string;
    refreshToken?: number;
  }>;
  isAnime?: boolean;
  imdbId?: string;
  tmdbId?: number | string;
  synopsis?: string;
  refreshVersion?: number;
  quickDownload?: boolean;
  onActiveSeasonChange?: (
    season: Link,
    index: number,
    episodes: EpisodeLink[],
  ) => void;
}

interface PlayHandlerProps {
  linkIndex: number;
  type: string;
  primaryTitle: string;
  seasonTitle: string;
  episodeData: EpisodeLink[] | Link['directLinks'];
  /** Opens the cast screen instead of the local or external player. */
  cast?: boolean;
}

interface LastPlayed {
  season: string;
  link: string;
  title?: string;
}

const readProgress = (link: string): {position?: number; duration?: number} => {
  return watchProgressStorage.getProgress(link) || {};
};

interface StickyMenuState {
  active: boolean;
  link?: string;
  type?: string;
}

interface EpisodeDetailsState {
  link: string;
  title: string;
  description: string;
  image?: string;
}

const readLastPlayedLink = (key: string): string | undefined => {
  try {
    const stored = cacheStorage.getString(key);
    return stored ? JSON.parse(stored)?.link : undefined;
  } catch {
    return undefined;
  }
};

// Opens a stream in an external player app. Errors reject the promise.
const launchExternalPlayer = async (
  streamUrl: string,
  headers?: Record<string, string>,
  title?: string,
) => {
  await openExternalApp('player', streamUrl, 'video/*', headers, title);
};

const getOriginalLinkIndex = <T extends {link: string}>(
  links: T[] | undefined,
  link: string,
  fallbackIndex: number,
): number => {
  const originalIndex = links?.findIndex(item => item.link === link) ?? -1;
  return originalIndex >= 0 ? originalIndex : fallbackIndex;
};

interface EpisodeCardRowProps {
  showName?: string;
  openSheet?: () => void;
  episodeNumber?: number;
  item: any;
  index: number;
  isFirst: boolean;
  isCompleted: boolean;
  isSticky: boolean;
  onPress: () => void;
  onBeforePlay?: (control: View | null) => void;
  onPlayControlRef?: (link: string, control: View | null) => void;
  onLongPress: () => void;
  displayTitle: string;
  primary: string;
  onShowDetailsPressIn?: () => void;
  onShowDetails?: () => void;
  detailsPreferred?: boolean;
  fallbackImage?: string;
  compactThumbnail?: boolean;
  thumbnail?: React.ReactNode;
  downloadComponent?: React.ReactNode;
  /** Replaces the download button while selecting episodes. */
  selectionMark?: React.ReactNode;
  /** Set only in select mode; the row then toggles selection. */
  selected?: boolean;
}

export const EpisodeCardRow: React.FC<EpisodeCardRowProps> = ({
  item,
  showName,
  openSheet,
  episodeNumber,
  index,
  isCompleted,
  isSticky,
  onPress,
  onBeforePlay,
  onPlayControlRef,
  onLongPress,
  displayTitle,
  primary,
  onShowDetailsPressIn,
  onShowDetails,
  detailsPreferred,
  fallbackImage,
  compactThumbnail,
  downloadComponent,
  thumbnail,
  selectionMark,
  selected,
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const selectionA11y =
    selected === undefined
      ? undefined
      : {
          accessibilityLabel: `${selected ? 'Deselect' : 'Select'} ${displayTitle}`,
          accessibilityState: {selected},
        };
  const playControlRef = useRef<View>(null);
  const itemLink: string = item.link;
  useEffect(() => {
    if (!isTV || !onPlayControlRef) return;
    onPlayControlRef(itemLink, playControlRef.current);
    return () => onPlayControlRef(itemLink, null);
  }, [itemLink, onPlayControlRef]);

  if (!isTV && openSheet)
    return (
      <EpisodeTile
        item={item}
        idx={episodeNumber ?? index}
        show={showName || ''}
        uri={getValidImageUri(item.image) || fallbackImage}
        watched={isCompleted}
        onPress={onPress}
        onMenu={selected === undefined ? openSheet : onPress}
        onLongPress={onLongPress}
        onDetails={onShowDetails}
        control={selectionMark ?? downloadComponent}
        selected={selected}
      />
    );
  if (!isTV) {
    return (
      <View
        key={item.link + index}
        className="w-full my-1"
        style={{opacity: isCompleted || isSticky ? 0.6 : 1}}>
        <View
          className="min-h-[70px] flex-row w-full items-center px-3 py-1.5"
          style={{
            backgroundColor: colors.surfaceContainer,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: 4,
            minHeight: 70,
          }}>
          <TouchableOpacity
            accessibilityRole="button"
            style={{
              minWidth: 0,
              flex: 1,
              alignItems: 'center',
              flexDirection: 'row',
              gap: 12,
            }}
            onPress={onPress}
            onLongPress={onLongPress}
            {...selectionA11y}>
            <EpisodeRowContent
              title={displayTitle}
              description={item.description}
              image={item.image}
              fallbackImage={fallbackImage}
              compactThumbnail={compactThumbnail}
              thumbnail={thumbnail}
              accentColor={primary}
              textColor={colors.onSurface}
              mutedTextColor={colors.onSurfaceVariant}
              onShowDetailsPressIn={onShowDetailsPressIn}
              onShowDetails={onShowDetails}
            />
          </TouchableOpacity>
          {selectionMark ?? downloadComponent}
        </View>
      </View>
    );
  }

  // TV Layout: Separate focus targets for episode play card, details button, and download button
  return (
    <TVFocusGuide
      autoFocus={Boolean(detailsPreferred)}
      style={{
        width: '100%',
        marginVertical: 4,
        opacity: isCompleted || isSticky ? 0.6 : 1,
      }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          width: '100%',
        }}>
        <TVFocusable
          ref={playControlRef}
          accessibilityRole="button"
          accessibilityLabel={`Play ${displayTitle}`}
          focusBorderColor={focusBorderColor}
          focusScale={1}
          borderRadius={14}
          onPress={() => {
            onBeforePlay?.(playControlRef.current);
            onPress();
          }}
          onLongPress={onLongPress}
          {...selectionA11y}
          style={{
            flex: 1,
            minHeight: 76,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 12,
            paddingVertical: 10,
            backgroundColor: colors.surfaceContainer,
            borderRadius: 14,
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            gap: 12,
          }}
          focusedStyle={{
            backgroundColor: colors.surfaceContainerHighest,
          }}>
          <EpisodeRowContent
            title={displayTitle}
            description={item.description}
            image={item.image}
            fallbackImage={fallbackImage}
            compactThumbnail={compactThumbnail}
            thumbnail={thumbnail}
            accentColor={primary}
            textColor={colors.onSurface}
            mutedTextColor={colors.onSurfaceVariant}
            onShowDetailsPressIn={onShowDetailsPressIn}
            onShowDetails={onShowDetails}
          />
        </TVFocusable>

        {Boolean(onShowDetails) && (
          <TVFocusable
            key={detailsPreferred ? 'restore-details-focus' : 'episode-details'}
            hasTVPreferredFocus={detailsPreferred}
            accessibilityRole="button"
            accessibilityLabel={`Episode details for ${displayTitle}`}
            focusBorderColor={focusBorderColor}
            focusScale={1.05}
            borderRadius={24}
            onPress={onShowDetails}
            style={{
              width: 48,
              height: 48,
              borderRadius: 24,
              backgroundColor: colors.surfaceContainer,
              alignItems: 'center',
              justifyContent: 'center',
              marginLeft: 8,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
            }}>
            <MaterialCommunityIcons
              name="information-outline"
              size={22}
              color={primary}
            />
          </TVFocusable>
        )}

        <View style={{marginLeft: 8}}>
          {selectionMark ?? downloadComponent}
        </View>
      </View>
    </TVFocusGuide>
  );
};

const ServerRowItem = ({
  item,
  index,
  onPress,
}: {
  item: any;
  index: number;
  onPress: () => void;
}) => {
  const [tvFocused, setTvFocused] = useState(false);
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {quality, tags} = splitStreamTags(item);
  const subtitleCount = Array.isArray(item.subtitles)
    ? item.subtitles.length
    : 0;
  const metaParts = [
    item.type ? item.type.toUpperCase() : undefined,
    subtitleCount > 0
      ? `${subtitleCount} ${subtitleCount === 1 ? 'subtitle' : 'subtitles'}`
      : undefined,
    item.drm?.type ? item.drm.type.toUpperCase() : undefined,
  ].filter(Boolean);
  const extraTags = [
    ...(tags || []),
    ...(subtitleCount > 0 ? [`CC ${subtitleCount}`] : []),
  ];
  return (
    <TVFocusable
      key={`server-${index}-${item.server}`}
      hasTVPreferredFocus={index === 0}
      registerScreenFocus={false}
      accessibilityRole="button"
      accessibilityLabel={item.server || `Server ${index + 1}`}
      onFocus={() => setTvFocused(true)}
      onBlur={() => setTvFocused(false)}
      focusBorderColor={focusBorderColor}
      focusScale={1.02}
      borderRadius={14}
      style={{
        marginBottom: 8,
        flexDirection: 'row',
        alignItems: 'center',
        padding: 12,
        backgroundColor: tvFocused
          ? colors.surfaceContainerHighest
          : colors.surfaceContainer,
        borderRadius: 14,
        borderWidth: tvFocused ? 2.5 : 1,
        borderColor: tvFocused ? focusBorderColor : colors.outlineVariant,
      }}
      onPress={onPress}>
      <View style={{flex: 1, minWidth: 0}}>
        <View className="flex-row items-center justify-between gap-2">
          <Text
            className="text-base capitalize font-bold flex-1"
            numberOfLines={1}
            style={{color: colors.onSurface}}>
            {item.server || `Server ${index + 1}`}
          </Text>
          {quality ? (
            <View
              className="rounded-md px-2 py-0.5"
              style={{backgroundColor: colors.primary}}>
              <Text
                className="text-[10px] font-bold uppercase tracking-wider"
                style={{color: colors.onPrimary}}>
                {quality}
              </Text>
            </View>
          ) : null}
        </View>
        {metaParts.length > 0 ? (
          <Text
            className="text-xs mt-0.5"
            style={{color: colors.onSurfaceVariant}}>
            {metaParts.join(' • ')}
          </Text>
        ) : null}
        {extraTags.length > 0 && (
          <View className="mt-1.5 flex-row flex-wrap items-center gap-1.5">
            {extraTags.map((tag, tagIndex) => (
              <View
                key={`tag-${tagIndex}`}
                className="rounded-md px-2 py-0.5"
                style={{backgroundColor: colors.surfaceContainerHigh}}>
                <Text
                  className="text-[10px] font-bold uppercase tracking-wider"
                  style={{color: colors.onSurfaceVariant}}>
                  {tag}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </TVFocusable>
  );
};

const SeasonListContent: React.FC<SeasonListProps> = ({
  LinkList,
  poster,
  type,
  metaTitle,
  providerValue,
  refreshing,
  routeParams,
  isAnime,
  imdbId,
  tmdbId,
  synopsis,
  refreshVersion,
  quickDownload,
  onActiveSeasonChange,
  phoneActions,
}) => {
  const manualMetadata = useMetadataOverrideStore(
    state =>
      state.overrides[metadataOverrideKey(providerValue, routeParams.link)],
  );
  const colors = useM3Colors();
  const primary = colors.primary;
  const focusBorderColor = useTVFocusBorderColor();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {fetchStreams} = useStreamData();
  const detailsPressRef = useRef<string | null>(null);
  const playerReturnFocusRef = useRef<View | null>(null);
  const restorePlayerFocusRef = useRef(false);

  // Play controls by episode link. Player can auto-advance, so on return the
  // last played episode may not be the one that opened Player.
  const playControlsRef = useRef(new Map<string, View>());
  const registerPlayControl = useCallback(
    (link: string, control: View | null) => {
      if (control) playControlsRef.current.set(link, control);
      else playControlsRef.current.delete(link);
    },
    [],
  );
  const lastPlayedKeyRef = useRef('');

  useFocusEffect(
    useCallback(() => {
      if (!isTV || !restorePlayerFocusRef.current) return;
      const timer = setTimeout(() => {
        const lastPlayedLink = readLastPlayedLink(lastPlayedKeyRef.current);
        const target =
          (lastPlayedLink && playControlsRef.current.get(lastPlayedLink)) ||
          playerReturnFocusRef.current;
        const handle = findNodeHandle(target);
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
        restorePlayerFocusRef.current = false;
      }, 350);
      return () => clearTimeout(timer);
    }, []),
  );

  const rememberPlayerFocus = useCallback((control: View | null) => {
    if (!isTV) return;
    playerReturnFocusRef.current = control;
    restorePlayerFocusRef.current = true;
  }, []);
  const episodeSortOrderKey = `episodeSortOrder:${providerValue}:${routeParams.link}`;
  const lastPlayedKey = `LastPlayed:${providerValue}:${routeParams.link}`;
  // Written in an effect, not during render: React Compiler skips components
  // that write refs while rendering. The focus timer reads it 350 ms later.
  useEffect(() => {
    lastPlayedKeyRef.current = lastPlayedKey;
  }, [lastPlayedKey]);

  // Memoized initial active season
  const [activeSeason, setActiveSeason] = useState<Link>(() => {
    if (!LinkList || LinkList.length === 0) {
      return {} as Link;
    }

    const cached = cacheStorage.getString(
      `ActiveSeason${metaTitle + providerValue}`,
    );

    if (cached) {
      try {
        const parsedSeason = JSON.parse(cached);
        // Verify the cached season still exists in LinkList
        const seasonExists = LinkList.find(
          link => link.title === parsedSeason.title,
        );
        if (seasonExists) {
          return seasonExists;
        }
      } catch (error) {
        console.warn('Failed to parse cached season:', error);
      }
    }

    return LinkList[0];
  });

  // React Query for episodes
  const {
    data: episodeList = [],
    isLoading: episodeLoading,
    error: episodeError,
    refetch: refetchEpisodes,
  } = useEpisodes(
    activeSeason?.episodesLink,
    providerValue,
    activeSeason?.episodesLink ? true : false,
  );

  const lastRefreshVersionRef = useRef(refreshVersion ?? 0);
  useEffect(() => {
    const versionChanged =
      typeof refreshVersion === 'number' &&
      refreshVersion > 0 &&
      refreshVersion !== lastRefreshVersionRef.current;
    if (versionChanged) {
      lastRefreshVersionRef.current = refreshVersion;
    }
    if ((refreshing || versionChanged) && activeSeason?.episodesLink) {
      refetchEpisodes();
    }
  }, [activeSeason?.episodesLink, refetchEpisodes, refreshVersion, refreshing]);

  // UI state
  const [vlcLoading, setVlcLoading] = useState<boolean>(false);
  const [showStreamsModal, setShowStreamsModal] = useState<boolean>(false);
  const [sheet, setSheet] = useState<{item: EpisodeLink; idx: number}>();
  const [grid, setGrid] = useState<{link?: string}>();
  const [tools, setTools] = useState(false);
  const [showSeasonModal, setShowSeasonModal] = useState(false);
  const [selectedMovieStreamLink, setSelectedMovieStreamLink] = useState<
    string | null
  >(null);
  const [stickyMenu, setStickyMenu] = useState<StickyMenuState>({
    active: false,
  });

  // Search and sorting state - memoized initial values
  const [searchText, setSearchText] = useState<string>('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(() =>
    mainStorage.getString(episodeSortOrderKey) === 'desc' ? 'desc' : 'asc',
  );

  useEffect(() => {
    setSortOrder(
      mainStorage.getString(episodeSortOrderKey) === 'desc' ? 'desc' : 'asc',
    );
  }, [episodeSortOrderKey]);

  // External player state
  const [showServerModal, setShowServerModal] = useState<boolean>(false);
  const [externalPlayerStreams, setExternalPlayerStreams] = useState<any[]>([]);
  const [isLoadingStreams, setIsLoadingStreams] = useState<boolean>(false);
  const [episodeDetails, setEpisodeDetails] =
    useState<EpisodeDetailsState | null>(null);
  const [restoreDetailsLink, setRestoreDetailsLink] = useState<string | null>(
    null,
  );
  const closeEpisodeDetails = useCallback(() => {
    setRestoreDetailsLink(episodeDetails?.link ?? null);
    setEpisodeDetails(null);
  }, [episodeDetails?.link]);

  useEffect(() => {
    if (!isTV || !episodeDetails) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      closeEpisodeDetails();
      return true;
    });
    return () => sub.remove();
  }, [episodeDetails, closeEpisodeDetails]);

  // VLC loading animation - using shared value so it reacts to vlcLoading state
  const vlcRotation = useSharedValue(0);

  useEffect(() => {
    if (vlcLoading) {
      vlcRotation.value = 0;
      vlcRotation.value = withRepeat(
        withTiming(360, {duration: 800}),
        -1,
        false,
      );
    } else {
      cancelAnimation(vlcRotation);
      vlcRotation.value = 0;
    }
  }, [vlcLoading]);

  const vlcLoadingAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{rotate: `${vlcRotation.value}deg`}],
  }));

  const validEpisodes = useMemo(
    () =>
      Array.isArray(episodeList)
        ? episodeList
            .filter(episode => episode && episode.title && episode.link)
            .map(episode =>
              applyProviderEpisodeMetadata(
                episode,
                activeSeason.title,
                manualMetadata,
              ),
            )
        : [],
    [episodeList, activeSeason.title, manualMetadata],
  );
  const isMovie = type === 'movie';
  const canFlattenMovieStreams = useMemo(
    () =>
      isMovie &&
      LinkList.length > 1 &&
      LinkList.every(
        item =>
          Array.isArray(item.directLinks) &&
          item.directLinks.length > 0 &&
          !item.episodesLink,
      ),
    [isMovie, LinkList],
  );
  const validDirectLinks = useMemo(() => {
    if (canFlattenMovieStreams) {
      return LinkList.flatMap(linkItem => {
        if (!Array.isArray(linkItem.directLinks)) return [];
        const groupTitle = linkItem.title?.trim() || '';
        const genericTitles = new Set([
          'play',
          'movie',
          'watch',
          'stream',
          'direct',
          'direct link',
        ]);
        return linkItem.directLinks
          .filter(link => link && link.title && link.link)
          .map(episode => {
            const rawTitle = episode.title.trim();
            const isGeneric =
              genericTitles.has(rawTitle.toLowerCase()) ||
              rawTitle.toLowerCase() === metaTitle.trim().toLowerCase();
            const enrichedTitle =
              groupTitle && groupTitle.toLowerCase() !== 'default'
                ? isGeneric
                  ? groupTitle
                  : rawTitle.toLowerCase().includes(groupTitle.toLowerCase())
                    ? rawTitle
                    : `${groupTitle} • ${rawTitle}`
                : rawTitle;
            const withMeta = applyProviderEpisodeMetadata(
              {...episode, title: enrichedTitle},
              groupTitle || activeSeason.title,
              manualMetadata,
            );
            return {
              ...withMeta,
              parentSeasonTitle: groupTitle,
              originalTitle: rawTitle,
            };
          });
      });
    }
    return Array.isArray(activeSeason?.directLinks)
      ? activeSeason.directLinks
          .filter(link => link && link.title && link.link)
          .map(episode =>
            applyProviderEpisodeMetadata(
              episode,
              activeSeason.title,
              manualMetadata,
            ),
          )
      : [];
  }, [
    canFlattenMovieStreams,
    LinkList,
    metaTitle,
    activeSeason.directLinks,
    activeSeason.title,
    manualMetadata,
  ]);
  const useMovieStreamsButton = isMovie && validDirectLinks.length > 1;
  const chronologicalEpisodes = useMemo(
    () => toChronologicalEpisodes(validEpisodes, activeSeason?.title),
    [validEpisodes, activeSeason?.title],
  );
  const chronologicalDirectLinks = useMemo(
    () => toChronologicalEpisodes(validDirectLinks, activeSeason?.title),
    [validDirectLinks, activeSeason?.title],
  );

  useEffect(() => {
    if (!onActiveSeasonChange || !activeSeason?.title) {
      return;
    }
    const seasonIndex = Math.max(
      0,
      LinkList.findIndex(
        item =>
          item === activeSeason ||
          (item.title === activeSeason.title &&
            item.episodesLink === activeSeason.episodesLink),
      ),
    );
    const episodes =
      validEpisodes.length > 0 ? validEpisodes : validDirectLinks;
    onActiveSeasonChange(activeSeason, seasonIndex, episodes);
  }, [
    LinkList,
    activeSeason,
    onActiveSeasonChange,
    validDirectLinks,
    validEpisodes,
  ]);

  // Long seasons are shown in blocks of 50; the chosen block is remembered per season.
  const rangesOnEpisodes = validEpisodes.length > 0;
  const episodeRanges = useMemo(
    () =>
      buildEpisodeRanges(
        rangesOnEpisodes ? validEpisodes.length : validDirectLinks.length,
      ),
    [rangesOnEpisodes, validEpisodes.length, validDirectLinks.length],
  );
  const rangeKey = `EpisodeRange:${providerValue}:${routeParams.link}:${activeSeason?.title}`;
  const [rangeStart, setRangeStart] = useState(
    () => Number(cacheStorage.getString(rangeKey)) || 0,
  );
  useEffect(() => {
    setRangeStart(Number(cacheStorage.getString(rangeKey)) || 0);
  }, [rangeKey]);
  const selectedRange: EpisodeRange | undefined = episodeRanges.length
    ? (episodeRanges.find(r => r.start === rangeStart) ?? episodeRanges[0])
    : undefined;
  const selectRange = useCallback(
    (range: EpisodeRange) => {
      setRangeStart(range.start);
      cacheStorage.setString(rangeKey, String(range.start));
    },
    [rangeKey],
  );

  // What the list shows: search covers every range; otherwise the chosen range.
  const visibleItems = useCallback(
    <T extends {title?: string}>(items: T[], ranged: boolean): T[] => {
      let result = items;
      if (searchText.trim()) {
        const query = searchText.toLowerCase();
        result = result.filter(item =>
          item?.title?.toLowerCase().includes(query),
        );
      } else if (ranged && selectedRange) {
        result = result.slice(selectedRange.start, selectedRange.end);
      }
      return sortOrder === 'desc' ? [...result].reverse() : result;
    },
    [searchText, selectedRange, sortOrder],
  );
  const filteredAndSortedEpisodes = useMemo(
    () => visibleItems(validEpisodes, true),
    [visibleItems, validEpisodes],
  );
  const filteredAndSortedDirectLinks = useMemo(
    () => visibleItems(validDirectLinks, !rangesOnEpisodes),
    [visibleItems, validDirectLinks, rangesOnEpisodes],
  );

  // The player gets the whole season in chronological order so next-episode
  // moves forward across range borders and regardless of display sort.
  const playableEpisodes = chronologicalEpisodes;
  const playableDirectLinks = chronologicalDirectLinks;
  const fallbackThumbnail =
    getValidImageUri(poster?.background) ?? getValidImageUri(poster?.poster);
  const seasonHasAnyThumbnail = useMemo(
    () =>
      validEpisodes.some(episode => Boolean(getValidImageUri(episode?.image))),
    [validEpisodes],
  );
  const directLinksHasAnyThumbnail = useMemo(
    () => validDirectLinks.some(link => Boolean(getValidImageUri(link?.image))),
    [validDirectLinks],
  );

  // Select mode: pick episodes and copy their download links (#566).
  const selectableItems = useMemo(
    () => [...validEpisodes, ...validDirectLinks],
    [validEpisodes, validDirectLinks],
  );
  const fetchDownloadStreams = useCallback(
    (link: string, signal: AbortSignal) =>
      fetchStreams(link, type, providerValue, {signal, isDownload: true}),
    [fetchStreams, type, providerValue],
  );
  const prepareSelectedDownloads = useCallback(async () => {
    const location = await ensureDownloadLocationAccess(
      settingsStorage.getDownloadLocationConfig(),
    );
    if (!location) return false;
    settingsStorage.setDownloadLocation(location);
    return true;
  }, []);
  const downloadSelectedEpisode = useCallback(
    async (episode: EpisodeLinkTarget, stream: Stream, signal: AbortSignal) => {
      const direct = !validEpisodes.some(item => item.link === episode.link);
      const list = direct ? activeSeason.directLinks : episodeList;
      const index = getOriginalLinkIndex(list, episode.link, 0);
      const isSingleMovie =
        direct &&
        type === 'movie' &&
        (activeSeason.directLinks?.length || 0) <= 1;
      const baseDownloadId = createEpisodeDownloadId({
        baseTitle: metaTitle,
        groupTitle: activeSeason.title,
        itemIndex: index,
        episodeName: episode.title,
        link: episode.link,
        isDirect: direct,
        isSingleMovie,
      });
      const downloadsMap = useDownloadsStore.getState().downloads;
      const downloads = Object.values(downloadsMap);
      const existing = findEpisodeDownload(downloads, {
        downloadId: baseDownloadId,
        infoUrl: routeParams.link,
        link: episode.link,
        seasonTitle: activeSeason.title,
        episodeName: episode.title,
      });
      if (
        existing &&
        (existing.status === 'completed' ||
          CURRENT_DOWNLOAD_STATUSES.has(existing.status))
      )
        return false;
      const downloadId =
        existing?.id ||
        resolveEpisodeDownloadId(baseDownloadId, downloadsMap, {
          downloadId: baseDownloadId,
          infoUrl: routeParams.link,
          link: episode.link,
          seasonTitle: activeSeason.title,
          episodeName: episode.title,
        });
      const item = episode as EpisodeLink;
      if (isTorrentStream(stream) && !settingsStorage.isTorrentEnabled()) {
        const allowed = await ensureTorrentEnabled('download', {signal});
        if (!allowed) {
          throw new TorrentDisabledError();
        }
      }
      await queueQuickDownload(
        {
          downloadId,
          title: `${metaTitle.length > 30 ? metaTitle.slice(0, 30) + '...' : metaTitle} ${episode.title}`,
          showName: metaTitle,
          episodeName: episode.title,
          seasonTitle: activeSeason.title,
          episodeIndex: index,
          mediaType: type === 'movie' ? 'movie' : 'series',
          isAnime,
          imdbId,
          tmdbId,
          seasonNumber: list?.[index]?.seasonNumber ?? activeSeason.seasonNumber,
          episodeNumber: list?.[index]?.episodeNumber,
          poster: poster.poster,
          background: poster.background,
          synopsis,
          provider: providerValue,
          infoUrl: routeParams.link,
          sourceLink: episode.link,
          skip: item.skip || (item as any).skips,
          fileName:
            direct &&
            type === 'movie' &&
            (activeSeason.directLinks?.length || 0) <= 1
              ? createDesktopCompatibleFileName(metaTitle, 'movie')
              : createDesktopCompatibleFileName(
                  `${metaTitle} ${episode.title}`,
                  'series',
                ),
          deleteDownload: () => {},
        },
        stream,
        signal,
      );
      return true;
    },
    [
      activeSeason,
      episodeList,
      validEpisodes,
      type,
      metaTitle,
      routeParams.link,
      isAnime,
      imdbId,
      tmdbId,
      activeSeason.seasonNumber,
      poster,
      synopsis,
      providerValue,
    ],
  );
  const selection = useEpisodeSelection({
    items: selectableItems,
    resetKey: activeSeason?.episodesLink || activeSeason?.title,
    fetchStreams: fetchDownloadStreams,
    prepareDownloads: prepareSelectedDownloads,
    downloadEpisode: downloadSelectedEpisode,
  });

  // Memoized completion checker
  // Watch progress lives in storage, not React state. Bumping this re-renders
  // every row after progress changes (mark watched, return from player).
  const [progressVersion, setProgressVersion] = useState(0);
  const isCompleted = useCallback(
    (link: string) => {
      const watchProgress = watchProgressStorage.getProgress(link);
      if (!watchProgress || !watchProgress.duration) return false;
      const percentage =
        (watchProgress.position / watchProgress.duration) * 100;
      return percentage > 85;
    },
    [progressVersion],
  );

  // Memoized toggle sort order
  const toggleSortOrder = useCallback(() => {
    const newOrder = sortOrder === 'asc' ? 'desc' : 'asc';
    setSortOrder(newOrder);
    mainStorage.setString(episodeSortOrderKey, newOrder);
  }, [episodeSortOrderKey, sortOrder]);

  // activeSeason starts from a cached copy. When LinkList refreshes, swap in
  // the fresh season with the same title so new episodes and links show up.
  useEffect(() => {
    setActiveSeason(current => {
      const fresh =
        LinkList.find(link => link.title === current.title) || LinkList[0];
      if (!fresh || fresh === current) return current;
      cacheStorage.setString(
        `ActiveSeason${metaTitle + providerValue}`,
        JSON.stringify(fresh),
      );
      return fresh;
    });
  }, [LinkList, metaTitle, providerValue]);

  // Memoized season change handler
  const handleSeasonChange = useCallback(
    (item: Link) => {
      setGrid(undefined);
      setActiveSeason(item);
      cacheStorage.setString(
        `ActiveSeason${metaTitle + providerValue}`,
        JSON.stringify(item),
      );
    },
    [metaTitle, providerValue],
  );

  // Memoized external player handler
  // Promise chains instead of try/finally here and below: React Compiler
  // skips any component that contains a finally clause.
  const handleExternalPlayer = useCallback(
    (link: string, streamType: string) => {
      setVlcLoading(true);
      setIsLoadingStreams(true);

      return fetchStreams(link, streamType, providerValue)
        .then(streams => {
          if (!streams || streams.length === 0) {
            Toast.show('No streams available from provider', Toast.SHORT);
            return;
          }

          console.log('Available Streams Count:', streams.length);
          setExternalPlayerStreams([...streams]);
          setIsLoadingStreams(false);
          setVlcLoading(false);
          setShowServerModal(true);

          Toast.show(`Found ${streams.length} servers`, Toast.SHORT);
        })
        .catch((error: any) => {
          console.error('Error fetching streams:', error);
          const errorMessage = error?.message || 'Failed to load streams';
          Toast.show(errorMessage, Toast.SHORT);
        })
        .finally(() => {
          setVlcLoading(false);
          setIsLoadingStreams(false);
        });
    },
    [fetchStreams, providerValue],
  );

  // Torrent kept streaming for the external player. External players cannot
  // open magnet links, so they get the local stream server's URL instead.
  const externalTorrentRef = useRef<string | null>(null);
  const torrentCancelledRef = useRef(false);
  const externalPlaybackStartedRef = useRef(false);

  // Leaving the screen cancels a load in flight and releases its torrent. A
  // torrent handed off to the external player keeps running while that player
  // is in front, then is released once the user is back in Vega.
  useEffect(() => {
    torrentCancelledRef.current = false;
    return () => {
      torrentCancelledRef.current = true;
      const hash = externalTorrentRef.current;
      externalTorrentRef.current = null;
      if (!hash) return;
      if (
        !externalPlaybackStartedRef.current ||
        AppState.currentState === 'active'
      ) {
        releaseTorrent(hash).catch(() => {});
        return;
      }
      const sub = AppState.addEventListener('change', state => {
        if (state !== 'active') return;
        sub.remove();
        releaseTorrent(hash).catch(() => {});
      });
    };
  }, []);

  // Coming back to Vega means the external player was closed or left, so the
  // torrent it streamed is released. Waiting for a background transition
  // first avoids releasing it before the player has even opened.
  useEffect(() => {
    let leftVega = false;
    const sub = AppState.addEventListener('change', state => {
      if (!externalPlaybackStartedRef.current) return;
      if (state === 'background') {
        leftVega = true;
        return;
      }
      if (state !== 'active' || !leftVega) return;
      leftVega = false;
      const hash = externalTorrentRef.current;
      externalTorrentRef.current = null;
      externalPlaybackStartedRef.current = false;
      if (hash) {
        releaseTorrent(hash).catch(() => {});
      }
    });
    return () => sub.remove();
  }, []);

  const resolveExternalStreamUrl = useCallback(
    async (stream: {link: string; type?: string}): Promise<string | null> => {
      if (!isTorrentStream(stream)) {
        return stream.link;
      }
      if (isDummyTorrentLink(stream.link)) {
        throw new Error('Invalid torrent link');
      }
      if (!settingsStorage.isTorrentEnabled()) {
        const allowed = await ensureTorrentEnabled('play');
        if (!allowed) {
          return null;
        }
      }
      Toast.show('Loading torrent...', Toast.SHORT);

      // Only one torrent streams to the external player at a time.
      const previous = externalTorrentRef.current;
      externalTorrentRef.current = null;
      externalPlaybackStartedRef.current = false;
      if (previous) {
        releaseTorrent(previous).catch(() => {});
      }

      const resolved = await resolveTorrentStream(stream.link, {
        addTorrent: link => torrentManager.addTorrent(link),
        deleteTorrent: hash => releaseTorrent(hash),
        findVideoFileIndex: async hash =>
          pickVideoFileIndex(await torrentManager.getFiles(hash)),
        prepareVideoFile: (hash, fileIndex) =>
          torrentManager.prepareVideoFile(
            hash,
            fileIndex,
            false,
            settingsStorage.isTorrentFullDownload(),
          ),
        getStreamUrl: (hash, fileIndex) =>
          torrentManager.getStreamUrl(hash, fileIndex),
        onAdded: hash => {
          externalTorrentRef.current = hash;
        },
        isCancelled: () => torrentCancelledRef.current,
      });
      if (!resolved) {
        if (torrentCancelledRef.current) return null;
        throw new Error('Failed to load torrent');
      }
      // External players give up on a stream that has no data yet, so the
      // first pieces are downloaded before the URL is handed over.
      await resolved.preparation;
      if (torrentCancelledRef.current) return null;
      return resolved.streamUrl;
    },
    [],
  );

  // Memoized external player opener
  const openExternalPlayer = useCallback(
    async (
      stream: {link: string; type?: string},
      headers?: Record<string, string>,
      title?: string,
    ) => {
      setShowServerModal(false);
      setVlcLoading(true);

      await resolveExternalStreamUrl(stream)
        .then(async streamUrl => {
          if (!streamUrl) return;
          await launchExternalPlayer(streamUrl, headers, title);
          externalPlaybackStartedRef.current = true;
        })
        .catch(error => {
          console.error('Error opening external player:', error);
          const hash = externalTorrentRef.current;
          externalTorrentRef.current = null;
          if (hash) {
            releaseTorrent(hash).catch(() => {});
          }
          Toast.show('Failed to open external player', Toast.SHORT);
        })
        .finally(() => {
          setVlcLoading(false);
        });
    },
    [resolveExternalStreamUrl],
  );

  // Memoized play handler
  const playHandler = useCallback(
    async ({
      linkIndex,
      type: playbackType,
      primaryTitle,
      seasonTitle,
      episodeData,
      cast,
    }: PlayHandlerProps) => {
      if (!episodeData || episodeData.length === 0) {
        return;
      }

      const link = episodeData[linkIndex].link;
      const lastPlayed: LastPlayed = {
        season: seasonTitle,
        link,
        title: episodeData[linkIndex]?.title,
      };
      if (!isAdultProvider(providerValue)) {
        cacheStorage.setString(lastPlayedKey, JSON.stringify(lastPlayed));
      }
      const file = (
        metaTitle +
        seasonTitle +
        episodeData[linkIndex]?.title
      ).replaceAll(/[^a-zA-Z0-9]/g, '_');

      const externalPlayer = usesExternalApp('player');
      const dwFile = await ifExists(file);

      const isDirect =
        !(
          Array.isArray(episodeList) &&
          episodeList.some(item => item.link === link)
        ) &&
        (canFlattenMovieStreams || Array.isArray(activeSeason.directLinks));
      const sourceList = isDirect
        ? canFlattenMovieStreams
          ? validDirectLinks
          : activeSeason.directLinks
        : episodeList;
      const downloadIndex = getOriginalLinkIndex(sourceList, link, linkIndex);
      const isSingleMovie =
        isDirect &&
        playbackType === 'movie' &&
        (canFlattenMovieStreams
          ? validDirectLinks.length <= 1
          : (activeSeason.directLinks?.length || 0) <= 1);
      const downloadId = createEpisodeDownloadId({
        baseTitle: metaTitle,
        groupTitle: seasonTitle,
        itemIndex: downloadIndex,
        episodeName: episodeData[linkIndex]?.title,
        link,
        isDirect,
        isSingleMovie,
      });
      const localDownload = findEpisodeDownload(
        Object.values(useDownloadsStore.getState().downloads),
        {
          downloadId,
          infoUrl: routeParams.link,
          link,
          seasonTitle,
          episodeName: episodeData[linkIndex]?.title,
        },
      );
      const localPath =
        (localDownload?.status === 'completed' && localDownload?.filePath) ||
        dwFile;

      if (externalPlayer && !cast) {
        if (localPath) {
          await launchExternalPlayer(localPath, undefined, primaryTitle);
          return;
        }
        handleExternalPlayer(link, playbackType);
        return;
      }

      navigation.navigate('Player', {
        linkIndex,
        episodeList: episodeData.map(episode => ({
          ...episode,
          seasonNumber: episode.seasonNumber ?? activeSeason.seasonNumber,
        })),
        isAnime,
        imdbId,
        tmdbId,
        type: playbackType,
        primaryTitle: primaryTitle,
        secondaryTitle: seasonTitle,
        poster: poster,
        providerValue: providerValue,
        infoUrl: routeParams.link,
        alwaysCast: !isTV && (cast || settingsStorage.isAlwaysCastMode()),
      });
    },
    [
      routeParams.link,
      poster,
      providerValue,
      metaTitle,
      handleExternalPlayer,
      isAnime,
      imdbId,
      tmdbId,
      activeSeason.seasonNumber,
      navigation,
      lastPlayedKey,
      episodeList,
      canFlattenMovieStreams,
      validDirectLinks,
      activeSeason.directLinks,
    ],
  );

  // Memoized long press handler
  const onLongPressHandler = useCallback(
    (active: boolean, link: string, streamType?: string) => {
      if (settingsStorage.isHapticFeedbackEnabled()) {
        RNReactNativeHapticFeedback.trigger('effectTick', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
      setStickyMenu({active: active, link: link, type: streamType});
    },
    [],
  );

  // The long-pressed episode's list, in chronological episode order.
  const stickyMenuEpisodes = useMemo(() => {
    const link = stickyMenu.link;
    if (!link) return [];
    if (chronologicalEpisodes.some(item => item.link === link)) {
      return chronologicalEpisodes;
    }
    return chronologicalDirectLinks.some(item => item.link === link)
      ? chronologicalDirectLinks
      : [];
  }, [stickyMenu.link, chronologicalEpisodes, chronologicalDirectLinks]);

  const markEpisodes = useCallback(
    (episodes: EpisodeLink[], watched: boolean, syncEpisode?: EpisodeLink) => {
      markEpisodesWatched(episodes, watched, {
        sync: {
          title: metaTitle,
          poster: poster.poster,
          background: poster.background,
          provider: providerValue,
          infoUrl: routeParams.link,
          type,
          seasonTitle: activeSeason.title,
        },
        syncEpisode,
        seasonEpisodes: stickyMenuEpisodes,
      });
      setProgressVersion(version => version + 1);
      setStickyMenu({active: false});
    },
    [
      activeSeason.title,
      metaTitle,
      poster.background,
      poster.poster,
      providerValue,
      routeParams.link,
      stickyMenuEpisodes,
      type,
    ],
  );

  // Memoized mark as watched handler
  const markAsWatched = useCallback(() => {
    if (!stickyMenu.link) return;
    const episode =
      stickyMenuEpisodes.find(item => item.link === stickyMenu.link) ||
      [...episodeList, ...(activeSeason.directLinks || [])].find(
        item => item.link === stickyMenu.link,
      );
    if (episode) {
      markEpisodes([episode], true, episode);
    } else {
      if (!isAdultProvider(providerValue)) {
        watchProgressStorage.setProgress(stickyMenu.link, 1, 1);
      }
      setProgressVersion(version => version + 1);
      setStickyMenu({active: false});
    }
  }, [
    activeSeason.directLinks,
    episodeList,
    markEpisodes,
    stickyMenu.link,
    stickyMenuEpisodes,
  ]);

  // Memoized mark as unwatched handler
  const markAsUnwatched = useCallback(() => {
    if (!stickyMenu.link) return;
    const episode =
      stickyMenuEpisodes.find(item => item.link === stickyMenu.link) ||
      [...episodeList, ...(activeSeason.directLinks || [])].find(
        item => item.link === stickyMenu.link,
      );
    if (episode) {
      markEpisodes([episode], false, episode);
    } else {
      if (!isAdultProvider(providerValue)) {
        watchProgressStorage.setProgress(stickyMenu.link, 0, 1);
      }
      setProgressVersion(version => version + 1);
      setStickyMenu({active: false});
    }
  }, [
    activeSeason.directLinks,
    episodeList,
    markEpisodes,
    stickyMenu.link,
    stickyMenuEpisodes,
  ]);

  const markPreviousAsWatched = useCallback(() => {
    if (stickyMenu.link) {
      markEpisodes(episodesUpTo(stickyMenuEpisodes, stickyMenu.link), true);
    }
  }, [markEpisodes, stickyMenu.link, stickyMenuEpisodes]);

  const markAllAsWatched = useCallback(() => {
    markEpisodes(
      stickyMenuEpisodes,
      true,
      stickyMenuEpisodes.find(item => item.link === stickyMenu.link),
    );
  }, [markEpisodes, stickyMenu.link, stickyMenuEpisodes]);

  const markAllAsUnwatched = useCallback(() => {
    markEpisodes(
      stickyMenuEpisodes,
      false,
      stickyMenuEpisodes.find(item => item.link === stickyMenu.link),
    );
  }, [markEpisodes, stickyMenu.link, stickyMenuEpisodes]);

  // Memoized sticky menu external player handler
  const handleStickyMenuExternalPlayer = useCallback(() => {
    setStickyMenu({active: false});
    if (stickyMenu.link && stickyMenu.type) {
      handleExternalPlayer(stickyMenu.link, stickyMenu.type);
    }
  }, [stickyMenu.link, stickyMenu.type, handleExternalPlayer]);

  // Cast the long-pressed episode, from whichever list it belongs to.
  const handleStickyMenuCast = useCallback(() => {
    setStickyMenu({active: false});
    if (!stickyMenu.link) return;
    const episodeIndex = playableEpisodes.findIndex(
      item => item.link === stickyMenu.link,
    );
    const directIndex =
      episodeIndex < 0
        ? playableDirectLinks.findIndex(item => item.link === stickyMenu.link)
        : -1;
    if (episodeIndex < 0 && directIndex < 0) return;
    playHandler({
      linkIndex: episodeIndex >= 0 ? episodeIndex : directIndex,
      type,
      primaryTitle: metaTitle,
      seasonTitle: activeSeason?.title || '',
      episodeData: episodeIndex >= 0 ? playableEpisodes : playableDirectLinks,
      cast: true,
    });
  }, [
    stickyMenu.link,
    playableEpisodes,
    playableDirectLinks,
    playHandler,
    type,
    metaTitle,
    activeSeason.title,
  ]);

  // Memoized episode render item
  const renderEpisodeItem = useCallback(
    ({item, index}: {item: EpisodeLink; index: number}) => {
      if (!item || !item.link || !item.title) {
        console.warn('Invalid episode item at index', index, item);
        return null; // Skip rendering if item is invalid
      }

      const downloadIndex = getOriginalLinkIndex(episodeList, item.link, index);
      const downloadId = createEpisodeDownloadId({
        baseTitle: metaTitle,
        groupTitle: activeSeason.title,
        itemIndex: downloadIndex,
        episodeName: item.title,
        link: item.link,
        isDirect: false,
        isSingleMovie: false,
      });
      const handleEpisodePress = () => {
        playHandler({
          linkIndex: Math.max(
            0,
            playableEpisodes.findIndex(episode => episode.link === item.link),
          ),
          type,
          primaryTitle: metaTitle,
          seasonTitle: activeSeason?.title || '',
          episodeData: playableEpisodes,
        });
      };
      const selectCheck = selection.active ? (
        <EpisodeSelectCheck
          selected={selection.selected.has(item.link)}
          color={primary}
        />
      ) : null;

      return (
        <EpisodeCardRow
          key={item.link + index}
          item={item}
          index={index}
          isFirst={index === 0}
          isCompleted={isCompleted(item.link)}
          isSticky={stickyMenu.link === item.link}
          showName={metaTitle}
          episodeNumber={downloadIndex}
          openSheet={
            isMovie ? undefined : () => setSheet({item, idx: downloadIndex})
          }
          detailsPreferred={isTV && restoreDetailsLink === item.link}
          fallbackImage={fallbackThumbnail}
          compactThumbnail={!seasonHasAnyThumbnail}
          displayTitle={item.title}
          primary={primary}
          onPress={() => {
            if (detailsPressRef.current === item.link) {
              detailsPressRef.current = null;
              return;
            }
            if (selection.active) {
              selection.toggle(item.link);
              return;
            }
            handleEpisodePress();
          }}
          onBeforePlay={rememberPlayerFocus}
          onPlayControlRef={registerPlayControl}
          onLongPress={() =>
            selection.active
              ? selection.toggle(item.link)
              : onLongPressHandler(true, item.link, 'series')
          }
          onShowDetailsPressIn={() => {
            detailsPressRef.current = item.link;
          }}
          onShowDetails={
            item.description?.trim()
              ? () => {
                  setRestoreDetailsLink(null);
                  setEpisodeDetails({
                    link: item.link,
                    title: item.title,
                    description: item.description!.trim(),
                    image: item.image,
                  });
                  setTimeout(() => {
                    if (detailsPressRef.current === item.link) {
                      detailsPressRef.current = null;
                    }
                  }, 0);
                }
              : undefined
          }
          selectionMark={selectCheck}
          selected={
            selection.active ? selection.selected.has(item.link) : undefined
          }
          downloadComponent={
            <Downloader
              downloadId={downloadId}
              episodeIndex={downloadIndex}
              providerValue={providerValue}
              link={item.link}
              type={type}
              mediaType="series"
              showName={metaTitle}
              seasonTitle={activeSeason.title}
              episodeName={item.title}
              isAnime={isAnime}
              imdbId={imdbId}
              tmdbId={tmdbId}
              seasonNumber={item.seasonNumber ?? activeSeason.seasonNumber}
              episodeNumber={item.episodeNumber}
              poster={poster.poster}
              background={poster.background}
              synopsis={synopsis}
              infoUrl={routeParams.link}
              skip={item.skip || (item as any)?.skips}
              quickDownload={
                quickDownload ||
                activeSeason?.quickDownload ||
                item?.quickDownload
              }
              title={
                metaTitle.length > 30
                  ? metaTitle.slice(0, 30) + '... ' + item.title
                  : metaTitle + ' ' + item.title
              }
              fileName={createDesktopCompatibleFileName(
                `${metaTitle} ${item.title}`,
                'series',
              )}
            />
          }
        />
      );
    },
    [
      isCompleted,
      isMovie,
      stickyMenu.link,
      playHandler,
      rememberPlayerFocus,
      metaTitle,
      activeSeason.title,
      activeSeason.quickDownload,
      episodeList,
      playableEpisodes,
      fallbackThumbnail,
      seasonHasAnyThumbnail,
      onLongPressHandler,
      primary,
      providerValue,
      routeParams.link,
      isAnime,
      imdbId,
      tmdbId,
      activeSeason.seasonNumber,
      poster.poster,
      poster.background,
      type,
      restoreDetailsLink,
      quickDownload,
      synopsis,
      selection.active,
      selection.selected,
      selection.toggle,
    ],
  );

  // Memoized direct link render item
  const renderDirectLinkItem = useCallback(
    ({item, index}: {item: any; index: number}) => {
      if (!item || !item.link || !item.title) {
        console.warn('Invalid direct link item at index', index, item);
        return null; // Skip rendering if item is invalid
      }

      const itemSeasonTitle =
        (item as {parentSeasonTitle?: string}).parentSeasonTitle ||
        activeSeason.title;
      const downloadIndex = canFlattenMovieStreams
        ? Math.max(
            0,
            validDirectLinks.findIndex(link => link.link === item.link),
          )
        : getOriginalLinkIndex(activeSeason.directLinks, item.link, index);
      const isSingleMovie =
        type === 'movie' &&
        (canFlattenMovieStreams
          ? validDirectLinks.length <= 1
          : !activeSeason?.directLinks || activeSeason.directLinks.length <= 1);
      const downloadId = createEpisodeDownloadId({
        baseTitle: metaTitle,
        groupTitle: itemSeasonTitle,
        itemIndex: downloadIndex,
        episodeName: item.title,
        link: item.link,
        isDirect: true,
        isSingleMovie,
      });
      const rawDisplayTitle = useMovieStreamsButton
        ? (item as {originalTitle?: string}).originalTitle?.trim() ||
          item.title?.trim()
        : item.title?.trim();
      const displayTitle =
        rawDisplayTitle ||
        (activeSeason?.directLinks?.length &&
        activeSeason.directLinks.length > 1
          ? `${activeSeason?.title || 'Episode'} ${index + 1}`
          : activeSeason?.title &&
              activeSeason.title.toLowerCase() !== 'default'
            ? activeSeason.title
            : 'Play');
      const handleEpisodePress = () => {
        playHandler({
          linkIndex: Math.max(
            0,
            playableDirectLinks.findIndex(link => link.link === item.link),
          ),
          type,
          primaryTitle: metaTitle,
          seasonTitle:
            (item as {parentSeasonTitle?: string}).parentSeasonTitle ||
            activeSeason?.title ||
            '',
          episodeData: playableDirectLinks,
        });
      };
      const selectCheck = selection.active ? (
        <EpisodeSelectCheck
          selected={selection.selected.has(item.link)}
          color={primary}
        />
      ) : null;

      return (
        <EpisodeCardRow
          key={item.link + index}
          item={item}
          index={index}
          isFirst={index === 0}
          isCompleted={isCompleted(item.link)}
          isSticky={stickyMenu.link === item.link}
          showName={metaTitle}
          episodeNumber={downloadIndex}
          openSheet={
            isMovie ? undefined : () => setSheet({item, idx: downloadIndex})
          }
          detailsPreferred={isTV && restoreDetailsLink === item.link}
          fallbackImage={fallbackThumbnail}
          compactThumbnail={!directLinksHasAnyThumbnail}
          displayTitle={displayTitle}
          primary={primary}
          onPress={() => {
            if (detailsPressRef.current === item.link) {
              detailsPressRef.current = null;
              return;
            }
            if (selection.active) {
              selection.toggle(item.link);
              return;
            }
            handleEpisodePress();
          }}
          onBeforePlay={rememberPlayerFocus}
          onPlayControlRef={registerPlayControl}
          onLongPress={() =>
            selection.active
              ? selection.toggle(item.link)
              : onLongPressHandler(true, item.link, item?.type || 'series')
          }
          onShowDetailsPressIn={() => {
            detailsPressRef.current = item.link;
          }}
          onShowDetails={
            item.description?.trim()
              ? () => {
                  setRestoreDetailsLink(null);
                  setEpisodeDetails({
                    link: item.link,
                    title: item.title,
                    description: item.description.trim(),
                    image: item.image,
                  });
                  setTimeout(() => {
                    if (detailsPressRef.current === item.link) {
                      detailsPressRef.current = null;
                    }
                  }, 0);
                }
              : undefined
          }
          selectionMark={selectCheck}
          selected={
            selection.active ? selection.selected.has(item.link) : undefined
          }
          downloadComponent={
            <Downloader
              downloadId={downloadId}
              episodeIndex={downloadIndex}
              providerValue={providerValue}
              link={item.link}
              type={type}
              mediaType={type === 'movie' ? 'movie' : 'series'}
              showName={metaTitle}
              seasonTitle={itemSeasonTitle}
              episodeName={item.title}
              isAnime={isAnime}
              imdbId={imdbId}
              tmdbId={tmdbId}
              seasonNumber={item.seasonNumber ?? activeSeason.seasonNumber}
              episodeNumber={item.episodeNumber}
              poster={poster.poster}
              background={poster.background}
              synopsis={synopsis}
              infoUrl={routeParams.link}
              skip={item.skip || (item as any)?.skips}
              quickDownload={
                quickDownload ||
                activeSeason?.quickDownload ||
                item?.quickDownload
              }
              title={
                metaTitle.length > 30
                  ? metaTitle.slice(0, 30) + '... ' + item.title
                  : metaTitle + ' ' + item.title
              }
              fileName={
                type !== 'movie' ||
                (canFlattenMovieStreams
                  ? validDirectLinks.length > 1
                  : activeSeason?.directLinks &&
                    activeSeason.directLinks.length > 1)
                  ? createDesktopCompatibleFileName(
                      `${metaTitle} ${item.title}`,
                      'series',
                    )
                  : createDesktopCompatibleFileName(metaTitle, 'movie')
              }
            />
          }
        />
      );
    },
    [
      isCompleted,
      isMovie,
      stickyMenu.link,
      playHandler,
      rememberPlayerFocus,
      metaTitle,
      activeSeason.title,
      activeSeason.directLinks,
      activeSeason.quickDownload,
      canFlattenMovieStreams,
      useMovieStreamsButton,
      validDirectLinks,
      playableDirectLinks,
      fallbackThumbnail,
      directLinksHasAnyThumbnail,
      onLongPressHandler,
      primary,
      providerValue,
      routeParams.link,
      isAnime,
      imdbId,
      tmdbId,
      activeSeason.seasonNumber,
      poster.poster,
      poster.background,
      type,
      restoreDetailsLink,
      quickDownload,
      synopsis,
      selection.active,
      selection.selected,
      selection.toggle,
    ],
  );

  // Memoized server render item
  const renderServerItem = useCallback(
    (item: any, index: number) => (
      <ServerRowItem
        key={`server-${index}-${item.server}`}
        item={item}
        index={index}
        onPress={() =>
          openExternalPlayer(
            item,
            item.headers,
            `${metaTitle || ''} ${item.server || ''}`.trim(),
          )
        }
      />
    ),
    [primary, openExternalPlayer, metaTitle],
  );

  // Last played episode of this title, re-read whenever the screen regains focus.
  const syncedContinueEpisodeKey = useContinueWatchingStore(state => {
    const entry = state.items.find(
      item =>
        item.infoUrl === routeParams.link &&
        item.providerValue === providerValue &&
        item.episode?.link,
    );
    return entry
      ? `${entry.seasonTitle || ''}\0${entry.episode.sourceLink || entry.episode.link}\0${entry.episode.link}\0${entry.episode.title || ''}`
      : '';
  });
  const readLastPlayed = useCallback((): LastPlayed | null => {
    let stored: LastPlayed | null = null;
    try {
      const raw = cacheStorage.getString(lastPlayedKey);
      if (raw) stored = JSON.parse(raw);
    } catch {}
    // Continue watching follows every episode played, here, in the player's
    // next-episode flow, and on synced devices. When it points elsewhere than
    // the local record, it is the newer one.
    const item = useContinueWatchingStore.getState().items.find(
      entry =>
        entry.infoUrl === routeParams.link &&
        entry.providerValue === providerValue &&
        entry.episode?.link,
    );
    if (!item) return stored;
    // Desktop plays downloads from a file path; sourceLink is the provider link.
    const link = item.episode.sourceLink || item.episode.link;
    if (stored && (stored.link === link || stored.link === item.episode.link)) {
      return stored;
    }
    return {
      season: item.seasonTitle || '',
      link,
      title: item.episode.title,
    };
  }, [lastPlayedKey, syncedContinueEpisodeKey, routeParams.link, providerValue]);
  const [lastPlayed, setLastPlayed] = useState<LastPlayed | null>(readLastPlayed);
  useEffect(() => {
    setLastPlayed(readLastPlayed());
  }, [readLastPlayed]);
  useFocusEffect(
    useCallback(() => {
      setLastPlayed(readLastPlayed());
      setProgressVersion(version => version + 1);
    }, [readLastPlayed]),
  );
  const [pendingResume, setPendingResume] = useState<string | null>(null);
  const resumeCardRef = useRef<View | null>(null);

  const seasonItems: EpisodeLink[] = rangesOnEpisodes
    ? validEpisodes
    : validDirectLinks;
  const chronologicalSeasonItems: EpisodeLink[] = rangesOnEpisodes
    ? chronologicalEpisodes
    : chronologicalDirectLinks;
  const seasonPlayable: EpisodeLink[] = rangesOnEpisodes
    ? playableEpisodes
    : playableDirectLinks;
  const lastSeason =
    lastPlayed?.season && lastPlayed.season !== activeSeason?.title
      ? LinkList.find(link => link.title === lastPlayed.season)
      : undefined;

  const resumeTarget = useMemo((): (ResumeTarget & {link?: string}) | null => {
    if (progressVersion < 0) return null;
    if (lastPlayed && lastSeason) {
      // Last episode is in another season: switch to it on press.
      return {
        mode: 'resume',
        seasonTitle: lastSeason.title,
        title: lastPlayed.title || 'Last episode',
      };
    }
    const index = lastPlayed
      ? chronologicalSeasonItems.findIndex(
          item => item.link === lastPlayed.link,
        )
      : -1;
    if (index >= 0) {
      const item = chronologicalSeasonItems[index];
      const {position = 0, duration = 0} = readProgress(item.link);
      const fraction = duration > 0 ? position / duration : 0;
      if (fraction > 0.85) {
        const next = chronologicalSeasonItems
          .slice(index + 1)
          .find(candidate => {
            const progress = readProgress(candidate.link);
            return !(
              progress.duration &&
              progress.position !== undefined &&
              progress.position / progress.duration > 0.85
            );
          });
        return next ? {mode: 'next', title: next.title, link: next.link} : null;
      }
      return {
        mode: 'resume',
        title: item.title,
        link: item.link,
        progress: fraction || undefined,
        remainingSeconds:
          duration > 1 && position > 0 ? duration - position : undefined,
      };
    }
    if (chronologicalSeasonItems.length > 1) {
      return {
        mode: 'start',
        title: chronologicalSeasonItems[0].title,
        link: chronologicalSeasonItems[0].link,
      };
    }
    return null;
  }, [lastPlayed, lastSeason, progressVersion, chronologicalSeasonItems]);

  const playLink = useCallback(
    (link: string) => {
      const index = seasonItems.findIndex(item => item.link === link);
      if (index < 0) return;
      const range = rangeForIndex(episodeRanges, index);
      if (range) selectRange(range);
      playHandler({
        linkIndex: Math.max(
          0,
          seasonPlayable.findIndex(item => item.link === link),
        ),
        type,
        primaryTitle: metaTitle,
        seasonTitle: activeSeason?.title || '',
        episodeData: seasonPlayable,
      });
    },
    [
      seasonItems,
      seasonPlayable,
      episodeRanges,
      selectRange,
      playHandler,
      type,
      metaTitle,
      activeSeason.title,
    ],
  );

  const handleResume = useCallback(() => {
    if (!resumeTarget) return;
    // On TV, focus returns to this button after the player closes.
    rememberPlayerFocus(resumeCardRef.current);
    if (lastSeason && lastPlayed) {
      setPendingResume(lastPlayed.link);
      handleSeasonChange(lastSeason);
      return;
    }
    if (resumeTarget.link) playLink(resumeTarget.link);
  }, [
    resumeTarget,
    lastSeason,
    lastPlayed,
    handleSeasonChange,
    playLink,
    rememberPlayerFocus,
  ]);

  // After switching season for a resume, play once its episodes arrive.
  useEffect(() => {
    if (!pendingResume || episodeLoading) return;
    if (lastPlayed?.season && lastPlayed.season !== activeSeason?.title) return;
    setPendingResume(null);
    const index = chronologicalSeasonItems.findIndex(
      item => item.link === pendingResume,
    );
    if (index < 0) {
      Toast.show('Episode not found in this season', Toast.SHORT);
      return;
    }
    const {position = 0, duration = 0} = readProgress(pendingResume);
    const next = chronologicalSeasonItems[index + 1];
    playLink(
      duration > 0 && position / duration > 0.85 && next
        ? next.link
        : pendingResume,
    );
  }, [
    pendingResume,
    episodeLoading,
    lastPlayed,
    activeSeason?.title,
    chronologicalSeasonItems,
    playLink,
  ]);

  const movieStreamOptions = useMemo(
    () =>
      validDirectLinks.map((item, idx) => {
        const fullTitle = item.title?.trim() || `Stream ${idx + 1}`;
        return {
          key: `${item.link}-${idx}`,
          fullTitle,
          selected: selectedMovieStreamLink
            ? item.link === selectedMovieStreamLink
            : idx === 0,
        };
      }),
    [validDirectLinks, selectedMovieStreamLink],
  );
  const selectedMovieStream = useMemo(
    () =>
      validDirectLinks.find(item => item.link === selectedMovieStreamLink) ||
      validDirectLinks[0],
    [validDirectLinks, selectedMovieStreamLink],
  );
  const seasonKey = (item?: Link) =>
    item ? item.episodesLink || item.directLinks?.[0]?.link || item.title : '';
  const seasonPickerOptions = LinkList.map(item => ({
    key: seasonKey(item),
    fullTitle: item.title || 'Unknown',
    selected: seasonKey(item) === seasonKey(activeSeason),
  }));
  // Same field as main's season dropdown; tapping it opens the picker dialog.
  const renderPickerField = (
    label: string,
    accessibilityName: string,
    onPress: () => void,
  ) => (
      <TVTouchable
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityName}, ${label}`}
        focusBorderColor={focusBorderColor}
        focusBorderRadius={12}
        onPress={onPress}
        style={{
          minHeight: 48,
          paddingHorizontal: 16,
          paddingVertical: 12,
          marginBottom: 10,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
          backgroundColor: colors.surfaceContainerHigh,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}>
        <Text
          numberOfLines={1}
          style={{flex: 1, color: colors.onSurface, fontSize: 16}}>
          {label}
        </Text>
        <MaterialCommunityIcons name="menu-down" size={24} color={colors.primary} />
      </TVTouchable>
  );
  // The picker unmounts while queueing. Do not replay the same request on remount.
  React.useEffect(() => {
    if (selection.progress && grid) setGrid(undefined);
  }, [selection.progress, grid]);
  React.useImperativeHandle(phoneActions, () => ({
    play() {
      if (resumeTarget) handleResume();
      else if (chronologicalSeasonItems[0])
        playLink(chronologicalSeasonItems[0].link);
    },
    download() {
      if (selectableItems.length && !selection.progress) setGrid({});
    },
  }));
  const rail = !isTV && !isMovie;
  const renderSeasonField = () =>
    LinkList.length > 0
      ? renderPickerField(
          activeSeason?.title || 'Select Season',
          isMovie ? 'Select stream' : 'Select season',
          () => setShowSeasonModal(true),
        )
      : null;
  const seasonPickerModal = (
    <FullNamePickerModal
      visible={showSeasonModal}
      title={isMovie ? 'Select Stream' : 'Select Season'}
      options={seasonPickerOptions}
      focusBorderColor={focusBorderColor}
      onSelect={(_, index) => {
        setShowSeasonModal(false);
        const picked = LinkList[index];
        if (picked) handleSeasonChange(picked);
      }}
      onClose={() => setShowSeasonModal(false)}
    />
  );

  if (episodeLoading) {
    return (
      <View>
        {LinkList.length > 1 &&
          (!isMovie || !canFlattenMovieStreams) &&
          renderSeasonField()}

        <EpisodeListSkeleton />
        {seasonPickerModal}
      </View>
    );
  }

  // Show error state only when no cached episodes or direct links are available
  if (
    episodeError &&
    validEpisodes.length === 0 &&
    validDirectLinks.length === 0
  ) {
    return (
      <View className="p-4">
        <Text className="text-red-500 text-center">
          {episodeError.message || 'Failed to load episodes. Please try again.'}
        </Text>
        <TVTouchable
          className="mt-2 p-2 rounded-md"
          style={{backgroundColor: colors.error}}
          focusBorderColor={focusBorderColor}
          focusBorderRadius={6}
          onPress={() => refetchEpisodes()}>
          <Text
            className="text-center font-semibold"
            style={{color: colors.onError}}>
            Retry
          </Text>
        </TVTouchable>
      </View>
    );
  }

  return (
    <View>
      <TVFocusGuide autoFocus={false}>
        {resumeTarget && (!rail || !phoneActions) && (
          <EpisodeResumeCard
            ref={resumeCardRef}
            target={resumeTarget}
            onPress={handleResume}
          />
        )}

        {/* Seasons Tab (Series) or Tappable Streams Button / Source Tabs (Movies) */}
        {rail ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}>
            <SeasonMenu
              items={LinkList}
              current={activeSeason}
              onSelect={handleSeasonChange}
            />
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}>
              {selectableItems.length > 2 && (
                <Pressable
                  accessibilityLabel="Search and sort episodes"
                  hitSlop={6}
                  onPress={() => setTools(v => !v)}>
                  <Ionicons name="search" size={21} color="#0A84FF" />
                </Pressable>
              )}
              {selectableItems.length > 0 && !selection.progress && (
                <EpisodeDownloadPicker
                  key={activeSeason?.episodesLink || activeSeason?.title}
                  openRequest={grid}
                  items={selectableItems}
                  selection={selection}
                  fetchStreams={fetchDownloadStreams}
                />
              )}
            </View>
          </View>
        ) : !isMovie ? (
          renderSeasonField()
        ) : !canFlattenMovieStreams && LinkList.length > 1 ? (
          renderSeasonField()
        ) : useMovieStreamsButton ? (
          renderPickerField(
            selectedMovieStream?.title || 'Select Stream',
            'Choose stream',
            () => setShowStreamsModal(true),
          )
        ) : (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              marginBottom: 8,
            }}>
            <Text
              role="titleSmall"
              style={{
                color: colors.onSurface,
                fontWeight: '700',
                letterSpacing: 0.2,
              }}>
              Streams
            </Text>
          </View>
        )}

        {/* Search and Sort Controls */}
        {(!rail || tools || !!searchText) &&
          !useMovieStreamsButton &&
          (episodeList.length > 2 ||
            validDirectLinks.length > 2 ||
            searchText) && (
            <SeasonSearchSortBar
              searchText={searchText}
              setSearchText={setSearchText}
              sortOrder={sortOrder}
              toggleSortOrder={toggleSortOrder}
              focusBorderColor={focusBorderColor}
            />
          )}

        {episodeRanges.length > 0 && !searchText.trim() && selectedRange && (
          <EpisodeRangeChips
            ranges={episodeRanges}
            selectedStart={selectedRange.start}
            onSelect={selectRange}
          />
        )}

        {sheet && (
          <EpisodeSheet
            item={sheet.item}
            idx={sheet.idx}
            show={metaTitle}
            uri={getValidImageUri(sheet.item.image) || fallbackThumbnail}
            watched={isCompleted(sheet.item.link)}
            dismiss={() => setSheet(undefined)}
            play={() => playLink(sheet.item.link)}
            mark={() =>
              markEpisodes(
                [sheet.item],
                !isCompleted(sheet.item.link),
                sheet.item,
              )
            }
            download={() => setGrid({link: sheet.item.link})}
            more={() => onLongPressHandler(true, sheet.item.link, 'series')}
          />
        )}
        {selection.active && (
          <EpisodeSelectionBar
            selectedCount={selection.selectedCount}
            allSelected={selection.allSelected}
            progress={selection.progress}
            onExit={selection.exit}
            onToggleSelectAll={selection.toggleAll}
            onCopyLinks={selection.copyLinks}
            onDownload={selection.downloadSelected}
            onCancelCopy={selection.cancelCopy}
          />
        )}
      </TVFocusGuide>

      {/* Episode/Direct Links List */}
      <View style={rail ? {marginTop: 6, marginRight: -20} : {marginTop: 12}}>
        {/* Episodes List */}
        {filteredAndSortedEpisodes.length > 0 && (
          <FlatList
            horizontal={rail}
            showsHorizontalScrollIndicator={false}
            decelerationRate={rail ? 'fast' : 'normal'}
            scrollAnimationEnabled={tvScrollAnimationEnabled}
            data={filteredAndSortedEpisodes}
            keyExtractor={(item, index) => `episode-${item.link}-${index}`}
            renderItem={renderEpisodeItem}
            extraData={progressVersion}
            maxToRenderPerBatch={isTV ? 6 : 10}
            windowSize={isTV ? 5 : 10}
            removeClippedSubviews={!isTV}
          />
        )}

        {/* Direct Links List */}
        {!useMovieStreamsButton && filteredAndSortedDirectLinks.length > 0 && (
          <View className="w-full mt-2">
            <FlatList
              horizontal={rail}
              showsHorizontalScrollIndicator={false}
              decelerationRate={rail ? 'fast' : 'normal'}
              scrollAnimationEnabled={tvScrollAnimationEnabled}
              data={filteredAndSortedDirectLinks}
              keyExtractor={(item, index) => `direct-${item.link}-${index}`}
              renderItem={renderDirectLinkItem}
              extraData={progressVersion}
              maxToRenderPerBatch={isTV ? 6 : 10}
              windowSize={isTV ? 5 : 10}
              removeClippedSubviews={!isTV}
            />
          </View>
        )}

        {/* Selected Movie Stream Card (Play + Download) */}
        {useMovieStreamsButton && selectedMovieStream && (
          <View className="w-full mt-1">
            {renderDirectLinkItem({
              item: selectedMovieStream,
              index: Math.max(
                0,
                validDirectLinks.findIndex(
                  item => item.link === selectedMovieStream.link,
                ),
              ),
            })}
          </View>
        )}

        {/* No Content Available */}
        {filteredAndSortedEpisodes.length === 0 &&
          filteredAndSortedDirectLinks.length === 0 &&
          LinkList?.length === 0 && (
            <Text
              className="min-h-20 text-lg font-semibold"
              style={{color: colors.onSurfaceVariant}}>
              No stream found
            </Text>
          )}
      </View>

      {/* VLC Loading Indicator */}
      {vlcLoading && (
        <View className="absolute top-0 left-0 w-full h-full bg-black/60 bg-opacity-50 justify-center items-center">
          <Animated.View style={[vlcLoadingAnimatedStyle]}>
            <MaterialCommunityIcons name="vlc" size={70} color={primary} />
          </Animated.View>
          <Text
            className="mt-2 text-lg font-semibold"
            style={{color: '#FFFFFF'}}>
            Loading available servers...
          </Text>
        </View>
      )}

      {seasonPickerModal}
      <FullNamePickerModal
        visible={showStreamsModal}
        title="Available Streams"
        options={movieStreamOptions}
        focusBorderColor={focusBorderColor}
        onSelect={(_, index) => {
          const picked = validDirectLinks[index];
          setShowStreamsModal(false);
          if (!picked) return;
          // Selecting only switches the stream, like picking a season. The row below plays it.
          setSelectedMovieStreamLink(picked.link);
        }}
        onClose={() => setShowStreamsModal(false)}
      />

      <EpisodeDetailsDialog
        visible={episodeDetails !== null}
        title={episodeDetails?.title ?? ''}
        description={episodeDetails?.description ?? ''}
        image={episodeDetails?.image}
        onDismiss={closeEpisodeDetails}
      />

      <MaterialDialogSurface
        visible={showServerModal}
        onDismiss={() => setShowServerModal(false)}>
        <Text
          className="mb-2 text-center text-xl font-bold"
          style={{color: colors.onSurface}}>
          Select External Player Server
        </Text>
        <Text
          className="mb-4 text-center text-sm"
          style={{color: colors.onSurfaceVariant}}>
          {externalPlayerStreams.length} servers available
        </Text>

        {isLoadingStreams ? (
          <LoadingIndicator size={40} color={primary} />
        ) : (
          <>
            <ScrollView focusable={false} style={{maxHeight: 300}}>
              {externalPlayerStreams.map((item, index) =>
                renderServerItem(item, index),
              )}
              {externalPlayerStreams.length === 0 && (
                <Text
                  className="p-4 text-center"
                  style={{color: colors.onSurfaceVariant}}>
                  No servers available
                </Text>
              )}
            </ScrollView>

            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              hasTVPreferredFocus={externalPlayerStreams.length === 0}
              registerScreenFocus={false}
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                marginTop: 16,
                paddingVertical: 12,
                backgroundColor: colors.secondaryContainer,
                borderRadius: 18,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              onPress={() => setShowServerModal(false)}>
              <Text
                className="text-center font-bold"
                style={{color: colors.onSecondaryContainer}}>
                Cancel
              </Text>
            </TVFocusable>
          </>
        )}
      </MaterialDialogSurface>

      <MaterialDialogSurface
        visible={stickyMenu.active}
        onDismiss={() => setStickyMenu({active: false})}>
        <Text
          className="mb-4 text-xl font-bold"
          style={{color: colors.onSurface}}>
          Episode actions
        </Text>
        <View style={{gap: 10}}>
          {isCompleted(stickyMenu.link || '') ? (
            <TVFocusable
              accessibilityRole="button"
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                height: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
              }}
              onPress={markAsUnwatched}>
              <Ionicons name="checkmark-done" size={28} color={primary} />
              <Text style={{color: colors.onSurface}}>Mark as unwatched</Text>
            </TVFocusable>
          ) : (
            <TVFocusable
              accessibilityRole="button"
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                height: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
              }}
              onPress={markAsWatched}>
              <Ionicons name="checkmark" size={25} color={primary} />
              <Text style={{color: colors.onSurface}}>Mark as watched</Text>
            </TVFocusable>
          )}
          {stickyMenuEpisodes.length > 1 &&
            stickyMenuEpisodes[0].link !== stickyMenu.link && (
              <TVFocusable
                accessibilityRole="button"
                borderRadius={18}
                focusScale={1}
                focusBorderColor={focusBorderColor}
                style={{
                  height: 48,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 16,
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 18,
                }}
                onPress={markPreviousAsWatched}>
                <MaterialCommunityIcons
                  name="check-all"
                  size={24}
                  color={primary}
                />
                <Text style={{color: colors.onSurface}}>
                  Mark previous as watched
                </Text>
              </TVFocusable>
            )}
          {stickyMenuEpisodes.length > 1 && (
            <TVFocusable
              accessibilityRole="button"
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                height: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
              }}
              onPress={markAllAsWatched}>
              <MaterialCommunityIcons
                name="eye-check-outline"
                size={24}
                color={primary}
              />
              <Text style={{color: colors.onSurface}}>Mark all as watched</Text>
            </TVFocusable>
          )}
          {stickyMenuEpisodes.length > 1 && (
            <TVFocusable
              accessibilityRole="button"
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                height: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
              }}
              onPress={markAllAsUnwatched}>
              <MaterialCommunityIcons
                name="eye-off-outline"
                size={24}
                color={primary}
              />
              <Text style={{color: colors.onSurface}}>
                Mark all as unwatched
              </Text>
            </TVFocusable>
          )}
          <TVFocusable
            accessibilityRole="button"
            borderRadius={18}
            focusScale={1}
            focusBorderColor={focusBorderColor}
            style={{
              height: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 16,
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 18,
            }}
            onPress={() => {
              setStickyMenu({active: false});
              selection.start(stickyMenu.link);
            }}>
            <MaterialCommunityIcons
              name="checkbox-multiple-marked-outline"
              size={22}
              color={primary}
            />
            <Text style={{color: colors.onSurface}}>Select episodes</Text>
          </TVFocusable>
          <TVFocusable
            accessibilityRole="button"
            borderRadius={18}
            focusScale={1}
            focusBorderColor={focusBorderColor}
            style={{
              height: 48,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
              paddingHorizontal: 16,
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 18,
            }}
            onPress={handleStickyMenuExternalPlayer}>
            <Feather name="external-link" size={20} color={primary} />
            <Text style={{color: colors.onSurface}}>External player</Text>
          </TVFocusable>
          {!isTV && (
            <TVFocusable
              accessibilityRole="button"
              borderRadius={18}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                height: 48,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
              }}
              onPress={handleStickyMenuCast}>
              <MaterialCommunityIcons name="cast" size={22} color={primary} />
              <Text style={{color: colors.onSurface}}>Cast</Text>
            </TVFocusable>
          )}
        </View>
      </MaterialDialogSurface>
    </View>
  );
};

// The empty state lives here so SeasonListContent always runs the same hooks
// when LinkList goes from empty to loaded after a refresh.
const SeasonList: React.FC<SeasonListProps> = props => {
  const colors = useM3Colors();
  if (!props.LinkList || props.LinkList.length === 0) {
    return (
      <View className="p-4">
        <Text className="text-center" style={{color: colors.onSurfaceVariant}}>
          No Streams Available
        </Text>
      </View>
    );
  }
  return <SeasonListContent {...props} />;
};

export default SeasonList;
