import {readPlayerUiOptions} from '../../lib/player/playerUiOptions';
import {useProviderCacheDisabled} from '../../lib/providers/cachePolicy';
import {recordVisit} from '../../lib/player/watchHistory';
import {BlurView} from 'expo-blur';
import {isLowMemoryTV} from '../../lib/tv/performance';
import {iosFiles} from '../../platform/iosFiles';
import {getControlPillOutline, topControlPillStyle} from '../../lib/player/topControlPillStyle';
import {createPlaybackClock, TVPlayerTimeline} from '../../components/tv/TVPlayerTimeline';
import {playbackTimeline, type LiveTimelineEvent} from '../../lib/player/liveTimeline';
import {findSavedSubtitle, savedSubtitleLabel} from '../../lib/subtitles/savedSubtitles';
import RemovableSubtitleRow from '../../components/RemovableSubtitleRow';
import {getPlaybackQuality} from '../../lib/player/playbackQuality';
import {leavePlayerPresence, setWatchingPresence} from '../../lib/discord/discordPresence';
import {getStreamDrm} from '../../lib/player/streamDrm';
import {localContentId} from '../../lib/localContent/library';
import useLocalContentStore from '../../lib/zustand/localContentStore';
import {
  handoffPlaybackToCarAudio,
  notifyPhonePlaybackStarted,
  subscribeCarPausePhonePlayer,
} from '../../lib/car/carBridge';
import {
  buildCarHandoffPayload,
  getDownloadCarGroup,
  getLocalCarGroup,
  normalizePlayableUri,
} from '../../lib/car/carCatalog';
import {
  drainCarProgressUpdates,
  subscribeCarProgressApplied,
} from '../../lib/car/carSync';
import {needsContainerCompatibility} from '../../lib/player/iosPlaybackRoute';
import {readOptions, resumeAt, saveValue, subtitleReplayStatus} from '../../lib/player/extras';
import {chaptersFor, timestamp} from '../../lib/player/chapters';
import {useEmbeddedChapters} from '../../lib/hooks/useEmbeddedChapters';
import PlaybackOptions from '../../components/PlaybackOptions';
import ChaptersDrawer from '../../components/player/ChaptersDrawer';
import PlayerMoreMenu from '../../components/PlayerMoreMenu';
import {controlForegroundColor, PlayerControlStyle} from '../../lib/player/controlStyle';
import {preferredSubtitleIndex, subtitleLanguagePreference, subtitlePreferenceKey} from '../../lib/player/subtitlePreference';
import {languageLabel, shortLanguageLabel} from '../../lib/player/languageLabel';
import {usePlayerControlAnimations} from '../../components/media-console/hooks/usePlayerControlAnimations';
import {isRemotePlaybackCanceled} from '../../lib/remote/remotePlaybackErrors';
import React, {useEffect, useState, useRef, useCallback, useMemo} from 'react';
import {Share, Animated as NativeAnimated, AppState, NativeModules, DeviceEventEmitter, AppStateStatus, BackHandler, FlatList, findNodeHandle, Image, Pressable, ScrollView, Text, TouchableOpacity, View, Platform, TouchableNativeFeedback, Modal, UIManager, useWindowDimensions, type LayoutChangeEvent} from 'react-native';
import {Toast} from '../../platform/feedback';
import Animated, {
  FadeIn,
  FadeOut,
  SlideInDown,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withRepeat,
  withSequence,
} from 'react-native-reanimated';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {RootStackParamList} from '../../App';
import {
  cacheStorage,
  settingsStorage,
  watchProgressStorage,
} from '../../lib/storage';
import Orientation from 'react-native-orientation-locker';
import {getDeviceOrientationGroup, getPlayerOrientation, type ManualPlayerOrientation} from '../../lib/player/playerOrientation';
import {SystemBars} from 'react-native-edge-to-edge';
import VideoPlayer from '../../components/media-console';
import {playPauseRef} from '../../components/media-console/components/PlayPause/PlayPause';
import {Back} from '../../components/media-console/components/Back';
import {useFocusEffect, useIsFocused, useNavigation} from '@react-navigation/native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {
  VideoRef,
  SelectedVideoTrackType,
  ResizeMode,
  SelectedTrackType,
  BufferingStrategyType,
} from 'react-native-video';
import useContentStore from '../../lib/zustand/contentStore';
import GoogleCast, {
  useCastDevice,
  useRemoteMediaClient,
} from 'react-native-google-cast';
import {SafeAreaView} from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import {FlashList} from '@shopify/flash-list';
import SearchSubtitles from '../../components/SearchSubtitles';
import {
  isLocalPath,
  getCompletedDownloadPathSync,
  useStream,
  useVideoSettings,
} from '../../lib/hooks/useStream';
import {useStreamTrackSelections} from '../../lib/hooks/useStreamTrackSelections';
import {useStreamResumePosition} from '../../lib/hooks/useStreamResumePosition';
import {getNextEpisode, isWatched} from '../../lib/player/upNext';
import {isRemoteSourceReady} from '../../lib/player/remoteSourceReady';
import {episodeTargetFromLink, pickVideoFileIndex} from '../../lib/player/episodeFile';
import {
  usePlayerProgress,
  usePlayerSettings,
} from '../../lib/hooks/usePlayerSettings';
import {torrentManager} from '../../lib/torrentManager';
import {releaseTorrent} from '../../lib/torrentOwnership';
import {splitStreamTags} from '../../lib/streamTags';
import {
  TorrentDisabledError,
  formatP2pText,
  isDummyTorrentLink,
  isTorrentStream,
  isTorrentWarpKillSwitchError,
  resolveTorrentStream,
} from '../../lib/torrentStream';
import {ensureTorrentEnabled} from '../../lib/zustand/torrentConsentStore';
import {syncFromSharedFolder} from '../../lib/sync/syncService';
import {
  M3HostThemeContext,
  M3PaletteContext,
  useM3Colors,
  useM3HostTheme,
} from '../../theme/M3PaletteContext';
import {usePlayerDarkTheme} from '../../theme/playerTheme';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import TVFocusPressable from '../../components/tv/TVFocusPressable';
import {matchesHistoryTitle} from '../../lib/player/historyTitles';
import {sameEpisodeLink} from '../../lib/utils/providerLinks';
import useContinueWatchingStore from '../../lib/zustand/continueWatchingStore';
import useLocalVideoStore from '../../lib/zustand/localVideoStore';
import useDownloadsStore, {
  type DownloadItem,
} from '../../lib/zustand/downloadsStore';
import {RemotePlayerScreen} from '../../components/remote-player';
import {useRemoteStore} from '../../lib/remote/remoteStore';
import {remotePlaybackManager} from '../../lib/remote/remotePlaybackManager';
import {vegaCastService} from '../../lib/remote/vegaCastService';
import {remoteDeliveryService} from '../../lib/remote/remoteDeliveryService';
import {
  RemoteAudioTrack,
  RemoteDevice,
  RemoteServer,
  RemoteSubtitleTrack,
} from '../../lib/remote/types';
import {
  getEpisodeIdentity,
  getLocalVideoAssociationKey,
} from '../../lib/utils/episodeIdentity';
import {takePersistableUriPermission} from '../../lib/uriPermission';
import AnimatedHourglass from '../../components/AnimatedHourglass';
import {trimImageMemoryCache} from '../../lib/deviceMemory';
import PlayerMenuRow from '../../components/PlayerMenuRow';
import PlayerDelayControl from '../../components/PlayerDelayControl';
import PlayerSpeedControl from '../../components/PlayerSpeedControl';
import PlayerSleepControl from '../../components/PlayerSleepControl';
import {serverLabels} from '../../lib/player/serverLabels';
import PlayerSourceMenu from '../../components/PlayerSourceMenu';
import PlayerControlBar, {PlayerBottomControlBar, PlayerControl} from '../../components/PlayerControlBar';
import {playbackReport, playbackReportDetails, type IOSVideoInfo} from '../../lib/player/playbackReport';
import HdrBadge from '../../components/media-console/components/HdrBadge';
import PlayerControlEditor from '../../components/PlayerControlEditor';
import {SubtitleQuickStyle} from '../../components/PlayerSubtitleStyleEditor';
import {
  getTopControlLimit,
  normalizePlayerControlLayout,
  PlayerControlLayout,
  PlayerControlId,
} from '../../lib/player/controlLayout';
import {extractImageAccent} from '../../lib/imageAccent';
import {mixHex, readableOnColor} from '../../theme/seeds';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import {syncParallelStreaming} from '../../lib/parallelStreaming';
import {EpisodeLink, SkipInterval, Stream} from '../../lib/providers/types';
import {getValidImageUri} from '../../components/EpisodeRowContent';
import {Feather} from '@expo/vector-icons';
import {isTV, usePlayerTVControls} from '../../lib/tv';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import AutoNextOverlay from '../../components/AutoNextOverlay';
import {
  AUTO_NEXT_COUNTDOWN_SECONDS,
  isSeekAwayFromEnd,
  shouldAutoPlayNext,
} from '../../lib/player/autoNext';
import {useSleepTimer} from '../../lib/hooks/useSleepTimer';
import {useNextEpisodePrefetch} from '../../lib/hooks/useNextEpisodePrefetch';

import {
  NO_PLAYBACK_RETRY,
  isContainerParsingError,
  isNetworkPlaybackError,
  formatPlaybackErrorDetails,
  decidePlaybackError,
  getReloadStartMs,
  markPlaybackLoaded,
  type PlaybackErrorDetails,
} from '../../lib/player/playbackErrorRetry';
import PlayerErrorOverlay from '../../components/player/PlayerErrorOverlay';
import PlaybackDetailsModal from '../../components/player/PlaybackDetailsModal';
import {openExternalApp} from '../../lib/externalApps';
import {usePlaybackTracking} from '../../components/tracking/usePlaybackTracking';
import {isAdultProvider} from '../../lib/providers/adultProvider';

type Props = NativeStackScreenProps<RootStackParamList, 'Player'>;

const readCachedProgress = (link?: string, provider?: string) => {
  if (!link) {
    return {position: 0, duration: 0};
  }
  const progress = watchProgressStorage.getProgress(link, provider);
  return {
    position: progress?.position || 0,
    duration: progress?.duration || 0,
  };
};

const getCachedSkips = (keys: (string | undefined)[]): SkipInterval[] => {
  for (const key of keys) {
    if (!key) continue;
    try {
      const cached = cacheStorage.getString(`skips_${key}`);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
  }
  return [];
};

const cacheSkips = (keys: (string | undefined)[], skips: SkipInterval[]) => {
  if (!skips || skips.length === 0) return;
  const serialized = JSON.stringify(skips);
  for (const key of keys) {
    if (!key) continue;
    try {
      cacheStorage.setString(`skips_${key}`, serialized);
    } catch {}
  }
};

// Download that holds the file or source of the playing episode, if any.
const findDownloadForEpisode = (
  downloads: Record<string, DownloadItem>,
  activeEpisode: any,
  selectedStream: any,
): DownloadItem | undefined =>
  Object.values(downloads).find(
    d =>
      (activeEpisode?.id && d.id === activeEpisode.id) ||
      (activeEpisode?.link &&
        (d.filePath === activeEpisode.link ||
          d.url === activeEpisode.link ||
          d.sourceLink === activeEpisode.link)) ||
      (activeEpisode?.sourceLink &&
        (d.sourceLink === activeEpisode.sourceLink ||
          d.url === activeEpisode.sourceLink ||
          d.filePath === activeEpisode.sourceLink)) ||
      (selectedStream?.link &&
        (d.filePath === selectedStream.link || d.url === selectedStream.link)),
  );

// Everything the screen renders from the playback position: the active skip
// interval and whether the "Next" button shows (past 80% of the video).
const getPlaybackRenderKey = (
  time: number,
  skips: SkipInterval[],
  duration: number,
) => {
  const skipIndex = skips.findIndex(s => time >= s.from && time < s.to);
  const nearEnd = duration > 0 && time / duration > 0.8;
  return `${skipIndex}:${nearEnd}`;
};

const getResumePosition = (position: number, duration: number) => {
  if (!Number.isFinite(position) || position <= 5) {
    return 0;
  }

  // Completed episodes (including the 1/1 and legacy 10000/1 "watched"

  if (isWatched(position, duration)) {
    return 0;
  }

  return position;
};

const EditControlsButton = isTV ? TVFocusPressable : TouchableOpacity;
const LANDSCAPE_TOOLBAR_RIGHT = 20;
const TITLE_TOOLBAR_GAP = 12;
/** "#RGB" / "#RRGGBB" / "#AARRGGBB" to Android "#AARRGGBB" with the given alpha. */
const withAlpha = (hex: string, opacity: number) => {
  let rgb = hex.replace('#', '');
  if (rgb.length === 3)
    rgb = rgb
      .split('')
      .map(c => c + c)
      .join('');
  if (rgb.length === 8) rgb = rgb.slice(2);
  if (!/^[0-9a-f]{6}$/i.test(rgb) || opacity >= 1) return hex;
  const alpha = Math.round(Math.max(0, opacity) * 255)
    .toString(16)
    .padStart(2, '0');
  return `#${alpha}${rgb}`;
};

const readSubtitleStyle = () => ({
  fontSize: settingsStorage.getSubtitleFontSize() ?? 16,
  opacity: settingsStorage.getSubtitleOpacity() ?? 1,
  paddingBottom: settingsStorage.getSubtitleBottomPadding() ?? 10,
  textColor: withAlpha(
    settingsStorage.getSubtitleTextColor(),
    settingsStorage.getSubtitleTextOpacity(),
  ),
  fontFamily: settingsStorage.getSubtitleFontFamily(),
  edgeType: settingsStorage.getSubtitleEdgeType(),
  edgeColor: withAlpha(
    settingsStorage.getSubtitleEdgeColor(),
    settingsStorage.getSubtitleTextOpacity(),
  ),
  outlineWidth: settingsStorage.getSubtitleOutlineWidth() ?? 2,
  subtitlesFollowVideo: false,
});


type QualityIconName = '8k' | '4k' | '2k' | 'hd' | 'sd' | 'video-settings';

const getQualityIconName = (
  height?: number | string,
  fallbackQuality?: string,
): QualityIconName => {
  const normalizedFallback = fallbackQuality?.trim().toLowerCase() || '';
  const parsedHeight =
    Number(height) || Number(normalizedFallback.match(/\d+/)?.[0]);

  if (parsedHeight >= 3000 || /(?:8k|4320)/.test(normalizedFallback)) {
    return '8k';
  }
  if (parsedHeight >= 1500 || /(?:4k|2160)/.test(normalizedFallback)) {
    return '4k';
  }
  if (parsedHeight >= 1200 || normalizedFallback.includes('1440')) {
    return '2k';
  }
  if (parsedHeight >= 500 || /(?:1080|720|\bhd\b)/.test(normalizedFallback)) {
    return 'hd';
  }
  if (
    parsedHeight > 0 ||
    /(?:480|360|240|144|\bsd\b)/.test(normalizedFallback)
  ) {
    return 'sd';
  }

  return 'video-settings';
};

// URL of the phone's torrent stream server, which only listens on loopback.
const TORRENT_STREAM_URL = /^http:\/\/127\.0\.0\.1:\d+\/stream\//i;

const isCastableStreamUrl = (streamUrl: string, streamType?: string) => {
  // The delivery server relays the torrent stream to the receiver.
  if (TORRENT_STREAM_URL.test(streamUrl)) {
    return true;
  }
  if (streamType === 'torrent') {
    return false;
  }
  // Downloaded files are served to the receiver by the phone's delivery server.
  if (/^(content|file):\/\//i.test(streamUrl) || streamUrl.startsWith('/')) {
    return true;
  }
  if (!/^https?:\/\//i.test(streamUrl)) {
    return false;
  }

  try {
    const hostname = new URL(streamUrl).hostname.toLowerCase();
    return !['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(hostname);
  } catch {
    return false;
  }
};

function PlayerViewport({portrait, children}: {
  portrait: boolean;
  children: React.ReactNode;
}) {
  return (
    <SafeAreaView
      edges={portrait ? ['top', 'right', 'bottom', 'left'] : []}
      className="bg-black flex-1">
      <View className="flex-1 relative">{children}</View>
    </SafeAreaView>
  );
}

const goFullScreen = () => {
  SystemBars.setHidden(true);
};

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

const PlayerSettingsLayer = ({
  children,
  onClose,
}: {
  children: React.ReactNode;
  onClose: () => void;
}) => {
  if (isTV) {
    return (
      <Modal
        transparent={true}
        visible={true}
        animationType="fade"
        statusBarTranslucent={true}
        navigationBarTranslucent={true}
        onRequestClose={onClose}>
        {children}
      </Modal>
    );
  }
  return (
    <Animated.View
      entering={FadeIn.duration(200)}
      exiting={FadeOut.duration(180)}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
        elevation: 50,
      }}>
      {children}
    </Animated.View>
  );
};

const exitFullScreen = () => {
  SystemBars.setHidden(false);
};

const applyFullscreenMode = (isFullScreenEnabled: boolean) => {
  if (isFullScreenEnabled) {
    goFullScreen();
    return;
  }

  exitFullScreen();
};

const reapplyFullscreenMode = (
  isFullScreenEnabled: boolean,
  stillFullscreen: () => boolean = () => true,
) => {
  applyFullscreenMode(isFullScreenEnabled);

  if (Platform.OS === 'android' && isFullScreenEnabled) {
    setTimeout(() => {
      // The remote screen may have taken over during the delay.
      if (stillFullscreen()) applyFullscreenMode(true);
    }, 150);
  }
};

type SidebarEpisodeRowProps = {
  episode: EpisodeLink;
  index: number;
  title: string;
  description?: string;
  imageUri?: string;
  isActive: boolean;
  isFocusable: boolean;
  primaryColor: string;
  onSelect: () => void;
};

const SidebarEpisodeRow = React.memo<SidebarEpisodeRowProps>(
  ({
    index,
    title,
    description,
    imageUri,
    isActive,
    isFocusable,
    primaryColor,
    onSelect,
  }) => {
    const [imageFailed, setImageFailed] = useState(false);
    const [tvFocused, setTvFocused] = useState(false);
    const focusBorderColor = useTVFocusBorderColor(primaryColor);

    useEffect(() => {
      setImageFailed(false);
    }, [imageUri]);

    const content = (
      <>
        {/* Thumbnail */}
        <View
          style={{
            width: 80,
            height: 50,
            borderRadius: 6,
            overflow: 'hidden',
            backgroundColor: '#1C1C1E',
            justifyContent: 'center',
            alignItems: 'center',
            marginRight: 10,
            position: 'relative',
          }}>
          {imageUri && !imageFailed ? (
            <Image
              source={{uri: imageUri}}
              style={{width: '100%', height: '100%'}}
              resizeMode="cover"
              resizeMethod="resize"
              onError={() => setImageFailed(true)}
            />
          ) : (
            <View style={{alignItems: 'center', justifyContent: 'center'}}>
              <MaterialCommunityIcons
                name="movie-outline"
                size={20}
                color="rgba(255,255,255,0.4)"
              />
              <Text
                style={{
                  color: 'rgba(255,255,255,0.5)',
                  fontSize: 10,
                  fontWeight: '600',
                  marginTop: 2,
                }}>
                EP {index + 1}
              </Text>
            </View>
          )}
          {isActive && (
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                bottom: 0,
                backgroundColor: 'rgba(0,0,0,0.45)',
                justifyContent: 'center',
                alignItems: 'center',
              }}>
              <MaterialCommunityIcons
                name="play-circle"
                size={24}
                color={primaryColor}
              />
            </View>
          )}
        </View>
        <View style={{flex: 1, justifyContent: 'center'}}>
          <Text
            numberOfLines={1}
            style={{
              fontSize: 13,
              fontWeight: isActive ? '700' : '600',
              color: isActive ? primaryColor : '#FFFFFF',
              marginBottom: description ? 3 : 0,
            }}>
            {title}
          </Text>
          {Boolean(description) && (
            <Text
              numberOfLines={2}
              style={{
                fontSize: 11,
                color: 'rgba(255, 255, 255, 0.55)',
                lineHeight: 14,
              }}>
              {description}
            </Text>
          )}
        </View>
      </>
    );

    if (!isTV) {
      return (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onSelect}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            padding: 8,
            marginVertical: 4,
            borderRadius: 12,
            backgroundColor: isActive
              ? 'rgba(255, 255, 255, 0.12)'
              : 'rgba(255, 255, 255, 0.04)',
            borderWidth: 1,
            borderColor: isActive ? primaryColor : 'rgba(255, 255, 255, 0.08)',
          }}>
          {content}
        </TouchableOpacity>
      );
    }

    return (
      <Pressable
        accessibilityRole="button"
        focusable={isFocusable}
        isTVSelectable={isFocusable}
        hasTVPreferredFocus={isFocusable && isActive}
        onFocus={() => setTvFocused(true)}
        onBlur={() => setTvFocused(false)}
        onPress={onSelect}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: 8,
          marginVertical: 4,
          borderRadius: 12,
          backgroundColor: tvFocused
            ? 'rgba(255, 255, 255, 0.16)'
            : isActive
              ? 'rgba(255, 255, 255, 0.12)'
              : 'rgba(255, 255, 255, 0.04)',
          // Fixed width so focus does not shift the row content.
          borderWidth: 2.5,
          borderColor: tvFocused
            ? focusBorderColor
            : isActive
              ? primaryColor
              : 'rgba(255, 255, 255, 0.08)',
        }}>
        {content}
      </Pressable>
    );
  },
);

const Player = ({route}: Props): React.JSX.Element => {
  const [syncReady, setSyncReady] = useState(false);

  useEffect(() => {
    if (route.params.localContent || !settingsStorage.isSyncEnabled()) {
      setSyncReady(true);
      return;
    }
    let mounted = true;
    syncFromSharedFolder()
      .catch(error => console.warn('[VegaSync] Player sync failed:', error))
      .finally(() => {
        if (mounted) {
          setSyncReady(true);
        }
      });
    return () => {
      mounted = false;
    };
  }, [route.params.localContent]);

  const appColors = useM3Colors();
  const appHostTheme = useM3HostTheme();
  const playerTheme = usePlayerDarkTheme();
  const colors = playerTheme.palette;
  const primary = colors.primary;
  const tvFocusBorderColor = useTVFocusBorderColor(primary);
  const wrapPlayerTheme = (content: React.ReactNode, useDark = true) => (
    <M3HostThemeContext.Provider
      value={useDark ? playerTheme.hostTheme : appHostTheme}>
      <M3PaletteContext.Provider
        value={useDark ? playerTheme.palette : appColors}>
        <View style={[{flex: 1}, useDark ? playerTheme.varsStyle : undefined]}>
          {content}
        </View>
      </M3PaletteContext.Provider>
    </M3HostThemeContext.Provider>
  );
  const dynamicInfoAccentEnabled = settingsStorage.isDynamicInfoAccentEnabled();
  const hourglassArtwork =
    route.params?.poster?.poster || route.params?.poster?.background;
  const [hourglassSandColor, setHourglassSandColor] = useState(primary);

  useEffect(() => {
    let active = true;
    if (!dynamicInfoAccentEnabled || !hourglassArtwork) {
      setHourglassSandColor(primary);
      return () => {
        active = false;
      };
    }

    extractImageAccent(
      hourglassArtwork,
      `detail-poster-accent-v1:${hourglassArtwork}`,
    ).then(accent => {
      if (active) {
        setHourglassSandColor(
          accent ? mixHex(accent, '#FFFFFF', 0.72) : primary,
        );
      }
    });

    return () => {
      active = false;
    };
  }, [dynamicInfoAccentEnabled, hourglassArtwork, primary]);
  const provider = useContentStore(state => state.provider);
  const navigation = useNavigation();
  const playerFocused = useIsFocused();
  const upsertContinueWatching = useContinueWatchingStore(
    state => state.upsertItem,
  );
  const recordLivePlayback = useContinueWatchingStore(state => state.recordLivePlayback);
  const updateContinueWatchingProgress = useContinueWatchingStore(
    state => state.updateProgress,
  );
  const finishContinueWatchingEpisode = useContinueWatchingStore(
    state => state.finishEpisode,
  );
  const setLocalVideoAssociation = useLocalVideoStore(
    state => state.setLocalVideo,
  );
  const clearLocalVideoAssociation = useLocalVideoStore(
    state => state.clearLocalVideo,
  );

  // Player ref
  const playerRef = useRef<VideoRef>(null as unknown as VideoRef);
  const remoteMediaClient = useRemoteMediaClient({
    ignoreSessionUpdatesInBackground: true,
  });
  // The cast button opens the remote screen before any device is connected.
  const [castRequested, setCastRequested] = useState(false);
  const castDevice = useCastDevice({ignoreSessionUpdatesInBackground: true});
  const hasSetInitialAudioRef = useRef(false);
  const hasSetInitialTextRef = useRef(false);
  const videoLoadedRef = useRef(false);
  const resumeAppliedRef = useRef(false);
  const loadedCastMediaRef = useRef('');
  const loadingCastMediaRef = useRef('');
  const remoteCastPositionRef = useRef(0);
  const wasCastingRef = useRef(false);
  const appliedPersistedLocalVideoRef = useRef(false);
  // Episode watched here whose Continue Watching entry moved on to the next.
  const upNextFromRef = useRef('');

  const [options, setOptions] = useState(readOptions);
  const [undoSeek, setUndoSeek] = useState<{position: number} | null>(null);
  const [replayWindow, setReplayWindow] = useState<{start: number; end: number} | null>(null);
  const replayStarted = useRef(false);
  useEffect(() => {
    if (!undoSeek) return;
    const timer = setTimeout(() => setUndoSeek(null), 5_000);
    return () => clearTimeout(timer);
  }, [undoSeek]);
  const privatePlayback = isAdultProvider(route.params.providerValue);
  const speedKey = route.params.infoUrl && !privatePlayback && !route.params.externalVideo
    ? JSON.stringify([route.params.providerValue, route.params.infoUrl])
    : undefined;
  // Custom hooks for player settings
  const {
    showControls,
    setShowControls,
    showSettings,
    setShowSettings,
    activeTab,
    setActiveTab,
    resizeMode,
    playbackRate,
    selectPlaybackRate,
    isPlayerLocked,
    showUnlockButton,
    toastMessage,
    showToast,
    setToast,
    isTextVisible,
    isFullScreen,
    // setIsFullScreen,
    handleResizeMode,
    togglePlayerLock,
    handleLockedScreenTap,
    unlockButtonTimerRef,
  } = usePlayerSettings(speedKey, privatePlayback);

  // Shared values for animations
  const lockButtonTranslateY = useSharedValue(-150);
  const lockButtonOpacity = useSharedValue(0);
  const textVisibility = useSharedValue(0);
  const speedIconOpacity = useSharedValue(1);
  const {
    topStyle: controlsTopStyle,
    bottomStyle: controlsStyle,
    opacityStyle: controlsOpacityStyle,
    animations: sharedControlAnimations,
  } = usePlayerControlAnimations(showControls, isLowMemoryTV ? 0 : isTV ? 150 : 350);
  const useSharedControlAnimations = useCallback(
    () => sharedControlAnimations,
    [sharedControlAnimations],
  );
  const toastOpacity = useSharedValue(0);
  const [toastMounted, setToastMounted] = useState(false);
  const sidebarTranslateX = useSharedValue(400);
  const sidebarBackdropOpacity = useSharedValue(0);

  const [showEpisodeSidebar, setShowEpisodeSidebar] = useState(false);
  const [showChaptersDrawer, setShowChaptersDrawer] = useState(false);
  const [episodeSidebarMounted, setEpisodeSidebarMounted] = useState(false);
  const episodeListRef = useRef<FlatList>(null);
  const hasMultipleEpisodes = useMemo(
    () =>
      Array.isArray(route.params?.episodeList) &&
      route.params.episodeList.length > 1 &&
      route.params?.type !== 'movie',
    [route.params?.episodeList, route.params?.type],
  );

  const LockAnimatedView = isPlayerLocked ? Animated.View : NativeAnimated.View;
  const lockButtonStyle = useAnimatedStyle(() => ({
    transform: [{translateY: lockButtonTranslateY.value}],
    opacity: lockButtonOpacity.value,
  }));

  const toastStyle = useAnimatedStyle(() => ({
    opacity: toastOpacity.value,
  }));

  const sidebarDrawerStyle = useAnimatedStyle(() => ({
    transform: [{translateX: sidebarTranslateX.value}],
  }));

  const sidebarBackdropStyle = useAnimatedStyle(() => ({
    opacity: sidebarBackdropOpacity.value,
  }));

  const [currentEpisodeIndex, setCurrentEpisodeIndex] = useState(route.params.linkIndex);
  const activeEpisode = route.params.episodeList?.[currentEpisodeIndex];

  // Search subtitles state
  const [searchQuery, setSearchQuery] = useState('');

  const continueWatchingId = route.params.infoUrl || activeEpisode?.link;
  const activeEpisodeKey = useMemo(
    () =>
      getLocalVideoAssociationKey({
        episode: activeEpisode,
        provider: route.params.providerValue || provider.value,
        infoUrl: continueWatchingId,
      }),
    [
      activeEpisode,
      continueWatchingId,
      provider.value,
      route.params.providerValue,
    ],
  );
  const localVideoForEpisode = useLocalVideoStore(state =>
    activeEpisodeKey ? state.associations[activeEpisodeKey] : undefined,
  );

  // Per-episode choice made on the "play a local file?" prompt.
  //  - pending: waiting for the user, nothing is fetched yet
  //  - local:   a device file is (or will be) playing, online streams stay
  //             unloaded until the Server tab or an error needs them
  //  - online:  stream list is fetched from the provider as before
  const [localDecisions, setLocalDecisions] = useState<
    Record<string, 'local' | 'online'>
  >({});
  const skipLocalPrompt = useMemo(
    () =>
      isTV ||
      Boolean(route.params.externalVideo) ||
      Boolean(route.params.initialStream) ||
      !settingsStorage.isAskLocalFileFirst() ||
      Boolean((route.params as any)?.alwaysCast) ||
      settingsStorage.isAlwaysCastMode() ||
      Boolean(getCompletedDownloadPathSync(activeEpisode, route.params)),
    [activeEpisode, route.params],
  );
  const localDecision: 'pending' | 'local' | 'online' =
    (activeEpisodeKey ? localDecisions[activeEpisodeKey] : undefined) ??
    (localVideoForEpisode?.uri
      ? 'local'
      : skipLocalPrompt || !activeEpisodeKey
        ? 'online'
        : 'pending');
  const localDecisionRef = useRef(localDecision);
  localDecisionRef.current = localDecision;
  const activeEpisodeKeyRef = useRef(activeEpisodeKey);
  activeEpisodeKeyRef.current = activeEpisodeKey;
  const markStreamsOnline = useCallback(() => {
    const key = activeEpisodeKeyRef.current;
    if (key) {
      setLocalDecisions(prev =>
        prev[key] === 'online' ? prev : {...prev, [key]: 'online'},
      );
    }
  }, []);

  // Custom hooks for stream management
  const [loadedLocalEpisodeKey, setLoadedLocalEpisodeKey] = useState<string>();
  const connectedRemoteDevice = useRemoteStore(state => state.connectedDevice);
  const {
    streamData,
    selectedStream,
    setSelectedStream,
    externalSubs,
    savedSubtitles,
    saveSubtitle,
    removeSavedSubtitle,
    isLoading: streamLoading,
    findingStreams,
    error: streamError,
    refreshLinks,
    switchToNextStream,
  } = useStream({
    activeEpisode,
    routeParams: route.params,
    provider: provider.value,
    enabled: !route.params.localContent && localDecision === 'online',
    // Let the local loading overlay clear before provider work starts.
    // Receivers need online sources without loading a local player first.
    localPlaybackReady:
      loadedLocalEpisodeKey === activeEpisodeKey ||
      (!isTV &&
        (Boolean(remoteMediaClient) ||
          Boolean(connectedRemoteDevice) ||
          castRequested ||
          Boolean((route.params as any)?.alwaysCast) ||
          settingsStorage.isAlwaysCastMode())),
  });

  // Custom hooks for video settings
  const {
    audioTracks,
    textTracks,
    videoTracks,
    loadedVideoSize,
    selectedAudioTrackIndex,
    selectedTextTrackIndex,
    selectedQualityIndex,
    setSelectedAudioTrackIndex,
    setSelectedTextTrackIndex,
    setSelectedQualityIndex,
    setTextTracks,
    processAudioTracks,
    processVideoTracks,
    handleVideoLoad,
    resetVideoTracks,
  } = useVideoSettings();
  const isFullScreenRef = useRef(isFullScreen);
  const playerFocusedRef = useRef(false);
  const syncedContinueWatching = useMemo(
    () =>
      useContinueWatchingStore
        .getState()
        .items.find(item => item.id === continueWatchingId ||
          (continueWatchingId && route.params.providerValue && matchesHistoryTitle(
            item, route.params.providerValue, continueWatchingId,
            activeEpisode?.sourceLink || activeEpisode?.link,
          ))),
    [continueWatchingId, activeEpisodeKey, syncReady, route.params.providerValue,
      activeEpisode?.sourceLink, activeEpisode?.link],
  );
  const syncedEpisodeMatches =
    Boolean(syncedContinueWatching) &&
    sameEpisodeLink(getEpisodeIdentity(syncedContinueWatching?.episode),
      getEpisodeIdentity(activeEpisode), route.params.providerValue);
  const syncedPosition = syncedEpisodeMatches
    ? syncedContinueWatching?.position || 0
    : 0;
  const syncedDuration = syncedEpisodeMatches
    ? syncedContinueWatching?.duration || 0
    : 0;
  const syncedUpdatedAt = syncedEpisodeMatches
    ? syncedContinueWatching?.updatedAt || 0
    : 0;

  const isAdultContent = useMemo(
    () => isAdultProvider(route.params.providerValue),
    [route.params.providerValue],
  );
  const visitedRef = useRef('');

  useEffect(() => {
    if (
      route.params.localContent ||
      isAdultContent ||
      !syncReady ||
      !continueWatchingId ||
      !route.params.infoUrl ||
      !route.params.primaryTitle ||
      !route.params.providerValue ||
      !activeEpisode?.link ||
      // Seeding it again would move the entry back to the watched episode.
      upNextFromRef.current === getEpisodeIdentity(activeEpisode)
    ) {
      return;
    }
    const cachedProgress = readCachedProgress(activeEpisode.link, route.params.providerValue);
    const position = syncedEpisodeMatches
      ? syncedPosition
      : cachedProgress.position;
    const duration = syncedEpisodeMatches
      ? syncedDuration
      : cachedProgress.duration;
    upsertContinueWatching({
      id: continueWatchingId,
      title: route.params.primaryTitle,
      episodeTitle: activeEpisode.title || route.params.secondaryTitle,
      seasonTitle: route.params.secondaryTitle,
      episode: activeEpisode,
      type: route.params.type,
      poster: route.params.poster?.poster,
      background: route.params.poster?.background,
      providerValue: route.params.providerValue,
      infoUrl: route.params.infoUrl,
      position,
      duration,
      updatedAt: syncedUpdatedAt || (position > 0 ? Date.now() : 0),
    });
  }, [
    activeEpisode,
    continueWatchingId,
    isAdultContent,
    route.params.infoUrl,
    route.params.localContent,
    route.params.poster?.background,
    route.params.poster?.poster,
    route.params.primaryTitle,
    route.params.providerValue,
    route.params.secondaryTitle,
    route.params.type,
    syncReady,
    syncedDuration,
    syncedEpisodeMatches,
    syncedPosition,
    syncedUpdatedAt,
    upsertContinueWatching,
  ]);

  const saveContinueWatchingProgress = useCallback(
    (position: number, duration: number) => {
      if (route.params.localContent) {
        const id = localContentId(route.params.infoUrl || '');
        if (id && activeEpisode?.link) useLocalContentStore.getState().savePlayback(id, activeEpisode.link, position, duration);
        return;
      }
      if (!route.params.localContent && !isAdultContent && continueWatchingId) {
        updateContinueWatchingProgress(
          continueWatchingId,
          position,
          duration,
          activeEpisode,
        );
        // Up next: once watched, the entry moves on to the next episode.
        if (activeEpisode && isWatched(position, duration)) {
          const next = getNextEpisode(route.params.episodeList, activeEpisode);
          if (
            finishContinueWatchingEpisode(
              continueWatchingId,
              activeEpisode,
              next,
              readCachedProgress(next?.link, route.params.providerValue),
            )
          ) {
            upNextFromRef.current = getEpisodeIdentity(activeEpisode);
          }
        }
      }
    },
    [
      activeEpisode,
      continueWatchingId,
      finishContinueWatchingEpisode,
      isAdultContent,
      route.params.episodeList,
      route.params.localContent,
      route.params.infoUrl,
      updateContinueWatchingProgress,
    ],
  );

  // Only the timeline subscribes to every progress tick. The screen needs
  // updates at skip interval boundaries and when Next becomes available.
  const [clock] = useState(createPlaybackClock);
  const [currentPlaybackTime, setCurrentPlaybackTime] = useState(0);
  const playbackRenderKeyRef = useRef('');
  const combinedSkipsRef = useRef<SkipInterval[]>([]);
  useEffect(() => {
    clock.set(0);
    playbackRenderKeyRef.current = '';
    setCurrentPlaybackTime(0);
  }, [clock, activeEpisodeKey]);
  const [settingsCloseFocused, setSettingsCloseFocused] = useState(false);
  const [timelineFocusHandle, setTimelineFocusHandle] = useState<number | null>(
    null,
  );
  const playPauseTVRef = useRef<View>(null);
  const [playPauseTVHandle, setPlayPauseTVHandle] = useState<number | null>(
    null,
  );
  const videoSurfaceTVRef = useRef<View>(null);
  const [topControlTVHandle, setTopControlTVHandle] = useState<number | null>(null);
  const [bottomControlTVHandle, setBottomControlTVHandle] = useState<number | null>(null);
  const preferredMenuRowRef = useRef<View>(null);
  const [editingControls, setEditingControls] = useState(false);
  const [showMoreControls, setShowMoreControls] = useState(false);
  const [showPlaybackDetailsModal, setShowPlaybackDetailsModal] = useState(false);
  const nativeVideoViewRef = useRef<View>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);
  const measureToolbar = useCallback((event: LayoutChangeEvent) => {
    const {width} = event.nativeEvent.layout;
    if (width > 0) setToolbarWidth(width);
  }, []);
  const [decoderMode, setDecoderMode] = useState<'hardware' | 'software'>('hardware');
  const decoderModeRef = useRef<'hardware' | 'software'>(decoderMode);
  decoderModeRef.current = decoderMode;
  const [playbackError, setPlaybackError] = useState<
    (PlaybackErrorDetails & {exhaustedServers?: boolean}) | null
  >(null);
  const decoderRestartRef = useRef(false);
  const decoderSwitchBusyRef = useRef(false);
  const manualDecoderModeRef = useRef<'hardware' | 'software' | null>(null);
  useEffect(() => {
    manualDecoderModeRef.current = null;
    setPlaybackError(null);
  }, [selectedStream?.link, activeEpisodeKey]);
  useEffect(() => {
    const listener = DeviceEventEmitter.addListener(
      'VegaVideoDecoderFallback',
      (event: {viewTags?: number[]; mode?: string; retryHardware?: boolean; details?: string}) => {
        const tag = findNodeHandle(nativeVideoViewRef.current);
        if (tag && event.viewTags?.includes(tag)) {
          if (event.details) console.warn('[VegaDecoder]', event.details);
          decoderRestartRef.current = true;
          setPlaybackError(null);
          if (event.mode === 'software' || event.mode === 'hardware') {
            setDecoderMode(event.mode);
          }
          if (event.retryHardware) return;
          if (event.mode === 'software') {
            setToast('Using software decoding (SW) for this video.', 2500);
          } else if (manualDecoderModeRef.current) {
            setToast('Using hardware decoding (HW) for this video.', 2500);
          }
          manualDecoderModeRef.current = null;
        }
      },
    );
    return () => listener.remove();
  }, [setToast]);

  const refreshDecoderStatus = useCallback(() => {
    const tag = findNodeHandle(nativeVideoViewRef.current);
    if (tag && NativeModules.VideoDecoder) NativeModules.VideoDecoder.getStatus(tag).then((status: {mode?: string} | null) => {
      if (status?.mode === 'software' || status?.mode === 'hardware') {
        setDecoderMode(status.mode);
        if (manualDecoderModeRef.current && status.mode !== manualDecoderModeRef.current) {
          setToast('Selected decoder unavailable. Using the fallback decoder.', 2500);
        }
        manualDecoderModeRef.current = null;
      }
    }).catch(() => {});
  }, [setToast]);
  const [playerUiOptions] = useState(readPlayerUiOptions);
  const [controlStyle, setControlStyle] = useState<PlayerControlStyle>(() => ({
    ...settingsStorage.getPlayerControlStyle(),
    outlineOpacity: playerUiOptions.outlineOpacity,
  }));
  const controlIconColor = controlForegroundColor(controlStyle.controlOpacity);
  const [editorControls, setEditorControls] = useState<PlayerControl[]>([]);
  const toolbarControlsRef = useRef<PlayerControl[]>([]);
  const [controlLayout, setControlLayout] = useState(() =>
    settingsStorage.getPlayerControlLayout(),
  );
  const [hiddenControls, setHiddenControls] = useState(() => settingsStorage.getHiddenPlayerControls());
  useFocusEffect(useCallback(() => {
    setHiddenControls(settingsStorage.getHiddenPlayerControls());
  }, []));
  const {width: playerWidth, height: playerHeight} = useWindowDimensions();
  const playerIsPortrait = !isTV && playerHeight > playerWidth;
  const [autoRotate, setAutoRotate] = useState(() => settingsStorage.isPlayerAutoRotateEnabled());
  const [manualOrientation, setManualOrientation] = useState<ManualPlayerOrientation | null>(() =>
    autoRotate ? null : settingsStorage.getPlayerManualOrientation(),
  );
  const [portraitToolbarTop, setPortraitToolbarTop] = useState(80);
  const measurePortraitHeader = useCallback((event: LayoutChangeEvent) => {
    const {y, height} = event.nativeEvent.layout;
    setPortraitToolbarTop(Math.ceil(y + height + 8));
  }, []);
  useFocusEffect(useCallback(() => {
    const enabled = settingsStorage.isPlayerAutoRotateEnabled();
    setAutoRotate(enabled);
    setManualOrientation(enabled ? null : settingsStorage.getPlayerManualOrientation());
  }, []));
  const fittedControlLayout = useMemo(
    () => normalizePlayerControlLayout(
      controlLayout,
      getTopControlLimit(playerWidth / controlStyle.scale),
    ),
    [controlLayout, playerWidth, controlStyle.scale],
  );


  useEffect(() => {
    if (!isTV || !showSettings || editingControls) return;
    const timer = setTimeout(() => {
      const handle = findNodeHandle(preferredMenuRowRef.current);
      if (handle)
        UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
    }, 120);
    return () => clearTimeout(timer);
  }, [
    showSettings,
    editingControls,
    activeTab,
    audioTracks.length,
    textTracks.length,
    videoTracks.length,
  ]);

  const [playbackWindow, setPlaybackWindow] = useState(() => playbackTimeline({}));
  const playbackWindowRef = useRef(playbackWindow);
  playbackWindowRef.current = playbackWindow;
  useEffect(() => {
    const next = playbackTimeline({});
    playbackWindowRef.current = next;
    setPlaybackWindow(next);
  }, [selectedStream?.link]);

  const {videoPositionRef, handleProgress, flushProgress, hasProgressRef} =
    usePlayerProgress({
      activeEpisode,
      provider: route.params.providerValue,
      onProgressSaved: saveContinueWatchingProgress,
      disabled: isAdultContent,
    });

  const [isPaused, setIsPaused] = useState(false);
  const playbackPausedRef = useRef(isPaused);
  useEffect(() => {
    playbackPausedRef.current = isPaused;
  }, [isPaused]);
  const hasPlaybackDuration = playbackWindow.duration > 0;
  const syncDiscordPresence = useCallback(
    (override?: {
      paused?: boolean;
      position?: number;
      duration?: number;
      isLive?: boolean;
    }) => {
      const current = videoPositionRef.current;
      const windowState = playbackWindowRef.current;
      const durationSeconds =
        override?.duration ??
        (hasPlaybackDuration ? windowState.duration || current.duration : current.duration);
      void setWatchingPresence({
        providerValue: route.params.providerValue,
        title: route.params.primaryTitle,
        seasonTitle: route.params.secondaryTitle,
        episodeTitle: activeEpisode?.title,
        posterUrl:
          route.params?.poster?.metaPoster ||
          route.params?.poster?.poster ||
          route.params?.poster?.background,
        mediaType: route.params?.type,
        isLive: override?.isLive ?? (playbackWindow.isLive || windowState.isLive),
        paused: override?.paused ?? (isTV ? isPaused : playbackPausedRef.current),
        positionSeconds: override?.position ?? current.position,
        durationSeconds,
        playbackRate,
      });
    },
    [
      route.params.providerValue,
      route.params.primaryTitle,
      route.params.secondaryTitle,
      route.params?.poster?.metaPoster,
      route.params?.poster?.poster,
      route.params?.poster?.background,
      route.params?.type,
      activeEpisode?.title,
      activeEpisode?.link,
      hasPlaybackDuration,
      playbackWindow.isLive,
      playbackRate,
      isPaused,
      videoPositionRef,
    ],
  );
  const syncDiscordPresenceRef = useRef(syncDiscordPresence);
  useEffect(() => {
    syncDiscordPresenceRef.current = syncDiscordPresence;
  }, [syncDiscordPresence]);
  useEffect(() => {
    syncDiscordPresence();
  }, [syncDiscordPresence]);
  useEffect(() => {
    const leave = () => {
      void leavePlayerPresence(AppState.currentState === 'active');
    };
    const unsubscribe = navigation.addListener('beforeRemove', leave);
    return () => {
      unsubscribe();
      leave();
    };
  }, [navigation]);
  const {session: trackingSession, progress: trackProgress, leave: leaveEpisode, dialog: trackingDialog} =
    usePlaybackTracking(route.params, activeEpisode, isAdultContent || !!route.params.externalVideo, () => {
      setAutoNextVisible(false);
      if (isRemoteActiveRef.current) remotePlaybackManager.pause().catch(() => {});
      else if (isTV) setIsPaused(true);
      else playerRef.current?.pause();
    });
  useEffect(() => {
    if (!isTV) return;
    if (isPaused) trackingSession?.pause();
    else trackingSession?.resume();
  }, [isPaused, trackingSession]);
  const handleVideoPause = useCallback(() => {
    if (holdingCarResumePauseRef.current) {
      holdingCarResumePauseRef.current = false;
    } else {
      carResumeCancelTokenRef.current += 1;
      skipNextCarNotifyRef.current = false;
    }
    trackingSession?.pause();
    playbackPausedRef.current = true;
    syncDiscordPresenceRef.current({paused: true});
  }, [trackingSession]);
  const handedOffToCarRef = useRef(false);
  const reconcilingCarDrainRef = useRef(false);
  const holdingCarResumePauseRef = useRef(false);
  const carResumeCancelTokenRef = useRef(0);
  const carHandoffGenRef = useRef(0);
  const skipNextCarNotifyRef = useRef(false);
  const carResumeMountedRef = useRef(true);
  useEffect(() => {
    carResumeMountedRef.current = true;
    return () => {
      carResumeMountedRef.current = false;
    };
  }, []);
  const iosPlaybackRouteRef = useRef<{uri?: string; compatibility?: boolean}>({});
  const playbackUriRef = useRef('');
  const handleVideoPlay = useCallback(() => {
    carHandoffGenRef.current += 1;
    if (handedOffToCarRef.current && !isTV && !isRemoteActiveRef.current) {
      if (reconcilingCarDrainRef.current) {
        holdingCarResumePauseRef.current = true;
        playbackPausedRef.current = true;
        playerRef.current?.pause();
        return;
      }
      reconcilingCarDrainRef.current = true;
      // Hold phone playback paused until car audio pauses, persists its final
      // position, and the seek from drainCarProgressUpdates() completes.
      const resumeHandoffGen = carHandoffGenRef.current;
      const resumeToken = ++carResumeCancelTokenRef.current;
      holdingCarResumePauseRef.current = true;
      playbackPausedRef.current = true;
      playerRef.current?.pause();
      const resumeEpisodeKey = activeEpisodeKeyRef.current;
      notifyPhonePlaybackStarted()
        .catch(() => {})
        .then(() => drainCarProgressUpdates())
        .catch(() => {})
        .finally(() => {
          reconcilingCarDrainRef.current = false;
          holdingCarResumePauseRef.current = false;
          if (
            !carResumeMountedRef.current ||
            resumeEpisodeKey !== activeEpisodeKeyRef.current
          ) {
            return;
          }
          if (resumeHandoffGen === carHandoffGenRef.current) {
            handedOffToCarRef.current = false;
          }
          if (
            resumeToken !== carResumeCancelTokenRef.current ||
            isRemoteActiveRef.current
          ) {
            return;
          }
          skipNextCarNotifyRef.current = true;
          trackingSession?.resume();
          playbackPausedRef.current = false;
          playerRef.current?.resume();
          syncDiscordPresenceRef.current({paused: false});
        });
      return;
    }
    trackingSession?.resume();
    playbackPausedRef.current = false;
    if (skipNextCarNotifyRef.current) {
      skipNextCarNotifyRef.current = false;
    } else if (!isRemoteActiveRef.current) {
      notifyPhonePlaybackStarted().catch(() => {});
    }
    syncDiscordPresenceRef.current({paused: false});
  }, [trackingSession]);
  const [autoNextVisible, setAutoNextVisible] = useState(false);
  const showSleepTimer = !hiddenControls.includes('sleep');
  const {
    sleepTimer,
    sleepMinutesLeft,
    selectSleepOption,
    adjustSleepMinutes,
    checkSleepTimer,
    consumeEpisodeEnd,
  } = useSleepTimer(reason => {
    if (reason === 'deadline') {
      setAutoNextVisible(false);
      if (isCasting) remotePlaybackManager.pause().catch(() => {});
      else if (isTV) setIsPaused(true);
      else playerRef.current?.pause();
    }
    setToast(
      reason === 'episode'
        ? 'Sleep timer: stopped at end of episode'
        : 'Sleep timer: playback paused',
      3000,
    );
  });
  const handleTogglePlayPause = useCallback(() => {
    if (isTV) {
      setIsPaused(prev => !prev);
      return;
    }
    if (playPauseRef.current?.props?.onPress) {
      playPauseRef.current.props.onPress();
    } else {
      setIsPaused(prev => !prev);
    }
  }, []);

  const handleSeekNotification = useCallback(
    (text: string) => setToast(text, 1500),
    [setToast],
  );

  const handleUserSeek = useCallback((target: number) => {
    setReplayWindow(null);
    const {position, duration} = videoPositionRef.current;
    if (options.undo && !playbackWindowRef.current.isLive && duration > 0 &&
        Math.abs(target - position) >= 2) {
      setUndoSeek({position});
    }
  }, [options.undo, videoPositionRef]);

  const {
    getTVFocusProps,
    showTVControls,
    scrubPosition,
    confirmScrub,
    cancelScrub,
    hideTVControls,
  } = usePlayerTVControls({
    playerRef,
    videoPositionRef,
    timelineRef: playbackWindowRef,
    showSettings,
    setShowSettings,
    showControls,
    setShowControls,
    showEpisodeSidebar,
    setShowEpisodeSidebar,
    primaryColor: primary,
    onTogglePlayPause: handleTogglePlayPause,
    onSeekNotification: handleSeekNotification,
    onUserSeek: handleUserSeek,
    remoteSuspended: !!trackingDialog || autoNextVisible || editingControls || showMoreControls || showChaptersDrawer,
  });

  const [showTimeRemaining, setShowTimeRemaining] = useState<boolean>(() =>
    settingsStorage.isShowTimeRemaining(),
  );

  const handleTimelinePress = useCallback(() => {
    if (scrubPosition !== null) {
      confirmScrub();
    } else if (playbackWindowRef.current.isLive) {
      if (playbackWindowRef.current.canSeek) {
        playerRef.current?.seek(playbackWindowRef.current.liveEdge);
        setIsPaused(false);
      }
    } else {
      setShowTimeRemaining(prev => {
        const next = !prev;
        settingsStorage.setShowTimeRemaining(next);
        return next;
      });
    }
  }, [scrubPosition, confirmScrub]);

  const nextEpisode = activeEpisode
    ? route.params.episodeList[currentEpisodeIndex + 1]
    : undefined;
  const hasNextEpisode = Boolean(nextEpisode);

  const prefetchNextEpisode = useNextEpisodePrefetch({
    activeEpisode,
    nextEpisode,
    routeParams: route.params,
    provider: provider.value,
    enabled: localDecision === 'online',
  });

  const handleProgressWithTime = useCallback(
    (e: {currentTime: number; seekableDuration: number} & LiveTimelineEvent) => {
      const next = playbackTimeline(e, e.seekableDuration);
      playbackWindowRef.current = next;
      setPlaybackWindow(previous => previous.isLive === next.isLive && previous.canSeek === next.canSeek && previous.duration === next.duration && previous.liveEdge === next.liveEdge ? previous : next);
      if (!isPaused && e.currentTime > 0 && activeEpisode?.link && visitedRef.current !== activeEpisode.link) {
        visitedRef.current = activeEpisode.link;
        recordVisit({
          title: route.params.primaryTitle || activeEpisode.title || 'Video',
          episode: activeEpisode.title,
          poster:
            route.params.poster?.poster ||
            route.params.poster?.metaPoster ||
            route.params.poster?.background,
          provider: route.params.providerValue || 'local',
          link: route.params.infoUrl || '',
          at: Date.now(),
          adult: isAdultContent,
        });
      }
      if (next.isLive) {
        // Live window positions are not resumable episode progress.
        if (!isPaused && !route.params.localContent && !isAdultContent && continueWatchingId && activeEpisode) {
          recordLivePlayback(continueWatchingId, activeEpisode);
        }
        videoPositionRef.current = {position: e.currentTime, duration: next.duration};
        clock.set(e.currentTime);
        setCurrentPlaybackTime(e.currentTime);
        checkSleepTimer();
        return;
      }
      handleProgress(e);
      trackProgress(e.currentTime, e.seekableDuration);
      checkSleepTimer();
      prefetchNextEpisode(e.currentTime, e.seekableDuration);
      clock.set(e.currentTime);
      const renderKey = getPlaybackRenderKey(
        e.currentTime,
        combinedSkipsRef.current,
        videoPositionRef.current.duration,
      );
      if (renderKey !== playbackRenderKeyRef.current) {
        playbackRenderKeyRef.current = renderKey;
        setCurrentPlaybackTime(e.currentTime);
      }
    },
    [clock, handleProgress, trackProgress, videoPositionRef, checkSleepTimer, prefetchNextEpisode, isPaused,
      route.params.localContent, route.params.primaryTitle, route.params.poster, route.params.providerValue, route.params.infoUrl, isAdultContent, continueWatchingId, activeEpisode, recordLivePlayback],
  );

  useEffect(() => {
    return subscribeCarPausePhonePlayer(source => {
      if (isRemoteActiveRef.current) {
        if (source !== 'cast') {
          remotePlaybackManager.pause().catch(() => {});
        }
      } else if (isTV) {
        setIsPaused(true);
      } else {
        if (source !== 'cast') {
          handedOffToCarRef.current = true;
          carHandoffGenRef.current += 1;
          carResumeCancelTokenRef.current += 1;
          holdingCarResumePauseRef.current = false;
        }
        playerRef.current?.pause();
      }
    });
  }, []);

  useEffect(() => {
    if (isTV) return;
    return subscribeCarProgressApplied(updates => {
      if (
        isRemoteActiveRef.current ||
        (!handedOffToCarRef.current && !playbackPausedRef.current)
      ) {
        return;
      }
      const localId = route.params.localContent
        ? localContentId(route.params.infoUrl || '')
        : undefined;
      const episodeIdentity = getEpisodeIdentity(activeEpisode);
      const localUri = normalizePlayableUri(activeEpisode?.link);
      const matching = updates
        .filter(update => {
          if (route.params.localContent) {
            return (
              update.source === 'local' &&
              (update.localTitleId || undefined) === localId &&
              Boolean(localUri) &&
              normalizePlayableUri(update.uri) === localUri
            );
          }
          return (
            update.source !== 'local' &&
            Boolean(episodeIdentity) &&
            update.episodeIdentity === episodeIdentity &&
            (!update.infoUrl || update.infoUrl === route.params.infoUrl) &&
            (!update.providerValue ||
              update.providerValue === route.params.providerValue)
          );
        })
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (!matching) {
        return;
      }
      const durationSeconds = matching.durationMs / 1000;
      const targetSeconds =
        Math.max(0, Math.min(matching.positionMs, matching.durationMs)) / 1000;
      playerRef.current?.seek(targetSeconds);
      videoPositionRef.current = {
        position: targetSeconds,
        duration: durationSeconds,
      };
      hasProgressRef.current = true;
      resumeAppliedRef.current = true;
      clock.set(targetSeconds);
      setCurrentPlaybackTime(targetSeconds);
    });
  }, [
    activeEpisode,
    clock,
    hasProgressRef,
    route.params.infoUrl,
    route.params.localContent,
    route.params.providerValue,
    videoPositionRef,
  ]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        carResumeCancelTokenRef.current += 1;
        flushProgress();
      }
      if (
        state === 'background' &&
        !isTV &&
        !isRemoteActiveRef.current &&
        !playbackPausedRef.current &&
        !playbackWindowRef.current.isLive &&
        !isAdultContent &&
        settingsStorage.isCarAudioContinueWhileDrivingEnabled()
      ) {
        const matchedDownload = findDownloadForEpisode(
          useDownloadsStore.getState().downloads,
          activeEpisode,
          selectedStream,
        );
        const offlineDownloadUri =
          matchedDownload?.status === 'completed' &&
          matchedDownload.sourceType !== 'torrent'
            ? matchedDownload.finalDocumentUri || matchedDownload.filePath
            : undefined;
        const usingSelectedStream =
          !offlineDownloadUri &&
          !(route.params.localContent && activeEpisode?.link);
        if (usingSelectedStream && isTorrentStream(selectedStream)) {
          return;
        }
        const streamUri = route.params.localContent
          ? activeEpisode?.link || offlineDownloadUri || selectedStream?.link
          : offlineDownloadUri || selectedStream?.link;
        const source = route.params.localContent
          ? 'local'
          : offlineDownloadUri
            ? 'download'
            : 'continueWatching';
        const localId = route.params.localContent
          ? localContentId(route.params.infoUrl || '')
          : undefined;
        const episodeIdentity =
          activeEpisode?.sourceLink ||
          activeEpisode?.id ||
          activeEpisode?.link ||
          undefined;
        const rawMimeType = offlineDownloadUri
          ? matchedDownload?.videoType
          : selectedStream?.type;
        const isIosCompatibilitySession =
          Platform.OS === 'ios' &&
          ((streamUri === playbackUriRef.current &&
            iosPlaybackRouteRef.current.uri === playbackUriRef.current &&
            iosPlaybackRouteRef.current.compatibility === true) ||
            needsContainerCompatibility({uri: streamUri, type: rawMimeType}));
        const hasDrm = !offlineDownloadUri && Boolean(selectedStream?.drm);
        if (hasDrm || isIosCompatibilitySession) {
          return;
        }
        const localTitle = localId
          ? useLocalContentStore.getState().titles.find(t => t.id === localId)
          : undefined;
        const carGroup =
          source === 'local'
            ? localTitle
              ? getLocalCarGroup(localTitle)
              : undefined
            : source === 'download' && matchedDownload
              ? getDownloadCarGroup(matchedDownload)
              : undefined;
        const payload = buildCarHandoffPayload({
          itemId: route.params.localContent
            ? `local:${localId || 'file'}:${activeEpisode?.link || streamUri || ''}`
            : offlineDownloadUri && matchedDownload
              ? `dl:${matchedDownload.id}`
              : `cw:${continueWatchingId || route.params.primaryTitle || 'video'}:${episodeIdentity || ''}`,
          groupId: carGroup?.groupId,
          groupTitle: carGroup?.groupTitle,
          title:
            activeEpisode?.title ||
            route.params.primaryTitle ||
            'Playing video',
          subtitle: route.params.secondaryTitle || route.params.primaryTitle,
          uri: streamUri,
          mimeType: rawMimeType,
          headers: offlineDownloadUri
            ? matchedDownload?.headers
            : selectedStream?.headers,
          poster: route.params.poster?.poster,
          type: carGroup?.type ?? route.params.type,
          source,
          positionSeconds: videoPositionRef.current.position,
          durationSeconds:
            playbackWindowRef.current.duration > 0
              ? playbackWindowRef.current.duration
              : videoPositionRef.current.duration,
          providerValue: route.params.providerValue,
          infoUrl: route.params.infoUrl,
          episodeIdentity,
          localTitleId: localId || undefined,
          isLive: playbackWindowRef.current.isLive,
          isAdult: isAdultContent,
          hasDrm,
        });
        if (payload) {
          const handoffEpisodeKey = activeEpisodeKeyRef.current;
          const handoffGen = carHandoffGenRef.current;
          handoffPlaybackToCarAudio(payload)
            .then(handedOff => {
              if (!handedOff || isRemoteActiveRef.current) {
                return;
              }
              if (
                !carResumeMountedRef.current ||
                handoffEpisodeKey !== activeEpisodeKeyRef.current ||
                handoffGen !== carHandoffGenRef.current
              ) {
                // Car audio started after the user resumed, unmounted, or
                // switched episodes; reclaim car audio instead of pausing.
                notifyPhonePlaybackStarted().catch(() => {});
                return;
              }
              handedOffToCarRef.current = true;
              playerRef.current?.pause();
            })
            .catch(() => {});
        }
      }
    });
    return () => subscription.remove();
  }, [
    activeEpisode,
    continueWatchingId,
    flushProgress,
    isAdultContent,
    route.params.infoUrl,
    route.params.localContent,
    route.params.poster?.poster,
    route.params.primaryTitle,
    route.params.providerValue,
    route.params.secondaryTitle,
    route.params.type,
    selectedStream,
    videoPositionRef,
  ]);

  // Select only the matching download's skip list. Subscribing to all
  // downloads re-rendered the player on every download progress update.
  const matchedDownloadSkip = useDownloadsStore(
    state =>
      findDownloadForEpisode(state.downloads, activeEpisode, selectedStream)
        ?.skip,
  );

  // Combined skip intervals from episode, direct links, stream, downloads, and cache
  const skipCacheDisabled = useProviderCacheDisabled(route.params.providerValue);
  const combinedSkips: SkipInterval[] = useMemo(() => {
    const list: SkipInterval[] = [];
    const addSkips = (items?: SkipInterval[]) => {
      if (!items || !Array.isArray(items)) return;
      for (const item of items) {
        if (
          item &&
          typeof item.from === 'number' &&
          typeof item.to === 'number' &&
          item.to > item.from &&
          item.from >= 0
        ) {
          const exists = list.some(
            s =>
              Math.abs(s.from - item.from) < 1 && Math.abs(s.to - item.to) < 1,
          );
          if (!exists) {
            list.push({
              title: item.title || 'Intro',
              from: item.from,
              to: item.to,
            });
          }
        }
      }
    };

    addSkips(activeEpisode?.skip);
    addSkips((activeEpisode as any)?.skips);
    addSkips(selectedStream?.skip);
    addSkips((selectedStream as any)?.skips);

    const rawLinkList = (route.params as any)?.linkList;
    if (Array.isArray(rawLinkList)) {
      for (const linkGroup of rawLinkList) {
        if (Array.isArray(linkGroup?.directLinks)) {
          const match = linkGroup.directLinks.find(
            (d: any) => d?.link === activeEpisode?.link,
          );
          if (match) {
            addSkips(match.skip);
          }
        }
      }
    }

    // Check downloadsStore for matching download item with skip intervals
    if (matchedDownloadSkip) {
      addSkips(matchedDownloadSkip);
    }

    // Check cacheStorage if no skips found yet
    if (!skipCacheDisabled && list.length === 0) {
      const episodeKey = getEpisodeIdentity(activeEpisode);
      const cached = getCachedSkips([
        activeEpisode?.link,
        activeEpisode?.sourceLink,
        activeEpisodeKey,
        episodeKey ? `${continueWatchingId}:${episodeKey}` : undefined,
      ]);
      addSkips(cached);
    }

    const sorted = list.sort((a, b) => a.from - b.from);

    // Save to cache for future offline / download playback if skips exist
    if (!skipCacheDisabled && sorted.length > 0) {
      const episodeKey = getEpisodeIdentity(activeEpisode);
      cacheSkips(
        [
          activeEpisode?.link,
          activeEpisode?.sourceLink,
          activeEpisodeKey,
          episodeKey ? `${continueWatchingId}:${episodeKey}` : undefined,
        ],
        sorted,
      );
    }

    return sorted;
  }, [
    activeEpisode,
    activeEpisodeKey,
    continueWatchingId,
    matchedDownloadSkip,
    skipCacheDisabled,
    selectedStream,
    (route.params as any)?.linkList,
  ]);

  // New skip intervals change what the current position renders.
  useEffect(() => {
    combinedSkipsRef.current = combinedSkips;
    playbackRenderKeyRef.current = getPlaybackRenderKey(
      clock.getSnapshot(),
      combinedSkips,
      videoPositionRef.current.duration,
    );
    setCurrentPlaybackTime(clock.getSnapshot());
  }, [clock, combinedSkips, videoPositionRef]);

  // Currently active skip interval based on playback position
  const activeSkip = useMemo(() => {
    if (!combinedSkips || combinedSkips.length === 0) return null;
    return (
      combinedSkips.find(
        s => currentPlaybackTime >= s.from && currentPlaybackTime < s.to,
      ) || null
    );
  }, [combinedSkips, currentPlaybackTime]);

  const handleSkip = useCallback(() => {
    if (!activeSkip) return;
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    handleUserSeek(activeSkip.to);
    playerRef.current?.seek(activeSkip.to);
    clock.set(activeSkip.to);
    setCurrentPlaybackTime(activeSkip.to);
  }, [activeSkip, clock, handleUserSeek]);

  const handleRemoteSkip = useCallback((seconds: number) => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    remotePlaybackManager.seek(seconds).catch(() => {});
  }, []);

  // Memoized values
  const hideSeekButtons = useMemo(
    () => settingsStorage.hideSeekButtons() || false,
    [],
  );

  const enableSwipeGesture = useMemo(
    () => settingsStorage.isSwipeGestureEnabled(),
    [],
  );
  const enableHorizontalSwipeSeek = useMemo(
    () => settingsStorage.isHorizontalSwipeSeekEnabled(),
    [],
  );
  const horizontalSwipeSeekSeconds = useMemo(
    () => settingsStorage.getHorizontalSwipeSeekSeconds(),
    [],
  );
  const forwardBufferMB = useMemo(
    () => settingsStorage.getForwardBufferMB(),
    [],
  );
  // Sent again before the video loads, in case the setting changed since startup.
  useMemo(() => syncParallelStreaming(), []);
  const backBufferMB = useMemo(() => settingsStorage.getBackBufferMB(), []);
  const showMediaControls = useMemo(
    () => settingsStorage.showMediaControls(),
    [],
  );

  // Memoized watched duration
  const watchedDuration = useMemo(() => {
    if (syncedEpisodeMatches) {
      const position = getResumePosition(syncedPosition, syncedDuration);
      return options.smartResume ? resumeAt(position, syncedUpdatedAt) : position;
    }
    const progress = watchProgressStorage.getProgressWithTimestamp(activeEpisode?.link ?? '', route.params.providerValue);
    if (!progress) return 0;
    const position = getResumePosition(progress.position, progress.duration);
    return options.smartResume ? resumeAt(position, progress.updatedAt ?? 0) : position;
  }, [
    activeEpisode?.link,
    options.smartResume,
    route.params.providerValue,
    syncedDuration,
    syncedEpisodeMatches,
    syncedPosition,
    syncedUpdatedAt,
  ]);

  useEffect(() => {
    setShowChaptersDrawer(false);
    hasSetInitialAudioRef.current = false;
    hasSetInitialTextRef.current = false;
    resumeAppliedRef.current = false;
    decoderRestartRef.current = false;
    videoLoadedRef.current = false;
    appliedPersistedLocalVideoRef.current = false;
    remoteCastPositionRef.current = 0;
    upNextFromRef.current = '';
    handedOffToCarRef.current = false;
    reconcilingCarDrainRef.current = false;
    holdingCarResumePauseRef.current = false;
    skipNextCarNotifyRef.current = false;
    carHandoffGenRef.current += 1;
  }, [activeEpisode?.id, activeEpisode?.link, activeEpisode?.sourceLink]);

  // Auto-resume a remembered local video file for this episode (e.g. when
  // opening this title again from Continue Watching) instead of forcing the
  // user to pick the file again. Only applied once per episode so it never
  // fights a manual server switch made later in the same session. Looked up
  // directly by the current episode's identity, so it can never carry over
  // a different episode's file.
  useEffect(() => {
    if (appliedPersistedLocalVideoRef.current) {
      return;
    }
    if (!localVideoForEpisode?.uri) {
      return;
    }
    appliedPersistedLocalVideoRef.current = true;
    setSelectedStream({
      server: 'Local Video',
      link: localVideoForEpisode.uri,
      type: 'local',
    });
  }, [localVideoForEpisode, setSelectedStream]);

  useEffect(() => {
    if (
      videoLoadedRef.current &&
      !resumeAppliedRef.current &&
      watchedDuration > 5 &&
      videoPositionRef.current.position < 5
    ) {
      playerRef.current?.seek(watchedDuration);
      resumeAppliedRef.current = true;
    }
  }, [videoPositionRef, watchedDuration]);

  // A server switch continues from the live position, not the saved one.
  const {getStartPosition, markStreamLoaded, keepPosition} =
    useStreamResumePosition({
      episodeKey: getEpisodeIdentity(activeEpisode),
      stream: selectedStream,
      savedPosition: watchedDuration,
      videoPositionRef,
    });

  // Selected tracks, reset to the defaults whenever the stream changes
  const {
    selectedAudioTrack,
    setSelectedAudioTrack,
    selectedTextTrack,
    setSelectedTextTrack,
    selectedVideoTrack,
    setSelectedVideoTrack,
  } = useStreamTrackSelections(selectedStream);

  // Sync fixes for the current video. Each source can be off by a different
  // amount, so both reset when the stream changes.
  const [subtitleStyle, setSubtitleStyle] = useState(readSubtitleStyle);
  const [bottomControlHeight, setBottomControlHeight] = useState(44);
  const [tvTimelineInset, setTVTimelineInset] = useState(0);
  useFocusEffect(useCallback(() => {
    const nextStyle = readSubtitleStyle();
    setSubtitleStyle(previous =>
      JSON.stringify(previous) === JSON.stringify(nextStyle) ? previous : nextStyle,
    );
  }, []));
  const [subtitleDelayMs, setSubtitleDelayMs] = useState(0);
  const [audioDelayMs, setAudioDelayMs] = useState(0);
  useEffect(() => {
    setSubtitleDelayMs(0);
    setAudioDelayMs(0);
  }, [selectedStream.link]);

  const [processedStreamUrl, setProcessedStreamUrl] = useState<string>(() =>
    isTorrentStream(selectedStream) ? '' : selectedStream.link,
  );
  const processedForLinkRef = useRef(
    isTorrentStream(selectedStream) ? '' : selectedStream.link,
  );
  // Resume point handed to the player with a torrent source, fixed per stream so
  // progress updates never reload it. Starting there skips buffering the opening
  // seconds, which on a torrent means downloading pieces that are then skipped.
  const [torrentStartMs, setTorrentStartMs] = useState<number | undefined>();
  const [iosPlaybackRoute, setIOSPlaybackRoute] = useState<{uri?: string; compatibility?: boolean}>({});
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subscription = DeviceEventEmitter.addListener('VegaIOSPlaybackRoute', setIOSPlaybackRoute);
    return () => subscription.remove();
  }, []);
  const playbackUri = isTorrentStream(selectedStream) ? processedStreamUrl : selectedStream.link;
  iosPlaybackRouteRef.current = iosPlaybackRoute;
  playbackUriRef.current = playbackUri;
  const streamIsDrm = Boolean(selectedStream.drm);
  const streamIsTorrent = isTorrentStream(selectedStream);
  const [chapterSourceLoaded, setChapterSourceLoaded] = useState<Stream>();
  const openChaptersDrawer = useCallback(() => {
    setShowMoreControls(false);
    setShowEpisodeSidebar(false);
    setShowChaptersDrawer(true);
  }, []);
  const videoInfoRef = useRef<IOSVideoInfo | undefined>(undefined);
  useEffect(() => {
    videoInfoRef.current = undefined;
    if (Platform.OS !== 'ios') return;
    const sub = DeviceEventEmitter.addListener('VegaIOSPlaybackInfo', (info: IOSVideoInfo) => {
      if (info.uri === playbackUri) videoInfoRef.current = info.cleared ? undefined : info;
    });
    return () => sub.remove();
  }, [playbackUri]);
  const supportsPlaybackDelays = Platform.OS !== 'ios' ||
    (iosPlaybackRoute.uri === playbackUri && iosPlaybackRoute.compatibility === true);

  const canCastStream = useMemo(
    () =>
      !Platform.isTV &&
      !selectedStream?.drm &&
      isCastableStreamUrl(processedStreamUrl, selectedStream?.type),
    [processedStreamUrl, selectedStream?.type, selectedStream?.drm],
  );
  const isLocalOrDownloadedStream = useMemo(
    () =>
      selectedStream?.type === 'local' ||
      selectedStream?.server === 'Downloaded' ||
      Boolean(selectedStream?.link && isLocalPath(selectedStream.link)),
    [selectedStream?.link, selectedStream?.server, selectedStream?.type],
  );
  const isRemoteActive =
    !Platform.isTV &&
    !selectedStream?.drm &&
    (Boolean(remoteMediaClient) ||
      Boolean(connectedRemoteDevice) ||
      castRequested ||
      Boolean((route.params as any)?.alwaysCast) ||
      settingsStorage.isAlwaysCastMode());
  const isCasting =
    !Platform.isTV && !selectedStream?.drm && (Boolean(remoteMediaClient) || isRemoteActive);
  const suppliedChapters = useMemo(
    () => chaptersFor(playbackWindow.duration, selectedStream.chapters, activeEpisode?.chapters),
    [activeEpisode?.chapters, playbackWindow.duration, selectedStream.chapters],
  );
  const showChapters = options.chapters && !playbackWindow.isLive;
  const canProbeChapters =
    showChapters && playerFocused && !streamIsTorrent && !streamIsDrm &&
    !isCasting && chapterSourceLoaded === selectedStream;
  const embeddedChapters = useEmbeddedChapters(
    canProbeChapters ? selectedStream : undefined,
    options.onlineChapters && suppliedChapters.length === 0,
  );
  const chapters = useMemo(
    () => showChapters
      ? chaptersFor(playbackWindow.duration, suppliedChapters, embeddedChapters, combinedSkips)
      : [],
    [showChapters, playbackWindow.duration, suppliedChapters, embeddedChapters, combinedSkips],
  );
  const isRemoteActiveRef = useRef(isRemoteActive);
  isRemoteActiveRef.current = isRemoteActive;

  useEffect(() => {
    if (
      !isTV ||
      showControls ||
      autoNextVisible ||
      showSettings ||
      showEpisodeSidebar ||
      showChaptersDrawer ||
      editingControls ||
      streamLoading ||
      isPlayerLocked
    )
      return;
    const timer = setTimeout(() => {
      const handle = findNodeHandle(videoSurfaceTVRef.current);
      if (handle)
        UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
    }, 100);
    return () => clearTimeout(timer);
  }, [
    showControls,
    autoNextVisible,
    showSettings,
    editingControls,
    showEpisodeSidebar,
    showChaptersDrawer,
    streamLoading,
    isPlayerLocked,
  ]);

  useEffect(() => {
    if (
      !isTV ||
      !showControls ||
      showSettings ||
      showEpisodeSidebar ||
      showChaptersDrawer ||
      editingControls ||
      streamLoading ||
      isPlayerLocked ||
      isCasting
    )
      return;
    const timer = setTimeout(() => {
      const handle = findNodeHandle(playPauseTVRef.current);
      if (handle)
        UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
    }, 50);
    return () => clearTimeout(timer);
  }, [
    showControls,
    showSettings,
    editingControls,
    showEpisodeSidebar,
    showChaptersDrawer,
    streamLoading,
    isPlayerLocked,
    isCasting,
  ]);

  const screenOrientation = getPlayerOrientation({
    isTV,
    remote: isRemoteActive,
    autoRotate,
    manual: manualOrientation,
  });
  useFocusEffect(useCallback(() => {
    navigation.setOptions({
      orientation: screenOrientation,
      statusBarHidden: !isRemoteActive,
      navigationBarHidden: !isRemoteActive,
      autoHideHomeIndicator: !isRemoteActive,
    });
  }, [isRemoteActive, navigation, screenOrientation]));

  useFocusEffect(useCallback(() => {
    if (isTV || isRemoteActive || !autoRotate) return;

    let active = true;
    let previous: ManualPlayerOrientation | null = null;
    const onDeviceOrientation = (orientation: string) => {
      const next = getDeviceOrientationGroup(orientation);
      if (!next) return;
      // Auto-rotate resumes when the device is physically turned after a manual rotation.
      if (previous && previous !== next) setManualOrientation(null);
      previous = next;
    };
    Orientation.addDeviceOrientationListener(onDeviceOrientation);
    Orientation.getDeviceOrientation(orientation => {
      if (active && previous === null) onDeviceOrientation(orientation);
    });
    return () => {
      active = false;
      Orientation.removeDeviceOrientationListener(onDeviceOrientation);
    };
  }, [autoRotate, isRemoteActive]));

  const [isResolvingStream, setIsResolvingStream] = useState(false);
  const progressIntervalRef = useRef<any>(null);
  const [torrentState, setTorrentState] = useState<string>('');
  const [torrentDownloaded, setTorrentDownloaded] = useState<number>(0);
  const [torrentDownloadSpeed, setTorrentDownloadSpeed] = useState<number>(0);
  const findVideoFileIndex = async (infoHash: string): Promise<number> => {
    const files = await torrentManager.getFiles(infoHash);
    if (!files || files.length === 0) {
      throw new Error('No files found in the P2P source');
    }
    return pickVideoFileIndex(files, episodeTargetFromLink(activeEpisode?.link));
  };

  const activeTorrentRef = useRef<string | null>(null);

  // Download progress for the cast screen, which has no torrent overlay.
  const torrentCastDetail = useMemo(() => {
    const isTorrent =
      selectedStream?.type === 'torrent' ||
      Boolean(selectedStream?.link?.startsWith('magnet:'));
    if (!isTorrent || !torrentState) return null;
    if (torrentState === 'Fetching Metadata...')
      return 'Fetching P2P info…';
    if (torrentState === 'seeding' || torrentState === 'finished') {
      // Without full download, 'finished' only means the buffer is filled.
      return settingsStorage.isTorrentFullDownload()
        ? 'P2P download complete'
        : `${torrentDownloaded.toFixed(1)} MB downloaded · buffer full`;
    }
    const speed =
      torrentDownloadSpeed > 0
        ? ` · ${(torrentDownloadSpeed / 1024 / 1024).toFixed(1)} MB/s`
        : '';
    return `${torrentDownloaded.toFixed(1)} MB downloaded${speed}`;
  }, [
    selectedStream?.link,
    selectedStream?.type,
    torrentDownloaded,
    torrentDownloadSpeed,
    torrentState,
  ]);

  const torrentHeaderStatus =
    selectedStream?.type === 'torrent' && !streamLoading &&
    torrentState !== 'seeding' && torrentState !== 'finished'
      ? torrentState === 'Fetching Metadata...'
        ? 'Fetching Metadata'
        : [
            torrentDownloaded > 0 ? `${torrentDownloaded.toFixed(1)} MB` : '',
            torrentDownloadSpeed > 0
              ? `${(torrentDownloadSpeed / 1024 / 1024).toFixed(1)} MB/s`
              : '',
          ].filter(Boolean).join(' @ ')
      : undefined;

  // Handle torrent proxy resolution
  useEffect(() => {
    let isMounted = true;
    const consentController = new AbortController();

    const cleanupPreviousTorrent = async () => {
      const prevHash = activeTorrentRef.current;
      if (prevHash) {
        activeTorrentRef.current = null;
        try {
          await releaseTorrent(prevHash);
        } catch {}
      }
    };

    const resolveStream = async () => {
      if (!selectedStream?.link) {
        processedForLinkRef.current = '';
        setProcessedStreamUrl('');
        setIsResolvingStream(false);
        return;
      }

      processedForLinkRef.current = '';
      setProcessedStreamUrl('');
      setTorrentStartMs(undefined);
      setIsResolvingStream(true);

      if (isTorrentStream(selectedStream)) {
        try {
          if (isDummyTorrentLink(selectedStream.link)) {
            console.warn(
              'Ignoring empty or dummy torrent hash:',
              selectedStream.link,
            );
            if (!switchToNextStream()) {
              setIsResolvingStream(false);
              Toast.show('Could not load the P2P stream', Toast.SHORT);
            }
            return;
          }
          if (!settingsStorage.isTorrentEnabled()) {
            const allowed = await ensureTorrentEnabled('play', {
              signal: consentController.signal,
            });
            if (!allowed) {
              if (isMounted) {
                setIsResolvingStream(false);
                navigation.goBack();
              }
              return;
            }
          }
          console.log('Adding torrent link:', selectedStream.link);
          setTorrentState('Fetching Metadata...');
          setTorrentDownloaded(0);
          setTorrentDownloadSpeed(0);
          const resolved = await resolveTorrentStream(selectedStream.link, {
            addTorrent: link => torrentManager.addTorrent(link),
            deleteTorrent: hash => releaseTorrent(hash),
            findVideoFileIndex,
            prepareVideoFile: (hash, fileIndex) =>
              torrentManager.prepareVideoFile(
                hash,
                fileIndex,
                getStartPosition() > 0,
                settingsStorage.isTorrentFullDownload(),
              ),
            getStreamUrl: (hash, fileIndex) =>
              torrentManager.getStreamUrl(hash, fileIndex),
            onAdded: infoHash => {
              activeTorrentRef.current = infoHash;

              if (progressIntervalRef.current) {
                clearInterval(progressIntervalRef.current);
              }
              progressIntervalRef.current = setInterval(async () => {
                try {
                  const stats = await torrentManager.getStats(infoHash);
                  if (isMounted) {
                    setTorrentState(stats.state || '');
                    setTorrentDownloaded((stats.totalDone || 0) / 1024 / 1024);
                    setTorrentDownloadSpeed(stats.downloadRate || 0);
                  }
                } catch {}
              }, 1000);
            },
            isCancelled: () => !isMounted,
          });

          if (resolved) {
            const {streamUrl, preparation} = resolved;
            console.log('Torrent stream URL:', streamUrl);
            setTorrentStartMs(
              getStartPosition() > 5
                ? Math.floor(getStartPosition() * 1000)
                : undefined,
            );
            processedForLinkRef.current = selectedStream.link;
            setProcessedStreamUrl(streamUrl);
            setIsResolvingStream(false);
            await preparation;
          }
        } catch (error) {
          if (error instanceof TorrentDisabledError) {
            if (isMounted) {
              setIsResolvingStream(false);
              navigation.goBack();
            }
            return;
          }
          if (isTorrentWarpKillSwitchError(error)) {
            if (isMounted) {
              setIsResolvingStream(false);
              Toast.show(
                formatP2pText(
                  (error as Error)?.message || 'P2P blocked by WARP kill switch.',
                ),
                Toast.LONG,
              );
            }
            return;
          }
          console.error('Failed to start torrent stream:', error);
          if (isMounted) {
            setIsResolvingStream(false);
            if (!switchToNextStream()) {
              Toast.show('Could not load the P2P stream', Toast.SHORT);
            }
          }
        }
      } else {
        processedForLinkRef.current = selectedStream.link;
        setProcessedStreamUrl(selectedStream.link);
        setIsResolvingStream(false);
      }
    };

    cleanupPreviousTorrent().then(() => {
      if (isMounted) resolveStream();
    });

    return () => {
      isMounted = false;
      consentController.abort();
      if (progressIntervalRef.current) {
        clearInterval(progressIntervalRef.current);
        progressIntervalRef.current = null;
      }
      const hash = activeTorrentRef.current;
      if (hash) {
        activeTorrentRef.current = null;
        // A cast session or a download may still need this torrent.
        releaseTorrent(hash).catch(e => {
          console.warn('Failed to delete active torrent on unmount', e);
        });
      }
    };
  }, [selectedStream]);

  const selectedPlayerQuality = useMemo(() => {
    const quality = getPlaybackQuality(videoTracks, loadedVideoSize, selectedStream?.quality);
    return {
      icon: getQualityIconName(quality.height),
      label: quality.label,
      height: quality.height,
    };
  }, [loadedVideoSize, selectedStream?.quality, videoTracks]);

  const changeEpisode = useCallback((index: number) => {
    if (isTV) setIsPaused(false);
    setCurrentEpisodeIndex(index);
    hasSetInitialAudioRef.current = false;
    hasSetInitialTextRef.current = false;
    setShowControls(true);
  }, []);

  const selectEpisode = useCallback((index: number) => {
    leaveEpisode(() => changeEpisode(index));
  }, [changeEpisode, leaveEpisode]);

  const handleNextEpisode = useCallback(() => {
    if (!nextEpisode) {
      Toast.show('No more episodes', Toast.SHORT);
      return;
    }
    leaveEpisode(() => {
      // Binge-watching online: don't re-ask on every next episode.
      if (localDecisionRef.current === 'online') {
        const nextKey = getLocalVideoAssociationKey({
          episode: nextEpisode,
          provider: route.params.providerValue || provider.value,
          infoUrl: continueWatchingId,
        });
        if (nextKey) {
          setLocalDecisions(prev => ({...prev, [nextKey]: 'online'}));
        }
      }
      changeEpisode(currentEpisodeIndex + 1);
    });
  }, [
    changeEpisode,
    continueWatchingId,
    currentEpisodeIndex,
    leaveEpisode,
    nextEpisode,
    provider.value,
    route.params.providerValue,
  ]);

  const handleVideoEnd = useCallback(() => {
    setReplayWindow(null);
    if (!playbackWindowRef.current.isLive && videoPositionRef.current.duration > 0) {
      trackProgress(videoPositionRef.current.duration, videoPositionRef.current.duration);
    }
    if (consumeEpisodeEnd()) return;
    const allowed = shouldAutoPlayNext({
      enabled: settingsStorage.isAutoPlayNextEpisodeEnabled(),
      hasNext: hasNextEpisode,
      isCasting,
      isMovie: route.params?.type === 'movie',
    });
    if (allowed) setAutoNextVisible(true);
  }, [hasNextEpisode, isCasting, route.params?.type, consumeEpisodeEnd, trackProgress, videoPositionRef]);

  // Going back in the video means the viewer is not done with it yet.
  const handleVideoSeek = useCallback(
    (e: {currentTime: number; seekTime: number}) => {
      const target = e.seekTime ?? e.currentTime;
      if (replayWindow && Math.abs(target - replayWindow.start) <= 0.75) {
        replayStarted.current = true;
      }
      if (isSeekAwayFromEnd(target, videoPositionRef.current.duration)) {
        setAutoNextVisible(false);
      }
      syncDiscordPresenceRef.current({position: target});
    },
    [videoPositionRef, replayWindow],
  );

  useEffect(() => setAutoNextVisible(false), [activeEpisode]);

  // Memoized error handler
  const selectedStreamRef = useRef(selectedStream);
  selectedStreamRef.current = selectedStream;
  const streamDataRef = useRef(streamData);
  streamDataRef.current = streamData;
  // A server that already played is reloaded where it stopped once before an
  // error moves playback to the next server.
  const playbackRetryRef = useRef(NO_PLAYBACK_RETRY);
  const [reloadStart, setReloadStart] = useState<{
    stream: unknown;
    ms: number;
  } | null>(null);
  const reloadStartMs =
    reloadStart?.stream === selectedStream ? reloadStart.ms : undefined;
  // Stream whose links were last refreshed after its reload failed.
  const linkRefreshRef = useRef<unknown>(null);
  const pendingLinkRefreshRef = useRef<{stream: unknown; episodeKey: string} | null>(null);
  const switchToNextStreamRef = useRef(switchToNextStream);
  switchToNextStreamRef.current = switchToNextStream;

  const externalFallbackLinkRef = useRef<string | null>(null);
  useEffect(() => {
    externalFallbackLinkRef.current = null;
  }, [activeEpisodeKey, selectedStream?.link]);
  const tryFallbackToExternalPlayer = useCallback(
    (stream: {link?: string; type?: string; server?: string; headers?: Record<string, string>} | undefined, onFallbackFailed: () => void): boolean => {
      if (!settingsStorage.isExternalPlayerFallbackEnabled()) {
        return false;
      }
      if (isTorrentStream(stream) && !settingsStorage.isTorrentEnabled()) {
        return false;
      }
      const url = stream?.link?.trim();
      if (!url || externalFallbackLinkRef.current === url) {
        return false;
      }
      externalFallbackLinkRef.current = url;
      const title =
        route.params.primaryTitle ||
        route.params.secondaryTitle ||
        stream?.server ||
        undefined;
      Toast.show('Opening in external player...', Toast.SHORT);
      openExternalApp('player', url, 'video/*', stream?.headers, title)
        .then(opened => {
          if (opened === false) {
            if (externalFallbackLinkRef.current === url) {
              externalFallbackLinkRef.current = null;
            }
            onFallbackFailed();
            return;
          }
          if (navigation.isFocused()) {
            navigation.goBack();
          }
        })
        .catch(() => {
          if (externalFallbackLinkRef.current === url) {
            externalFallbackLinkRef.current = null;
          }
          Toast.show('Failed to open external player', Toast.SHORT);
          onFallbackFailed();
        });
      return true;
    },
    [navigation, route.params.primaryTitle, route.params.secondaryTitle],
  );

  const handleVideoError = useCallback(
    (e: any) => {
      console.log('PlayerError', e);

      if (route.params.localContent) {
        const localUrl = selectedStreamRef.current?.link;
        if (
          tryFallbackToExternalPlayer({link: localUrl, server: 'Local'}, () => {
            Toast.show(
              isContainerParsingError(e)
                ? 'Unable to read the video container.'
                : 'Cannot play this local file. Check the file and reselect its folder if access was lost.',
              Toast.LONG,
            );
            navigation.goBack();
          })
        ) {
          return;
        }
        Toast.show(isContainerParsingError(e)
          ? 'Unable to read the video container.'
          : 'Cannot play this local file. Check the file and reselect its folder if access was lost.', Toast.LONG);
        navigation.goBack();
        return;
      }

      if ((selectedStreamRef.current?.type === 'local' || isLocalPath(selectedStreamRef.current?.link)) && isContainerParsingError(e)) {
        if (
          tryFallbackToExternalPlayer(selectedStreamRef.current, () => {
            Toast.show('Unable to read the video container. Your saved file was kept.', Toast.LONG);
          })
        ) {
          return;
        }
        Toast.show('Unable to read the video container. Your saved file was kept.', Toast.LONG);
        return;
      }

      if (selectedStreamRef.current?.type === 'local') {
        if (activeEpisodeKey) {
          clearLocalVideoAssociation(activeEpisodeKey);
        }
        appliedPersistedLocalVideoRef.current = true;
        Toast.show(
          'Local video not found. Trying online sources...',
          Toast.SHORT,
        );
        markStreamsOnline();
        const sd = streamDataRef.current;
        setSelectedStream(
          sd && sd.length > 0 ? sd[0] : {server: '', link: '', type: ''},
        );
        setShowControls(true);
        return;
      }

      const stream = selectedStreamRef.current;
      // Native playback may report another error while extraction is pending.
      // Let that request finish before deciding whether to switch or close.
      if (pendingLinkRefreshRef.current?.stream === stream &&
          pendingLinkRefreshRef.current.episodeKey === activeEpisodeKeyRef.current) {
        return;
      }
      if (!isNetworkPlaybackError(e)) {
        if (settingsStorage.isExternalPlayerFallbackEnabled() && switchToNextStream()) {
          setShowControls(true);
          return;
        }
        const errorDetails = formatPlaybackErrorDetails(e, {
          decoderMode: Platform.OS === 'ios' ? 'Automatic (iOS)' : decoderModeRef.current,
          streamTitle: stream?.server,
        });
        if (
          !tryFallbackToExternalPlayer(stream, () => {
            setPlaybackError(errorDetails);
            setShowControls(true);
          })
        ) {
          setPlaybackError(errorDetails);
          setShowControls(true);
        }
        return;
      }
      if (!isTorrentStream(stream) && !isLocalPath(stream?.link)) {
        const {action, state} = decidePlaybackError(
          playbackRetryRef.current,
          stream,
          e,
          Date.now(),
        );
        playbackRetryRef.current = state;
        if (action === 'retry') {
          const position = videoPositionRef.current.position;
          keepPosition(position);
          setReloadStart(prev => ({
            stream,
            ms: getReloadStartMs(
              position,
              prev?.stream === stream ? prev.ms : undefined,
            ),
          }));
          Toast.show('Playback interrupted, retrying', Toast.SHORT);
          return;
        }
        // The reload failed too, so the link has likely expired. Ask the
        // provider for new links once; the same server then continues from
        // where it stopped.
        if (state.retried && linkRefreshRef.current !== stream) {
          linkRefreshRef.current = stream;
          const episodeKey = activeEpisodeKeyRef.current;
          const pending = {stream, episodeKey};
          pendingLinkRefreshRef.current = pending;
          Toast.show('Getting a new link', Toast.SHORT);
          refreshLinks()
            .catch(() => false)
            .then(refreshed => {
              if (
                refreshed ||
                activeEpisodeKeyRef.current !== episodeKey ||
                selectedStreamRef.current !== stream ||
                !navigation.isFocused()
              ) {
                return;
              }
              if (!switchToNextStreamRef.current()) {
                const errorDetails = {
                  ...formatPlaybackErrorDetails(e, {
                    decoderMode: Platform.OS === 'ios' ? 'Automatic (iOS)' : decoderModeRef.current,
                    streamTitle: stream?.server,
                    exhaustedServers: true,
                  }),
                  exhaustedServers: true,
                };
                if (!tryFallbackToExternalPlayer(stream, () => setPlaybackError(errorDetails))) {
                  setPlaybackError(errorDetails);
                }
              }
            })
            .finally(() => {
              // An older request must not clear a new episode's pending guard.
              if (pendingLinkRefreshRef.current === pending) {
                pendingLinkRefreshRef.current = null;
              }
            });
          setShowControls(true);
          return;
        }
      }

      if (!switchToNextStream()) {
        const errorDetails = {
          ...formatPlaybackErrorDetails(e, {
            decoderMode: Platform.OS === 'ios' ? 'Automatic (iOS)' : decoderModeRef.current,
            streamTitle: stream?.server,
            exhaustedServers: true,
          }),
          exhaustedServers: true,
        };
        if (!tryFallbackToExternalPlayer(stream, () => setPlaybackError(errorDetails))) {
          setPlaybackError(errorDetails);
        }
      }
      setShowControls(true);
    },
    [
      activeEpisodeKey,
      clearLocalVideoAssociation,
      keepPosition,
      markStreamsOnline,
      navigation,
      refreshLinks,
      route.params.localContent,
      setSelectedStream,
      setShowControls,
      switchToNextStream,
      tryFallbackToExternalPlayer,
      videoPositionRef,
    ],
  );

  // Playing a device file skips the stream fetch. Opening the Server tab is the
  // moment the user wants alternatives, so load them then.
  useEffect(() => {
    if (localDecision === 'local' && showSettings && activeTab === 'server') {
      markStreamsOnline();
    }
  }, [activeTab, localDecision, markStreamsOnline, showSettings]);

  const handleSelectLocalVideo = useCallback(async (): Promise<boolean> => {
    try {
      const pickedIOSFile = Platform.OS === 'ios' ? await iosFiles().pickVideo() : null;
      if (Platform.OS === 'ios' && !pickedIOSFile) return false;
      const res = pickedIOSFile ? {canceled: false, assets: [pickedIOSFile]} : await DocumentPicker.getDocumentAsync({
        type: [
          'video/*',
          'video/mp4',
          'video/x-matroska',
          'video/quicktime',
          'video/x-msvideo',
          'video/webm',
          'video/x-m4v',
        ],
        multiple: false,

        copyToCacheDirectory: false,
      });

      if (!res.canceled && res.assets?.[0]) {
        const asset = res.assets[0];
        setSelectedStream({
          server: 'Local Video',
          link: asset.uri,
          type: 'local',
        });
        setShowSettings(false);
        // Answering the pre-stream prompt with a file: keep online streams
        // unloaded. If streams are already loading/loaded, leave them be.
        const decisionKey = activeEpisodeKeyRef.current;
        if (decisionKey && localDecisionRef.current === 'pending') {
          setLocalDecisions(prev => ({...prev, [decisionKey]: 'local'}));
        }
        // Remember this file against the current episode so reopening it
        // later (e.g. from Continue Watching) resumes it automatically
        // instead of prompting the picker again.
        appliedPersistedLocalVideoRef.current = true;
        if (activeEpisodeKey) {
          setLocalVideoAssociation(
            activeEpisodeKey,
            asset.uri,
            asset.name || undefined,
            continueWatchingId,
          );
        }

        const persisted = Platform.OS === 'ios' || await takePersistableUriPermission(asset.uri);

        Toast.show(
          persisted
            ? `Playing local file: ${asset.name || 'video'}`
            : `Playing local file: ${asset.name || 'video'} (may need to be re-selected after closing the app)`,
          Toast.LONG,
        );
        return true;
      }
    } catch (err) {
      console.log(err);
      Toast.show('Could not open the selected file', Toast.SHORT);
    }
    return false;
  }, [
    activeEpisodeKey,
    continueWatchingId,
    setLocalVideoAssociation,
    setSelectedStream,
    setShowSettings,
  ]);

  useEffect(() => {
    if (isTV || !remoteMediaClient) {
      return;
    }

    const subProgress = remoteMediaClient.onMediaProgressUpdated(
      (progress, duration) => {
        if (
          remotePlaybackManager.isEnding() ||
          remotePlaybackManager.isReloading()
        )
          return;
        const timeline = remotePlaybackManager.mapTimeline(progress, duration);
        if (timeline.duration > 0) {
          useRemoteStore
            .getState()
            .setTimeline(timeline.position, timeline.duration);
        }
      },
      1,
    );

    const subStatus = remoteMediaClient.onMediaStatusUpdated(status =>
      remotePlaybackManager.handleCastStatus(status, selectedStream?.type),
    );

    return () => {
      subProgress.remove();
      subStatus.remove();
    };
  }, [handleProgress, remoteMediaClient, selectedStream?.type]);

  // Cast and DLNA use the same confirmed timeline and persistence as local playback.
  useEffect(() => {
    if (isTV || !isRemoteActive || !processedStreamUrl) return;
    const mediaSuffix = `:${getEpisodeIdentity(activeEpisode)}:${processedStreamUrl}`;
    const unsubscribe = useRemoteStore.subscribe((state, previous) => {
      if (!loadedCastMediaRef.current.endsWith(mediaSuffix)) return;
      if (!state.connectedDevice && previous.connectedDevice) {
        flushProgress();
        return;
      }
      if (state.pendingSeek || state.duration <= 0) return;
      if (
        state.status !== 'playing' &&
        state.status !== 'paused' &&
        state.status !== 'stopped'
      )
        return;
      // A disconnect resets the timeline; retain the final receiver position instead.
      if (!state.connectedDevice) return;
      if (
        state.currentTime === previous.currentTime &&
        state.duration === previous.duration &&
        state.status === previous.status
      )
        return;
      if (state.status === 'playing') trackingSession?.resume();
      else trackingSession?.pause();
      remoteCastPositionRef.current = state.currentTime;
      handleProgressWithTime({
        currentTime: state.currentTime,
        seekableDuration: state.duration,
      });
      if (state.status === 'paused' || state.status === 'stopped')
        flushProgress();
    });
    return () => {
      unsubscribe();
      flushProgress();
    };
  }, [
    activeEpisode,
    trackingSession,
    processedStreamUrl,
    isRemoteActive,
    handleProgressWithTime,
    flushProgress,
  ]);

  useEffect(() => {
    if (isTV) return;
    if (remoteMediaClient) {
      wasCastingRef.current = true;
      // A newly connected session is a fresh start after any earlier stop.
      remotePlaybackManager.clearEnding();
    }
    // A missing client can mean a suspended connection while the TV still
    // requests our stream. Only a real session-ended event tears delivery down.
  }, [remoteMediaClient]);

  useEffect(() => {
    if (isTV) return;
    const subscription = GoogleCast.getSessionManager().onSessionEnded(() => {
      if (!wasCastingRef.current || remotePlaybackManager.isEnding()) return;
      wasCastingRef.current = false;
      flushProgress();
      loadedCastMediaRef.current = '';
      loadingCastMediaRef.current = '';
      if (useRemoteStore.getState().connectedDevice?.type === 'cast') {
        remotePlaybackManager.stop().catch(() => {});
      }
      const resumePosition = remoteCastPositionRef.current;
      if (resumePosition > 0) playerRef.current?.seek(resumePosition);
      playerRef.current?.resume();
    });
    return () => subscription.remove();
  }, [flushProgress]);

  // Leaving the remote screen ends casting, whichever way the user leaves.
  useEffect(() => {
    if (isTV) return;
    remotePlaybackManager.clearEnding();
    return navigation.addListener('beforeRemove', () => {
      if (!isRemoteActiveRef.current) return;
      flushProgress();
      if (AppState.currentState !== 'active') return;
      loadingCastMediaRef.current = '';
      remotePlaybackManager.stop().catch(() => {});
    });
  }, [navigation, flushProgress]);

  // Synchronize stream data, audio tracks, and subtitles to Remote Store
  useEffect(() => {
    if (Platform.isTV || !isRemoteActive) return;

    // 1. Servers (from streamData provider sources)
    const servers: RemoteServer[] = (streamData || []).map(
      (s: any, idx: number) => {
        const {quality, tags} = splitStreamTags(s);
        return {
          id: s.link || String(idx),
          name: formatP2pText(s.server || '') || `Server ${idx + 1}`,
          quality,
          tags,
          link: s.link,
        };
      },
    );
    useRemoteStore.getState().setServers(servers, selectedStream?.link);

    // 2. Quality is a video variant of the selected server, never a server.
    // Only real variants are listed; the receiver path fills them in.

    // 3. Audio tracks (strictly from media source, never fake default 'en')
    const remoteAudio: RemoteAudioTrack[] = (audioTracks || []).map(
      (t: any, idx: number) => {
        const lang = t.language && t.language !== 'und' ? t.language : '';
        const title =
          t.title || (lang ? lang.toUpperCase() : `Audio Track ${idx + 1}`);
        return {
          id: String(t.index ?? idx),
          index: typeof t.index === 'number' ? t.index : idx,
          language: lang || (t.title ? t.title : `Track ${idx + 1}`),
          title: title,
          codec: t.type || t.codec,
          isSelected: selectedAudioTrackIndex === idx,
        };
      },
    );

    const currentAudio = useRemoteStore.getState().audioTracks;
    if (
      remoteAudio.length > 0 &&
      (currentAudio.length === 0 || remoteAudio.length >= currentAudio.length)
    ) {
      useRemoteStore
        .getState()
        .setAudioTracks(
          remoteAudio,
          remoteAudio[selectedAudioTrackIndex]?.id || remoteAudio[0]?.id,
        );
    }

    // 4. Subtitles (embedded tracks + external + stream subs)
    const allSubs: RemoteSubtitleTrack[] = [];
    (externalSubs || []).forEach((sub: any, i: number) => {
      if (sub?.uri) {
        allSubs.push({
          id: sub.savedSubtitleId ? `saved_${sub.savedSubtitleId}` : `ext_${i}_${sub.uri}`,
          savedSubtitleId: sub.savedSubtitleId,
          language: sub.language || 'und',
          title: savedSubtitles.find(saved => saved.id === sub.savedSubtitleId)?.title || sub.title || sub.language || `Subtitle ${i + 1}`,
          uri: sub.uri,
          isEmbedded: false,
        });
      }
    });

    if (Array.isArray(selectedStream?.subtitles)) {
      selectedStream.subtitles.forEach((sub: any, i: number) => {
        const uri = sub.url || sub.link;
        if (uri) {
          allSubs.push({
            id: `stream_${i}_${uri}`,
            language: sub.lang || sub.language || 'und',
            title:
              sub.label || sub.title || sub.language || `Subtitle ${i + 1}`,
            uri,
            isEmbedded: false,
          });
        }
      });
    }

    if (Array.isArray(textTracks)) {
      let embeddedOrdinal = 0;
      textTracks.forEach((t: any, i: number) => {
        if (findSavedSubtitle(t, savedSubtitles)) return;
        const lang = t.language && t.language !== 'und' ? t.language : '';
        allSubs.push({
          id: `track_${t.index ?? i}`,
          index: embeddedOrdinal++,
          language: lang || 'und',
          title: t.title || (lang ? lang.toUpperCase() : `Track ${i + 1}`),
          isEmbedded: true,
        });
      });
    }

    const currentSubs = useRemoteStore.getState().subtitleTracks;
    if (currentSubs.length > 0 && (allSubs.some(sub => sub.savedSubtitleId) || currentSubs.some(sub => sub.savedSubtitleId))) {
      // Receivers keep track ordinals in already-issued URLs. Add cached tracks
      // at the end and retain the active session's ordering when one is removed.
      const additions = allSubs.filter(sub => sub.savedSubtitleId && !currentSubs.some(current => current.uri === sub.uri));
      if (additions.length) useRemoteStore.getState().setSubtitleTracks([...currentSubs, ...additions]);
    } else if (
      allSubs.length > 0 &&
      (currentSubs.length === 0 || allSubs.length >= currentSubs.length)
    ) {
      const activeSubTrack = allSubs.find(
        (s, idx) => idx === selectedTextTrackIndex,
      );
      useRemoteStore.getState().setSubtitleTracks(allSubs, activeSubTrack?.id);
    }
  }, [
    isRemoteActive,
    streamData,
    selectedStream,
    audioTracks,
    selectedAudioTrackIndex,
    externalSubs,
    savedSubtitles,
    textTracks,
    selectedTextTrackIndex,
  ]);

  // Inspect media tracks directly via native module / direct EBML parser when remote player is active
  useEffect(() => {
    if (
      Platform.isTV ||
      !isRemoteActive ||
      !processedStreamUrl ||
      connectedRemoteDevice ||
      remoteMediaClient
    )
      return;

    let cancelled = false;
    remoteDeliveryService
      .inspectTracks(
        processedStreamUrl,
        Boolean(isLocalOrDownloadedStream),
        selectedStream?.headers,
        selectedStream?.type,
      )
      .then(inspected => {
        if (cancelled) return;
        const store = useRemoteStore.getState();
        if (inspected.audioTracks && inspected.audioTracks.length > 0) {
          const keptAudioId =
            store.activeAudioTrackId &&
            inspected.audioTracks.some(t => t.id === store.activeAudioTrackId)
              ? store.activeAudioTrackId
              : inspected.audioTracks[0]?.id;
          store.setAudioTracks(inspected.audioTracks, keptAudioId);
        }
        if (inspected.subtitleTracks && inspected.subtitleTracks.length > 0) {
          const existingExternal = store.subtitleTracks.filter(
            sub => !sub.isEmbedded,
          );
          const merged: RemoteSubtitleTrack[] = [];
          const seen = new Set<string>();
          for (const sub of [...inspected.subtitleTracks, ...existingExternal]) {
            const dedupeKey = sub.uri ? `uri:${sub.uri}` : `id:${sub.id}`;
            if (!seen.has(dedupeKey) && !seen.has(`id:${sub.id}`)) {
              seen.add(dedupeKey);
              seen.add(`id:${sub.id}`);
              merged.push(sub);
            }
          }
          store.setSubtitleTracks(merged);
        }
        if (inspected.videoQualities && inspected.videoQualities.length > 0) {
          const keptQualityId =
            store.activeQualityId &&
            inspected.videoQualities.some(q => q.id === store.activeQualityId)
              ? store.activeQualityId
              : inspected.videoQualities[0]?.id;
          store.setQualities(inspected.videoQualities, keptQualityId);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    isRemoteActive,
    processedStreamUrl,
    isLocalOrDownloadedStream,
    selectedStream?.headers,
    selectedStream?.type,
    connectedRemoteDevice,
    remoteMediaClient,
  ]);

  useEffect(() => {
    // stop() resets the store, which re-runs this effect; that must not reload.
    if (
      isTV ||
      !canCastStream ||
      !processedStreamUrl ||
      remotePlaybackManager.isEnding()
    ) {
      return;
    }
    if (
      !isRemoteSourceReady({
        selectedStream,
        processedStreamUrl,
        processedForLink: processedForLinkRef.current,
        streamLoading,
        isResolvingStream,
      })
    ) {
      return;
    }

    // DLNA comes from the store; Cast comes from the live session, so switching
    // Cast devices reloads and the placeholder-then-real-id double load cannot happen.
    const targetDevice: RemoteDevice | null =
      (connectedRemoteDevice?.type === 'dlna' || connectedRemoteDevice?.type === 'vega-cast')
        ? connectedRemoteDevice
        : remoteMediaClient && castDevice
          ? {
              id: castDevice.deviceId,
              name: castDevice.friendlyName || 'Cast device',
              type: 'cast',
              model: castDevice.modelName,
            }
          : null;

    if (!targetDevice) {
      return;
    }

    const canonicalStreamUrl = isTorrentStream(selectedStream)
      ? processedStreamUrl
      : selectedStream.link;
    const mediaKey = `${targetDevice.id}:${getEpisodeIdentity(activeEpisode)}:${canonicalStreamUrl}`;
    if (
      loadedCastMediaRef.current === mediaKey ||
      loadingCastMediaRef.current === mediaKey
    ) {
      return;
    }
    loadingCastMediaRef.current = mediaKey;

    let cancelled = false;
    const loadRemoteMedia = async () => {
      try {
        if (targetDevice.type === 'cast' && remoteMediaClient) {
          remotePlaybackManager.initCastClient(remoteMediaClient);
        }

        const remoteSubtitles: RemoteSubtitleTrack[] = [];
        externalSubs.forEach((sub: any, i: number) => {
          if (sub?.uri) {
            remoteSubtitles.push({
              id: sub.savedSubtitleId ? `saved_${sub.savedSubtitleId}` : `ext_${i}_${sub.uri}`,
              savedSubtitleId: sub.savedSubtitleId,
              language: sub.language || 'und',
              title: savedSubtitles.find(saved => saved.id === sub.savedSubtitleId)?.title || sub.title || sub.language || `Subtitle ${i + 1}`,
              uri: sub.uri,
              isEmbedded: false,
            });
          }
        });
        if (Array.isArray(selectedStream?.subtitles)) {
          selectedStream.subtitles.forEach((sub: any, i: number) => {
            const uri = sub.url || sub.link;
            if (uri) {
              remoteSubtitles.push({
                id: `stream_${i}_${uri}`,
                language: sub.lang || sub.language || 'und',
                title:
                  sub.label || sub.title || sub.language || `Subtitle ${i + 1}`,
                uri,
                isEmbedded: false,
              });
            }
          });
        }
        if (Array.isArray(textTracks)) {
          let embeddedOrdinal = 0;
          textTracks.forEach((t: any, i: number) => {
            if (findSavedSubtitle(t, savedSubtitles)) return;
            remoteSubtitles.push({
              id: `track_${t.index ?? i}`,
              index: embeddedOrdinal++,
              language: t.language || 'und',
              title: t.title || t.language || `Track ${i + 1}`,
              isEmbedded: true,
            });
          });
        }

        const remoteAudio: RemoteAudioTrack[] = (audioTracks || []).map(
          (t: any, idx: number) => ({
            id: String(t.index ?? idx),
            index: typeof t.index === 'number' ? t.index : idx,
            language: t.language || 'und',
            title: t.title || t.language || `Audio Track ${idx + 1}`,
            codec: t.type,
            isSelected: selectedAudioTrackIndex === idx,
          }),
        );

        const candidateDuration =
          Number.isFinite(videoPositionRef.current?.duration) &&
          videoPositionRef.current.duration > 0
            ? videoPositionRef.current.duration
            : Number.isFinite(syncedDuration) && syncedDuration > 0
              ? syncedDuration
              : readCachedProgress(activeEpisode?.link, route.params.providerValue).duration > 0
                ? readCachedProgress(activeEpisode?.link, route.params.providerValue).duration
                : undefined;

        await remotePlaybackManager.startRemotePlayback(targetDevice, {
          servers:useRemoteStore.getState().servers,
          serverId:selectedStream?.link,
          providerStream:selectedStream||undefined,
          sourceUrl: processedStreamUrl,
          sourceType: selectedStream?.type,
          isLocal: Boolean(isLocalOrDownloadedStream),
          title: route.params?.primaryTitle || 'Vega Media',
          subtitle: activeEpisode?.title || route.params?.secondaryTitle,
          artwork:
            route.params?.poster?.background || route.params?.poster?.poster,
          headers:
            selectedStream?.headers || selectedStreamRef.current?.headers,
          duration: candidateDuration,
          audioTracks:
            useRemoteStore.getState().audioTracks.length > remoteAudio.length
              ? useRemoteStore.getState().audioTracks
              : remoteAudio,
          subtitles:
            useRemoteStore.getState().subtitleTracks.length >
            remoteSubtitles.length
              ? useRemoteStore.getState().subtitleTracks
              : remoteSubtitles,
          initialPosition: Math.max(
            0,
            hasProgressRef.current
              ? videoPositionRef.current.position
              : Number.isFinite(watchedDuration)
                ? watchedDuration
                : 0,
          ),
        });

        if (loadingCastMediaRef.current === mediaKey) {
          loadedCastMediaRef.current = mediaKey;
          wasCastingRef.current = true;
          playerRef.current?.pause();
          if (!cancelled) setToast(`Playing on ${targetDevice.name}`, 2000);
        }
      } catch (error) {
        if (isRemotePlaybackCanceled(error)) return;
        console.warn('Failed to load media on remote device:', error);
        if (!cancelled && loadingCastMediaRef.current === mediaKey) {
          loadedCastMediaRef.current = '';
          setToast(
            'This stream could not be played on the remote device',
            3000,
          );
        }
      } finally {
        if (loadingCastMediaRef.current === mediaKey)
          loadingCastMediaRef.current = '';
      }
    };

    loadRemoteMedia().catch(e => {
      if (isRemotePlaybackCanceled(e)) return;
      console.warn('Unhandled loadRemoteMedia error:', e);
    });
    return () => {
      cancelled = true;
    };
  }, [
    activeEpisode,
    canCastStream,
    castDevice,
    isResolvingStream,
    selectedStream?.link,
    streamLoading,
    connectedRemoteDevice,
    externalSubs,
    isLocalOrDownloadedStream,
    playbackRate,
    processedStreamUrl,
    remoteMediaClient,
    route.params?.poster?.background,
    route.params?.poster?.poster,
    route.params?.primaryTitle,
    route.params?.secondaryTitle,
    selectedStream?.headers,
    selectedStream?.subtitles,
    audioTracks,
    selectedAudioTrackIndex,
    textTracks,
    videoPositionRef,
    watchedDuration,
    setToast,
  ]);

  useFocusEffect(useCallback(() => {
    playerFocusedRef.current = true;
    if (isRemoteActive) {
      exitFullScreen();
    } else {
      reapplyFullscreenMode(
        isFullScreenRef.current,
        () => playerFocusedRef.current && !isRemoteActiveRef.current && isFullScreenRef.current,
      );
    }

    return () => {
      playerFocusedRef.current = false;
      if (isTV) {
        Orientation.unlockAllOrientations();
      } else {
        Orientation.lockToPortrait();
      }
      exitFullScreen();
    };
  }, [isRemoteActive]));

  useEffect(() => {
    isFullScreenRef.current = isFullScreen;
  }, [isFullScreen]);

  // The portrait remote screen keeps the system bars; only local playback is immersive.
  const applyPlayerSystemBars = useCallback(() => {
    if (!playerFocusedRef.current) return;
    if (isRemoteActiveRef.current) {
      exitFullScreen();
      return;
    }
    reapplyFullscreenMode(
      isFullScreenRef.current,
      () => playerFocusedRef.current && !isRemoteActiveRef.current && isFullScreenRef.current,
    );
  }, []);

  useEffect(() => {
    const subscription = AppState.addEventListener(
      'change',
      (nextAppState: AppStateStatus) => {
        if (nextAppState === 'active') {
          applyPlayerSystemBars();
          syncDiscordPresenceRef.current();
        }
      },
    );

    return () => {
      subscription.remove();
    };
  }, [isFullScreen]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (isTV && scrubPosition !== null) {
          cancelScrub();
          return true;
        }
        if (showPlaybackDetailsModal) {
          setShowPlaybackDetailsModal(false);
          return true;
        }
        if (showChaptersDrawer) {
          setShowChaptersDrawer(false);
          return true;
        }
        if (showEpisodeSidebar) {
          setShowEpisodeSidebar(false);
          return true;
        }
        if (showSettings) {
          setShowSettings(false);
          return true;
        }
        if (isTV && showControls) {
          hideTVControls();
          return true;
        }
        exitFullScreen();
        navigation.goBack();
        return true;
      },
    );

    return () => {
      subscription.remove();
    };
  }, [
    cancelScrub,
    hideTVControls,
    navigation,
    scrubPosition,
    showControls,
    showChaptersDrawer,
    showEpisodeSidebar,
    showPlaybackDetailsModal,
    showSettings,
  ]);

  // Reset track selections when stream changes
  useEffect(() => {
    hasSetInitialAudioRef.current = false;
    hasSetInitialTextRef.current = false;
    setSelectedAudioTrackIndex(0);
    setSelectedTextTrackIndex(1000);
    setSelectedQualityIndex(1000);
    resetVideoTracks();
  }, [
    selectedStream,
    setSelectedAudioTrackIndex,
    setSelectedTextTrackIndex,
    setSelectedQualityIndex,
    resetVideoTracks,
  ]);

  // Initialize search query
  useEffect(() => {
    setSearchQuery(route.params?.primaryTitle || '');
  }, [route.params?.primaryTitle]);

  const subtitleKey = Platform.OS === 'ios' && !isAdultContent && route.params.infoUrl && !route.params.externalVideo
    ? subtitlePreferenceKey(route.params.localContent ? 'local' : route.params.providerValue || provider.value, route.params.infoUrl, route.params.type === 'movie')
    : '';
  const [, refreshSubtitlePreference] = useState(0);
  const subtitlePreference = subtitleKey ? cacheStorage.getString(subtitleKey) || '' : '';
  const saveSubtitlePreference = (value: string) => {
    cacheStorage.setString(subtitleKey, value);
    refreshSubtitlePreference(previous => previous + 1);
  };

  useEffect(() => {
    hasSetInitialTextRef.current = false;
  }, [subtitleKey]);

  // Set last selected audio and subtitle tracks
  useEffect(() => {
    const lastAudioTrack = cacheStorage.getString('lastAudioTrack') || 'auto';
    const lastTextTrack = cacheStorage.getString('lastTextTrack') || 'auto';

    if (!hasSetInitialAudioRef.current && audioTracks.length > 0) {
      hasSetInitialAudioRef.current = true;
      const audioTrackIndex = audioTracks.findIndex(
        track => track.language === lastAudioTrack,
      );
      if (audioTrackIndex !== -1) {
        setSelectedAudioTrack({
          type: SelectedTrackType.INDEX,
          value: audioTrackIndex,
        });
        setSelectedAudioTrackIndex(audioTrackIndex);
      }
    }

    if (!hasSetInitialTextRef.current && subtitlePreference === 'off') {
      hasSetInitialTextRef.current = true;
      setSelectedTextTrack({type: SelectedTrackType.DISABLED});
      setSelectedTextTrackIndex(1000);
      return;
    }
    if (!hasSetInitialTextRef.current && textTracks.length > 0) {
      const preferredIndex = preferredSubtitleIndex(subtitlePreference, textTracks);
      if (preferredIndex !== undefined) {
        hasSetInitialTextRef.current = true;
        setSelectedTextTrack({type: SelectedTrackType.INDEX, value: preferredIndex});
        setSelectedTextTrackIndex(preferredIndex);
        return;
      }
      hasSetInitialTextRef.current = !subtitlePreference.startsWith('language:');
      let textTrackIndex = textTracks.findIndex(
        track =>
          track.language === lastTextTrack ||
          track.title === lastTextTrack ||
          track.language?.toLowerCase() === lastTextTrack?.toLowerCase(),
      );

      if (textTrackIndex === -1 && textTracks.length > 0) {
        const downloadedIndex = textTracks.findIndex(
          track =>
            track.title?.includes('(Downloaded)') ||
            track.uri?.startsWith('file://') ||
            track.uri?.startsWith('content://'),
        );
        if (downloadedIndex !== -1) {
          textTrackIndex = downloadedIndex;
        }
      }

      if (textTrackIndex !== -1) {
        setSelectedTextTrack({
          type: SelectedTrackType.INDEX,
          value: textTrackIndex,
        });
        setSelectedTextTrackIndex(textTrackIndex);
      }
    }
  }, [
    subtitlePreference,
    subtitleKey,
    textTracks,
    audioTracks,
    setSelectedAudioTrackIndex,
    setSelectedTextTrackIndex,
  ]);

  // Cleanup timer on unmount and trim image memory caches around playback.
  useEffect(() => {
    trimImageMemoryCache(false);
    return () => {
      if (unlockButtonTimerRef.current) {
        clearTimeout(unlockButtonTimerRef.current);
      }
      trimImageMemoryCache(true);
    };
  }, [unlockButtonTimerRef]);

  // Animation effects
  useEffect(() => {
    if (!isPlayerLocked && isLowMemoryTV) return;
    // Lock button animations
    const shouldShow =
      (isPlayerLocked && showUnlockButton) || (!isPlayerLocked && showControls);
    lockButtonTranslateY.value = withTiming(shouldShow ? 0 : -150, {
      duration: 250,
    });
    lockButtonOpacity.value = withTiming(shouldShow ? 1 : 0, {
      duration: 250,
    });
  }, [isPlayerLocked, showUnlockButton, showControls]);

  useEffect(() => {
    if (isTV) return;
    // 2x speed text visibility
    textVisibility.value = withTiming(isTextVisible ? 1 : 0, {duration: 250});

    // Speed icon blinking animation
    if (isTextVisible) {
      speedIconOpacity.value = withRepeat(
        withSequence(
          withTiming(1, {duration: 250}),
          withTiming(0, {duration: 150}),
          withTiming(1, {duration: 150}),
        ),
        -1,
      );
    } else {
      speedIconOpacity.value = withTiming(1, {duration: 150});
    }
  }, [isTextVisible]);

  useEffect(() => {
    if (isLowMemoryTV) return;
    if (showToast) {
      setToastMounted(true);
      toastOpacity.value = withTiming(1, {duration: 250});
      return;
    }
    toastOpacity.value = withTiming(0, {duration: 250});
    const timer = setTimeout(() => {
      setToastMounted(false);
    }, 260);
    return () => clearTimeout(timer);
  }, [showToast, toastOpacity]);

  // The settings sheet hides the HUD but only renders in normal playback.
  // Close it when it cannot render, so the HUD never stays hidden.
  useEffect(() => {
    if (showSettings && (isCasting || streamLoading || isPlayerLocked)) {
      setShowSettings(false);
    }
  }, [isCasting, isPlayerLocked, setShowSettings, showSettings, streamLoading]);

  useEffect(() => {
    if (showEpisodeSidebar) {
      setEpisodeSidebarMounted(true);
      sidebarTranslateX.set(
        withTiming(0, {
          duration: isTV ? 240 : 250,
        }),
      );
      sidebarBackdropOpacity.set(
        withTiming(1, {
          duration: isTV ? 220 : 250,
        }),
      );
      return;
    }
    if (!episodeSidebarMounted) {
      return;
    }
    sidebarTranslateX.set(
      withTiming(400, {
        duration: isTV ? 240 : 250,
      }),
    );
    sidebarBackdropOpacity.set(
      withTiming(0, {
        duration: isTV ? 220 : 250,
      }),
    );
    const timer = setTimeout(() => {
      setEpisodeSidebarMounted(false);
    }, 260);
    return () => clearTimeout(timer);
  }, [showEpisodeSidebar, episodeSidebarMounted, sidebarTranslateX, sidebarBackdropOpacity]);

  useEffect(() => {
    if (showEpisodeSidebar && route.params?.episodeList?.length) {
      const activeIdx = route.params.episodeList.findIndex(
        ep =>
          (activeEpisode?.id && ep?.id && activeEpisode.id === ep.id) ||
          (activeEpisode?.link && ep?.link && activeEpisode.link === ep.link) ||
          (activeEpisode?.sourceLink &&
            ep?.sourceLink &&
            activeEpisode.sourceLink === ep.sourceLink) ||
          activeEpisode === ep,
      );
      if (activeIdx >= 0) {
        const timer = setTimeout(() => {
          try {
            episodeListRef.current?.scrollToIndex({
              index: activeIdx,
              animated: true,
              viewPosition: 0.3,
            });
          } catch {
            episodeListRef.current?.scrollToOffset({
              offset: Math.max(0, activeIdx * 70 - 40),
              animated: true,
            });
          }
        }, 120);
        return () => clearTimeout(timer);
      }
    }
  }, [showEpisodeSidebar, activeEpisode, route.params?.episodeList]);

  useEffect(() => {
    // Handle fullscreen toggle
    applyPlayerSystemBars();
  }, [applyPlayerSystemBars, isFullScreen, isRemoteActive]);

  const handleShowControls = useCallback(() => {
    if (!isTV) setShowControls(true);
  }, [setShowControls]);
  const handleHideControls = useCallback(() => {
    if (!isTV) setShowControls(false);
  }, [setShowControls]);
  const handleAudioTracks = useCallback(
    (e: any) => {
      if (e?.audioTracks) processAudioTracks(e.audioTracks);
    },
    [processAudioTracks],
  );
  const selectedTextTrackIndexRef = useRef(selectedTextTrackIndex);
  selectedTextTrackIndexRef.current = selectedTextTrackIndex;

  const handleTextTracks = useCallback(
    (e: any) => {
      const tracks = e?.textTracks || [];
      setTextTracks(tracks);
      if (subtitleKey && cacheStorage.getString(subtitleKey) === 'off') return;
      const selectedSaved = tracks.find((track: any) => track.selected && track.title?.startsWith('vega-saved-subtitle:'));
      if (selectedSaved) {setSelectedTextTrackIndex(selectedSaved.index); return;}
      if (subtitleKey && cacheStorage.getString(subtitleKey)) return;
      if (selectedTextTrackIndexRef.current === 1000 && tracks.length > 0) {
        const downloadedTrack = tracks.find(
          (t: any) =>
            t.title?.toLowerCase().includes('downloaded') ||
            t.title?.toLowerCase().includes('local'),
        );
        if (downloadedTrack) {
          setSelectedTextTrack({
            type: SelectedTrackType.INDEX,
            value: String(downloadedTrack.index),
          });
          setSelectedTextTrackIndex(downloadedTrack.index);
        }
      }
    },
    [subtitleKey, setTextTracks, setSelectedTextTrackIndex],
  );
  const handleVideoTracks = useCallback(
    (e: any) => {
      if (e?.videoTracks) processVideoTracks(e.videoTracks);
    },
    [processVideoTracks],
  );
  const handleSeekSnap = useCallback(() => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  }, []);

  const handleVideoLoadCallback = useCallback(
    (e: any) => {
      setPlaybackError(null);
      const decoderRestart = decoderRestartRef.current;
      decoderRestartRef.current = false;
      refreshDecoderStatus();
      if (isLocalOrDownloadedStream) {
        setLoadedLocalEpisodeKey(activeEpisodeKey);
      }
      handleVideoLoad(e?.naturalSize);
      // ExoPlayer drops a video track this device cannot decode (for example
      // 10-bit HEVC) and plays the audio over a black screen. It reports a
      // 0x0 size in that case; tell the user instead of showing black video.
      if (
        Platform.OS === 'android' &&
        e?.naturalSize &&
        !e.naturalSize.width &&
        !e.naturalSize.height
      ) {
        Toast.show(
          "This device can't play this video format. Try another server.",
          Toast.LONG,
        );
      }
      if (e?.videoTracks && e.videoTracks.length > 0) {
        processVideoTracks(e.videoTracks);
      }
      if (e?.audioTracks && e.audioTracks.length > 0) {
        processAudioTracks(e.audioTracks);
      }
      if (e?.textTracks && e.textTracks.length > 0) {
        setTextTracks(e.textTracks);
      }
      videoLoadedRef.current = true;
      playbackRetryRef.current = markPlaybackLoaded(
        playbackRetryRef.current,
        selectedStreamRef.current,
        Date.now(),
      );
      const torrentHash = activeTorrentRef.current;
      if (torrentHash && Number(e?.duration) > 0) {
        torrentManager
          .setStreamDuration(torrentHash, Number(e.duration))
          .catch(() => {});
      }
      const nextWindow = playbackTimeline(e as LiveTimelineEvent, Number(e?.duration));
      setChapterSourceLoaded(selectedStream);
      playbackWindowRef.current = nextWindow;
      setPlaybackWindow(nextWindow);
      const wd = nextWindow.isLive ? 0 : getStartPosition();
      markStreamLoaded();
      // A source opened at its start position is already there.
      const loadedAt = Number(e?.currentTime) || 0;
      if (nextWindow.isLive && nextWindow.canSeek && !decoderRestart) {
        playerRef.current?.seek(nextWindow.duration);
      }
      if (!decoderRestart && wd > 5 && Math.abs(loadedAt - wd) > 2) {
        playerRef.current?.seek(wd);
        resumeAppliedRef.current = true;
      }
      if (!decoderRestart) playerRef?.current?.resume();
      const effectivePosition =
        nextWindow.isLive && nextWindow.canSeek && !decoderRestart
          ? nextWindow.duration
          : !decoderRestart && wd > 5 && Math.abs(loadedAt - wd) > 2
            ? wd
            : loadedAt;
      syncDiscordPresenceRef.current({
        paused: isTV ? playbackPausedRef.current : false,
        position: effectivePosition,
        duration: nextWindow.duration,
        isLive: nextWindow.isLive,
      });
    },
    [
      refreshDecoderStatus,
      handleVideoLoad,
      selectedStream,
      activeEpisodeKey,
      isLocalOrDownloadedStream,
      processVideoTracks,
      processAudioTracks,
      setTextTracks,
      getStartPosition,
      markStreamLoaded,
    ],
  );

  // Memoized video player props
  const videoPlayerShowControls = isTV ? false : showControls;
  const replayTrack = preferredSubtitleIndex(subtitlePreference, textTracks) ?? textTracks[0]?.index;
  useEffect(() => {
    setReplayWindow(null);
    setUndoSeek(null);
  }, [activeEpisodeKey, selectedStream.link]);
  useEffect(() => setReplayWindow(null), [selectedTextTrackIndex]);

  const replayProgress = useCallback((event: Parameters<typeof handleProgressWithTime>[0]) => {
    handleProgressWithTime(event);
    if (!replayWindow) return;
    const status = subtitleReplayStatus(replayWindow, event.currentTime, replayStarted.current);
    if (status === 'playing') replayStarted.current = true;
    if (status === 'finished') setReplayWindow(null);
  }, [handleProgressWithTime, replayWindow]);

  const replayLastTenSeconds = () => {
    setShowMoreControls(false);
    if (!textTracks.length) {
      setToast('No subtitle track available', 1800);
      return;
    }
    const {position} = videoPositionRef.current;
    if (position <= 0) return;
    setUndoSeek(null);
    replayStarted.current = false;
    const start = Math.max(0, position - 10);
    if (selectedTextTrackIndex === 1000) setReplayWindow({start, end: position});
    if (isTV) setIsPaused(false);
    playerRef.current?.seek(start);
    playerRef.current?.resume();
  };
  const videoPlayerProps = useMemo(
    () => ({
      disableGesture: isPlayerLocked || !enableSwipeGesture,
      horizontalSeek: !isPlayerLocked && enableHorizontalSwipeSeek,
      horizontalSeekSeconds: horizontalSwipeSeekSeconds,
      extraDimEnabled: playerUiOptions.extraDim,
      doubleTapTime: 200,
      disableSeekButtons: isPlayerLocked || hideSeekButtons,
      showControls: videoPlayerShowControls,
      showOnStart: videoPlayerShowControls,
      // TV visibility and its idle timer are owned by usePlayerTVControls.
      alwaysShowControls: isTV,
      source: {
        textTracks: externalSubs,
        uri:
          (isTorrentStream(selectedStream)
            ? processedStreamUrl
            : selectedStream.link) || '',
        startPosition: torrentStartMs ?? reloadStartMs,
        bufferConfig: {
          // Sizes decide how much is buffered (patched native load control);
          // the long time limits only stop low-bitrate video buffering forever.
          minBufferMs: 8000,
          maxBufferMs: 10 * 60 * 1000,
          bufferForPlaybackMs: 1500,
          bufferForPlaybackAfterRebufferMs: 3000,
          backBufferDurationMs: backBufferMB > 0 ? 10 * 60 * 1000 : 0,
          forwardBufferMB,
          backBufferMB,
          maxHeapAllocationPercent: 0.18,
          minBufferMemoryReservePercent: 0.2,
          minBackBufferMemoryReservePercent: 0.25,
          cacheSizeMB: 0,
        },
        shouldCache: !selectedStream?.drm,
        ...(selectedStream?.type === 'm3u8' && {type: 'm3u8'}),
        ...(selectedStream?.type === 'mpd' && {type: 'mpd'}),
        ...(Platform.OS === 'ios' && selectedStream?.type && {type: selectedStream.type}),
        headers: selectedStream?.headers,
        drm: getStreamDrm(selectedStream?.drm),
        metadata: {
          title: route.params?.primaryTitle,
          subtitle: activeEpisode?.title,
          artist: activeEpisode?.title,
          description: activeEpisode?.title,
          imageUri: route.params?.poster?.poster,
        },
      },
      onProgress: replayWindow ? replayProgress : handleProgressWithTime,
      skips: combinedSkips,
      playbackChapters: chapters,
      onPressChapters: chapters.length > 0 ? openChaptersDrawer : undefined,
      onLoad: handleVideoLoadCallback,
      videoRef: playerRef,
      rate: playbackRate,
      subtitleDelayMs,
      audioDelayMs,
      soundMode: Platform.OS === 'android' ? Number(options.dialogue) + 2 * Number(options.night) : undefined,
      subtitleStyle,
      title: {
        primary:
          route.params?.primaryTitle && route.params?.primaryTitle?.length > 70
            ? route.params?.primaryTitle.slice(0, 70) + '...'
            : route.params?.primaryTitle || '',
        secondary: activeEpisode?.title,
      },
      navigator: navigation,
      seekColor: primary,
      showDuration: true,
      toggleResizeModeOnFullscreen: false,
      onShowControls: handleShowControls,
      onHideControls: handleHideControls,
      rewindTime: settingsStorage.getSeekInterval(),
      isFullscreen: true,
      disableFullscreen: true,
      disableVolume: true,
      showHours: true,
      progressUpdateInterval: 1000,
      bufferingStrategy: BufferingStrategyType.DEPENDING_ON_MEMORY,
      showNotificationControls: showMediaControls,
      // debug: {enable: true, thread: false},
      onError: handleVideoError,
      resizeMode,
      selectedAudioTrack,
      onAudioTracks: handleAudioTracks,
      selectedTextTrack: replayWindow && selectedTextTrackIndex === 1000 && replayTrack !== undefined
        ? {type: SelectedTrackType.INDEX, value: replayTrack}
        : selectedTextTrack,
      onTextTracks: handleTextTracks,
      onVideoTracks: handleVideoTracks,
      selectedVideoTrack,
      style: {flex: 1, zIndex: 100},
      controlAnimationTiming: 350,
      useAnimations: useSharedControlAnimations,
      controlTimeoutDelay: 10000,
      hideAllControlls:
        isTV || isPlayerLocked || showSettings || showEpisodeSidebar || showChaptersDrawer || showPlaybackDetailsModal,
      onSeekSnap: handleSeekSnap,
      onUserSeek: handleUserSeek,
      onEnd: handleVideoEnd,
      onSeek: handleVideoSeek,
      onPause: handleVideoPause,
      onPlay: handleVideoPlay,
      ...(isTV
        ? {
            paused: isPaused,
          }
        : {}),
    }),
    [
      isPlayerLocked,
      showSettings,
      showEpisodeSidebar,
      showChaptersDrawer,
      showPlaybackDetailsModal,
      externalSubs,
      selectedStream.link,
      selectedStream.type,
      selectedStream.headers,
      selectedStream.drm,
      activeEpisode?.title,
      handleProgressWithTime,
      replayProgress,
      replayWindow,
      replayTrack,
      selectedTextTrackIndex,
      combinedSkips,
      chapters,
      openChaptersDrawer,
      handleVideoLoadCallback,
      playbackRate,
      subtitleDelayMs,
      subtitleStyle,
      audioDelayMs,
      primary,
      navigation,
      handleShowControls,
      handleHideControls,
      isPaused,
      showMediaControls,
      handleVideoError,
      resizeMode,
      selectedAudioTrack,
      handleAudioTracks,
      selectedTextTrack,
      handleTextTracks,
      handleVideoTracks,
      selectedVideoTrack,
      handleSeekSnap,
      handleUserSeek,
      handleVideoEnd,
      handleVideoSeek,
      handleVideoPause,
      handleVideoPlay,
      processedStreamUrl,
      torrentStartMs,
      reloadStartMs,
      enableSwipeGesture,
      enableHorizontalSwipeSeek,
      horizontalSwipeSeekSeconds,
      options.dialogue,
      options.night,
      hideSeekButtons,
      videoPlayerShowControls,
      useSharedControlAnimations,
      forwardBufferMB,
      backBufferMB,
    ],
  );

  const handleSettingsMenuFocus = useCallback(
    () => setSettingsCloseFocused(false),
    [],
  );
  const handleSelectMenuStream = useCallback(
    async (stream: Stream) => {
      if (isTorrentStream(stream) && !settingsStorage.isTorrentEnabled()) {
        const allowed = await ensureTorrentEnabled('play');
        if (!allowed) return;
      }
      setSelectedStream(stream);
      appliedPersistedLocalVideoRef.current = true;
      if (activeEpisodeKey) clearLocalVideoAssociation(activeEpisodeKey);
      setShowSettings(false);
      playerRef.current?.resume();
    },
    [setSelectedStream, activeEpisodeKey, clearLocalVideoAssociation],
  );
  useEffect(()=>vegaCastService.setServerSelector((server,position)=>{
    if(useRemoteStore.getState().connectedDevice?.type!=='vega-cast')throw new Error('Vega Cast is not connected');
    const stream=streamData?.find((item:any)=>item.link===server.id||item.link===server.link);
    if(!stream)throw new Error('This server is no longer available');
    if(isTorrentStream(stream)&&!settingsStorage.isTorrentEnabled()){
      void ensureTorrentEnabled('play').then(allowed=>{
        if(!allowed)return;
        videoPositionRef.current={...videoPositionRef.current,position};hasProgressRef.current=true;
        remoteCastPositionRef.current=position;
        setSelectedStream(stream);appliedPersistedLocalVideoRef.current=true;
        if(activeEpisodeKey)clearLocalVideoAssociation(activeEpisodeKey);
      });
      return;
    }
    videoPositionRef.current={...videoPositionRef.current,position};hasProgressRef.current=true;
    remoteCastPositionRef.current=position;
    setSelectedStream(stream);appliedPersistedLocalVideoRef.current=true;
    if(activeEpisodeKey)clearLocalVideoAssociation(activeEpisodeKey);
  }),[streamData,setSelectedStream,activeEpisodeKey,clearLocalVideoAssociation,videoPositionRef,hasProgressRef]);
  const handleSelectMenuQuality = useCallback(
    (index: number) => {
      if (index === 1000) {
        setSelectedVideoTrack({type: SelectedVideoTrackType.AUTO, value: ''});
      } else {
        const track = videoTracks[index];
        if (!track) return;
        if (typeof track.index === 'number' && track.index >= 0) {
          setSelectedVideoTrack({
            type: SelectedVideoTrackType.INDEX,
            value: String(track.index),
          });
        } else if (track.height) {
          setSelectedVideoTrack({
            type: SelectedVideoTrackType.RESOLUTION,
            value: String(track.height),
          });
        }
      }
      setSelectedQualityIndex(index);
    },
    [videoTracks, setSelectedVideoTrack, setSelectedQualityIndex],
  );

  const handleControlHaptic = useCallback(() => {
    if (!isTV && settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectTick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  }, []);
  const openControlEditor = useCallback(() => {
    handleControlHaptic();
    setShowSettings(false);
    setEditorControls(toolbarControlsRef.current);
    setShowMoreControls(false);
    setEditingControls(true);
  }, [handleControlHaptic]);
  const closeControlEditor = useCallback(() => {
    setEditingControls(false);
    setShowControls(true);
  }, []);
  const saveControlLayout = useCallback(
    (layout: PlayerControlLayout, hidden: PlayerControlId[], appearance: PlayerControlStyle, ambient?: {enabled: boolean; intensity: number; spread: number; responseMs: number}, subtitle?: SubtitleQuickStyle) => {
      if (subtitle) {
        settingsStorage.setSubtitleFontSize(subtitle.fontSize);
        settingsStorage.setSubtitleTextOpacity(subtitle.textOpacity);
        settingsStorage.setSubtitleOpacity(subtitle.opacity);
        settingsStorage.setSubtitleBottomPadding(subtitle.paddingBottom);
        setSubtitleStyle(readSubtitleStyle());
      }
      if (ambient) {
        settingsStorage.setAmbientVideoEnabled(ambient.enabled);
        settingsStorage.setAmbientIntensity(ambient.intensity);
        settingsStorage.setAmbientSpread(ambient.spread);
        settingsStorage.setAmbientResponseMs(ambient.responseMs);
      }
      settingsStorage.setPlayerControlLayout(layout);
      settingsStorage.setHiddenPlayerControls(hidden);
      setHiddenControls(hidden);
      setControlLayout(layout);
      settingsStorage.setPlayerControlStyle(appearance);
      setControlStyle(current => ({
        ...appearance,
        outlineOpacity: current.outlineOpacity,
      }));
    },
    [],
  );
  const openToolbarTab = (
    tab: 'audio' | 'subtitle' | 'speed' | 'server' | 'sleep',
  ) => {
    setShowMoreControls(false);
    setActiveTab(tab);
    setShowSettings(true);
  };
  const changeVideoDecoder = async () => {
    if (decoderSwitchBusyRef.current) return;
    const tag = findNodeHandle(nativeVideoViewRef.current);
    if (!tag || !NativeModules.VideoDecoder) return;
    decoderSwitchBusyRef.current = true;
    decoderRestartRef.current = true;
    handleControlHaptic();
    setShowControls(true);
    try {
      const next = decoderMode === 'hardware' ? 'software' : 'hardware';
      manualDecoderModeRef.current = next;
      setToast(`Switching to ${next === 'software' ? 'software' : 'hardware'} decoder`, 1500);
      const status = await NativeModules.VideoDecoder.setMode(tag, next);
      if (status?.restarting) {
        setPlaybackError(null);
      } else {
        decoderRestartRef.current = false;
        if (status?.mode !== next) setToast('Selected decoder unavailable. Keeping the current decoder.', 2500);
        manualDecoderModeRef.current = null;
      }
      setDecoderMode(status?.mode === 'software' ? 'software' : 'hardware');
    } catch (error) {
      manualDecoderModeRef.current = null;
      decoderRestartRef.current = false;
      setToast(error instanceof Error ? error.message : 'Could not change the video decoder', 2500);
    } finally { decoderSwitchBusyRef.current = false; }
  };
  const toolbarControls: PlayerControl[] = [
    {
      id: 'decoder', title: 'Video decoder', icon: 'memory',
      iconText: decoderMode === 'hardware' ? 'HW' : 'SW',
      label: 'Decoder',
      shortLabel: 'Decoder',
      visible: Platform.OS === 'android', onPress: changeVideoDecoder,
    },
    {
      id: 'dialogue',
      title: 'Dialogue boost',
      icon: options.dialogue ? 'account-voice' : 'account-voice-off',
      label: options.dialogue ? 'On' : 'Off',
      shortLabel: options.dialogue ? 'On' : 'Off',
      visible: Platform.OS === 'android',
      onPress: () => {
        handleControlHaptic();
        setOptions(current => {
          const next = {...current, dialogue: !current.dialogue};
          saveValue('player-options', {...readOptions(), dialogue: next.dialogue});
          setToast(
            `Dialogue boost: ${next.dialogue ? 'On' : 'Off'}`,
            1500,
          );
          return next;
        });
        setShowControls(true);
      },
    },
    {
      id: 'reduceLoud',
      title: 'Stable volume',
      icon: options.night ? 'volume-equal' : 'volume-high',
      label: options.night ? 'On' : 'Off',
      shortLabel: options.night ? 'On' : 'Off',
      visible: Platform.OS === 'android',
      onPress: () => {
        handleControlHaptic();
        setOptions(current => {
          const next = {...current, night: !current.night};
          saveValue('player-options', {...readOptions(), night: next.night});
          setToast(
            `Stable volume: ${next.night ? 'On' : 'Off'}`,
            1500,
          );
          return next;
        });
        setShowControls(true);
      },
    },
    {
      id: 'sleep',
      title: 'Sleep timer',
      label:
        sleepTimer.option === 'off'
          ? 'Sleep'
          : sleepTimer.option === 'episode'
            ? 'Ep end'
            : `${sleepMinutesLeft ?? sleepTimer.option}m`,
      icon: 'power-sleep',
      visible: showSleepTimer,
      onPress: () => openToolbarTab('sleep'),
    },
    {
      id: 'lock',
      title: 'Lock player',
      label: 'Lock',
      icon: 'lock-open-outline',
      visible: !isTV,
      onPress: togglePlayerLock,
    },
    {
      id: 'cast',
      title: 'Cast video',
      label: 'Cast',
      icon: 'cast',
      visible: !isTV && canCastStream,
      onPress: () => {
        flushProgress();
        setCastRequested(true);
      },
    },
    {
      id: 'audio',
      title: 'Audio',
      label: languageLabel(audioTracks[selectedAudioTrackIndex]?.language, 'Auto'),
      shortLabel: shortLanguageLabel(audioTracks[selectedAudioTrackIndex]?.language, 'Auto'),
      icon: 'waveform',
      visible: true,
      onPress: () => openToolbarTab('audio'),
    },
    {
      id: 'subtitle',
      title: 'Subtitles',
      label:
        selectedTextTrackIndex === 1000
          ? 'None'
          : languageLabel(textTracks[selectedTextTrackIndex]?.language, 'None'),
      shortLabel: selectedTextTrackIndex === 1000 ? 'None' : shortLanguageLabel(textTracks[selectedTextTrackIndex]?.language, 'None'),
      icon: 'subtitles-outline',
      visible: true,
      onPress: () => openToolbarTab('subtitle'),
    },
    {
      id: 'speed',
      title: 'Playback speed',
      label: `${playbackRate === 1 ? '1.0' : playbackRate}x`,
      icon: 'speedometer',
      visible: true,
      onPress: () => openToolbarTab('speed'),
    },
    {
      id: 'pip',
      title: 'Picture in picture',
      label: 'PIP',
      icon: 'picture-in-picture-bottom-right-outline',
      visible: !isTV,
      onPress: () => playerRef.current?.enterPictureInPicture(),
    },
    {
      id: 'server',
      title: 'Server and quality',
      label: selectedPlayerQuality.label,
      icon: selectedPlayerQuality.icon,
      materialIcon: true,
      visible: true,
      onPress: () => openToolbarTab('server'),
    },
    {
      id: 'resize',
      title: 'Video fit',
      label:
        resizeMode === ResizeMode.NONE
          ? 'Fit'
          : resizeMode === ResizeMode.COVER
            ? 'Cover'
            : resizeMode === ResizeMode.STRETCH
              ? 'Stretch'
              : 'Contain',
      icon: 'fit-to-screen-outline',
      visible: true,
      onPress: handleResizeMode,
    },
    {
      id: 'rotate',
      title: playerIsPortrait ? 'Rotate to landscape' : 'Rotate to portrait',
      label: 'Rotate',
      icon: 'screen-rotation',
      visible: !isTV,
      onPress: () => {
        const next = playerIsPortrait ? 'landscape' : 'portrait_up';
        settingsStorage.setPlayerManualOrientation(next);
        setManualOrientation(next);
        setShowControls(true);
      },
    },
    {
      id: 'episodes',
      title: 'Episodes',
      label: 'Episodes',
      icon: 'playlist-play',
      visible: hasMultipleEpisodes,
      onPress: () => setShowEpisodeSidebar(true),
    },
    {
      id: 'next',
      title: 'Next episode',
      label: 'Next',
      icon: 'skip-next-outline',
      visible:
        hasNextEpisode &&
        hasProgressRef.current &&
        videoPositionRef.current.duration > 0 &&
        videoPositionRef.current.position / videoPositionRef.current.duration > 0.8,
      onPress: handleNextEpisode,
    },
    {
      id: 'settings', title: 'Settings', label: 'Settings', icon: 'cog-outline',
      visible: true, onPress: () => setShowMoreControls(true),
    },
  ];
  for (const control of toolbarControls) {
    control.visible = control.visible && (control.id === 'settings' || !hiddenControls.includes(control.id));
  }
  const moreControls = fittedControlLayout.more.map(id => toolbarControls.find(control => control.id === id)).filter((control): control is PlayerControl => Boolean(control?.visible));
  const settingsControl = toolbarControls.find(control => control.id === 'settings')!;
  settingsControl.visible =
    moreControls.length > 0 ||
    (options.replay && !playbackWindow.isLive) ||
    (isTV && chapters.length > 0);
  toolbarControlsRef.current = toolbarControls;
  const toolbarHeaderInset = toolbarWidth + LANDSCAPE_TOOLBAR_RIGHT + TITLE_TOOLBAR_GAP;

  const subtitleControlsVisible = showControls && !isCasting && !isPlayerLocked &&
    !showSettings && !showEpisodeSidebar && !showChaptersDrawer && !editingControls;
  const showTVPlaybackSurface =
    isTV &&
    !isCasting &&
    !streamLoading &&
    !isPlayerLocked &&
    !showSettings &&
    !showEpisodeSidebar &&
    !showChaptersDrawer;
  const tvSurfaceActive = !showControls && !autoNextVisible;
  const playbackSubtitleStyle = useMemo(() => ({
    ...subtitleStyle,
    paddingBottom: subtitleControlsVisible
      ? Math.max(subtitleStyle.paddingBottom, Math.ceil(10 + bottomControlHeight + 40 * controlStyle.scale))
      : subtitleStyle.paddingBottom,
  }), [subtitleStyle, subtitleControlsVisible, bottomControlHeight, controlStyle.scale]);


  // Ask for a local file before touching the network.
  if (localDecision === 'pending') {
    return wrapPlayerTheme(
      <SafeAreaView
        edges={{right: 'off', top: 'off', left: 'off', bottom: 'off'}}
        className="bg-black flex-1 justify-center items-center">
        <SystemBars hidden={true} />
        {/* Same back arrow as the main player's top-left control */}
        <SafeAreaView
          style={{position: 'absolute', top: 0, left: 0, padding: 8}}>
          <Back
            showControls={true}
            onBack={() => {
              exitFullScreen();
              navigation.goBack();
            }}
          />
        </SafeAreaView>
        <View className="w-full max-w-md px-6 items-center">
          <MaterialIcons name="folder-open" size={44} color={primary} />
          <Text className="text-white text-xl font-bold mt-3 text-center">
            Play a file from this device?
          </Text>
          <Text
            className="text-white/70 text-sm mt-1 mb-6 text-center"
            numberOfLines={2}>
            {activeEpisode?.title || route.params?.primaryTitle}
          </Text>
          <Pressable
            onPress={handleSelectLocalVideo}
            android_ripple={{color: 'rgba(255,255,255,0.2)'}}
            style={{
              backgroundColor: primary,
              borderRadius: 24,
              paddingHorizontal: 24,
              paddingVertical: 12,
              width: '100%',
              alignItems: 'center',
            }}>
            <Text
              className="font-bold text-base"
              style={{color: readableOnColor(primary)}}>
              Choose local file
            </Text>
          </Pressable>
          <Pressable
            onPress={markStreamsOnline}
            android_ripple={{color: 'rgba(255,255,255,0.2)'}}
            style={{
              borderColor: 'rgba(255,255,255,0.4)',
              borderWidth: 1,
              borderRadius: 24,
              paddingHorizontal: 24,
              paddingVertical: 12,
              width: '100%',
              alignItems: 'center',
              marginTop: 12,
            }}>
            <Text className="text-white font-semibold text-base">
              No, stream online
            </Text>
          </Pressable>
        </View>
      </SafeAreaView>,
    );
  }

  // Show loading state
  if (
    streamLoading &&
    !isRemoteActive &&
    !isCasting &&
    !isLocalOrDownloadedStream
  ) {
    return wrapPlayerTheme(
      <SafeAreaView
        edges={{right: 'off', top: 'off', left: 'off', bottom: 'off'}}
        className="bg-black flex-1 justify-center items-center">
        <SystemBars hidden={true} />
        {/* create ripple effect */}
        <TouchableNativeFeedback
          background={TouchableNativeFeedback.Ripple(
            'rgba(255,255,255,0.15)',
            false, // ripple shows at tap location
          )}>
          <View className="w-full h-full justify-center items-center">
            <View className="justify-center items-center">
              <View className="mb-2">
                <AnimatedHourglass sandColor={hourglassSandColor} />
              </View>
              <Text className="text-white text-lg mt-4">Loading stream...</Text>
            </View>
          </View>
        </TouchableNativeFeedback>
      </SafeAreaView>,
    );
  }

  // Show error state
  if (
    streamError &&
    streamData.length === 0 &&
    !isRemoteActive &&
    !isCasting &&
    !isLocalOrDownloadedStream
  ) {
    return wrapPlayerTheme(
      <SafeAreaView className="bg-black flex-1 justify-center items-center">
        <SystemBars hidden={true} />
        <Text className="text-red-500 text-lg text-center mb-4">
          Failed to load stream. Please try again.
        </Text>
        <TVFocusable
          hasTVPreferredFocus={true}
          focusBorderColor="#ffffff"
          focusScale={1.08}
          borderRadius={12}
          style={{
            backgroundColor: '#DC2626',
            paddingHorizontal: 24,
            paddingVertical: 12,
            borderRadius: 12,
          }}
          onPress={() => {
            exitFullScreen();
            navigation.goBack();
          }}>
          <Text style={{color: '#ffffff', fontWeight: 'bold', fontSize: 16}}>
            Go Back
          </Text>
        </TVFocusable>
      </SafeAreaView>,
    );
  }

  const portraitPlayback = playerIsPortrait && !isRemoteActive;
  const currentStreamIndex = Array.isArray(streamData)
    ? streamData.findIndex(
        (s: any) =>
          s === selectedStream || (s?.link && s.link === selectedStream?.link),
      )
    : -1;
  const hasNextServer =
    !playbackError?.exhaustedServers &&
    !route.params.localContent &&
    Array.isArray(streamData) &&
    streamData.length > 0 &&
    (selectedStream?.type === 'local'
      ? true
      : currentStreamIndex >= 0
        ? currentStreamIndex < streamData.length - 1
        : streamData.length > 1);
  const showPlayerSettings = !isCasting && !streamLoading && !isPlayerLocked && showSettings;
  const playbackReportInput = {
    version: require('../../../package.json').version,
    info: videoInfoRef.current?.uri === playbackUri ? videoInfoRef.current : undefined,
    server: selectedStream.server,
    audio: languageLabel(audioTracks.find(track => track.index === selectedAudioTrackIndex)?.language),
    error: playbackError,
  };
  const report = () => playbackReport(playbackReportInput);
  const shareReport = (message: string) => {
    void Share.share({message}).catch(() => Toast.show('Could not share playback report', Toast.SHORT));
  };
  const showPlaybackDetails = () => {
    setShowSettings(false);
    setShowPlaybackDetailsModal(true);
  };
  const recoveryLabels = playbackError ? serverLabels(streamData ?? []) : [];
  const actionBottom = isTV && showControls
    ? Math.max(95, tvTimelineInset + 12)
    : portraitPlayback
    ? Math.max(95, Math.ceil(10 + bottomControlHeight + 40 * controlStyle.scale))
    : 95;
  const compactSettingsTab = activeTab === 'speed' || activeTab === 'sleep';
  return wrapPlayerTheme(
    <PlayerViewport portrait={portraitPlayback}>
      {trackingDialog}
      <SystemBars hidden={{statusBar: !isRemoteActive, navigationBar: !isRemoteActive && isFullScreen}} />

      {/* Local or Remote player */}
      {isRemoteActive ? (
        <RemotePlayerScreen
          savedSubtitles={savedSubtitles}
          onAddSavedSubtitle={saveSubtitle}
          onRemoveSavedSubtitle={removeSavedSubtitle}
          title={route.params?.primaryTitle}
          subtitle={activeEpisode?.title || route.params?.secondaryTitle}
          poster={route.params?.poster?.poster}
          backdrop={route.params?.poster?.background}
          onBack={() => {
            // Opened from the cast button with nothing connected: back returns to
            // the local player instead of leaving.
            if (
              castRequested &&
              !connectedRemoteDevice &&
              !remoteMediaClient &&
              !(route.params as any)?.alwaysCast &&
              !settingsStorage.isAlwaysCastMode()
            ) {
              setCastRequested(false);
              return;
            }
            navigation.goBack();
          }}
          preparingText={
            streamLoading
              ? 'Finding servers…'
              : isResolvingStream
                ? 'Preparing stream…'
                : null
          }
          detailText={torrentCastDetail}
          episodes={route.params?.episodeList}
          activeEpisodeIndex={activeEpisode ? currentEpisodeIndex : undefined}
          onSelectEpisode={index => {
            if (index !== currentEpisodeIndex && route.params.episodeList?.[index]) {
              selectEpisode(index);
            }
          }}
          onSelectServer={async server => {
            const matchedStream = streamData?.find(
              (s: any) => s.link === server.id || s.link === server.link,
            );
            if (matchedStream) {
              if (
                isTorrentStream(matchedStream) &&
                !settingsStorage.isTorrentEnabled()
              ) {
                const allowed = await ensureTorrentEnabled('play');
                if (!allowed) return;
              }
              setSelectedStream(matchedStream);
              appliedPersistedLocalVideoRef.current = true;
              if (activeEpisodeKey) {
                clearLocalVideoAssociation(activeEpisodeKey);
              }
            }
          }}
          onSelectAudio={track => {
            remotePlaybackManager
              .switchAudioTrack(track)
              .then(() => {
                setSelectedAudioTrackIndex(track.index);
                setSelectedAudioTrack({
                  type: SelectedTrackType.INDEX,
                  value: String(track.index),
                });
              })
              .catch((error: Error) => {
                if (isRemotePlaybackCanceled(error)) return;
                setToast(error.message || 'Unable to switch audio track', 4000);
              });
          }}
          onSelectSubtitle={sub => {
            remotePlaybackManager
              .setActiveSubtitleTrack(sub?.id)
              .then(() => {
                if (!sub) {
                  setSelectedTextTrackIndex(1000);
                  setSelectedTextTrack({
                    type: SelectedTrackType.INDEX,
                    value: '1000',
                  });
                }
              })
              .catch((error: Error) => {
                if (isRemotePlaybackCanceled(error)) return;
                setToast(
                  error.message || 'Unable to switch subtitle track',
                  4000,
                );
              });
          }}
          onSelectQuality={q => {
            const sourceUrl = /^(https?:|content:|file:|\/)/i.test(q.id)
              ? q.id
              : undefined;
            remotePlaybackManager
              .switchQuality(q, sourceUrl)
              .catch((error: Error) => {
                if (isRemotePlaybackCanceled(error)) return;
                setToast(
                  error.message || 'Unable to change remote quality',
                  4000,
                );
              });
          }}
          skipIntervals={combinedSkips}
          onSkipPress={handleRemoteSkip}
        />
      ) : processedStreamUrl && processedForLinkRef.current === selectedStream.link ? (
        <VideoPlayer
          key={currentEpisodeIndex}
          {...videoPlayerProps}
          controlAppearance={controlStyle}
          subtitleStyle={playbackSubtitleStyle}
          nativeVideoViewRef={nativeVideoViewRef}
          headerStatus={torrentHeaderStatus}
          headerRightInset={portraitPlayback ? 0 : toolbarHeaderInset}
          onHeaderLayout={portraitPlayback ? measurePortraitHeader : undefined}
          playbackSuspended={editingControls}
          controlScale={controlStyle.scale}
          seekbarScale={controlStyle.seekbarScale}
          ambientVideoSize={loadedVideoSize}
          ambientDisabled={isCasting}
        />
      ) : (
        <View className="flex-1 justify-center items-center">
          <View>
            <AnimatedHourglass sandColor={hourglassSandColor} />
          </View>
          {isTV ? (
            <TVFocusPressable
              hasTVPreferredFocus={!showSettings}
              focusRadius={16}
              accessibilityRole="button"
              accessibilityLabel={selectedStream?.server ? `Change server (${formatP2pText(selectedStream.server)})` : 'Change server'}
              style={{
                marginTop: 24,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingHorizontal: 16,
                paddingVertical: 10,
                borderRadius: 16,
                backgroundColor: 'rgba(255,255,255,0.08)',
              }}
              onPress={() => {
                setActiveTab('server');
                setShowSettings(true);
              }}>
              <MaterialIcons
                name={selectedPlayerQuality.icon}
                size={24}
                color="white"
              />
              <Text className="text-white text-sm capitalize opacity-80">
                {formatP2pText(selectedStream?.server || 'Change server')}
              </Text>
            </TVFocusPressable>
          ) : (
            <TouchableOpacity
              className="mt-6 flex-row items-center gap-2 px-4 py-2"
              onPress={() => {
                setActiveTab('server');
                setShowSettings(true);
              }}>
              <MaterialIcons
                name={selectedPlayerQuality.icon}
                size={24}
                color="white"
              />
              <Text className="text-white text-sm capitalize opacity-80">
                {formatP2pText(selectedStream?.server || 'Change server')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {showTVPlaybackSurface && (
        <>
          <Pressable
            ref={videoSurfaceTVRef}
            accessibilityRole="button"
            accessibilityLabel="Video. Select to show controls. Left and right skip ten seconds."
            hasTVPreferredFocus={tvSurfaceActive}
            focusable={tvSurfaceActive}
            isTVSelectable={tvSurfaceActive}
            pointerEvents={tvSurfaceActive ? 'auto' : 'none'}
            onPress={showTVControls}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              right: 0,
              zIndex: 40,
              display: tvSurfaceActive ? 'flex' : 'none',
            }}
          />
          <TVFocusPressable
            ref={playPauseTVRef}
            focusRadius={40 * controlStyle.scale}
            focusWidth={3}
            onLayout={() =>
              setPlayPauseTVHandle(findNodeHandle(playPauseTVRef.current))
            }
            nextFocusLeft={playPauseTVHandle ?? undefined}
            nextFocusRight={playPauseTVHandle ?? undefined}
            nextFocusUp={topControlTVHandle ?? undefined}
            nextFocusDown={timelineFocusHandle ?? undefined}
            accessibilityRole="button"
            accessibilityLabel={isPaused ? 'Play video' : 'Pause video'}
            hasTVPreferredFocus={showControls}
            pointerEvents={showControls ? 'auto' : 'none'}
            {...getTVFocusProps('play_pause')}
            onPress={() => setIsPaused(previous => !previous)}
            style={[
              {
                position: 'absolute',
                alignSelf: 'center',
                top: '40%',
                width: 72 * controlStyle.scale,
                height: 72 * controlStyle.scale,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 40 * controlStyle.scale,
                borderWidth: 3,
                borderColor: 'transparent',
                backgroundColor: 'rgba(0,0,0,0.45)',
                opacity: controlStyle.controlOpacity,
                zIndex: 65,
              },
              !showControls && {display: 'none'},
            ]}>
            <MaterialIcons
              name={isPaused ? 'play-arrow' : 'pause'}
              size={44 * controlStyle.scale}
              color="white"
            />
          </TVFocusPressable>
          <TVPlayerTimeline
            visible={showControls}
            clock={clock}
            window={playbackWindow}
            scrubPosition={scrubPosition}
            showTimeRemaining={showTimeRemaining}
            appearance={controlStyle}
            primary={primary}
            handle={timelineFocusHandle}
            onHandle={setTimelineFocusHandle}
            onTopInset={setTVTimelineInset}
            nextUp={playPauseTVHandle}
            nextDown={bottomControlTVHandle}
            focusProps={getTVFocusProps('timeline')}
            onPress={handleTimelinePress}
            chapters={chapters}
          />
        </>
      )}

      {/* Full-screen overlay to detect taps when locked */}
      {!isCasting && isPlayerLocked && (
        <TouchableOpacity
          activeOpacity={1}
          onPress={handleLockedScreenTap}
          className="absolute top-0 left-0 right-0 bottom-0 z-40 bg-transparent"
        />
      )}

      {/* Configurable toolbar controls. Drag handlers exist only in the editor. */}
      {!isCasting && (
        <LockAnimatedView
          style={[{right: LANDSCAPE_TOOLBAR_RIGHT}, isPlayerLocked ? lockButtonStyle : [controlsTopStyle, controlsOpacityStyle],
            portraitPlayback && !isPlayerLocked && {top: portraitToolbarTop, right: 12},
            (streamLoading || editingControls) && {display: 'none'}]}
          className="absolute top-3 z-50"
          pointerEvents={!streamLoading && !editingControls && (isPlayerLocked ? showUnlockButton : showControls) && !showSettings && !showEpisodeSidebar && !showChaptersDrawer ? 'box-none' : 'none'}>
          {isPlayerLocked && (
            <TouchableOpacity onPress={togglePlayerLock} accessibilityRole="button" accessibilityLabel="Unlock player" className="p-2 items-center justify-center rounded-full">
              <MaterialCommunityIcons name="lock-outline" color={controlIconColor} size={24 * controlStyle.scale} />
            </TouchableOpacity>
          )}
            <View onLayout={measureToolbar} style={{flexDirection: 'row', alignItems: 'center', display: isPlayerLocked ? 'none' : 'flex'}}>
              {playbackWindow.isLive && (
                <TVFocusPressable
                  {...getTVFocusProps('live')}
                  disabled={!playbackWindow.canSeek}
                  accessibilityRole={playbackWindow.canSeek ? 'button' : 'text'}
                  accessibilityLabel={playbackWindow.canSeek ? 'Live stream. Go Live' : 'Live stream'}
                  onPress={() => {
                    const window = playbackWindowRef.current;
                    if (!window.canSeek) return;
                    playerRef.current?.seek(window.liveEdge);
                    setIsPaused(false);
                    setShowControls(true);
                  }}
                  style={{...topControlPillStyle(controlStyle.scale), paddingHorizontal: 16,
                    marginRight: 20 * controlStyle.scale,
                    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                    backgroundColor: `rgba(0,0,0,${controlStyle.backgroundOpacity})`,
                    ...getControlPillOutline(controlStyle.outlineOpacity ?? 0)}}>
                  <View style={{width: 6 * controlStyle.scale, height: 6 * controlStyle.scale,
                    borderRadius: 3 * controlStyle.scale, backgroundColor: '#ef4444', marginRight: 5 * controlStyle.scale,
                    opacity: controlStyle.controlOpacity}} />
                  <Text allowFontScaling={false} style={{color: '#fff', fontSize: 12 * controlStyle.scale,
                    lineHeight: 16 * controlStyle.scale, includeFontPadding: false, fontWeight: '700',
                    opacity: controlStyle.controlOpacity}}>LIVE</Text>
                </TVFocusPressable>
              )}
              <HdrBadge videoView={nativeVideoViewRef} source={String(videoPlayerProps.source?.uri || '')}
                suspended={streamLoading || editingControls || isPlayerLocked || !showControls} scale={controlStyle.scale}
                backgroundOpacity={controlStyle.backgroundOpacity} controlOpacity={controlStyle.controlOpacity}
                outlineOpacity={controlStyle.outlineOpacity}
                onOpenDetails={Platform.OS === 'ios' ? showPlaybackDetails : undefined} onInteract={() => setShowControls(true)} />
            {toolbarControls.some(control => control.visible) ? (
                <PlayerControlBar ids={fittedControlLayout.top} controls={toolbarControls} top
                  nextFocusDown={playPauseTVHandle ?? undefined}
                  onEntryHandle={setTopControlTVHandle}
                  onEdit={openControlEditor} appearance={controlStyle} getTVFocusProps={getTVFocusProps} />
            ) : (
              <EditControlsButton {...getTVFocusProps('edit_controls')} accessibilityRole="button" accessibilityLabel="Edit player controls" onPress={openControlEditor}
                className="p-2 items-center justify-center rounded-full">
                <MaterialCommunityIcons name="tune" size={24 * controlStyle.scale} color={controlIconColor} />
              </EditControlsButton>
            )}
            </View>
        </LockAnimatedView>
      )}
      {!isCasting && !isPlayerLocked && !showSettings && !showEpisodeSidebar && !showChaptersDrawer && !editingControls && (
        <NativeAnimated.View pointerEvents={showControls ? 'auto' : 'none'}
          onLayout={event => setBottomControlHeight(event.nativeEvent.layout.height)}
          style={[controlsStyle, {left: portraitPlayback ? 8 : '10%', right: portraitPlayback ? 8 : '10%', bottom: 10}]} className="absolute">
          <PlayerBottomControlBar left={fittedControlLayout.bottom} right={fittedControlLayout.bottomRight} controls={toolbarControls}
            nextFocusUp={timelineFocusHandle ?? undefined}
            onEntryHandle={setBottomControlTVHandle}
            onEdit={openControlEditor} appearance={controlStyle} getTVFocusProps={getTVFocusProps} />
        </NativeAnimated.View>
      )}
      {showMoreControls && !editingControls && (
        <PlayerMoreMenu controls={moreControls} appearance={controlStyle} color={primary} onClose={() => {setShowMoreControls(false); setShowControls(true);}}>
          <PlaybackOptions
            color={primary}
            replay={options.replay && !playbackWindow.isLive ? replayLastTenSeconds : undefined}
            chapterCount={isTV ? chapters.length : 0}
            openChapters={isTV && chapters.length > 0 ? openChaptersDrawer : undefined}
          />
        </PlayerMoreMenu>
      )}
      {undoSeek && options.undo && !isPlayerLocked && !isCasting && !streamLoading &&
        !showSettings && !showEpisodeSidebar && !showChaptersDrawer && !editingControls && (
          <View style={{position: 'absolute', left: 24, bottom: actionBottom, zIndex: 70}}>
            <SkipButton
              focusable
              label={`↶ Back to ${timestamp(undoSeek.position)}`}
              focusColor={primary}
              onPress={() => {
                playerRef.current?.seek(undoSeek.position);
                setUndoSeek(null);
              }}
            />
          </View>
      )}
      {editingControls && (
        <PlayerControlEditor layout={controlLayout} controls={editorControls} color={primary} hiddenControls={hiddenControls} appearance={controlStyle}
          onHaptic={handleControlHaptic}
          onClose={closeControlEditor} onSave={saveControlLayout} />
      )}

      {/* Floating Skip Button (Intro/Outro/Recap) */}
      {activeSkip && !isCasting && !streamLoading && !isPlayerLocked && (
        <NativeAnimated.View
          pointerEvents={showControls ? 'auto' : 'none'}
          style={[
            controlsOpacityStyle,
            {
              position: 'absolute',
              bottom: actionBottom,
              right: 28,
              zIndex: 65,
            },
          ]}>
          <SkipButton
            label={
              activeSkip.title
                ? activeSkip.title.toLowerCase().startsWith('skip')
                  ? activeSkip.title
                  : `Skip ${activeSkip.title}`
                : 'Skip Intro'
            }
            focusColor={colors.primary}
            opacity={controlStyle.controlOpacity}
            // The button fades out with the controls. On TV it must not
            // stay focusable while invisible.
            focusable={!isTV || showControls}
            onPress={handleSkip}
          />
        </NativeAnimated.View>
      )}

      {autoNextVisible && !isCasting && !streamLoading && (
        <View style={{position: 'absolute', bottom: actionBottom, right: 28, zIndex: 70}}>
          <AutoNextOverlay
            seconds={AUTO_NEXT_COUNTDOWN_SECONDS}
            focusColor={primary}
            focusBorderColor={tvFocusBorderColor}
            onPlayNow={() => {
              setAutoNextVisible(false);
              handleNextEpisode();
            }}
            onCancel={() => setAutoNextVisible(false)}
          />
        </View>
      )}

      {/* Toast message */}
      {(toastMounted || showToast) && Boolean(toastMessage) && (
        <Animated.View
          style={isLowMemoryTV ? undefined : toastStyle}
          pointerEvents="none"
          className="absolute w-full top-12 justify-center items-center px-4">
          <View
            style={{
              backgroundColor: 'rgba(24, 26, 34, 0.56)',
              borderColor: 'rgba(255, 255, 255, 0.24)',
              borderWidth: 1,
              borderRadius: 999,
              paddingHorizontal: 16,
              paddingVertical: 8,
              overflow: 'hidden',
            }}>
            {!isTV && (
              <BlurView
                pointerEvents="none"
                style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
                tint="systemChromeMaterialDark"
                intensity={44}
                blurMethod="dimezisBlurViewSdk31Plus"
              />
            )}
            <Text className="text-white text-sm font-semibold">
              {toastMessage}
            </Text>
          </View>
        </Animated.View>
      )}

      {/* Settings Modal */}
      {showPlayerSettings && (
        <PlayerSettingsLayer onClose={() => setShowSettings(false)}>
          <TVFocusGuide
            trapFocusLeft
            trapFocusRight
            trapFocusUp
            trapFocusDown
            style={{flex: 1}}>
            <Pressable
              focusable={false}
              isTVSelectable={false}
              style={{
                flex: 1,
                backgroundColor: 'rgba(0,0,0,0.62)',
                justifyContent: 'flex-end',
                alignItems: 'center',
              }}
              onPress={() => setShowSettings(false)}>
              {/* The sheet slides up while the layer behind it fades in. */}
              <AnimatedPressable
                entering={SlideInDown.duration(isTV ? 220 : 260)}
                focusable={false}
                isTVSelectable={false}
                style={{
                  paddingHorizontal: 14,
                  paddingTop: 10,
                  paddingBottom: 14,
                  width: compactSettingsTab ? 520 : 640,
                  maxWidth: portraitPlayback ? '96%' : '92%',
                  maxHeight: '90%',
                  height: compactSettingsTab ? 250 : portraitPlayback ? Math.min(540, playerHeight * 0.68) : 340,
                  borderTopLeftRadius: 26,
                  borderTopRightRadius: 26,
                  flexDirection: 'column',
                  justifyContent: 'flex-start',
                  alignItems: 'stretch',
                  backgroundColor: 'rgba(18,18,22,0.96)',
                  borderColor: 'rgba(255,255,255,0.12)',
                  borderWidth: 1,
                  borderBottomWidth: 0,
                  shadowColor: '#000',
                  shadowOpacity: 0.5,
                  shadowRadius: 24,
                  elevation: 24,
                }}
                onPress={e => e.stopPropagation()}>
                {!isTV && (
                  <View
                    style={{
                      width: 36,
                      height: 4,
                      borderRadius: 2,
                      backgroundColor: 'rgba(255,255,255,0.22)',
                      alignSelf: 'center',
                      marginBottom: 8,
                    }}
                  />
                )}
                {isTV && (
                  <TVFocusPressable
                    focusRadius={20}
                    focusWidth={2}
                    focusScale={1.12}
                    accessibilityRole="button"
                    accessibilityLabel="Close player settings"
                    focusable
                    isTVSelectable
                    hasTVPreferredFocus={
                      activeTab === 'audio' && audioTracks.length === 0
                    }
                    onPress={() => setShowSettings(false)}
                    onFocus={() => setSettingsCloseFocused(true)}
                    onBlur={() => setSettingsCloseFocused(false)}
                    style={{
                      position: 'absolute',
                      top: 12,
                      right: 12,
                      zIndex: 2,
                      padding: 6,
                      borderRadius: 20,
                      backgroundColor: settingsCloseFocused
                        ? 'rgba(255, 255, 255, 0.16)'
                        : 'rgba(255, 255, 255, 0.08)',
                    }}>
                    <MaterialIcons name="close" size={22} color="white" />
                  </TVFocusPressable>
                )}
                {/* Audio Tab */}
                {activeTab === 'audio' && (
                  <ScrollView style={{flex: 1, width: '100%'}} className="p-1 px-3">
                    <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-center text-white/70">
                      Audio
                    </Text>
                    {supportsPlaybackDelays && <PlayerDelayControl
                      title="Audio delay"
                      icon="av-timer"
                      laterLabel="Sound plays later"
                      earlierLabel="Sound plays earlier"
                      delayMs={audioDelayMs}
                      accentColor={primary}
                      onChange={setAudioDelayMs}
                      onTVFocus={() => setSettingsCloseFocused(false)}
                    />}
                    {audioTracks.length === 0 && (
                      <View className="flex justify-center items-center py-4">
                        <Text className="text-white/70 text-xs">
                          Loading audio tracks...
                        </Text>
                      </View>
                    )}
                    {audioTracks.map((track, i) => (
                      <PlayerMenuRow
                        onTVFocus={() => setSettingsCloseFocused(false)}
                        key={i}
                        ref={
                          i ===
                          (selectedAudioTrackIndex >= 0
                            ? selectedAudioTrackIndex
                            : 0)
                            ? preferredMenuRowRef
                            : undefined
                        }
                        title={languageLabel(track.language, `Audio track ${i + 1}`)}
                        detail={[track.type, track.title]
                          .filter(Boolean)
                          .join(' · ')}
                        selected={selectedAudioTrackIndex === i}
                        hasTVPreferredFocus={
                          selectedAudioTrackIndex === i ||
                          (selectedAudioTrackIndex < 0 && i === 0)
                        }
                        accentColor={primary}
                        icon="multitrack-audio"
                        onPress={() => {
                          setSelectedAudioTrack({
                            type: SelectedTrackType.LANGUAGE,
                            value: track.language,
                          });
                          cacheStorage.setString(
                            'lastAudioTrack',
                            track.language || '',
                          );
                          setSelectedAudioTrackIndex(i);
                          setShowSettings(false);
                        }}
                      />
                    ))}
                  </ScrollView>
                )}

                {/* Subtitle Tab */}
                {activeTab === 'subtitle' && (
                  <View style={{flex: 1, minHeight: 0, width: '100%'}}>
                  <FlashList
                    data={textTracks}
                    ListHeaderComponent={
                      <View>
                        <Text className="mb-2 text-xs font-bold uppercase tracking-wider text-center text-white/70">
                          Subtitles
                        </Text>
                        {subtitleKey ? (
                          <PlayerMenuRow
                            title={route.params.type === 'movie' ? 'Remember subtitles for this movie' : 'Remember subtitles for this series'}
                            detail={subtitlePreference === 'off' ? 'Subtitles off' : subtitlePreference.startsWith('language:') ? subtitlePreference.slice(9) : subtitlePreference ? 'Choose a subtitle language' : 'Use app default'}
                            selected={Boolean(subtitlePreference)}
                            icon="bookmark"
                            accentColor={primary}
                            onTVFocus={() => setSettingsCloseFocused(false)}
                            onPress={() => {
                              const track = textTracks.find(item => item.index === selectedTextTrackIndex);
                              saveSubtitlePreference(subtitlePreference ? '' : selectedTextTrackIndex === 1000 ? 'off' : subtitleLanguagePreference(track?.language));
                            }}
                          />
                        ) : null}
                        {supportsPlaybackDelays && selectedTextTrackIndex !== 1000 ? (
                          <PlayerDelayControl
                            title="Subtitle delay"
                            icon="closed-caption"
                            laterLabel="Text shows later"
                            earlierLabel="Text shows earlier"
                            delayMs={subtitleDelayMs}
                            accentColor={primary}
                            onChange={setSubtitleDelayMs}
                            onTVFocus={() => setSettingsCloseFocused(false)}
                          />
                        ) : null}
                        <PlayerMenuRow
                          onTVFocus={() => setSettingsCloseFocused(false)}
                          ref={
                            selectedTextTrackIndex === 1000
                              ? preferredMenuRowRef
                              : undefined
                          }
                          title="Disabled"
                          selected={selectedTextTrackIndex === 1000}
                          hasTVPreferredFocus={selectedTextTrackIndex === 1000}
                          accentColor={primary}
                          icon="subtitles-off"
                          onPress={() => {
                            setSelectedTextTrack({
                              type: SelectedTrackType.DISABLED,
                            });
                            setSelectedTextTrackIndex(1000);
                            hasSetInitialTextRef.current = true;
                            if (subtitlePreference) saveSubtitlePreference('off');
                            else cacheStorage.setString('lastTextTrack', '');
                            setShowSettings(false);
                          }}
                        />
                      </View>
                    }
                    ListFooterComponent={
                      <>
                        {savedSubtitles.filter(saved => !textTracks.some(track => findSavedSubtitle(track, [saved]))).map(saved => (
                          <RemovableSubtitleRow key={saved.id} title={saved.title}
                            onTVFocus={() => setSettingsCloseFocused(false)}
                            onRemove={() => {void removeSavedSubtitle(saved.id).catch(error => setToast(error.message, 4000));}}>
                            <PlayerMenuRow title={languageLabel(saved.language, 'Unknown')} detail={`${saved.title} · Saved`}
                              icon="subtitles" accentColor={primary} onTVFocus={() => setSettingsCloseFocused(false)}
                              onPress={() => {
                                hasSetInitialTextRef.current = true;
                                if (subtitlePreference) saveSubtitlePreference(subtitleLanguagePreference(saved.language));
                                setSelectedTextTrack({type: SelectedTrackType.TITLE, value: savedSubtitleLabel(saved.id)});
                                setShowSettings(false);
                              }} />
                          </RemovableSubtitleRow>
                        ))}
                        <PlayerMenuRow
                          onTVFocus={() => setSettingsCloseFocused(false)}
                          title="Add external file"
                          accentColor={primary}
                          icon="add"
                          onPress={async () => {
                            try {
                              const res = await DocumentPicker.getDocumentAsync(
                                {
                                  type: [
                                    'text/vtt',
                                    'application/x-subrip',
                                    'text/srt',
                                    'application/ttml+xml',
                                  ],
                                  multiple: false,
                                  copyToCacheDirectory: true,
                                },
                              );

                              if (!res.canceled && res.assets?.[0]) {
                                const asset = res.assets[0];
                                let trackType = asset.mimeType as any;
                                const fileName = (
                                  asset.name || ''
                                ).toLowerCase();
                                if (
                                  !trackType ||
                                  trackType === 'application/octet-stream' ||
                                  trackType === 'text/plain'
                                ) {
                                  if (fileName.endsWith('.vtt')) {
                                    trackType = 'text/vtt';
                                  } else if (
                                    fileName.endsWith('.ttml') ||
                                    fileName.endsWith('.xml') ||
                                    fileName.endsWith('.dfxp')
                                  ) {
                                    trackType = 'application/ttml+xml';
                                  } else {
                                    trackType = 'application/x-subrip';
                                  }
                                }

                                const track = {
                                  type: trackType,
                                  title: asset.name || 'External Subtitle',
                                  language: 'und',
                                  uri: asset.uri,
                                };
                                await saveSubtitle(track, 'file');
                              }
                            } catch (err) {
                              setToast(err instanceof Error ? err.message : 'Could not save subtitle', 4000);
                            }
                          }}
                        />
                        <SearchSubtitles
                          searchQuery={searchQuery}
                          setSearchQuery={setSearchQuery}
                          onAddSubtitle={track => {
                            void saveSubtitle(track, 'search').catch(error => setToast(error.message || 'Could not save subtitle', 4000));
                          }}
                        />
                      </>
                    }
                    renderItem={({item: track}) => {
                      const saved = findSavedSubtitle(track, savedSubtitles);
                      return <RemovableSubtitleRow title={saved?.title || ''}
                        onTVFocus={() => setSettingsCloseFocused(false)}
                        onRemove={saved ? () => {
                          if (selectedTextTrackIndex === track.index) {
                            setSelectedTextTrack({type: SelectedTrackType.DISABLED});
                            setSelectedTextTrackIndex(1000);
                          } else if (selectedTextTrackIndex !== 1000) {
                            const current = textTracks.find(item => item.index === selectedTextTrackIndex);
                            if (current?.title) setSelectedTextTrack({type: SelectedTrackType.TITLE, value: current.title});
                            if (track.index < selectedTextTrackIndex) setSelectedTextTrackIndex(selectedTextTrackIndex - 1);
                          }
                          void removeSavedSubtitle(saved.id).catch(error => setToast(error.message, 4000));
                        } : undefined}>
                      <PlayerMenuRow
                        onTVFocus={() => setSettingsCloseFocused(false)}
                        ref={
                          selectedTextTrackIndex === track.index
                            ? preferredMenuRowRef
                            : undefined
                        }
                        title={languageLabel(track.language, 'Unknown')}
                        detail={[saved ? (saved.origin === 'search' ? 'Saved search' : 'Saved file') : track.type, saved?.title || track.title]
                          .filter(Boolean)
                          .join(' · ')}
                        selected={selectedTextTrackIndex === track.index}
                        hasTVPreferredFocus={
                          selectedTextTrackIndex === track.index
                        }
                        accentColor={primary}
                        icon="subtitles"
                        onPress={() => {
                          setSelectedTextTrack({
                            type: SelectedTrackType.INDEX,
                            value: String(track.index),
                          });
                          setSelectedTextTrackIndex(track.index);
                          hasSetInitialTextRef.current = true;
                          if (subtitlePreference) saveSubtitlePreference(subtitleLanguagePreference(saved?.language || track.language));
                          else cacheStorage.setString('lastTextTrack', track.language || '');
                          setShowSettings(false);
                        }}
                      />
                      </RemovableSubtitleRow>;
                    }}
                  />
                  </View>
                )}

                {/* Server Tab */}
                {activeTab === 'server' && (
                  <View style={{flex: 1, minHeight: 0, width: '100%'}}>
                    {Platform.OS === 'ios' && (
                      <View style={{paddingHorizontal: 10, marginBottom: 4}}>
                        <PlayerMenuRow
                          title="Playback details"
                          icon="info"
                          accentColor={primary}
                          onPress={showPlaybackDetails}
                        />
                      </View>
                    )}
                    <View style={{flex: 1, minHeight: 0, width: '100%'}}>
                      <PlayerSourceMenu
                        streams={streamData}
                        selectedUrl={selectedStream.link}
                        isLocal={selectedStream.type === 'local'}
                        videoTracks={videoTracks}
                        selectedQualityIndex={selectedQualityIndex}
                        activeResolution={selectedPlayerQuality.height ? selectedPlayerQuality.label : undefined}
                        videoLoaded={Boolean(loadedVideoSize)}
                        loading={findingStreams}
                        accentColor={primary}
                        preferredRef={preferredMenuRowRef}
                        getQualityIcon={getQualityIconName}
                        onSelectStream={handleSelectMenuStream}
                        onSelectQuality={handleSelectMenuQuality}
                        onSelectLocal={handleSelectLocalVideo}
                        onTVFocus={handleSettingsMenuFocus}
                        portrait={portraitPlayback}
                      />
                    </View>
                  </View>
                )}

                {/* Speed Tab */}
                {activeTab === 'speed' && (
                  <View style={{flex: 1, minHeight: 0, width: '100%'}}>
                    <PlayerSpeedControl
                      ref={preferredMenuRowRef}
                      value={playbackRate}
                      accentColor={primary}
                      onChange={selectPlaybackRate}
                      onTVFocus={() => setSettingsCloseFocused(false)}
                    />
                  </View>
                )}

                {/* Sleep Tab */}
                {activeTab === 'sleep' && (
                  <View style={{flex: 1, minHeight: 0, width: '100%'}}>
                    <PlayerSleepControl
                      ref={preferredMenuRowRef}
                      timer={sleepTimer}
                      minutesLeft={sleepMinutesLeft}
                      accentColor={primary}
                      onSelect={selectSleepOption}
                      onAdjust={adjustSleepMinutes}
                      onTVFocus={() => setSettingsCloseFocused(false)}
                    />
                  </View>
                )}
              </AnimatedPressable>
            </Pressable>
          </TVFocusGuide>
        </PlayerSettingsLayer>
      )}

      {/* Chapters Drawer */}
      {!isCasting && !streamLoading && !isPlayerLocked && chapters.length > 0 && (
        <ChaptersDrawer
          visible={showChaptersDrawer}
          chapters={chapters}
          currentTime={currentPlaybackTime}
          primary={primary}
          portrait={portraitPlayback}
          onSelect={time => {
            setShowChaptersDrawer(false);
            handleUserSeek(time);
            playerRef.current?.seek(time);
          }}
          onClose={() => setShowChaptersDrawer(false)}
        />
      )}

      {/* Episode Sidebar Drawer */}
      {episodeSidebarMounted &&
        !isCasting &&
        !streamLoading &&
        !isPlayerLocked &&
        hasMultipleEpisodes && (
          <>
            {/* Backdrop */}
            <Animated.View
              style={[
                sidebarBackdropStyle,
                {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  backgroundColor: 'rgba(0, 0, 0, 0.6)',
                  zIndex: 90,
                },
              ]}
              pointerEvents={showEpisodeSidebar ? 'auto' : 'none'}
              onTouchEnd={() => setShowEpisodeSidebar(false)}
            />

            {/* Drawer Container */}
            <Animated.View
              accessibilityElementsHidden={!showEpisodeSidebar}
              importantForAccessibility={showEpisodeSidebar ? 'yes' : 'no-hide-descendants'}
              style={[
                sidebarDrawerStyle,
                {
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  bottom: 0,
                  width: 360,
                  maxWidth: portraitPlayback ? '94%' : '80%',
                  backgroundColor: 'rgba(18, 18, 22, 0.96)',
                  borderLeftWidth: 1,
                  borderColor: 'rgba(255, 255, 255, 0.12)',
                  zIndex: 100,
                  elevation: 24,
                  shadowColor: '#000',
                  shadowOpacity: 0.5,
                  shadowRadius: 20,
                },
              ]}
              pointerEvents={showEpisodeSidebar ? 'auto' : 'none'}>
              <TVFocusGuide
                key={showEpisodeSidebar ? 'episode-open' : 'episode-closed'}
                autoFocus={showEpisodeSidebar}
                trapFocusLeft={showEpisodeSidebar}
                trapFocusRight={showEpisodeSidebar}
                trapFocusUp={showEpisodeSidebar}
                trapFocusDown={showEpisodeSidebar}
                style={{flex: 1}}>
                {/* Header */}
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderBottomWidth: 1,
                    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
                  }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 8,
                    }}>
                    <MaterialCommunityIcons
                      name="playlist-play"
                      size={24}
                      color={primary}
                    />
                    <Text
                      style={{
                        color: '#FFFFFF',
                        fontSize: 16,
                        fontWeight: '700',
                      }}>
                      Episodes
                    </Text>
                    <View
                      style={{
                        backgroundColor: 'rgba(255, 255, 255, 0.12)',
                        paddingHorizontal: 8,
                        paddingVertical: 2,
                        borderRadius: 12,
                      }}>
                      <Text
                        style={{
                          color: 'rgba(255, 255, 255, 0.7)',
                          fontSize: 12,
                          fontWeight: '600',
                        }}>
                        {route.params?.episodeList?.length || 0}
                      </Text>
                    </View>
                  </View>
                  {isTV ? (
                    <TVFocusable
                      accessibilityRole="button"
                      accessibilityLabel="Close episodes"
                      disabled={!showEpisodeSidebar}
                      onPress={() => setShowEpisodeSidebar(false)}
                      focusScale={1}
                      borderRadius={20}
                      style={{
                        padding: 8,
                        borderRadius: 20,
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      }}>
                      <MaterialIcons name="close" size={20} color="#FFFFFF" />
                    </TVFocusable>
                  ) : (
                    <Pressable
                      onPress={() => setShowEpisodeSidebar(false)}
                      hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                      style={{
                        padding: 4,
                        borderRadius: 20,
                        backgroundColor: 'rgba(255, 255, 255, 0.08)',
                      }}>
                      <MaterialIcons name="close" size={20} color="#FFFFFF" />
                    </Pressable>
                  )}
                </View>

                {/* Episode List */}
                <FlatList
                  ref={episodeListRef}
                  data={route.params?.episodeList || []}
                  keyExtractor={(_item, index) => String(index)}
                  initialNumToRender={isTV ? 10 : 8}
                  maxToRenderPerBatch={6}
                  windowSize={5}
                  contentContainerStyle={{
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                  }}
                  getItemLayout={(_data, index) => ({
                    length: 70,
                    offset: 70 * index,
                    index,
                  })}
                  renderItem={({item: ep, index}) => {
                    const isActive = index === currentEpisodeIndex;
                    const epNum = index + 1;
                    const epTitle = ep?.title || `Episode ${epNum}`;
                    const epDesc = ep?.description?.trim();
                    const rawImage =
                      ep?.image || ep?.poster || (ep as any)?.still_path;
                    const imageUri = getValidImageUri(rawImage);

                    return (
                      <SidebarEpisodeRow
                        episode={ep}
                        index={index}
                        title={epTitle}
                        description={epDesc}
                        imageUri={imageUri}
                        isActive={isActive}
                        isFocusable={showEpisodeSidebar}
                        primaryColor={primary}
                        onSelect={() => {
                          if (!isActive) {
                            selectEpisode(index);
                          }
                          setShowEpisodeSidebar(false);
                        }}
                      />
                    );
                  }}
                />
              </TVFocusGuide>
            </Animated.View>
          </>
        )}
      {!isRemoteActive && playbackError && !showPlayerSettings ? (
        <PlayerErrorOverlay
          error={playbackError}
          getReport={Platform.OS === 'ios' ? report : undefined}
          onShareReport={Platform.OS === 'ios' ? () => shareReport(report()) : undefined}
          primaryColor={primary}
          hasNextServer={hasNextServer}
          nextServerTitle={currentStreamIndex >= 0 && selectedStream.type !== 'local' ? recoveryLabels[currentStreamIndex + 1]?.title : undefined}
          onChooseServer={!isCasting && !isPlayerLocked && !streamLoading && !route.params.localContent && streamData?.length > 1
            ? () => openToolbarTab('server') : undefined}
          isTV={isTV}
          onTryNextServer={() => {
            setPlaybackError(null);
            if (!switchToNextStream()) {
              Toast.show('No next server available', Toast.SHORT);
            }
          }}
          onRetry={() => {
            const stream = selectedStreamRef.current;
            const position = videoPositionRef.current.position;
            keepPosition(position);
            setPlaybackError(null);
            setReloadStart(prev => ({
              stream,
              ms: getReloadStartMs(
                position,
                prev?.stream === stream ? prev.ms : undefined,
              ),
            }));
          }}
          onGoBack={() => {
            setPlaybackError(null);
            exitFullScreen();
            navigation.goBack();
          }}
        />
      ) : null}
      {Platform.OS === 'ios' && showPlaybackDetailsModal ? (
        <PlaybackDetailsModal
          visible={showPlaybackDetailsModal}
          details={playbackReportDetails(playbackReportInput)}
          reportText={report()}
          accentColor={primary}
          onShare={() => shareReport(report())}
          onClose={() => {
            setShowPlaybackDetailsModal(false);
            setShowControls(true);
          }}
        />
      ) : null}
    </PlayerViewport>,
    !isRemoteActive,
  );
};

// The pill is styled on an inner View driven by plain state, so its shape
// does not depend on a Pressable style function being applied.
const SkipButton = ({
  label,
  focusColor,
  opacity = 1,
  focusable,
  onPress,
}: {
  label: string;
  focusColor: string;
  opacity?: number;
  focusable: boolean;
  onPress: () => void;
}) => {
  const [focused, setFocused] = useState(false);
  const [pressed, setPressed] = useState(false);
  const contentColor =
    !isTV && focused ? readableOnColor(focusColor) : 'rgba(255, 255, 255, 0.95)';

  if (isTV) {
    return (
      <TVFocusPressable
        accessibilityRole="button"
        accessibilityLabel={label}
        focusable={focusable}
        isTVSelectable={focusable}
        focusBorderColor={focusColor}
        focusRadius={24}
        focusWidth={2.5}
        focusScale={1.08}
        onPress={onPress}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            backgroundColor: focused
              ? 'rgba(28, 28, 34, 0.92)'
              : 'rgba(18, 18, 22, 0.78)',
            borderColor: 'rgba(255, 255, 255, 0.22)',
            borderWidth: 1,
            borderRadius: 24,
            paddingVertical: 9,
            paddingHorizontal: 18,
            gap: 6,
            opacity,
          }}>
          <Text
            numberOfLines={1}
            style={{
              color: contentColor,
              fontWeight: '700',
              fontSize: 13,
              letterSpacing: 0.2,
            }}>
            {label}
          </Text>
          <Feather
            name="chevrons-right"
            size={18}
            color={contentColor}
          />
        </View>
      </TVFocusPressable>
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      focusable={focusable}
      isTVSelectable={focusable}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          backgroundColor:
            focused ? focusColor : 'rgba(18, 18, 22, 0.78)',
          borderColor: focused ? '#FFFFFF' : 'rgba(255, 255, 255, 0.22)',
          borderWidth: focused ? 2 : 1,
          borderRadius: 24,
          paddingVertical: 8,
          paddingHorizontal: 16,
          gap: 6,
          opacity,
          transform: [{scale: focused ? 1.08 : pressed ? 0.95 : 1}],
        }}>
        <Text
          numberOfLines={1}
          style={{
            color: contentColor,
            fontWeight: '700',
            fontSize: 13,
            letterSpacing: 0.2,
          }}>
          {label}
        </Text>
        <Feather
          name="chevrons-right"
          size={18}
          color={contentColor}
        />
      </View>
    </Pressable>
  );
};

export default Player;
