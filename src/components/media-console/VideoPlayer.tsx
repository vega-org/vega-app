import {useSeekThumbnail} from '../../lib/hooks/useSeekThumbnail';
import {MIN_EXTRA_DIM_BRIGHTNESS} from '../../lib/playerBrightness';
import {playbackTimeline, clampTimelineSeek, liveTimeLabel, type LiveTimelineEvent} from '../../lib/player/liveTimeline';
import AmbientBackground from './components/AmbientBackground';
import {getAmbientBars} from '../../lib/player/ambient';
import {MAX_PLAYER_VOLUME} from '../../lib/playerVolume';
import {useControlVisibility} from './hooks/useControlVisibility';
import React, {
  Dispatch,
  SetStateAction,
  useCallback,
  useState,
  useEffect,
  useRef,
  useMemo,
} from 'react';
import {DeviceEventEmitter, Image, NativeEventEmitter, NativeModules, Platform, StyleSheet, Text, View} from 'react-native';
import {Toast} from '../../platform/feedback';
import {settingsStorage} from '../../lib/storage';
import {useFocusEffect} from '@react-navigation/native';
import * as Brightness from 'expo-brightness';
import AnimatedVideo from './VideoSurface';
import {
  OnLoadData,
  OnLoadStartData,
  OnProgressData,
  OnSeekData,
  ResizeMode,
  VideoRef,
  ViewType,
} from 'react-native-video';
import {useControlTimeout, useJSAnimations, usePanResponders} from './hooks';
import {
  Error,
  Loader,
  TopControls,
  BottomControls,
  PlayPause,
  Overlay,
} from './components';
import {SeekControls} from './components/PlayPause/SeekButton';
import {PlatformSupport} from './OSSupport';
import {_onBack, formatTime} from './utils';
import {_styles} from './styles';
import type {VideoPlayerProps, WithRequiredProperty} from './types';
import Gestures from './components/Gestures';
import ReactNativeHapticFeedback from 'react-native-haptic-feedback';
import Animated, {
  useAnimatedStyle,
  useAnimatedProps,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

const volumeWidth = 150;
const iconOffset = 0;
const SWIPE_PREVIEW_INTERVAL_MS = 160;

const swipeSeekStyles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    width: 168,
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 16,
    backgroundColor: 'rgba(18, 18, 22, 0.9)',
  },
  time: {
    color: '#fff',
    textAlign: 'center',
    fontSize: 20,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
  },
  delta: {
    color: 'rgba(255, 255, 255, 0.75)',
    textAlign: 'center',
    fontSize: 13,
    fontVariant: ['tabular-nums'],
    fontWeight: '600',
    marginTop: -4,
  },
  track: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.3)',
  },
  fill: {
    height: '100%',
    borderRadius: 2,
  },
});

const AnimatedVideoPlayer = (
  props: WithRequiredProperty<VideoPlayerProps, 'animations'>,
) => {
  const {
    animations,
    toggleResizeModeOnFullscreen,
    doubleTapTime = 130,
    resizeMode = ResizeMode.CONTAIN,
    isFullscreen = false,
    showOnStart = false,
    showOnEnd = false,
    alwaysShowControls = false,
    paused = false,
    muted = false,
    volume = 1,
    title = {primary: '', secondary: ''},
    headerStatus,
    ambientVideoSize,
    ambientDisabled = false,
    headerRightInset = 0,
    onHeaderLayout,
    controlScale = 1,
    seekbarScale = 1,
    playbackSuspended = false,
    rate = 1,
    showDuration = false,
    showTimeRemaining = false,
    showHours = false,
    onSeek,
    onError,
    onBack,
    onEnd,
    onEnterFullscreen = () => {},
    onExitFullscreen = () => {},
    onHideControls = () => {},
    onShowControls = () => {},
    onPause,
    onPlay,
    onLoad,
    onLoadStart,
    onProgress,
    controlTimeoutDelay = 15000,
    tapAnywhereToPause = false,
    videoStyle = {},
    containerStyle = {},
    seekColor = '',
    source,
    disableBack = false,
    disableVolume = false,
    disableFullscreen = false,
    disableTimer = false,
    disableSeekbar = false,
    disablePlayPause = false,
    disableSeekButtons = false,
    disableOverlay,
    extraDimEnabled = false,
    navigator,
    rewindTime = 15,
    pan: {horizontal: horizontalPan, inverted: invertedPan} = {},
    testID,
    disableGesture = false,
    horizontalSeek = false,
    horizontalSeekSeconds = 120,
    hideAllControlls = false,
    onSeekSnap,
    onUserSeek,
    skips,
    playbackChapters,
    onPressChapters,
  } = props;

  const localVideoView = useRef<View>(null);
  const ambientView = props.nativeVideoViewRef || localVideoView;
  const [ambientConfig, setAmbientConfig] = useState(() => ({enabled: settingsStorage.isAmbientVideoEnabled(), intensity: settingsStorage.getAmbientIntensity(), spread: settingsStorage.getAmbientSpread(), responseMs: settingsStorage.getAmbientResponseMs()}));
  const [ambientViewport, setAmbientViewport] = useState({width: 0, height: 0});
  const [ambientPip, setAmbientPip] = useState(false);
  const showAmbient = Platform.OS === 'android' && ambientConfig.enabled && !ambientDisabled && !ambientPip;
  useFocusEffect(useCallback(() => {
    setAmbientConfig(previous => {
      const enabled = settingsStorage.isAmbientVideoEnabled();
      const intensity = settingsStorage.getAmbientIntensity();
      const spread = settingsStorage.getAmbientSpread();
      const responseMs = settingsStorage.getAmbientResponseMs();
      return enabled === previous.enabled && intensity === previous.intensity && spread === previous.spread && responseMs === previous.responseMs ? previous : {enabled, intensity, spread, responseMs};
    });
  }, [playbackSuspended]));
  const ambientBars = useMemo(() => getAmbientBars(ambientViewport.width, ambientViewport.height, ambientVideoSize?.width || 0, ambientVideoSize?.height || 0, resizeMode), [ambientViewport, ambientVideoSize, resizeMode]);
  const handleAmbientLayout = useCallback((event: import('react-native').LayoutChangeEvent) => {
    const {width, height} = event.nativeEvent.layout;
    setAmbientViewport(previous => previous.width === width && previous.height === height ? previous : {width, height});
  }, []);
  const handlePipStatus = useCallback((event: {isActive: boolean}) => {
    setAmbientPip(event.isActive);
    props.onPictureInPictureStatusChanged?.(event);
  }, [props.onPictureInPictureStatusChanged]);
  const mounted = useRef(false);
  const originalBrightness = useRef<number | null>(null);
  const [screenBrightness, setScreenBrightness] = useState<number | null>(null);
  const _videoRef = useRef<VideoRef>(null);
  const tapActionTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [_resizeMode, setResizeMode] = useState<ResizeMode>(ResizeMode.CONTAIN);
  const [_paused, setPaused] = useState<boolean>(paused);
  const lastManualToggleRef = useRef(0);
  const bufferingRef = useRef(false);
  const loadingRef = useRef(true);
  const playbackSuspendedRef = useRef(playbackSuspended);
  playbackSuspendedRef.current = playbackSuspended;
  const lastSeekTimeRef = useRef(0);
  const pendingRatePauseRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPendingRatePause = useCallback(() => {
    if (pendingRatePauseRef.current) {
      clearTimeout(pendingRatePauseRef.current);
      pendingRatePauseRef.current = null;
    }
  }, []);
  const pausedByInterruption = useRef(false);
  const pauseForInterruption = useCallback(() => {
    pausedByInterruption.current = true;
    clearPendingRatePause();
    setPaused(true);
  }, [clearPendingRatePause]);

  useEffect(() => {
    if (Platform.OS !== 'ios' || Platform.isTV || !NativeModules.VegaAudioInterruption) return;
    const emitter = new NativeEventEmitter(NativeModules.VegaAudioInterruption);
    const subscription = emitter.addListener('VegaAudioInterruptionBegan', pauseForInterruption);
    return () => subscription.remove();
  }, [pauseForInterruption]);

  const endedRef = useRef(false);
  const [_muted, setMuted] = useState<boolean>(muted);
  const [_volume, setVolume] = useState<number>(volume);
  const [volumeBoost, setVolumeBoost] = useState(1);
  const [extraDimOpacity, setExtraDimOpacity] = useState(0);
  useEffect(() => {
    if (!extraDimEnabled) setExtraDimOpacity(0);
  }, [extraDimEnabled]);
  const [volumeBoostEnabled, setVolumeBoostEnabled] = useState(() =>
    Platform.OS === 'android' && settingsStorage.isVolumeBoostEnabled(),
  );
  const volumeBoostAvailable = volumeBoostEnabled;
  const subtitleUrisRef = useRef(new Set<string>());
  subtitleUrisRef.current = new Set(source?.textTracks?.map(track => track.uri) || []);
  const failedSubtitleUrisRef = useRef(new Set<string>());
  useEffect(() => { failedSubtitleUrisRef.current.clear(); }, [source?.uri]);
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener('VegaExternalSubtitleLoadFailed', (uri: string) => {
      if (!subtitleUrisRef.current.has(uri) || failedSubtitleUrisRef.current.has(uri)) return;
      failedSubtitleUrisRef.current.add(uri);
      if (Platform.OS === 'android') {
        Toast.show('Could not load an external subtitle. Try adding it again.', Toast.LONG);
      }
    });
    return () => subscription.remove();
  }, []);
  useFocusEffect(useCallback(() => {
    setVolumeBoostEnabled(Platform.OS === 'android' && settingsStorage.isVolumeBoostEnabled());
  }, []));
  const [_isFullscreen, setIsFullscreen] = useState<boolean>(
    isFullscreen || resizeMode === 'cover' || false,
  );
  const [_playbackRate, setPlaybackRate] = useState<number>(rate);
  const [_showTimeRemaining, setShowTimeRemaining] = useState<boolean>(() =>
    props.showTimeRemaining !== undefined
      ? showTimeRemaining
      : settingsStorage.isShowTimeRemaining(),
  );
  const [volumeTrackWidth, setVolumeTrackWidth] = useState<number>(0);
  const [volumeFillWidth, setVolumeFillWidth] = useState<number>(0);
  const [seekerFillWidth, setSeekerFillWidth] = useState<number>(0);
  const [showControls, setShowControls] = useControlVisibility(props.showControls, showOnStart);
  const [volumePosition, setVolumePositionState] = useState(0);
  const [seekerPosition, setSeekerPositionState] = useState(0);
  const [volumeOffset, setVolumeOffset] = useState(0);
  const [seekerWidth, setSeekerWidth] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const seekingRef = useRef(false);
  const seekWasActive = useRef(false);
  const wasPausedBeforeSeek = useRef(false);
  const [seekSnapPosition, setSeekSnapPosition] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [swipeSeekPreview, setSwipeSeekPreview] = useState<{
    target: number;
    delta: number;
  } | null>(null);
  const [swipeSeeking, setSwipeSeeking] = useState(false);
  const swipeSeekingRef = useRef(false);
  const swipeSeekStart = useRef<number | null>(null);
  const swipeSeekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [error, setError] = useState(false);
  const [duration, setDuration] = useState(0);
  const [timeline, setTimeline] = useState(() => playbackTimeline({}));
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const [buffering, setBuffering] = useState(false);
  const [cachedDuration, setCachedDuration] = useState(0);
  const [cachedPosition, setCachedPosition] = useState(0);
  const [skipFeedbackLeft, setSkipFeedbackLeft] = useState(0);
  const [skipFeedbackRight, setSkipFeedbackRight] = useState(0);
  const skipFeedbackResetRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const zoomScale = useSharedValue(1);
  const zoomStartScale = useSharedValue(1);

  const zoomAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{scale: Platform.OS === 'android' ? 1 : zoomScale.value}],
  }));
  const videoZoomProps = useAnimatedProps(() => ({
    videoZoom: zoomScale.value,
  }));
  // Ambient bars use the original fitted bounds. Transform them with the
  // video so their opaque fill cannot cover the expanded picture.
  const ambientZoomAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{scale: zoomScale.value}],
  }));

  const videoRef = props.videoRef || _videoRef;

  const setSeekingState = useCallback<
    Dispatch<SetStateAction<boolean>>
  >((value) => {
    const nextValue =
      typeof value === 'function' ? value(seekingRef.current) : value;
    // Update synchronously so a progress event arriving between pointer-down
    // and React's next render cannot move the seek thumb back to playback.
    seekingRef.current = nextValue;
    setSeeking(nextValue);
  }, []);

  // The resize control is also the explicit way to return to the normal view.
  useEffect(() => {
    if (Platform.isTV) return;
    zoomStartScale.value = 1;
    zoomScale.value = withTiming(1, {duration: 180});
  }, [resizeMode, zoomScale, zoomStartScale]);

  useEffect(() => {
    let active = true;

    Brightness.getBrightnessAsync()
      .then((brightness) => {
        if (active) {
          originalBrightness.current = brightness;
          if (Platform.OS === 'android') {
            setScreenBrightness(current => current ?? brightness);
          }
        }
      })
      .catch((brightnessError) => {
        console.error('Error reading initial brightness:', brightnessError);
      });

    return () => {
      active = false;

      const restoreBrightness = async () => {
        try {
          if (Platform.OS === 'android') {
            await Brightness.restoreSystemBrightnessAsync();
          } else if (originalBrightness.current !== null) {
            await Brightness.setBrightnessAsync(originalBrightness.current);
          }
        } catch (brightnessError) {
          console.error('Error resetting brightness:', brightnessError);
        }
      };

      void restoreBrightness();
    };
  }, []);

  const {clearControlTimeout, resetControlTimeout, setControlTimeout} =
    useControlTimeout({
      controlTimeoutDelay,
      mounted: mounted.current,
      showControls,
      setShowControls,
      alwaysShowControls,
    });

  const toggleFullscreen = useCallback(
    () => setIsFullscreen((prevState) => !prevState),
    [],
  );
  const toggleControls = useCallback(
    () => setShowControls((prevState) => alwaysShowControls || !prevState),
    [alwaysShowControls],
  );
  const toggleTimer = useCallback(() => {
    setShowTimeRemaining((prevState) => {
      const next = !prevState;
      settingsStorage.setShowTimeRemaining(next);
      if (settingsStorage.isHapticFeedbackEnabled()) {
        ReactNativeHapticFeedback.trigger('selection', {
          enableVibrateFallback: true,
          ignoreAndroidSystemSettings: false,
        });
      }
      return next;
    });
  }, []);
  const togglePlayPause = useCallback(() => {
    clearPendingRatePause();
    pausedByInterruption.current = false;
    lastManualToggleRef.current = Date.now();
    setPaused((prevState) => !prevState);
  }, [clearPendingRatePause]);

  const styles = useMemo(
    () => ({
      videoStyle,
      containerStyle: containerStyle,
    }),
    [videoStyle, containerStyle],
  );

  // A hidden TV timeline needs the latest position for remote seeks, but
  // painting it on each tick also rerenders the video and every control.
  const hiddenProgress = useRef<OnProgressData | null>(null);
  const currentTimeRef = useRef(currentTime);
  currentTimeRef.current = currentTime;
  const durationRef = useRef(duration);
  durationRef.current = duration;

  const _onSeek = useCallback(
    (obj: OnSeekData) => {
      try {
        clearPendingRatePause();
        lastSeekTimeRef.current = Date.now();
        if (!seekingRef.current) {
          setControlTimeout();
        }

        const validCurrentTime = Math.max(
          0,
          Math.min(obj.currentTime || 0, durationRef.current),
        );
        hiddenProgress.current = null;
        setCurrentTime(validCurrentTime);

        if (typeof onSeek === 'function') {
          onSeek(obj);
        }
      } catch (error) {
        console.error('Error in _onSeek:', error);
      }
    },
    [setControlTimeout, onSeek, clearPendingRatePause],
  );

  const _onEnd = useCallback(() => {
    hiddenProgress.current = null;
    endedRef.current = true;
    if (currentTimeRef.current < durationRef.current) {
      setCurrentTime(durationRef.current);
      setPaused(pausedByInterruption.current || !props.repeat);

      if (showOnEnd) {
        setShowControls(!props.repeat);
      }
    }

    if (typeof onEnd === 'function') {
      onEnd();
    }
  }, [props.repeat, showOnEnd, onEnd]);

  const _onError = useCallback(() => {
    setError(true);
    loadingRef.current = false;
    setLoading(false);
  }, []);

  const _onLoadStart = useCallback(
    (e: OnLoadStartData) => {
      hiddenProgress.current = null;
      const next = playbackTimeline({});
      timelineRef.current = next;
      setTimeline(next);
      setDuration(0);
      setSeeking(false);
      clearPendingRatePause();
      loadingRef.current = true;
      bufferingRef.current = false;
      setLoading(true);

      if (typeof onLoadStart === 'function') {
        onLoadStart(e);
      }
    },
    [onLoadStart, clearPendingRatePause],
  );

  const showControlsRef = useRef(showControls);
  showControlsRef.current = showControls;

  const _onLoad = useCallback(
    (data: OnLoadData) => {
      setDuration(Number.isFinite(data.duration) && data.duration > 0 ? data.duration : 0);
      const next = playbackTimeline(data as LiveTimelineEvent, data.duration);
      timelineRef.current = next;
      setTimeline(next);
      setCurrentTime(clampTimelineSeek(data.currentTime, next) ?? 0);
      loadingRef.current = false;
      setLoading(false);

      if (showControlsRef.current) {
        setControlTimeout();
      }

      if (typeof onLoad === 'function') {
        onLoad(data);
      }
    },
    [setControlTimeout, onLoad],
  );

  const constrainToSeekerMinMax = useCallback(
    (val = 0) => {
      if (val <= 0) {
        return 0;
      } else if (val >= seekerWidth) {
        return seekerWidth;
      }
      return val;
    },
    [seekerWidth],
  );

  const setSeekerPosition = useCallback(
    (position = 0) => {
      const positionValue = constrainToSeekerMinMax(position);

      // Batch state updates to prevent excessive re-renders
      setSeekerPositionState(positionValue);
      setSeekerFillWidth(positionValue);
    },
    [constrainToSeekerMinMax],
  );

  const updateProgressDisplay = useCallback((data: OnProgressData) => {
    setCurrentTime(data.currentTime);
    setCachedDuration(data.playableDuration);
    if (duration > 0 && seekerWidth > 0) {
      setSeekerPosition((data.currentTime / duration) * seekerWidth);
      setCachedPosition((data.playableDuration / duration) * seekerWidth);
    }
  }, [duration, seekerWidth, setSeekerPosition]);

  React.useLayoutEffect(() => {
    if (showControls && !hideAllControlls && hiddenProgress.current) {
      updateProgressDisplay(hiddenProgress.current);
      hiddenProgress.current = null;
    }
  }, [showControls, hideAllControlls, updateProgressDisplay]);

  const _onProgress = useCallback(
    (data: OnProgressData) => {
      const next = playbackTimeline(data as LiveTimelineEvent, duration);
      timelineRef.current = next;
      setTimeline(previous => previous.isLive === next.isLive && previous.canSeek === next.canSeek && previous.duration === next.duration && previous.liveEdge === next.liveEdge ? previous : next);
      if (next.isLive) setDuration(next.duration);
      loadingRef.current = false;
      setLoading(false);
      if (!seekingRef.current && !buffering) {
        // The main TV player owns its own timeline even when it is visible.
        if (Platform.isTV && (hideAllControlls || !showControlsRef.current) && !next.isLive) {
          hiddenProgress.current = data;
        } else {
          hiddenProgress.current = null;
          updateProgressDisplay(data);
        }

        if (typeof onProgress === 'function') {
          onProgress(data);
        }
      }
    },
    [buffering, onProgress, duration, hideAllControlls, updateProgressDisplay],
  );

  const _onScreenTouch = useCallback(() => {
    if (tapActionTimeout.current) {
      clearTimeout(tapActionTimeout.current);
      tapActionTimeout.current = null;
      toggleFullscreen();
      if (showControlsRef.current) {
        resetControlTimeout();
      }
    } else {
      tapActionTimeout.current = setTimeout(() => {
        if (tapAnywhereToPause && showControlsRef.current) {
          togglePlayPause();
          resetControlTimeout();
        } else {
          toggleControls();
        }
        tapActionTimeout.current = null;
      }, doubleTapTime);
    }
  }, [
    toggleFullscreen,
    resetControlTimeout,
    tapAnywhereToPause,
    togglePlayPause,
    toggleControls,
    doubleTapTime,
  ]);

  const _onPlaybackRateChange = useCallback(
    (playBack: {playbackRate: number}) => {
      if (Platform.isTV || pausedByInterruption.current) return;
      if (
        seekingRef.current ||
        swipeSeekingRef.current ||
        playbackSuspendedRef.current ||
        Date.now() - lastManualToggleRef.current < 600
      ) {
        clearPendingRatePause();
        return;
      }
      if (playBack.playbackRate > 0) {
        clearPendingRatePause();
        setPaused(prev => (!prev ? prev : false));
        return;
      }
      if (playBack.playbackRate === 0) {
        if (
          bufferingRef.current ||
          loadingRef.current ||
          Date.now() - lastSeekTimeRef.current < 800
        ) {
          clearPendingRatePause();
          return;
        }
        // Android ExoPlayer emits playbackRate=0 right before onBuffer(true)
        // in the same onEvents() pass on buffer/seek. Defer external-pause sync
        // briefly so buffering/seek cancels it before writing paused=true back.
        clearPendingRatePause();
        pendingRatePauseRef.current = setTimeout(() => {
          pendingRatePauseRef.current = null;
          if (
            seekingRef.current ||
            swipeSeekingRef.current ||
            bufferingRef.current ||
            loadingRef.current ||
            playbackSuspendedRef.current ||
            Date.now() - lastManualToggleRef.current < 600 ||
            Date.now() - lastSeekTimeRef.current < 800
          ) {
            return;
          }
          setPaused(prev => (prev ? prev : true));
        }, 180);
      }
    },
    [clearPendingRatePause],
  );

  const events = useMemo(
    () => ({
      onError: onError || _onError,
      onBack: (onBack || _onBack(navigator)) as () => void,
      onEnd: _onEnd,
      onScreenTouch: _onScreenTouch,
      onEnterFullscreen,
      onExitFullscreen,
      onShowControls,
      onHideControls,
      onLoadStart: _onLoadStart,
      onProgress: _onProgress,
      onSeek: _onSeek,
      onLoad: _onLoad,
      onPause,
      onPlay,
      onPlaybackRateChange: _onPlaybackRateChange,
    }),
    [
      onError,
      _onError,
      onBack,
      navigator,
      _onEnd,
      _onScreenTouch,
      onEnterFullscreen,
      onExitFullscreen,
      onShowControls,
      onHideControls,
      _onLoadStart,
      _onProgress,
      _onSeek,
      _onLoad,
      onPause,
      onPlay,
      _onPlaybackRateChange,
    ],
  );

  const constrainToVolumeMinMax = useCallback((val = 0) => {
    if (val <= 0) {
      return 0;
    } else if (val >= volumeWidth + 9) {
      return volumeWidth + 9;
    }
    return val;
  }, []);

  const setVolumePosition = useCallback(
    (position = 0) => {
      const positionValue = constrainToVolumeMinMax(position);

      // Batch state updates
      setVolumePositionState(positionValue + iconOffset);

      if (positionValue < 0) {
        setVolumeFillWidth(0);
      } else {
        setVolumeFillWidth(positionValue);
      }
    },
    [constrainToVolumeMinMax],
  );

  const seekVideo = useCallback((time: number) => {
    const target = clampTimelineSeek(time, timelineRef.current);
    if (target === undefined) return;
    time = target;
    onUserSeek?.(target);
    clearPendingRatePause();
    lastSeekTimeRef.current = Date.now();
    try {
      console.log('seekVideo called with time:', time);
      console.log('videoRef.current:', !!videoRef?.current);
      console.log('videoRef.current.seek:', !!videoRef?.current?.seek);

      if (
        videoRef?.current?.seek &&
        typeof videoRef.current.seek === 'function'
      ) {
        console.log('Calling videoRef.current.seek with time:', time);
        // Try seeking with tolerance parameter for better compatibility
        videoRef.current.seek(time, 100);
      } else if (videoRef?.current) {
        // Fallback: try calling seek directly on the ref if available
        console.log('Trying fallback seek method');
        (videoRef.current as any).seek?.(time);
      } else {
        console.warn('Video seek function not available', {
          ref: !!videoRef?.current,
          seekFunction: !!videoRef?.current?.seek,
        });
      }
    } catch (error) {
      console.error('Error seeking video:', error);
    }
  }, [clearPendingRatePause, onUserSeek]);

  const {volumePanResponder, seekPanResponder} = usePanResponders({
    duration: timeline.canSeek ? duration : 0,
    isLive: timeline.isLive,
    volumeOffset,
    loading,
    seekerWidth,
    seekerPosition,
    seek: seekVideo,
    clearControlTimeout,
    setVolumePosition,
    setSeekerPosition,
    setSeeking: setSeekingState,
    setSeekSnapPosition,
    setControlTimeout,
    onEnd: events.onEnd,
    onSeekSnap,
    horizontal: horizontalPan,
    inverted: invertedPan,
  });

  useEffect(() => {
    if (toggleResizeModeOnFullscreen) {
      setResizeMode(_isFullscreen ? ResizeMode.CONTAIN : ResizeMode.COVER);
    }

    if (mounted.current) {
      if (_isFullscreen) {
        typeof events.onEnterFullscreen === 'function' &&
          events.onEnterFullscreen();
      } else {
        typeof events.onExitFullscreen === 'function' &&
          events.onExitFullscreen();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_isFullscreen, toggleResizeModeOnFullscreen]);

  useEffect(() => {
    setIsFullscreen(isFullscreen);
  }, [isFullscreen]);

  useEffect(() => {
    setPaused(pausedByInterruption.current || paused);
  }, [paused]);

  useEffect(() => {
    if (seeking) {
      if (!seekWasActive.current) {
        seekWasActive.current = true;
        wasPausedBeforeSeek.current = _paused;
      }

      // Hold the current frame while the user chooses a position. Keep
      // enforcing this in case an external paused prop or buffering callback
      // attempts to resume playback during the gesture.
      if (!_paused) {
        setPaused(true);
      }
      return;
    }

    if (seekWasActive.current) {
      seekWasActive.current = false;
      if (!pausedByInterruption.current && !wasPausedBeforeSeek.current) {
        clearPendingRatePause();
        lastSeekTimeRef.current = Date.now();
        setPaused(false);
      }
    }
  }, [_paused, seeking, clearPendingRatePause]);

  const wasSuspendedRef = useRef(playbackSuspended);
  useEffect(() => {
    if (wasSuspendedRef.current && !playbackSuspended) {
      clearPendingRatePause();
      lastManualToggleRef.current = Date.now();
    }
    wasSuspendedRef.current = playbackSuspended;
  }, [playbackSuspended, clearPendingRatePause]);

  useEffect(() => {
    if (_paused) {
      typeof events.onPause === 'function' && events.onPause();
    } else {
      typeof events.onPlay === 'function' && events.onPlay();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [_paused]);

  // Optimize seekbar position updates with throttling
  const updateSeekerPositionRef = useRef<number | null>(null);

  useEffect(() => {
    if (!seeking && currentTime && duration && seekerWidth) {
      if (updateSeekerPositionRef.current) {
        cancelAnimationFrame(updateSeekerPositionRef.current);
      }

      updateSeekerPositionRef.current = requestAnimationFrame(() => {
        const percent = currentTime / duration;
        const position = seekerWidth * percent;
        const cachedPercent = cachedDuration / duration;
        const _cachedPosition = seekerWidth * cachedPercent;
        const newCachedPosition = constrainToSeekerMinMax(_cachedPosition);

        setCachedPosition(newCachedPosition);
        setSeekerPosition(position);

        updateSeekerPositionRef.current = null;
      });
    }

    return () => {
      if (updateSeekerPositionRef.current) {
        cancelAnimationFrame(updateSeekerPositionRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentTime,
    duration,
    seekerWidth,
    setSeekerPosition,
    constrainToSeekerMinMax,
  ]);

  // set current time when seeking
  useEffect(() => {
    if (seeking && seekerPosition && seekerWidth && duration) {
      const percent = seekerPosition / seekerWidth;
      const newTime = duration * percent;
      setCurrentTime(newTime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seeking, seekerPosition]);

  const animationsRef = useRef(animations);
  animationsRef.current = animations;
  const eventsRef = useRef(events);
  eventsRef.current = events;


  useEffect(() => {
    if (showControls) {
      animationsRef.current.showControlAnimation();
      setControlTimeout();
      typeof eventsRef.current.onShowControls === 'function' &&
        eventsRef.current.onShowControls();
    } else {
      animationsRef.current.hideControlAnimation();
      clearControlTimeout();
      typeof eventsRef.current.onHideControls === 'function' &&
        eventsRef.current.onHideControls();
    }
  }, [showControls, setControlTimeout, clearControlTimeout]);

  useEffect(() => {
    setMuted(muted);
  }, [muted]);

  // Optimize volume updates with throttling
  const updateVolumeRef = useRef<number | null>(null);

  useEffect(() => {
    if (disableVolume) return;
    if (updateVolumeRef.current) {
      cancelAnimationFrame(updateVolumeRef.current);
    }

    updateVolumeRef.current = requestAnimationFrame(() => {
      const newVolume = volumePosition / volumeWidth;

      setMuted(newVolume <= 0);

      setVolume(prev => (Math.abs(prev - newVolume) > 0.02 ? newVolume : prev));
      setVolumeOffset(volumePosition);

      const newVolumeTrackWidth = volumeWidth - volumeFillWidth;
      setVolumeTrackWidth(
        newVolumeTrackWidth > 150 ? 150 : newVolumeTrackWidth,
      );

      updateVolumeRef.current = null;
    });

    return () => {
      if (updateVolumeRef.current) {
        cancelAnimationFrame(updateVolumeRef.current);
      }
    };
  }, [disableVolume, volumeFillWidth, volumePosition]);

  useEffect(() => {
    const position = volumeWidth * _volume;
    setVolumePosition(position);
    setVolumeOffset(position);
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearControlTimeout();
      clearPendingRatePause();
      // Clean up any pending animation frames
      if (updateSeekerPositionRef.current) {
        cancelAnimationFrame(updateSeekerPositionRef.current);
      }
      if (updateVolumeRef.current) {
        cancelAnimationFrame(updateVolumeRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setPlaybackRate(rate);
  }, [rate]);

  const handleSkipFeedback = useCallback(
    (side: 'left' | 'right', totalTime: number) => {
      if (side === 'left') {
        setSkipFeedbackLeft(totalTime);
        setSkipFeedbackRight(0);
      } else {
        setSkipFeedbackRight(totalTime);
        setSkipFeedbackLeft(0);
      }
      if (skipFeedbackResetRef.current) {
        clearTimeout(skipFeedbackResetRef.current);
      }
      if (totalTime > 0) {
        // Safety net only. The gesture clears the feedback itself once the
        // accumulated seek is applied, so this must not outlive that.
        skipFeedbackResetRef.current = setTimeout(() => {
          setSkipFeedbackLeft(0);
          setSkipFeedbackRight(0);
        }, 600);
      }
    },
    [],
  );

  const rewind = useCallback(
    (time?: number) => {
      const position = hiddenProgress.current?.currentTime ?? currentTime;
      const newTime = position - (time ?? rewindTime);
      const target = clampTimelineSeek(newTime, timelineRef.current);
      if (target === undefined) return;
      hiddenProgress.current = null;
      setCurrentTime(target);
      seekVideo(target);
    },
    [currentTime, rewindTime, seekVideo],
  );

  const forward = useCallback(
    (time?: number) => {
      const position = hiddenProgress.current?.currentTime ?? currentTime;
      const newTime = position + (time ?? rewindTime);
      const target = clampTimelineSeek(newTime, timelineRef.current);
      if (target === undefined) return;
      hiddenProgress.current = null;
      setCurrentTime(target);
      seekVideo(target);
    },
    [currentTime, rewindTime, seekVideo],
  );

  const clearSwipeSeekTimer = useCallback(() => {
    if (swipeSeekTimer.current !== null) {
      clearTimeout(swipeSeekTimer.current);
      swipeSeekTimer.current = null;
    }
  }, []);

  const endSwipeSeeking = useCallback(() => {
    if (!swipeSeekingRef.current) return;
    swipeSeekingRef.current = false;
    setSwipeSeeking(false);
    clearPendingRatePause();
    lastManualToggleRef.current = Date.now();
  }, [clearPendingRatePause]);

  const swipeSeekEnabled = horizontalSeek && timeline.canSeek && !hideAllControlls;

  const handleHorizontalSeek = useCallback((delta: number | null, commit = false) => {
    clearSwipeSeekTimer();
    if (delta === null || (commit && delta === 0)) {
      swipeSeekStart.current = null;
      setSwipeSeekPreview(null);
      endSwipeSeeking();
      return;
    }

    if (!commit && !swipeSeekingRef.current) {
      swipeSeekingRef.current = true;
      setSwipeSeeking(true);
      clearPendingRatePause();
    }

    swipeSeekStart.current ??= hiddenProgress.current?.currentTime ?? currentTimeRef.current;
    const target = clampTimelineSeek(swipeSeekStart.current + delta, timelineRef.current);
    if (target === undefined) {
      if (commit) {
        swipeSeekStart.current = null;
        setSwipeSeekPreview(null);
        endSwipeSeeking();
      }
      return;
    }

    const appliedDelta = Math.round(target - swipeSeekStart.current);
    setSwipeSeekPreview({target, delta: appliedDelta});
    if (commit) {
      swipeSeekStart.current = null;
      hiddenProgress.current = null;
      endSwipeSeeking();
      setCurrentTime(target);
      seekVideo(target);
      swipeSeekTimer.current = setTimeout(() => {
        swipeSeekTimer.current = null;
        setSwipeSeekPreview(null);
      }, 900);
    }
  }, [clearPendingRatePause, clearSwipeSeekTimer, endSwipeSeeking, seekVideo]);

  // Memoize onBuffer callback
  const onBuffer = useCallback(
    (e: {isBuffering: boolean}) => {
      bufferingRef.current = e.isBuffering;
      if (e.isBuffering) {
        clearPendingRatePause();
      }
      setBuffering(e.isBuffering);
    },
    [clearPendingRatePause],
  );

  // Memoize source URI for dependency comparison - use deep comparison for stability
  const sourceUri = useMemo(() => {
    if (!source) return null;
    if (typeof source === 'object' && 'uri' in source) {
      return source.uri;
    }
    if (typeof source === 'object') {
      // For other source objects, create a stable string representation
      return JSON.stringify(source);
    }
    return String(source);
  }, [source]);

  useEffect(() => {
    swipeSeekStart.current = null;
    setSwipeSeekPreview(null);
    endSwipeSeeking();
    return clearSwipeSeekTimer;
  }, [clearSwipeSeekTimer, endSwipeSeeking, sourceUri, swipeSeekEnabled]);

  // The end of a video pauses the player. When a new source replaces it
  // (next episode), follow the paused prop again so the new video plays.
  useEffect(() => {
    if (!endedRef.current) return;
    endedRef.current = false;
    setPaused(pausedByInterruption.current || paused);
  }, [sourceUri]);

  const thumbnailSource = useMemo(() => {
    if (!source) return null;
    if (typeof source === 'string') return source;
    if (typeof source === 'object' && 'uri' in source) {
      return typeof source.uri === 'string' ? source.uri : null;
    }
    return null;
  }, [source]);

  const thumbnailHeaders = useMemo(() => {
    if (
      source &&
      typeof source === 'object' &&
      'headers' in source &&
      source.headers
    ) {
      return source.headers;
    }
    return {};
  }, [source]);

  const seekPreviewTime = useMemo(() => {
    if (!seeking || seekerWidth <= 0 || duration <= 0) return currentTime;
    return duration * Math.max(0, Math.min(1, seekerPosition / seekerWidth));
  }, [currentTime, duration, seekerPosition, seekerWidth, seeking]);

  // Reuse one representative frame for a timeline region instead of asking
  // the native decoder for another frame after every tiny thumb movement.
  // Short videos retain finer previews while feature-length content uses
  // wider regions to keep scrubbing responsive.
  const seekThumbnailTimestampMs = useMemo(() => {
    if (duration <= 0) return 0;
    const bucketSeconds = duration >= 3600 ? 15 : duration >= 1200 ? 10 : 5;
    const bucketStart =
      Math.floor(Math.max(0, seekPreviewTime) / bucketSeconds) * bucketSeconds;
    const representativeTime = Math.min(
      Math.max(0, duration - 0.1),
      bucketStart + bucketSeconds / 2,
    );
    return Math.round(representativeTime * 1000);
  }, [duration, seekPreviewTime]);

  // The responder clears the active timer on touch-down. Keep enforcing that
  // invariant while scrubbing in case another control schedules a timeout.
  useEffect(() => {
    if (seeking) {
      clearControlTimeout();
    }
  }, [clearControlTimeout, seeking]);

  const sourceHasDrm = Boolean(source && typeof source === 'object' && 'drm' in source && source.drm);
  const swipeFrameTarget = swipeSeeking && swipeSeekEnabled ? swipeSeekPreview?.target : undefined;
  const previewingSwipe = swipeFrameTarget !== undefined;
  const thumbnailTimestampMs = swipeFrameTarget === undefined
    ? seekThumbnailTimestampMs
    : Math.round(Math.min(swipeFrameTarget, Math.max(0, timeline.duration - 0.1)) * 1000);
  const {uri: thumbnailUri, loading: seekThumbnailLoading} = useSeekThumbnail(
    thumbnailSource,
    thumbnailHeaders,
    thumbnailTimestampMs,
    (previewingSwipe || seeking) && !timeline.isLive && !sourceHasDrm,
    previewingSwipe ? SWIPE_PREVIEW_INTERVAL_MS : undefined,
  );
  const swipeFrameUri = previewingSwipe && !timeline.isLive && !sourceHasDrm ? thumbnailUri : null;
  const swipeFrameFit = resizeMode === ResizeMode.COVER
    ? 'cover'
    : resizeMode === ResizeMode.STRETCH ? 'stretch' : 'contain';

  // Keep track of previous source to prevent unnecessary resets
  const prevSourceUri = useRef(sourceUri);
  const hasInitialized = useRef(false);

  // reset on url change - only reset if source actually changed and component has initialized
  useEffect(() => {
    if (
      hasInitialized.current &&
      sourceUri !== prevSourceUri.current &&
      sourceUri !== null
    ) {
      prevSourceUri.current = sourceUri;
      clearPendingRatePause();
      loadingRef.current = true;
      bufferingRef.current = false;
      setBuffering(false);
      setLoading(true);
      setSeekerFillWidth(0);
      setSeekerPosition(0);
      setCachedPosition(0);
      hiddenProgress.current = null;
      setCurrentTime(0);
    } else if (!hasInitialized.current) {
      prevSourceUri.current = sourceUri;
      hasInitialized.current = true;
    }
  }, [sourceUri, setSeekerPosition, clearPendingRatePause]);

  const controlOpacity = props.controlAppearance?.controlOpacity ?? 1;
  return (
    <PlatformSupport
      showControls={showControls}
      containerStyles={styles.containerStyle}
      onScreenTouch={events.onScreenTouch}
      disableTVEventHandler={hideAllControlls}
      testID={testID}>
      <View style={[_styles.player.container, styles.containerStyle]} onLayout={handleAmbientLayout}>
        <Animated.View
          ref={ambientView} collapsable={false}
          pointerEvents="none"
          style={[_styles.player.video, zoomAnimatedStyle]}>
          <AnimatedVideo
            controls={false}
            {...props}
            {...events}
            onAudioFocusChanged={Platform.OS === 'android' && !Platform.isTV ? event => {
              if (!event.hasAudioFocus) pauseForInterruption();
              props.onAudioFocusChanged?.(event);
            } : props.onAudioFocusChanged}
            ignoreSilentSwitch={Platform.OS === 'ios' ? 'ignore' : props.ignoreSilentSwitch}
            playInBackground={Platform.OS === 'ios' ? true : props.playInBackground}
            playWhenInactive={Platform.OS === 'ios' ? true : props.playWhenInactive}
            enterPictureInPictureOnLeave={Platform.OS === 'ios' ? true : props.enterPictureInPictureOnLeave}
            onRestoreUserInterfaceForPictureInPictureStop={
              Platform.OS === 'ios'
                ? () =>
                    (videoRef || _videoRef)?.current?.restoreUserInterfaceForPictureInPictureStopCompleted(
                      true,
                    )
                : props.onRestoreUserInterfaceForPictureInPictureStop
            }
            {...(Platform.OS === 'android' && !Platform.isTV ? {animatedProps: videoZoomProps} : {})}
            ref={videoRef || _videoRef}
            resizeMode={resizeMode}
            volume={_volume * (volumeBoostAvailable ? volumeBoost : 1)}
            paused={_paused || playbackSuspended || swipeSeeking}
            muted={_muted}
            rate={_playbackRate}
            style={[_styles.player.video, styles.videoStyle]}
            source={source}
            onBuffer={onBuffer}
            onPictureInPictureStatusChanged={handlePipStatus}
            // Preserve the native HDR/Dolby Vision output path.
            useTextureView={Platform.OS === 'android' ? false : props.useTextureView}
            viewType={Platform.OS === 'android' ? ViewType.SURFACE : props.viewType}
          />
          {showAmbient && sourceUri && (
            <Animated.View pointerEvents="none" style={[_styles.player.video, ambientZoomAnimatedStyle]}>
              <AmbientBackground key={String(sourceUri)} videoView={ambientView} bars={ambientBars}
                brightness={screenBrightness ?? 1}
                paused={_paused || playbackSuspended || swipeSeeking || loading || buffering} intensity={ambientConfig.intensity} spread={ambientConfig.spread} responseMs={ambientConfig.responseMs} />
            </Animated.View>
          )}
          {swipeFrameUri && (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, Platform.OS === 'android' && ambientZoomAnimatedStyle]}>
              <Image
                testID="swipe-seek-frame"
                accessible={false}
                source={{uri: swipeFrameUri}}
                resizeMode={swipeFrameFit}
                fadeDuration={0}
                style={[StyleSheet.absoluteFill, {backgroundColor: '#000'}]}
              />
            </Animated.View>
          )}
        </Animated.View>
        {extraDimEnabled && extraDimOpacity > 0 ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              backgroundColor: `rgba(0, 0, 0, ${extraDimOpacity})`,
            }}
          />
        ) : null}
        {!hideAllControlls && !disableOverlay && <Overlay animations={animations} />}
        {
          <>
            <Error error={error} />
            {!hideAllControlls && (
              <>
                <TopControls
                  title={title}
                  headerStatus={headerStatus}
                  headerRightInset={headerRightInset}
                  onLayout={onHeaderLayout}
                  controlAppearance={props.controlAppearance}
                  controlScale={controlScale}
                  panHandlers={volumePanResponder.panHandlers}
                  animations={animations}
                  disableBack={disableBack}
                  disableVolume={disableVolume}
                  volumeFillWidth={volumeFillWidth}
                  volumeTrackWidth={volumeTrackWidth}
                  volumePosition={volumePosition}
                  onBack={events.onBack}
                  resetControlTimeout={resetControlTimeout}
                  showControls={showControls}
                />
                {loading ? (
                  <Loader color={seekColor} />
                ) : (
                  <PlayPause
                    controlOpacity={controlOpacity}
                    controlScale={controlScale}
                    animations={animations}
                    disablePlayPause={disablePlayPause}
                    paused={_paused}
                    togglePlayPause={togglePlayPause}
                    resetControlTimeout={resetControlTimeout}
                    showControls={showControls}
                    buffering={buffering}
                    primaryColor={seekColor}
                  />
                )}
                <Gestures
                  maxVolume={volumeBoostAvailable ? MAX_PLAYER_VOLUME : 1}
                  onVolumeBoostChange={setVolumeBoost}
                  minBrightness={extraDimEnabled ? MIN_EXTRA_DIM_BRIGHTNESS : 0}
                  onBrightnessChange={showAmbient ? setScreenBrightness : undefined}
                  onExtraDimChange={setExtraDimOpacity}
                  forward={forward}
                  rewind={rewind}
                  togglePlayPause={togglePlayPause}
                  doubleTapTime={doubleTapTime}
                  seekerWidth={seekerWidth}
                  rewindTime={rewindTime}
                  toggleControls={toggleControls}
                  tapActionTimeout={tapActionTimeout}
                  tapAnywhereToPause={tapAnywhereToPause}
                  showControls={showControls}
                  seekEnabled={timeline.canSeek}
                  seekButtonsEnabled={
                    !hideAllControlls && !disablePlayPause && !disableSeekButtons
                  }
                  disableGesture={disableGesture}
                  horizontalSeek={swipeSeekEnabled}
                  horizontalSeekSeconds={horizontalSeekSeconds}
                  onHorizontalSeek={handleHorizontalSeek}
                  baseRate={rate}
                  setPlayback={setPlaybackRate}
                  clearControlTimeout={clearControlTimeout}
                  setControlTimeout={setControlTimeout}
                  zoomScale={zoomScale}
                  zoomStartScale={zoomStartScale}
                  onSkipFeedback={handleSkipFeedback}
                />
                <BottomControls
                  controlOpacity={controlOpacity}
                  outlineOpacity={props.controlAppearance?.outlineOpacity}
                  controlScale={controlScale}
                  seekbarScale={seekbarScale}
                  animations={animations}
                  panHandlers={seekPanResponder.panHandlers}
                  disableTimer={disableTimer}
                  disableSeekbar={disableSeekbar}
                  showHours={showHours}
                  showDuration={showDuration}
                  paused={_paused}
                  showTimeRemaining={_showTimeRemaining}
                  currentTime={currentTime}
                  duration={duration}
                  timeline={timeline}
                  seekColor={seekColor}
                  toggleTimer={toggleTimer}
                  resetControlTimeout={resetControlTimeout}
                  seekerFillWidth={seekerFillWidth}
                  seekerPosition={seekerPosition}
                  setSeekerWidth={setSeekerWidth}
                  cachedPosition={cachedPosition}
                  seeking={seeking}
                  seekPreviewTime={seekPreviewTime}
                  seekThumbnailUri={previewingSwipe ? null : thumbnailUri}
                  seekThumbnailLoading={!previewingSwipe && seekThumbnailLoading}
                  seekSnapPosition={seekSnapPosition}
                  isFullscreen={isFullscreen}
                  disableFullscreen={disableFullscreen}
                  toggleFullscreen={toggleFullscreen}
                  showControls={showControls}
                  skips={skips}
                  chapters={playbackChapters}
                  onPressChapters={onPressChapters}
                />
              </>
            )}
          </>
        }
        {!hideAllControlls && !disablePlayPause && !disableSeekButtons && timeline.canSeek ? (
          <SeekControls
            controlOpacity={controlOpacity}
            size={54 * controlScale}
            seekSeconds={rewindTime}
            onPressRewind={rewind}
            onPressForward={forward}
            resetControlTimeout={resetControlTimeout}
            showControls={showControls && !loading}
            skipFeedbackLeft={skipFeedbackLeft}
            skipFeedbackRight={skipFeedbackRight}
          />
        ) : null}
        {swipeSeekEnabled && swipeSeekPreview !== null && (
          <View pointerEvents="none" style={swipeSeekStyles.overlay}>
            <View style={swipeSeekStyles.pill}>
              <Text testID="swipe-seek-time" style={swipeSeekStyles.time}>
                {timeline.isLive
                  ? liveTimeLabel(swipeSeekPreview.target, timeline)
                  : formatTime({
                      time: swipeSeekPreview.target,
                      duration: timeline.duration,
                      showDuration: false,
                      showTimeRemaining: false,
                      showHours: timeline.duration >= 3600,
                    })}
              </Text>
              <Text testID="swipe-seek-delta" style={swipeSeekStyles.delta}>
                {`${swipeSeekPreview.delta > 0 ? '+' : swipeSeekPreview.delta < 0 ? '-' : ''}${formatTime({
                  time: Math.abs(swipeSeekPreview.delta),
                  duration: timeline.duration,
                  showDuration: false,
                  showTimeRemaining: false,
                  showHours: Math.abs(swipeSeekPreview.delta) >= 3600,
                })}`}
              </Text>
              <View style={swipeSeekStyles.track}>
                <View
                  style={[
                    swipeSeekStyles.fill,
                    {
                      width: `${(swipeSeekPreview.target / timeline.duration) * 100}%`,
                      backgroundColor: seekColor || '#fff',
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        )}
      </View>
    </PlatformSupport>
  );
};

const CustomAnimations = ({
  useAnimations,
  controlAnimationTiming = 450,
  ...props
}: WithRequiredProperty<VideoPlayerProps, 'useAnimations'>) => {
  const animations = useAnimations(controlAnimationTiming);
  return <AnimatedVideoPlayer animations={animations} {...props} />;
};

const JSAnimations = (props: VideoPlayerProps) => {
  const animations = useJSAnimations(
    props.controlAnimationTiming,
    props.showControls ?? props.showOnStart ?? true,
  );

  return <AnimatedVideoPlayer animations={animations} {...props} />;
};

export const VideoPlayer = (props: Omit<VideoPlayerProps, 'animations'>) => {
  if (props?.useAnimations) {
    return <CustomAnimations useAnimations={props?.useAnimations} {...props} />;
  }

  return <JSAnimations {...props} />;
};
