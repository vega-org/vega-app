import {isLowMemoryTV, tvScrollAnimationEnabled} from '../../lib/tv/performance';
import PhoneCredits from './components/PhoneCredits';
import {RoundAction} from '../../components/ui/Cinema';
import {CastButton} from 'react-native-google-cast';
import {Share, Text, Pressable} from 'react-native';
import type {SeasonActions} from '../../components/SeasonList';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import SoftTopBlur from '../../components/ui/SoftTopBlur';
import {useSafeAreaInsets as useInfoInsets} from 'react-native-safe-area-context';
import {isExcludedQuality} from '../../lib/streamQuality';
import {
  useFocusEffect,
  useIsFocused,
} from '@react-navigation/native';
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from '@react-navigation/native-stack';
import {StatusBar} from 'expo-status-bar';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Platform, BackHandler, FlatList, Image, Linking, RefreshControl, UIManager, View, findNodeHandle, useWindowDimensions} from 'react-native';
import {Toast} from '../../platform/feedback';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import type {WatchListStackParamList} from '../../App';
import ExternalTitleAttachModal from '../../components/library/ExternalTitleAttachModal';
import {
  canonicalAttachmentKeys,
  externalServiceLabel,
  importedForProvider,
  resolveExternalAttachment,
} from '../../lib/library/externalListTypes';
import useExternalListStore, {
  linkExternalItemToTracker,
} from '../../lib/zustand/externalListStore';
import {HomeStackParamList, RootStackParamList} from '../../App';
import {downloadOutputExists} from '../../lib/downloadDestination';
import {
  buildOfflinePlayerParamsForDownload,
  findCompletedDownloadForInfo,
} from '../../lib/player/offlineContinueWatching';
import useDownloadsStore from '../../lib/zustand/downloadsStore';
import {isSafeExternalUrl} from '../../lib/sandbox/urlGuard';
import Button from '../../components/ui/Button';
import AppText from '../../components/ui/Text';
import {QueryErrorBoundary} from '../../components/ErrorBoundary';
import SeasonList from '../../components/SeasonList';
import ScreenOverlayHost from '../../components/ScreenOverlayHost';
import LocalEpisodeList from '../../components/local-content/LocalEpisodeList';
import SkeletonLoader from '../../components/Skeleton';
import {useContentDetails} from '../../lib/hooks/useContentInfo';
import {useArtworkShape} from '../../lib/hooks/useHomePageData';
import {useInfoAccent} from '../../lib/hooks/useInfoAccent';
import type {EpisodeLink, Link} from '../../lib/providers/types';
import {
  navigateToSettingsScreen,
  navigateToTabDestination,
} from '../../lib/navigation/navigationTabs';
import {settingsStorage} from '../../lib/storage';
import {createFollowedShowId} from '../../lib/storage/FollowedShowsStorage';
import useContentStore from '../../lib/zustand/contentStore';
import useFollowedShowsStore from '../../lib/zustand/followedShowsStore';
import useWatchListStore from '../../lib/zustand/watchListStore';
import {M3PaletteContext, useM3Colors} from '../../theme/M3PaletteContext';
import type {MaterialColors} from '../../theme/colors';
import {buildDetailPalette} from '../../theme/detailPalette';
import {
  isInfoAmbientFluidEnabled,
  resolveAmbientFluidMode,
} from '../../theme/backgrounds';
import {
  resolveAmbientBackdrop,
  type AmbientArtworkColors,
  type ResolvedAmbientBackdrop,
} from '../../theme/ambientPalette';
import {
  AmbientBackdrop,
  AmbientSheetBackdrop,
} from '../../theme/AmbientBackdrop';
import {isLightHex} from '../../theme/seeds';
import {
  extractImageAmbientPalette,
  getCachedAmbientPalette,
} from '../../lib/imageAccent';
import useThemeStore from '../../lib/zustand/themeStore';
import ContentOverview, {
  shouldShowSearchInOverview,
} from './components/ContentOverview';
import InfoStoryModal from './components/InfoStoryModal';
import LibraryCollectionDialog from '../../components/library/LibraryCollectionDialog';
import FollowShowDialog from '../../components/FollowShowDialog';
import {automaticEnabled, titleEnabled, subscribeTrackingStorage} from '../../lib/tracking/storage';
import {TrackingDialog} from '../../components/tracking/TrackingDialog';
import {Button as TrackingButton, Panel} from '../../components/tracking/Controls';
import {mappedAnime, resolveAnimeImdb} from '../../lib/tracking/mappings';
import {visibleFor} from '../../lib/tracking/storage';
import {TrackerLogo} from '../../components/tracking/TrackerLogo';
import {trackers} from '../../lib/tracking/registry';
import {trackingChoices, type TrackerChoice} from '../../lib/tracking/combined';
import type {Content} from '../../lib/tracking/types';
import {isAdultProvider} from '../../lib/providers/adultProvider';
import ProviderMetadataDialog from '../../components/metadata/ProviderMetadataDialog';
import LocalMetadataDialog from '../../components/metadata/LocalMetadataDialog';
import InfoSkeleton from './components/InfoSkeleton';
import StatusBarScrim from '../../components/ui/StatusBarScrim';
import {TVFocusGuide} from '../../components/tv';
import {isTV} from '../../lib/tv';
import useTVNavigationStore from '../../lib/zustand/tvNavigationStore';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';

type Props = NativeStackScreenProps<HomeStackParamList, 'Info'>;

export default function Info({route, navigation}: Props): React.JSX.Element {
  const colors = useM3Colors();
  const detailsList = useRef<FlatList<never>>(null);
  const sourcesY = useRef(0);
  const phoneActions = useRef<SeasonActions>(null);
  const [collapsed, setCollapsed] = useState(false);
  const {height: viewportHeight} = useWindowDimensions();
  const floatingTabBarInset = useFloatingTabBarInset();
  const provider = useContentStore(state => state.provider);
  const installedProviders = useContentStore(state => state.installedProviders);
  const setItemCollections = useWatchListStore(
    state => state.setItemCollections,
  );
  const removeItem = useWatchListStore(state => state.removeItem);
  // Id of the only category, or undefined when there are none or several.
  const onlyCollectionId = useWatchListStore(state =>
    state.collections.length === 1 ? state.collections[0].id : undefined,
  );
  const providerValue = route.params.provider || provider.value;
  const attachments = useExternalListStore(state => state.attachments);
  const externalItem = useMemo(() => route.params.externalItem ??
    importedForProvider(attachments, providerValue, route.params.link),
  [attachments, providerValue, route.params.externalItem, route.params.link]);
  const {
    info,
    meta,
    isLoading,
    isMetaLoading,
    isSynopsisLoading,
    error,
    refetch,
    localTitle,
  } = useContentDetails(route.params.link, providerValue, externalItem);
  const remoteInLibrary = useWatchListStore(state =>
    state.watchList.some(item => item.link === route.params.link),
  );
  const inLibrary = localTitle
    ? localTitle.inLibrary !== false
    : remoteInLibrary;
  const followShowId = createFollowedShowId(providerValue, route.params.link);
  const isFollowing = useFollowedShowsStore(state =>
    state.shows.some(item => item.id === followShowId),
  );
  const [collectionPickerVisible, setCollectionPickerVisible] = useState(false);
  const [followDialogVisible, setFollowDialogVisible] = useState(false);
  const [activeSeasonIndex, setActiveSeasonIndex] = useState(0);
  const [activeSeasonEpisodes, setActiveSeasonEpisodes] = useState<
    EpisodeLink[]
  >([]);
  const [tracking, setTracking] = useState<TrackerChoice | 'choose'>();
  const [metadataMenuVisible, setMetadataMenuVisible] = useState(false);
  const [externalAttachVisible, setExternalAttachVisible] = useState(false);
  const externalAttachment = useExternalListStore(state =>
    externalItem ? resolveExternalAttachment(state.attachments, externalItem) : undefined,
  );
  const [readMore, setReadMore] = useState(false);
  const [storyVisible, setStoryVisible] = useState(false);
  const screenFocused = useIsFocused();
  const backButtonRef = useRef<View>(null);
  const registerBackFocus = useCallback(() => {
    if (!isTV || !screenFocused) return;
    const handle = findNodeHandle(backButtonRef.current);
    if (handle)
      useTVNavigationStore.getState().setActiveScreenFocusHandle(handle);
  }, [screenFocused]);

  useFocusEffect(
    useCallback(() => {
      if (!isTV) return;
      // The back button takes first focus through hasTVPreferredFocus. On return
      // from Player, the focused episode restores itself, so do not move focus.
      return () => {
        const handle = findNodeHandle(backButtonRef.current);
        const store = useTVNavigationStore.getState();
        if (handle && store.activeScreenFocusHandle === handle) {
          store.setActiveScreenFocusHandle(null);
        }
      };
    }, []),
  );
  const exploreRef = useRef<View>(null);
  const closeStory = useCallback(() => {
    setStoryVisible(false);
    if (isTV) {
      setTimeout(() => {
        const handle = findNodeHandle(exploreRef.current);
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 100);
    }
  }, []);
  const [refreshing, setRefreshing] = useState(false);
  const refreshInFlight = useRef(false);
  const lastRefreshTokenRef = useRef<number | undefined>(undefined);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [isAtTop, setIsAtTop] = useState(true);
  const iosPhone = Platform.OS === 'ios' && !isTV;
  const {top: statusInset} = useInfoInsets();
  const [statusBarScrimVisible, setStatusBarScrimVisible] = useState(false);
  const statusUnderlap = useSharedValue(0);
  const statusBlurStyle = useAnimatedStyle(() => ({
    opacity: statusUnderlap.value,
  }));
  const dynamicInfoAccentEnabled = settingsStorage.isDynamicInfoAccentEnabled();
  const {accent: imageAccent, ready: initialAccentReady} = useInfoAccent({
    poster: route.params.poster,
    background: isMetaLoading ? undefined : meta?.background || info?.image,
    pageKey: JSON.stringify([providerValue, route.params.link]),
    enabled: dynamicInfoAccentEnabled,
  });
  const contentProviderName = useMemo(
    () =>
      providerValue === 'local'
        ? 'Local content'
        : installedProviders.find(item => item.value === providerValue)
            ?.display_name || providerValue,
    [installedProviders, providerValue],
  );

  const displayTitle = meta?.name || info?.title;
  const displayLogo = meta?.logo || info?.logo;
  const synopsis =
    meta?.description || info?.synopsis || 'No synopsis available';
  const realPosterImage =
    info?.poster || meta?.poster || route.params.poster || info?.image;
  const realBackgroundImage = isMetaLoading
    ? undefined
    : meta?.background || info?.image;
  const posterImage =
    realPosterImage ||
    'https://placehold.jp/24/363636/ffffff/500x750.png?text=Vega';
  const backgroundImage =
    meta?.background ||
    info?.image ||
    'https://placehold.jp/24/363636/ffffff/900x1200.png?text=Vega';
  // Posters and small images are blurred behind the page, with the sharp
  // poster shown in the header instead of stretched across it.
  const {
    ready: backdropReady,
    posterLike: backdropPosterLike,
    aspectRatio: backdropAspectRatio,
  } = useArtworkShape(backgroundImage);

  // Register only while this screen is focused. A hidden screen in a
  // mounted tab or stack must not swallow back presses.
  useFocusEffect(
    useCallback(() => {
      const onBack = () => {
        navigation.goBack();
        return true;
      };
      const sub = BackHandler.addEventListener('hardwareBackPress', onBack);
      return () => sub.remove();
    }, [navigation]),
  );

  const detailColors = useMemo<MaterialColors>(
    () => (imageAccent ? buildDetailPalette(colors, imageAccent) : colors),
    [colors, imageAccent],
  );
  const backgroundStyle =
    useThemeStore(state => state.backgroundStyle) ?? 'default';
  const rawAmbientFluidMode = useThemeStore(state => state.ambientFluidMode);
  const ambientFluidMode = resolveAmbientFluidMode(
    rawAmbientFluidMode,
    backgroundStyle,
  );
  const infoAmbientFluidEnabled = isInfoAmbientFluidEnabled(ambientFluidMode);
  const [extractedArtworkPalette, setExtractedArtworkPalette] = useState<{
    uri: string;
    palette: AmbientArtworkColors;
  } | null>(null);
  const cachedArtworkPalette = useMemo(() => {
    if (!infoAmbientFluidEnabled) return null;
    for (const uri of [realBackgroundImage, realPosterImage]) {
      if (!uri) continue;
      const cached =
        getCachedAmbientPalette(`detail-bg-accent-v1:${uri}`) ||
        getCachedAmbientPalette(`shared-image-accent-v3:${uri}`) ||
        getCachedAmbientPalette(`image:${uri}`);
      if (cached) return cached;
    }
    return null;
  }, [
    infoAmbientFluidEnabled,
    imageAccent,
    realBackgroundImage,
    realPosterImage,
  ]);

  useEffect(() => {
    if (!infoAmbientFluidEnabled || cachedArtworkPalette) {
      return;
    }
    const targetUri = realBackgroundImage || realPosterImage;
    if (!targetUri) return;
    let cancelled = false;
    extractImageAmbientPalette(
      targetUri,
      `detail-bg-accent-v1:${targetUri}`,
    ).then(palette => {
      if (!cancelled && palette) {
        setExtractedArtworkPalette({uri: targetUri, palette});
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    cachedArtworkPalette,
    infoAmbientFluidEnabled,
    realBackgroundImage,
    realPosterImage,
  ]);

  const infoArtworkPalette =
    cachedArtworkPalette ??
    (extractedArtworkPalette &&
    (extractedArtworkPalette.uri === realBackgroundImage ||
      extractedArtworkPalette.uri === realPosterImage)
      ? extractedArtworkPalette.palette
      : null);
  const infoAmbientBackdrop = useMemo<ResolvedAmbientBackdrop | null>(
    () =>
      infoAmbientFluidEnabled
        ? resolveAmbientBackdrop(
            'ambient-fluid',
            isLightHex(detailColors.background) ? 'light' : 'dark',
            imageAccent || detailColors.primary,
            infoArtworkPalette,
          )
        : null,
    [
      detailColors.background,
      detailColors.primary,
      imageAccent,
      infoAmbientFluidEnabled,
      infoArtworkPalette,
    ],
  );

  const webUrl = info?.webUrl?.trim();
  const linkList = info?.linkList;
  const filteredLinkList = useMemo(() => {
    if (!linkList) {
      return [];
    }
    const excludedQualities = settingsStorage.getExcludedQualities();
    const filtered = linkList.filter(
      (item: Link) => !isExcludedQuality(item.quality, excludedQualities),
    );
    return filtered.length > 0 ? filtered : linkList;
  }, [linkList]);

  // Promise chain instead of try/finally: React Compiler skips any component
  // that contains a finally clause.
  const handleRefresh = useCallback(() => {
    if (refreshInFlight.current) return Promise.resolve();
    refreshInFlight.current = true;
    setRefreshing(true);
    setRefreshVersion(version => version + 1);
    const refresh = localTitle
      ? refetch()
      : Promise.race([
          refetch(),
          new Promise(resolve => setTimeout(resolve, 10000)),
        ]);
    return refresh
      .catch(cause => {
        Toast.show(
          cause instanceof Error
            ? cause.message
            : 'Unable to refresh this title',
          Toast.LONG,
        );
      })
      .finally(() => {
        refreshInFlight.current = false;
        setTimeout(() => {
          setRefreshing(false);
        }, 50);
      });
  }, [refetch, localTitle]);

  useEffect(() => {
    const token = route.params.refreshToken;
    if (!token || lastRefreshTokenRef.current === token) {
      return;
    }
    lastRefreshTokenRef.current = token;
    setRefreshVersion(version => version + 1);
    refetch().catch(() => {});
  }, [route.params.refreshToken, refetch]);

  const handleScroll = useCallback(
    (event: any) => {
      const offsetY = event.nativeEvent?.contentOffset?.y ?? 0;
      if (iosPhone) {
        statusUnderlap.value = Math.max(0, Math.min(offsetY / 36, 1));
      }
      setStatusBarScrimVisible(offsetY > 12);
      setCollapsed(offsetY > 105);
      setIsAtTop(offsetY <= 0);
    },
    [iosPhone, statusUnderlap],
  );

  const toggleLibrary = useCallback(() => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger('effectClick', {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
    // With one category, save to it or remove directly. With none or several,
    // ask where to save.
    if (localTitle || !onlyCollectionId) {
      setCollectionPickerVisible(true);
      return;
    }
    if (inLibrary) {
      removeItem(route.params.link);
      return;
    }
    setItemCollections(
      {
        title: displayTitle,
        poster: posterImage,
        link: route.params.link,
        provider: providerValue,
      },
      [onlyCollectionId],
    );
  }, [
    displayTitle,
    localTitle,
    inLibrary,
    onlyCollectionId,
    posterImage,
    providerValue,
    removeItem,
    route.params.link,
    setItemCollections,
  ]);

  const handleActiveSeasonChange = useCallback(
    (_season: Link, index: number, episodes: EpisodeLink[]) => {
      setActiveSeasonIndex(index);
      setActiveSeasonEpisodes(episodes);
    },
    [],
  );

  const openFollowedShowsSettings = useCallback(() => {
    navigateToSettingsScreen(navigation, 'FollowedShows');
  }, [navigation]);

  const searchTitle = useCallback(() => {
    if (!displayTitle) {
      return;
    }
    navigateToTabDestination(
      navigation as any,
      'SearchStack',
      {
        screen: 'SearchResults',
        params: {filter: displayTitle},
      },
      settingsStorage.getHiddenNavigationTabs?.(),
    );
  }, [displayTitle, navigation]);

  const handleOpenWeb = useCallback(() => {
    if (!webUrl) {
      return;
    }
    if (settingsStorage.isSkipInAppWebview()) {
      if (!isSafeExternalUrl(webUrl)) {
        Toast.show('Unsupported link', Toast.SHORT);
        return;
      }
      Linking.openURL(webUrl).catch(() => {
        Toast.show('Failed to open browser', Toast.SHORT);
      });
    } else {
      navigation.navigate('Webview', {link: webUrl});
    }
  }, [navigation, webUrl]);

  const externalUrl = externalItem?.url?.trim();
  const safeExternalUrl =
    externalUrl && isSafeExternalUrl(externalUrl) ? externalUrl : undefined;
  const externalServiceName = externalItem
    ? externalServiceLabel(externalItem.service)
    : undefined;
  const handleOpenExternalUrl = useCallback(() => {
    if (!safeExternalUrl) {
      return;
    }
    Linking.openURL(safeExternalUrl).catch(() => {
      Toast.show('Failed to open browser', Toast.SHORT);
    });
  }, [safeExternalUrl]);

  const shareTitleText = displayTitle || externalItem?.title || localTitle?.name;
  const shareUrl =
    safeExternalUrl ||
    (webUrl && isSafeExternalUrl(webUrl) ? webUrl : undefined);
  const handleShareTitle = useCallback(() => {
    if (!shareTitleText) {
      return;
    }
    const message = shareUrl ? `${shareTitleText}\n${shareUrl}` : shareTitleText;
    Share.share({
      title: shareTitleText,
      message,
      ...(shareUrl ? {url: shareUrl} : {}),
    }).catch(() => {});
  }, [shareTitleText, shareUrl]);

  const originalTrackingContent = useMemo<Content | undefined>(
    () =>
      info
        ? {
            provider: localTitle ? 'local' : providerValue,
            link: route.params.link,
            title: displayTitle || info.title,
            kind: info.type === 'movie' ? 'movie' : 'series',
            isAnime: info.isAnime,
            imdbId: info.imdbId,
            tmdbId: info.tmdbId,
          }
        : undefined,
    [displayTitle, info, localTitle, providerValue, route.params.link],
  );
  const [trackingRevision, setTrackingRevision] = useState(0);
  useEffect(
    () => subscribeTrackingStorage(() => setTrackingRevision(value => value + 1)),
    [],
  );
  useEffect(() => {
    if (originalTrackingContent) resolveAnimeImdb(originalTrackingContent).catch(() => {});
  }, [originalTrackingContent]);
  const trackingContent = useMemo(() => {
    if (trackingRevision >= 0 && originalTrackingContent && !originalTrackingContent.isAnime && mappedAnime(originalTrackingContent)) {
      return {...originalTrackingContent, isAnime: true};
    }
    return originalTrackingContent;
  }, [originalTrackingContent, trackingRevision]);
  const visibleTrackers = trackingChoices(trackers.filter(t => trackingContent && visibleFor(t, trackingContent)));
  const isTracked = useMemo(
    () =>
      Boolean(
        trackingRevision >= 0 &&
          trackingContent &&
          trackers.some(t => visibleFor(t, trackingContent) && automaticEnabled(t) && titleEnabled(t, trackingContent)),
      ),
    [trackingContent, trackingRevision],
  );

  const canFollowShow = !localTitle && filteredLinkList.length > 0;
  const hasStory = Boolean(info?.tmdbId || info?.imdbId);
  const trimmedTrailerUrl = info?.trailerUrl?.trim();
  const showSearchInline = shouldShowSearchInOverview({
    hasFollow: canFollowShow,
    hasWeb: Boolean(webUrl),
    hasExploreOrTrailer: hasStory || Boolean(trimmedTrailerUrl),
  });

  const handleOpenFollowDialog = useCallback(() => setFollowDialogVisible(true), []);
  const handleOpenMetadataMenu = useCallback(() => setMetadataMenuVisible(true), []);
  const handleOpenStory = useCallback(() => setStoryVisible(true), []);
  const handleToggleSynopsis = useCallback(() => setReadMore(value => !value), []);
  const handleOpenTrack = useCallback(
    () => setTracking(visibleTrackers.length === 1 ? visibleTrackers[0] : 'choose'),
    [visibleTrackers],
  );
  const posterProp = useMemo(
    () => ({
      logo: displayLogo,
      poster: posterImage,
      background: backgroundImage,
      metaPoster: meta?.poster,
    }),
    [displayLogo, posterImage, backgroundImage, meta?.poster],
  );

  const listHeader = useMemo(() => {
    if (!info) return null;
    return (
      <View
        style={{
          minHeight: infoAmbientBackdrop ? viewportHeight : undefined,
          paddingBottom: infoAmbientBackdrop ? 110 + floatingTabBarInset : 0,
          position: 'relative',
        }}>
        {infoAmbientBackdrop ? (
          <View
            pointerEvents="none"
            style={{
              backgroundColor: infoAmbientBackdrop.baseColor,
              bottom: 0,
              left: 0,
              overflow: 'hidden',
              position: 'absolute',
              right: 0,
              top: 336,
            }}>
            <AmbientSheetBackdrop
              backdrop={infoAmbientBackdrop}
              gradientHeight={Math.max(Math.round(viewportHeight * 0.72), 520)}
            />
          </View>
        ) : null}
        <ContentOverview
          ambientBackdrop={infoAmbientBackdrop}
          headerPoster={backdropPosterLike ? backgroundImage : undefined}
          headerPosterAspectRatio={backdropAspectRatio}
          genres={meta?.genres}
          inLibrary={inLibrary}
          isFollowing={isFollowing}
          isLoading={isLoading && !info}
          logo={displayLogo}
          onBack={navigation.goBack}
          onFollowShow={canFollowShow ? handleOpenFollowDialog : undefined}
          trackingLabel={
            visibleTrackers.length === 1
              ? visibleTrackers[0].shortName ?? visibleTrackers[0].name
              : 'Track'
          }
          isTracked={isTracked}
          onTrack={
            trackingContent && (localTitle || !isAdultProvider(providerValue))
              ? handleOpenTrack
              : undefined
          }
          onOpenMenu={handleOpenMetadataMenu}
          backButtonRef={backButtonRef}
          onBackButtonLayout={registerBackFocus}
          onOpenStory={hasStory ? handleOpenStory : undefined}
          exploreRef={exploreRef}
          onOpenWeb={webUrl ? handleOpenWeb : undefined}
          onSearchTitle={searchTitle}
          onToggleLibrary={toggleLibrary}
          onToggleSynopsis={handleToggleSynopsis}
          providerName={contentProviderName}
          rating={meta?.imdbRating || info?.rating}
          readMore={readMore}
          runtime={meta?.runtime}
          synopsis={synopsis}
          synopsisLoading={isSynopsisLoading}
          tags={info?.tags}
          title={displayTitle}
          trailerUrl={trimmedTrailerUrl}
          year={meta?.year}
        />
        <View
          style={{
            backgroundColor: infoAmbientBackdrop
              ? 'transparent'
              : detailColors.background,
            paddingHorizontal: 18,
            paddingTop: 24,
          }}>
          {isLoading && !info ? (
            <View style={{gap: 12}}>
              <SkeletonLoader show height={28} width={120} />
              <SkeletonLoader show height={72} width="100%" />
            </View>
          ) : localTitle ? (
            <LocalEpisodeList title={localTitle} />
          ) : (
            <SeasonList
              refreshing={refreshing}
              refreshVersion={refreshVersion}
              providerValue={providerValue}
              LinkList={filteredLinkList}
              poster={posterProp}
              type={info?.type || 'series'}
              metaTitle={displayTitle}
              isAnime={info?.isAnime}
              imdbId={info?.imdbId}
              tmdbId={info?.tmdbId}
              synopsis={synopsis}
              routeParams={route.params}
              quickDownload={info?.quickDownload}
              onActiveSeasonChange={handleActiveSeasonChange}
            />
          )}
        </View>
      </View>
    );
  }, [
      backdropAspectRatio,
      backdropPosterLike,
      backgroundImage,
      canFollowShow,
      contentProviderName,
      detailColors.background,
      displayLogo,
      displayTitle,
      filteredLinkList,
      floatingTabBarInset,
      handleActiveSeasonChange,
      handleOpenFollowDialog,
      handleOpenMetadataMenu,
      handleOpenStory,
      handleOpenTrack,
      handleOpenWeb,
      handleToggleSynopsis,
      hasStory,
      inLibrary,
      info,
      infoAmbientBackdrop,
      isFollowing,
      isLoading,
      isSynopsisLoading,
      isTracked,
      localTitle,
      meta?.genres,
      meta?.imdbRating,
      meta?.runtime,
      meta?.year,
      navigation.goBack,
      posterProp,
      providerValue,
      readMore,
      refreshVersion,
      refreshing,
      registerBackFocus,
      route.params,
      searchTitle,
      synopsis,
      toggleLibrary,
      trackingContent,
      trimmedTrailerUrl,
      viewportHeight,
      visibleTrackers,
      webUrl,
    ],
  );

  if (error && !info) {
    const downloads = useDownloadsStore.getState().downloads;
    const offlineDownload = findCompletedDownloadForInfo(
      downloads,
      route.params.link,
      providerValue,
    );
    const handlePlayOfflineDownload = async () => {
      if (!offlineDownload) return;
      const exists = await downloadOutputExists(offlineDownload.filePath).catch(
        () => false,
      );
      if (!exists) {
        Toast.show(
          'Downloaded file is no longer available on device',
          Toast.SHORT,
        );
        return;
      }
      const rootNav =
        navigation.getParent<NativeStackNavigationProp<RootStackParamList>>() ||
        (navigation as unknown as NativeStackNavigationProp<RootStackParamList>);
      rootNav.navigate(
        'Player',
        buildOfflinePlayerParamsForDownload(offlineDownload, downloads, {
          alwaysCast: !isTV && settingsStorage.isAlwaysCastMode(),
          fallbackPoster: route.params.poster,
          fallbackProvider: providerValue,
          fallbackInfoUrl: route.params.link,
        }),
      );
    };

    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: colors.background,
          flex: 1,
          justifyContent: 'center',
          padding: 24,
        }}>
        {screenFocused && (
          <StatusBar style={isLightHex(colors.background) ? 'dark' : 'light'} />
        )}
        <AppText
          role="headlineSmallEmphasized"
          style={{color: colors.error, textAlign: 'center'}}>
          Failed to load content
        </AppText>
        <AppText
          role="bodyMedium"
          style={{
            color: colors.onSurfaceVariant,
            marginTop: 8,
            textAlign: 'center',
          }}>
          {error.message || 'An unexpected error occurred'}
        </AppText>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 10,
            marginTop: 22,
          }}>
          {offlineDownload ? (
            <Button variant="filled" onPress={handlePlayOfflineDownload}>
              Play downloaded
            </Button>
          ) : null}
          <Button variant="destructive" onPress={handleRefresh}>
            Try again
          </Button>
          <Button variant="tonal" onPress={navigation.goBack}>
            Go back
          </Button>
        </View>
      </View>
    );
  }

  const isContentLoading =
    !info || (dynamicInfoAccentEnabled && !initialAccentReady);
  if (isContentLoading) {
    return (
      <View style={{backgroundColor: colors.background, flex: 1}}>
        {screenFocused && (
          <StatusBar style={isLightHex(colors.background) ? 'dark' : 'light'} />
        )}
        <InfoSkeleton onBack={navigation.goBack} />
      </View>
    );
  }

  return (
    <QueryErrorBoundary>
      <M3PaletteContext.Provider value={detailColors}>
        <View
          style={{
            backgroundColor: infoAmbientBackdrop
              ? infoAmbientBackdrop.baseColor
              : detailColors.background,
            flex: 1,
          }}>
          {infoAmbientBackdrop ? (
            <AmbientBackdrop backdrop={infoAmbientBackdrop} />
          ) : null}
          <View
            pointerEvents="none"
            style={{
              height: 340,
              left: 0,
              position: 'absolute',
              right: 0,
              top: 0,
            }}>
            {isTV && backdropReady ? (
              <Image
                source={{uri: backgroundImage}}
                fadeDuration={isLowMemoryTV ? 0 : undefined}
                resizeMode="cover"
                resizeMethod="resize"
                blurRadius={backdropPosterLike ? (isLowMemoryTV ? 6 : 18) : 0}
                style={{
                  height: 340,
                  opacity: backdropPosterLike ? 0.75 : 1,
                  width: '100%',
                }}
              />
            ) : null}
          </View>
          {screenFocused && (
            <StatusBar
              style={
                isLightHex(detailColors.background) && statusBarScrimVisible
                  ? 'dark'
                  : 'light'
              }
            />
          )}
          <TVFocusGuide
            autoFocus={true}
            trapFocusDown={true}
            trapFocusRight={true}
            style={{flex: 1}}>
            <ScreenOverlayHost>
              <FlatList<never>
                scrollAnimationEnabled={tvScrollAnimationEnabled}
                ref={detailsList}
                contentInsetAdjustmentBehavior="never"
                style={{backgroundColor: 'transparent'}}
                data={[]}
                keyExtractor={(_, index) => String(index)}
                renderItem={() => null}
                ListHeaderComponent={
                  <View
                    style={{
                      minHeight: infoAmbientBackdrop
                        ? viewportHeight
                        : undefined,
                      paddingBottom: infoAmbientBackdrop
                        ? 110 + floatingTabBarInset
                        : 0,
                      position: 'relative',
                    }}>
                    {infoAmbientBackdrop ? (
                      <View
                        pointerEvents="none"
                        style={{
                          backgroundColor: infoAmbientBackdrop.baseColor,
                          bottom: 0,
                          left: 0,
                          overflow: 'hidden',
                          position: 'absolute',
                          right: 0,
                          top: 336,
                        }}>
                        <AmbientSheetBackdrop
                          backdrop={infoAmbientBackdrop}
                          gradientHeight={Math.max(
                            Math.round(viewportHeight * 0.72),
                            520,
                          )}
                        />
                      </View>
                    ) : null}
                    <ContentOverview
                  trackingLabel={visibleTrackers.length === 1 ? (visibleTrackers[0].shortName ?? visibleTrackers[0].name) : 'Track'}
                  isTracked={isTracked}
                  onTrack={trackingContent && (localTitle || !isAdultProvider(providerValue))
                    ? () => setTracking(visibleTrackers.length === 1 ? visibleTrackers[0] : 'choose') : undefined}
                      onPlayEpisode={
                        !isTV &&
                        !localTitle &&
                        info?.type !== 'movie' &&
                        activeSeasonEpisodes.length
                          ? () => phoneActions.current?.play()
                          : undefined
                      }
                      onDownloadEpisodes={() =>
                        phoneActions.current?.download()
                      }
                      artwork={
                        isTV
                          ? realBackgroundImage || realPosterImage
                          : realPosterImage || realBackgroundImage
                      }
                      sourceLabel={
                        localTitle || info?.type !== 'movie'
                          ? 'View Episodes'
                          : 'View Streams'
                      }
                      onViewSources={
                        localTitle || filteredLinkList.length
                          ? () =>
                              detailsList.current?.scrollToOffset({
                                offset: Math.max(
                                  0,
                                  sourcesY.current -
                                    statusInset -
                                    (isTV ? 0 : 56),
                                ),
                                animated: true,
                              })
                          : undefined
                      }
                      ambientBackdrop={infoAmbientBackdrop}
                      headerPoster={
                        backdropPosterLike ? backgroundImage : undefined
                      }
                      headerPosterAspectRatio={backdropAspectRatio}
                      genres={meta?.genres}
                      inLibrary={inLibrary}
                      isFollowing={isFollowing}
                      isLoading={isLoading && !info}
                      logo={displayLogo}
                      onBack={navigation.goBack}
                      onFollowShow={
                        canFollowShow
                          ? () => setFollowDialogVisible(true)
                          : undefined
                      }
                      onOpenMenu={() => setMetadataMenuVisible(true)}
                      backButtonRef={backButtonRef}
                      onBackButtonLayout={registerBackFocus}
                      onOpenStory={
                        hasStory ? () => setStoryVisible(true) : undefined
                      }
                      exploreRef={exploreRef}
                      onOpenWeb={webUrl ? handleOpenWeb : undefined}
                      onSearchTitle={searchTitle}
                      onToggleLibrary={toggleLibrary}
                      onToggleSynopsis={() => setReadMore(value => !value)}
                      providerName={contentProviderName}
                      rating={meta?.imdbRating || info?.rating}
                      readMore={readMore}
                      runtime={meta?.runtime}
                      synopsis={synopsis}
                      synopsisLoading={isSynopsisLoading}
                      tags={info?.tags}
                      title={displayTitle}
                      trailerUrl={trimmedTrailerUrl}
                      year={meta?.year}
                    />
                    <View
                      onLayout={event => {
                        sourcesY.current = event.nativeEvent.layout.y;
                      }}
                      style={{
                        backgroundColor: infoAmbientBackdrop
                          ? 'transparent'
                          : detailColors.background,
                        paddingHorizontal: isTV ? 18 : 20,
                        paddingTop: isTV ? 24 : 12,
                      }}>
                      {isLoading && !info ? (
                        <View style={{gap: 12}}>
                          <SkeletonLoader show height={28} width={120} />
                          <SkeletonLoader show height={72} width="100%" />
                        </View>
                      ) : localTitle ? (
                        <LocalEpisodeList title={localTitle} />
                      ) : (
                        <SeasonList
                          phoneActions={phoneActions}
                          refreshing={refreshing}
                          refreshVersion={refreshVersion}
                          providerValue={providerValue}
                          LinkList={filteredLinkList}
                          poster={{
                            logo: displayLogo,
                            poster: posterImage,
                            background: backgroundImage,
                            metaPoster: meta?.poster,
                          }}
                          type={info?.type || 'series'}
                          metaTitle={displayTitle}
                          isAnime={info?.isAnime}
                          tmdbId={info?.tmdbId}
                          imdbId={info?.imdbId}
                          synopsis={synopsis}
                          routeParams={route.params}
                          quickDownload={info?.quickDownload}
                          onActiveSeasonChange={handleActiveSeasonChange}
                        />
                      )}
                    </View>
                    {!isTV && info && (
                      <>
                        <PhoneCredits
                          info={info}
                          year={meta?.year}
                          runtime={meta?.runtime}
                          search={filter =>
                            navigateToTabDestination(navigation as any, 'SearchStack', {
                              screen: 'SearchResults',
                              params: {filter},
                            }, settingsStorage.getHiddenNavigationTabs?.())
                          }
                        />
                        <View
                          style={{
                            flexDirection: 'row',
                            flexWrap: 'wrap',
                            gap: 10,
                            padding: 20,
                            backgroundColor: 'black',
                          }}>
                          {[
                            {
                              title: visibleTrackers.length === 1 ? visibleTrackers[0].name : 'Track',
                              action: trackingContent && (localTitle || !isAdultProvider(providerValue))
                                ? () => setTracking(visibleTrackers.length === 1 ? visibleTrackers[0] : 'choose')
                                : undefined,
                            },
                            {
                              title: 'More options',
                              action: () => setMetadataMenuVisible(true),
                            },
                            {
                              title: isFollowing ? 'Following' : 'Follow',
                              action: canFollowShow
                                ? () => setFollowDialogVisible(true)
                                : undefined,
                            },
                            {
                              title: 'Web',
                              action: webUrl ? handleOpenWeb : undefined,
                            },
                            {
                              title: 'Explore',
                              action: hasStory
                                ? () => setStoryVisible(true)
                                : undefined,
                            },
                            {title: 'Search', action: searchTitle},
                          ].map(
                            x =>
                              !!x.action && (
                                <Pressable
                                  accessibilityRole="button"
                                  key={x.title}
                                  onPress={x.action}
                                  style={{
                                    borderRadius: 24,
                                    paddingVertical: 11,
                                    paddingHorizontal: 16,
                                    backgroundColor: '#1C1C1E',
                                  }}>
                                  <Text style={{color: '#fff', fontSize: 15}}>
                                    {x.title}
                                  </Text>
                                </Pressable>
                              ),
                          )}
                        </View>
                      </>
                    )}
                  </View>
                }
                ListFooterComponent={
                  infoAmbientBackdrop ? null : (
                    <View
                      style={{
                        backgroundColor: detailColors.background,
                        height: 110 + floatingTabBarInset,
                      }}
                    />
                  )
                }
                onScroll={isTV ? undefined : handleScroll}
                scrollEventThrottle={isTV ? 100 : 16}
                showsVerticalScrollIndicator={false}
                refreshControl={isTV ? undefined : (
                  <RefreshControl
                    colors={[detailColors.primary]}
                    progressBackgroundColor={detailColors.surfaceContainer}
                    refreshing={refreshing}
                    onRefresh={handleRefresh}
                    enabled={isAtTop || refreshing}
                  />
                )}
              />
            </ScreenOverlayHost>
          </TVFocusGuide>
          {!isTV && (iosPhone ? (
            statusBarScrimVisible && (
              <Animated.View
                pointerEvents="none"
                style={[
                  {
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    zIndex: 1000,
                  },
                  statusBlurStyle,
                ]}>
                <SoftTopBlur
                  solidHeight={Math.max(0, statusInset - 4)}
                  featherHeight={24}
                />
              </Animated.View>
            )
          ) : (
            <StatusBarScrim visible={statusBarScrimVisible} />
          ))}
          {!isTV && (
            <View
              pointerEvents="box-none"
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                paddingHorizontal: 20,
                paddingTop: statusInset + 8,
                paddingBottom: 10,
                backgroundColor: collapsed
                  ? 'black'
                  : statusBarScrimVisible
                    ? '#0007'
                    : 'transparent',
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                zIndex: 1001,
              }}>
              <RoundAction
                icon="arrow-left"
                label="Back"
                onPress={navigation.goBack}
              />
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: statusInset + 8,
                  left: '26%',
                  right: '26%',
                  height: 34,
                  justifyContent: 'center',
                }}>
                <Text
                  numberOfLines={1}
                  style={{
                    color: 'white',
                    fontSize: 17,
                    fontWeight: '600',
                    textAlign: 'center',
                    opacity: collapsed ? 1 : statusBarScrimVisible ? 0.4 : 0,
                  }}>
                  {displayTitle}
                </Text>
              </View>
              <View pointerEvents="none" style={{flex: 1}} />
              <View
                style={{
                  width: 34,
                  height: 34,
                  backgroundColor: '#45454988',
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}>
                <CastButton
                  accessibilityLabel="Cast options"
                  tintColor="white"
                  style={{width: 24, height: 24}}
                />
              </View>
              <RoundAction
                icon="share-variant"
                label="Share title"
                onPress={() => {
                  void Share.share({
                    message: [displayTitle, webUrl].filter(Boolean).join(' '),
                  }).catch(() => {});
                }}
              />
            </View>
          )}
          {storyVisible && (
            <InfoStoryModal
              fallbackBackdrop={backgroundImage}
              fallbackOverview={synopsis}
              fallbackTitle={displayTitle}
              imdbId={info?.imdbId}
              onClose={closeStory}
              tmdbId={info?.tmdbId}
              type={info?.type}
              visible={storyVisible}
            />
          )}
          {collectionPickerVisible && (
            <LibraryCollectionDialog
              visible={collectionPickerVisible}
              onClose={() => setCollectionPickerVisible(false)}
              item={{
                title: displayTitle,
                poster: posterImage,
                link: route.params.link,
                provider: providerValue,
              }}
            />
          )}
          {tracking === 'choose' ? (
            <Panel title="Tracking" onClose={() => setTracking(undefined)}>
              {visibleTrackers.map(service => <TrackingButton leading={<TrackerLogo id={service.id}/>} preferredFocus={service.id === "trakt"} key={service.id} label={service.shortName ?? service.name} onPress={() => setTracking(service)}/>)}
            </Panel>
          ) : tracking && trackingContent ? (
            <TrackingDialog
              tracker={tracking}
              availableTrackers={trackers}
              onSelectTracker={setTracking}
              onClose={() => setTracking(undefined)}
              content={trackingContent}
            />
          ) : null}
          {localTitle && metadataMenuVisible && (
            <LocalMetadataDialog
              visible={metadataMenuVisible}
              onClose={() => setMetadataMenuVisible(false)}
              title={localTitle}
              onRescan={handleRefresh}
              rescanning={refreshing}
              externalServiceLabel={externalServiceName}
              onOpenExternal={safeExternalUrl ? handleOpenExternalUrl : undefined}
              onShareTitle={shareTitleText ? handleShareTitle : undefined}
              onChangeLinkedSource={externalItem ? () => setExternalAttachVisible(true) : undefined}
              onUnlinkSource={externalItem ? () => {
                useExternalListStore.getState().detachItem(
                  externalItem.key,
                  canonicalAttachmentKeys(externalItem),
                );
                navigation.goBack();
              } : undefined}
            />
          )}
          {info && !localTitle && metadataMenuVisible && (
            <ProviderMetadataDialog
              visible={metadataMenuVisible}
              onClose={() => setMetadataMenuVisible(false)}
              info={info}
              provider={providerValue}
              link={route.params.link}
              onSearchTitle={showSearchInline ? undefined : searchTitle}
              externalServiceLabel={externalServiceName}
              onOpenExternal={safeExternalUrl ? handleOpenExternalUrl : undefined}
              onShareTitle={shareTitleText ? handleShareTitle : undefined}
              onChangeLinkedSource={externalItem ? () => setExternalAttachVisible(true) : undefined}
              onUnlinkSource={externalItem ? () => {
                useExternalListStore.getState().detachItem(
                  externalItem.key,
                  canonicalAttachmentKeys(externalItem),
                );
                navigation.goBack();
              } : undefined}
            />
          )}
          {externalItem && externalAttachVisible ? (
            <ExternalTitleAttachModal
              visible={externalAttachVisible}
              item={externalItem}
              currentAttachment={externalAttachment}
              onClose={() => setExternalAttachVisible(false)}
              onImportLocalFolder={target => {
                setExternalAttachVisible(false);
                const routeNames: readonly string[] | undefined =
                  navigation.getState?.()?.routeNames;
                if (routeNames?.includes('LocalContent')) {
                  (
                    navigation as unknown as NativeStackNavigationProp<WatchListStackParamList>
                  ).navigate('LocalContent', {attachExternalItem: target});
                } else {
                  navigateToTabDestination(
                    navigation as any,
                    'WatchListStack',
                    {
                      screen: 'LocalContent',
                      params: {attachExternalItem: target},
                    },
                    settingsStorage.getHiddenNavigationTabs?.(),
                  );
                }
              }}
              onAttach={draft => {
                useExternalListStore.getState().attachItem(
                  externalItem.key,
                  {...draft, imported: externalItem},
                  canonicalAttachmentKeys(externalItem),
                );
                linkExternalItemToTracker(externalItem, draft);
                setExternalAttachVisible(false);
                navigation.replace('Info', {
                  link: draft.link,
                  provider: draft.provider,
                  poster: draft.poster || externalItem.poster,
                  externalItem,
                });
              }}
            />
          ) : null}
          {!localTitle && filteredLinkList.length > 0 && followDialogVisible && (
            <FollowShowDialog
              visible={followDialogVisible}
              onClose={() => setFollowDialogVisible(false)}
              link={route.params.link}
              provider={providerValue}
              providerName={contentProviderName}
              title={displayTitle || 'Unknown title'}
              poster={posterImage}
              seasons={filteredLinkList}
              activeSeasonIndex={activeSeasonIndex}
              activeSeasonEpisodes={activeSeasonEpisodes}
              onOpenSettings={openFollowedShowsSettings}
            />
          )}
        </View>
      </M3PaletteContext.Provider>
    </QueryErrorBoundary>
  );
}
