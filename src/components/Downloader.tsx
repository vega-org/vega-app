import {openExternalApp as launchDownloadApp, usesExternalApp} from '../lib/externalApps';
import React, { useEffect, useState } from 'react';
import {Platform, View, TouchableOpacity, Pressable, UIManager, findNodeHandle} from 'react-native';
import {Toast} from '../platform/feedback';
import {downloadOptions, selectDownload, type DownloadStream} from '../lib/downloadOptions';
import {formatP2pText, isTorrentStream} from '../lib/torrentStream';
import {mergeStreamUpdates} from '../lib/player/streamUpdates';
import {ensureTorrentEnabled} from '../lib/zustand/torrentConsentStore';
import { ifExists } from '../lib/file/ifExists';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import Octicons from '@expo/vector-icons/Octicons';
import { Stream, SkipInterval } from '../lib/providers/types';
import Svg, { Circle, Path } from 'react-native-svg';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import useContentStore from '../lib/zustand/contentStore';
import { cancelDownload } from '../lib/downloadManager';
import { downloadManager } from '../lib/downloader';
import DownloadBottomSheet from './DownloadBottomSheet';
import LoadingIndicator from './ui/LoadingIndicator';
import { settingsStorage } from '../lib/storage';
import { useTVFocusBorderColor } from '../lib/tv/useTVFocusBorderColor';
import { isTV } from '../lib/tv';
import { TVFocusable } from './tv';
import { providerManager } from '../lib/services/ProviderManager';
import {
  deleteDownloadedFileByBaseName,
  LEGACY_SUBTITLE_EXTENSIONS,
} from '../lib/downloadLocation';
import { deleteDownloadOutput } from '../lib/downloadDestination';
import {
  createDownloadDirectoryName,
  createDownloadSeasonDirectoryName,
  createSubtitleFileName,
} from '../lib/downloadId';
import {
  findEpisodeDownload,
  findEpisodeSubtitleDownloads,
  resolveEpisodeDownloadId,
} from '../lib/downloadLibrary';
import useDownloadsStore, {
  CURRENT_DOWNLOAD_STATUSES,
} from '../lib/zustand/downloadsStore';
import {useShallow} from 'zustand/react/shallow';
import {
  DownloadLocationConfig,
  RESTRICTED_DOWNLOAD_LOCATION_MESSAGE,
  selectDownloadLocation,
  UNREADABLE_DOWNLOAD_LOCATION_MESSAGE,
  validateDownloadLocationAccess,
} from '../lib/downloadLocation';
import DownloadLocationDialog from './DownloadLocationDialog';
import { useM3Colors } from '../theme/M3PaletteContext';
import { showAppDialog } from '../lib/zustand/appDialogStore';

const DOWNLOAD_PROGRESS_SIZE = 42;
const DOWNLOAD_PROGRESS_RADIUS = 18;
const DOWNLOAD_PROGRESS_CENTER = DOWNLOAD_PROGRESS_SIZE / 2;

const createProgressPiePath = (progress: number) => {
  if (progress <= 0 || progress >= 1) {
    return undefined;
  }
  const endAngle = progress * Math.PI * 2 - Math.PI / 2;
  const endX =
    DOWNLOAD_PROGRESS_CENTER + DOWNLOAD_PROGRESS_RADIUS * Math.cos(endAngle);
  const endY =
    DOWNLOAD_PROGRESS_CENTER + DOWNLOAD_PROGRESS_RADIUS * Math.sin(endAngle);
  const largeArcFlag = progress > 0.5 ? 1 : 0;

  return [
    `M ${DOWNLOAD_PROGRESS_CENTER} ${DOWNLOAD_PROGRESS_CENTER}`,
    `L ${DOWNLOAD_PROGRESS_CENTER} ${DOWNLOAD_PROGRESS_CENTER - DOWNLOAD_PROGRESS_RADIUS
    }`,
    `A ${DOWNLOAD_PROGRESS_RADIUS} ${DOWNLOAD_PROGRESS_RADIUS} 0 ${largeArcFlag} 1 ${endX} ${endY}`,
    'Z',
  ].join(' ');
};

const DownloadProgress = ({
  downloadedBytes,
  totalBytes,
  color,
  trackColor = 'rgba(255,255,255,0.16)',
}: {
  downloadedBytes: number;
  totalBytes: number;
  color: string;
  trackColor?: string;
}) => {
  const hasKnownTotal = totalBytes > 0;
  const progress = hasKnownTotal
    ? Math.min(1, Math.max(0, downloadedBytes / totalBytes))
    : 0;
  const progressPath = createProgressPiePath(progress);

  return (
    <View
      style={{
        alignItems: 'center',
        height: DOWNLOAD_PROGRESS_SIZE,
        justifyContent: 'center',
        width: DOWNLOAD_PROGRESS_SIZE,
      }}>
      <Svg
        height={DOWNLOAD_PROGRESS_SIZE}
        width={DOWNLOAD_PROGRESS_SIZE}
        style={{ position: 'absolute' }}>
        <Circle
          cx={DOWNLOAD_PROGRESS_CENTER}
          cy={DOWNLOAD_PROGRESS_CENTER}
          r={DOWNLOAD_PROGRESS_RADIUS}
          fill={trackColor}
        />
        {progress >= 1 ? (
          <Circle
            cx={DOWNLOAD_PROGRESS_CENTER}
            cy={DOWNLOAD_PROGRESS_CENTER}
            r={DOWNLOAD_PROGRESS_RADIUS}
            fill={color}
          />
        ) : progressPath ? (
          <Path d={progressPath} fill={color} />
        ) : null}
      </Svg>
      {!hasKnownTotal ? (
        <MaterialIcons name="downloading" size={24} color={color} />
      ) : null}
    </View>
  );
};

type PendingDownload = Parameters<typeof downloadManager>[0];

const DownloadComponent = ({
  link,
  downloadId,
  fileName,
  type,
  mediaType,
  providerValue,
  title,
  showName,
  episodeName,
  seasonTitle,
  episodeIndex,
  isAnime,
  imdbId,
  tmdbId,
  seasonNumber,
  episodeNumber,
  poster,
  background,
  synopsis,
  infoUrl,
  quickDownload,
  skip,
}: {
  link: string;
  downloadId: string;
  fileName: string;
  type: string;
  mediaType: 'movie' | 'series';
  providerValue: string;
  title: string;
  showName?: string;
  episodeName?: string;
  seasonTitle?: string;
  episodeIndex?: number;
  isAnime?: boolean;
  imdbId?: string;
  tmdbId?: number | string;
  seasonNumber?: number;
  episodeNumber?: number;
  poster?: string;
  background?: string;
  synopsis?: string;
  infoUrl?: string;
  quickDownload?: boolean;
  skip?: SkipInterval[];
}) => {
  const colors = useM3Colors();
  const primary = colors.primary;
  const focusBorderColor = useTVFocusBorderColor(primary);
  const provider = useContentStore(state => state.provider);

  const videoDownload = useDownloadsStore(state =>
    findEpisodeDownload(Object.values(state.downloads), {
      downloadId,
      provider: providerValue || provider.value,
      infoUrl,
      link,
      seasonTitle,
      episodeName,
    }),
  );

  const subDownloads = useDownloadsStore(
    useShallow(state =>
      findEpisodeSubtitleDownloads(Object.values(state.downloads), {
        downloadId,
        videoDownloadId: videoDownload?.id,
        provider: providerValue || provider.value,
        infoUrl,
        link,
        seasonTitle,
        episodeName,
      }),
    ),
  );

  const getTargetDownloadId = () =>
    videoDownload?.id ||
    resolveEpisodeDownloadId(
      downloadId,
      useDownloadsStore.getState().downloads,
      {
        downloadId,
        provider: providerValue || provider.value,
        infoUrl,
        link,
        seasonTitle,
        episodeName,
      },
    );

  const removeDownload = useDownloadsStore(state => state.removeDownload);
  const [legacyDownloadedFile, setLegacyDownloadedFile] = useState<
    string | boolean
  >(false);
  const [downloadModal, setDownloadModal] = useState(false);
  const [quickPreview, setQuickPreview] = useState<Stream | null>(null);
  const downloadButtonRef = React.useRef<View>(null);
  const serverRequest = React.useRef<AbortController | null>(null);
  const setDownloadModalWithFocus = (visible: boolean) => {
    setDownloadModal(visible);
    if (!visible && serverRequest.current) {
      serverRequest.current.abort();
      serverRequest.current = null;
      setServerLoading(false);
      setServers([]);
    }
    if (!visible) setQuickPreview(null);
    if (!visible && isTV) {
      setTimeout(() => {
        const handle = findNodeHandle(downloadButtonRef.current);
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 150);
    }
  };
  const [servers, setServers] = useState<Stream[]>([]);
  const [serverLoading, setServerLoading] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  useEffect(() => {
    setServers([]);
    setServerError(null);
    setServerLoading(false);
    return () => {
      serverRequest.current?.abort();
      serverRequest.current = null;
    };
  }, [link, providerValue, provider.value, type]);
  const [pendingDownload, setPendingDownload] =
    useState<PendingDownload | null>(null);
  const [locationDialogVisible, setLocationDialogVisible] = useState(false);
  const [selectingLocation, setSelectingLocation] = useState(false);

  // On iOS, UIKit drops presenting a second Modal while the bottom-sheet Modal is still dismissing.
  useEffect(() => {
    if (!pendingDownload || downloadModal || locationDialogVisible) {
      return;
    }
    const timer = setTimeout(() => {
      setLocationDialogVisible(true);
    }, Platform.OS === 'ios' ? 120 : 0);
    return () => clearTimeout(timer);
  }, [downloadModal, locationDialogVisible, pendingDownload]);

  const isVideoActive = Boolean(
    videoDownload && CURRENT_DOWNLOAD_STATUSES.has(videoDownload.status),
  );
  const activeSubDownload = subDownloads.find(sub =>
    CURRENT_DOWNLOAD_STATUSES.has(sub.status),
  );
  const downloadActive = isVideoActive || Boolean(activeSubDownload);
  const currentActiveDownload =
    videoDownload && isVideoActive ? videoDownload : activeSubDownload;

  const isVideoDownloaded =
    videoDownload?.status === 'completed' || Boolean(legacyDownloadedFile);
  const hasDownloadedSubs = subDownloads.some(
    sub => sub.status === 'completed',
  );

  const downloadedSubsList = subDownloads
    .filter(s => s.status === 'completed')
    .map(s => {
      let subTitle = s.episodeName || s.title;
      if (s.id.includes('_subtitle_')) {
        const parts = s.id.split('_subtitle_');
        if (parts[1]) subTitle = parts[1];
      }
      return {
        id: s.id,
        title: subTitle,
        filePath: s.filePath,
      };
    });

  const startDownloadWithLocation = async (request: PendingDownload) => {
    const currentLocation = settingsStorage.getDownloadLocationConfig();
    if (await validateDownloadLocationAccess(currentLocation)) {
      await downloadManager(request);
      return;
    }
    setPendingDownload(request);
  };

  const selectLocationAndContinue = async () => {
    if (!pendingDownload || selectingLocation) {
      return;
    }
    let location: DownloadLocationConfig | null = null;
    setSelectingLocation(true);
    try {
      const picked = await selectDownloadLocation();
      if (picked.status === 'restricted') {
        Toast.show(
          RESTRICTED_DOWNLOAD_LOCATION_MESSAGE,
          Toast.LONG,
        );
        return;
      }
      if (picked.status !== 'selected') {
        return;
      }
      if (!(await validateDownloadLocationAccess(picked.location))) {
        Toast.show(
          UNREADABLE_DOWNLOAD_LOCATION_MESSAGE,
          Toast.LONG,
        );
        return;
      }
      location = picked.location;
    } catch (error) {
      console.log('Error picking download folder:', error);
      Toast.show(
        isTV
          ? 'Install a TV file manager with a folder picker to change the location'
          : 'Unable to open folder picker',
        Toast.LONG,
      );
      return;
    } finally {
      setSelectingLocation(false);
    }

    settingsStorage.setDownloadLocation(location);
    const request = pendingDownload;
    setPendingDownload(null);
    setLocationDialogVisible(false);
    await downloadManager(request);
  };

  useEffect(() => {
    let cancelled = false;
    if (videoDownload) {
      setLegacyDownloadedFile(false);
      return;
    }
    setLegacyDownloadedFile(false);
    const checkIfDownloaded = async () => {
      const exists = await ifExists(fileName);
      if (!cancelled) {
        setLegacyDownloadedFile(exists);
      }
    };
    checkIfDownloaded();
    return () => {
      cancelled = true;
    };
  }, [videoDownload, fileName]);

  // handle video download deletion
  const deleteVideoDownload = async () => {
    try {
      const target = videoDownload;
      const deleted = target?.filePath
        ? await deleteDownloadOutput(target.filePath, {
          downloadLocation: target.downloadLocation,
          outputDirectoryNames: [
            createDownloadDirectoryName(target.showName || target.title),
            ...[createDownloadSeasonDirectoryName(target.seasonTitle)].filter(
              (name): name is string => Boolean(name),
            ),
          ],
        })
        : await deleteDownloadedFileByBaseName(
          settingsStorage.getDownloadLocationConfig(),
          fileName,
        );

      if (deleted) {
        removeDownload(target?.id || downloadId);
        setLegacyDownloadedFile(false);
      }
    } catch (error) {
      console.error('Error deleting video download:', error);
    }
  };

  // handle subtitle download deletion
  const deleteSubtitleDownload = async (subTitle: string) => {
    try {
      const subItem = subDownloads.find(
        s =>
          s.id.endsWith(`_subtitle_${subTitle}`) ||
          s.title.includes(subTitle),
      );
      if (!subItem) {
        return;
      }

      const deleted = subItem.filePath
        ? await deleteDownloadOutput(subItem.filePath, {
          downloadLocation: subItem.downloadLocation,
          outputDirectoryNames: [
            createDownloadDirectoryName(subItem.showName || subItem.title),
            ...[createDownloadSeasonDirectoryName(subItem.seasonTitle)].filter(
              (name): name is string => Boolean(name),
            ),
          ],
        })
        : await deleteDownloadedFileByBaseName(
          settingsStorage.getDownloadLocationConfig(),
          createSubtitleFileName(fileName, subTitle),
          LEGACY_SUBTITLE_EXTENSIONS,
        );

      if (deleted) {
        removeDownload(subItem.id);
      }
    } catch (error) {
      console.error('Error deleting subtitle download:', error);
    }
  };

  const isSubDownloaded = (subTitle: string): boolean => {
    return subDownloads.some(
      s =>
        (s.id.endsWith(`_subtitle_${subTitle}`) ||
          s.title.includes(subTitle)) &&
        s.status === 'completed',
    );
  };

  const downloadSingleVideoStream = async (server: DownloadStream, downloadConnections?: number): Promise<boolean> => {
    if (isTorrentStream(server) && !settingsStorage.isTorrentEnabled()) {
      const allowed = await ensureTorrentEnabled('download');
      if (!allowed) return false;
    }

    const resolvedSkip =
      server.skip && server.skip.length > 0
        ? server.skip
        : (server as any)?.skips && (server as any).skips.length > 0
          ? (server as any).skips
          : skip && skip.length > 0
            ? skip
            : undefined;

    const targetDownloadId = getTargetDownloadId();

    await startDownloadWithLocation({
      downloadId: targetDownloadId,
      downloadConnections,
      title: title,
      showName,
      episodeName,
      seasonTitle,
      episodeIndex,
      mediaType,
      isAnime,
      imdbId,
      tmdbId,
      seasonNumber,
      episodeNumber,
      poster,
      background,
      synopsis,
      provider: providerValue || provider.value,
      server: server.server,
      quality: server.quality,
      downloadOption: server.downloadOption,
      infoUrl,
      sourceLink: link,
      url: server.link,
      fileName: fileName,
      fileType: server.type,
      headers: server?.headers,
      skip: resolvedSkip,
      subtitles: server.subtitles?.map(subtitle => ({
        url: subtitle.uri,
        language: subtitle.language || 'Unknown',
        format: subtitle.type === 'text/vtt' ? 'vtt' : 'srt',
      })),
      deleteDownload: deleteVideoDownload,
    });
    return true;
  };

  const downloadQuickStream = async (server: DownloadStream, connections?: number) => {
    const started = await downloadSingleVideoStream(server, connections);
    if (!started) return;

    if (server.subtitles && server.subtitles.length > 0) {
      const sub = server.subtitles[0];
      const targetDownloadId = getTargetDownloadId();
      await startDownloadWithLocation({
        downloadId: `${targetDownloadId}_subtitle_${sub.title}`,
        title: title + ' ' + sub.title + ' Subtitle ',
        showName,
        episodeName,
        seasonTitle,
        episodeIndex,
        mediaType,
        isAnime,
        imdbId,
        tmdbId,
        seasonNumber,
        episodeNumber,
        poster,
        background,
        synopsis,
        provider: providerValue || provider.value,
        isSubtitle: true,
        infoUrl,
        sourceLink: link,
        url: sub.uri,
        fileName: createSubtitleFileName(fileName, sub.title),
        fileType: sub.type === 'text/vtt' ? 'vtt' : 'srt',
        deleteDownload: () => deleteSubtitleDownload(sub.title),
      });
    }
  };

  const selectQuickStream = async (server: Stream) => {
    const options = downloadOptions(server);
    if (options.length > 1 || (Platform.OS === 'ios' && !isTV)) {
      setQuickPreview(server);
      setDownloadModal(true);
    } else {
      await downloadQuickStream(options.length ? selectDownload(server, options[0]) : server);
    }
  };

  const fetchAndOpenSheet = async (isLongPress = false) => {
    const isAlwaysExternal =
      usesExternalApp('downloader');
    const shouldUseQuickDownload =
      Boolean(quickDownload) &&
      !isLongPress &&
      !isAlwaysExternal &&
      !isVideoDownloaded &&
      !hasDownloadedSubs;

    if (!shouldUseQuickDownload) {
      setDownloadModal(true);
    }

    const cachedQuickStream = Platform.OS === 'ios'
      ? servers.find(stream => !isTorrentStream(stream))
      : servers[0];
    if (shouldUseQuickDownload && cachedQuickStream && !serverLoading && !serverError) {
      await selectQuickStream(cachedQuickStream);
      return;
    }

    if (serverRequest.current || (!shouldUseQuickDownload && !isLongPress && servers.length > 0 && !serverError)) {
      return;
    }

    setServerLoading(true);
    setServerError(null);
    const request = new AbortController();
    serverRequest.current = request;
    let partial: Stream[] = [];
    try {
      const availableServers = await providerManager.getStream({
        link,
        type,
        signal: request.signal,
        providerValue: providerValue || provider.value,
        isDownload: true,
        ...(!shouldUseQuickDownload && {onStream: (stream: Stream) => {
          if (request.signal.aborted || serverRequest.current !== request) return;
          partial = mergeStreamUpdates(partial, [stream]);
          setServers(partial);
        }}),
      });
      if (request.signal.aborted || serverRequest.current !== request) return;
      const validServers = Platform.OS === 'ios' && shouldUseQuickDownload
        ? (availableServers || []).filter(stream => !isTorrentStream(stream))
        : availableServers || [];
      setServers(validServers);
      if (validServers.length === 0) {
        setServerError('No downloadable streams found');
        if (shouldUseQuickDownload) {
          setDownloadModal(true);
        }
      } else if (shouldUseQuickDownload) {
        await selectQuickStream(validServers[0]);
      }
    } catch (error: any) {
      if (request.signal.aborted || serverRequest.current !== request) return;
      console.error('Error fetching servers:', error);
      const errorMessage = formatP2pText(error?.message || 'Failed to fetch servers');
      setServerError(errorMessage);
      setServers(partial);
      if (shouldUseQuickDownload) {
        setDownloadModal(true);
      }
    } finally {
      if (serverRequest.current === request) {
        serverRequest.current = null;
        setServerLoading(false);
      }
    }
  };

  const openExternalApp = async (
    targetLink: string,
    targetType?: string,
    headers?: Record<string, string>,
  ) => {
    try {
      const torrent = isTorrentStream({link: targetLink, type: targetType});
      if (torrent && !settingsStorage.isTorrentEnabled()) {
        const allowed = await ensureTorrentEnabled('download', {external: true});
        if (!allowed) return;
      }
      await launchDownloadApp('downloader', targetLink, torrent ? null : 'application/octet-stream', headers);
    } catch (error) {
      Toast.show(error instanceof Error ? error.message : 'Could not open downloader', Toast.LONG);
    }
  };

  const showCancelConfirmation = () => {
    const activeId = currentActiveDownload?.id || downloadId;
    showAppDialog({
      title: 'Cancel download?',
      message:
        'The current download will stop and its partial file will be removed.',
      variant: 'warning',
      actions: [
        { label: 'Keep downloading' },
        {
          label: 'Cancel download',
          variant: 'destructive',
          onPress: async () => {
            try {
              await cancelDownload(activeId);
            } catch (error) {
              console.log('Error cancelling download', error);
            }
          },
        },
      ],
    });
  };

  return (
    <>
      <View
        collapsable={false}
        className="h-12 w-12 flex-row items-center justify-center rounded-full"
        style={{ backgroundColor: colors.surfaceContainerHigh }}>
        {isTV ? (
          <TVFocusable
            ref={downloadButtonRef}
            accessibilityRole="button"
            accessibilityLabel={
              downloadActive
                ? 'Cancel download'
                : isVideoDownloaded || hasDownloadedSubs
                ? 'Downloaded episode. Tap to manage.'
                : 'Download episode'
            }
            borderRadius={24}
            focusScale={1.15}
            focusBorderColor={focusBorderColor}
            onPress={() => {
              if (serverLoading) return;
              if (downloadActive) {
                showCancelConfirmation();
                return;
              }
              fetchAndOpenSheet(false);
            }}
            onLongPress={() => {
              if (serverLoading || downloadActive) return;
              fetchAndOpenSheet(true);
            }}
            style={{
              height: 48,
              width: 48,
              borderRadius: 24,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            {downloadActive ? (
              <DownloadProgress
                downloadedBytes={currentActiveDownload?.downloadedBytes ?? 0}
                totalBytes={currentActiveDownload?.totalBytes ?? 0}
                color={primary}
                trackColor={colors.surfaceContainerHighest}
              />
            ) : serverLoading ? (
              <LoadingIndicator size={28} color={primary} />
            ) : isVideoDownloaded || hasDownloadedSubs ? (
              <MaterialIcons name="check-circle" size={24} color={primary} />
            ) : (
              <Octicons name="download" size={22} color={primary} />
            )}
          </TVFocusable>
        ) : downloadActive ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={
              currentActiveDownload?.totalBytes
                ? `Download ${Math.round(
                  (currentActiveDownload.downloadedBytes /
                    currentActiveDownload.totalBytes) *
                  100,
                )} percent complete. Tap to cancel.`
                : 'Download in progress. Tap to cancel.'
            }
            onPress={showCancelConfirmation}
            className="h-12 w-12 items-center justify-center">
            <DownloadProgress
              downloadedBytes={currentActiveDownload?.downloadedBytes ?? 0}
              totalBytes={currentActiveDownload?.totalBytes ?? 0}
              color={primary}
              trackColor={colors.surfaceContainerHighest}
            />
          </TouchableOpacity>
        ) : isVideoDownloaded || hasDownloadedSubs ? (
          <TouchableOpacity
            disabled={serverLoading}
            onPress={() => fetchAndOpenSheet(false)}
            onLongPress={() => {
              if (settingsStorage.isHapticFeedbackEnabled()) {
                ReactNativeHapticFeedback.trigger('effectHeavyClick', {
                  enableVibrateFallback: true,
                  ignoreAndroidSystemSettings: false,
                });
              }
              fetchAndOpenSheet(true);
            }}
            className="h-12 w-12 items-center justify-center">
            {serverLoading ? (
              <LoadingIndicator size={35} color={primary} />
            ) : (
              <MaterialIcons name="check-circle" size={24} color={primary} />
            )}
          </TouchableOpacity>
        ) : (
          <Pressable
            disabled={serverLoading}
            accessibilityRole="button"
            focusable={!serverLoading}
            isTVSelectable={!serverLoading}
            onPress={() => fetchAndOpenSheet(false)}
            onLongPress={() => {
              if (settingsStorage.isHapticFeedbackEnabled()) {
                ReactNativeHapticFeedback.trigger('effectHeavyClick', {
                  enableVibrateFallback: true,
                  ignoreAndroidSystemSettings: false,
                });
              }
              fetchAndOpenSheet(true);
            }}
            className="h-12 w-12 items-center justify-center rounded-xl"
            style={({ pressed, focused }) => ({
              borderWidth: focused ? 2 : 0,
              borderColor: focused ? focusBorderColor : 'transparent',
              backgroundColor: focused
                ? colors.surfaceContainerHighest
                : 'transparent',
              transform: [{ scale: focused ? 1.15 : pressed ? 0.92 : 1 }],
            })}>
            {serverLoading ? (
              <LoadingIndicator size={35} color={primary} />
            ) : (
              <Octicons
                name="download"
                size={24}
                color={primary}
              />
            )}
          </Pressable>
        )}
      </View>
      {/* download modal */}
      <DownloadBottomSheet
        setModal={setDownloadModalWithFocus}
        showModal={downloadModal}
        data={servers}
        initialPreview={quickPreview}
        loading={serverLoading}
        error={serverError}
        title=""
        videoDownloaded={isVideoDownloaded}
        downloadedServer={videoDownload?.server}
        onDeleteVideo={deleteVideoDownload}
        downloadedSubtitles={downloadedSubsList}
        isSubDownloaded={isSubDownloaded}
        onDeleteSub={deleteSubtitleDownload}
        subtitleSearchQuery={imdbId || showName || title}
        onPressVideo={(server: DownloadStream, connections?: number) => {
          const isQuick =
            quickPreview !== null &&
            (server === quickPreview ||
              (server.downloadOption && quickPreview.downloadOptions?.includes(server.downloadOption)) ||
              (server.link === quickPreview.link &&
                server.server === quickPreview.server));
          const action = isQuick
            ? downloadQuickStream(server, connections)
            : downloadSingleVideoStream(server, connections);
          action.catch(err => {
            Toast.show(
              err instanceof Error ? formatP2pText(err.message) : 'Unable to start download',
              Toast.LONG,
            );
          });
        }}
        onPressExternalVideo={(server: Stream) => {
          openExternalApp(server.link, server.type, server.headers);
        }}
        onPressSubs={(sub: { link: string; type: string; title: string }) => {
          const targetDownloadId = getTargetDownloadId();
          startDownloadWithLocation({
            downloadId: `${targetDownloadId}_subtitle_${sub.title}`,
            title: title + ' ' + sub.title + ' Subtitle ',
            showName,
            episodeName,
            seasonTitle,
            mediaType,
            isAnime,
            imdbId,
            tmdbId,
            seasonNumber,
            episodeNumber,
            poster,
            background,
            synopsis,
            provider: providerValue || provider.value,
            isSubtitle: true,
            infoUrl,
            sourceLink: link,
            url: sub.link,
            fileName: createSubtitleFileName(fileName, sub.title),
            fileType: sub.type === 'text/vtt' ? 'vtt' : 'srt',
            deleteDownload: () => deleteSubtitleDownload(sub.title),
          }).catch(err => {
            Toast.show(
              err instanceof Error
                ? err.message
                : 'Unable to start subtitle download',
              Toast.LONG,
            );
          });
        }}
        onPressExternalSubs={(sub: { link: string; type: string; title: string }) => {
          openExternalApp(sub.link, 'text/vtt');
        }}
      />
      <DownloadLocationDialog
        visible={locationDialogVisible}
        primary={primary}
        selecting={selectingLocation}
        onCancel={() => {
          if (selectingLocation) {
            return;
          }
          setPendingDownload(null);
          setLocationDialogVisible(false);
        }}
        onSelectFolder={() => {
          selectLocationAndContinue().catch(console.error);
        }}
      />
    </>
  );
};

export default DownloadComponent;
