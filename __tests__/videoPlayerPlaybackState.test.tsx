jest.mock('../src/components/media-console/VideoSurface', () => {
  const ReactMod = require('react');
  return {
    __esModule: true,
    default: ReactMod.forwardRef(
      (props: Record<string, unknown>, ref: React.Ref<unknown>) => {
        ReactMod.useImperativeHandle(ref, () => ({
          seek: jest.fn(),
          pause: jest.fn(),
          resume: jest.fn(),
        }));
        return ReactMod.createElement('AnimatedVideo', props);
      },
    ),
  };
});

jest.mock('react-native-video', () => ({
  ResizeMode: {CONTAIN: 'contain', COVER: 'cover', STRETCH: 'stretch', NONE: 'none'},
  ViewType: {SURFACE: 0},
}));

jest.mock('react-native-reanimated', () => {
  const ReactMod = require('react');
  const {View} = require('react-native');
  return {
    __esModule: true,
    default: {
      View,
      createAnimatedComponent: (component: unknown) => component,
    },
    Easing: {
      out: (fn: unknown) => fn,
      inOut: (fn: unknown) => fn,
      cubic: (v: number) => v,
      quad: (v: number) => v,
    },
    cancelAnimation: jest.fn(),
    useAnimatedProps: (fn: () => object) => fn(),
    useAnimatedStyle: (fn: () => object) => fn(),
    useSharedValue: (initial: unknown) =>
      ReactMod.useRef({
        value: initial,
        get() {
          return this.value;
        },
        set(value: unknown) {
          this.value = value;
        },
      }).current,
    withDelay: (_delay: number, value: unknown) => value,
    withSequence: (...values: unknown[]) => values[values.length - 1],
    withSpring: (value: unknown) => value,
    withTiming: (value: unknown) => value,
  };
});

jest.mock('react-native-svg', () => {
  const ReactMod = require('react');
  const mock = (name: string) => (props: Record<string, unknown>) =>
    ReactMod.createElement(name, props, props.children);
  return {
    __esModule: true,
    default: mock('Svg'),
    G: mock('G'),
    Path: mock('Path'),
  };
});

jest.mock('@expo/vector-icons/MaterialIcons', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('MaterialIcon', props);
});

jest.mock('react-native-haptic-feedback', () => {
  const trigger = jest.fn();
  return {__esModule: true, default: {trigger}, trigger};
});

jest.mock('../src/lib/tv/useTVFocusBorderColor', () => ({
  useTVFocusBorderColor: () => '#FFFFFF',
}));

const mockUseSeekThumbnail = jest.fn((_source, _headers, _time, _enabled, _interval?) => ({
  uri: null as string | null,
  loading: false,
}));
jest.mock('../src/lib/hooks/useSeekThumbnail', () => ({
  useSeekThumbnail: (...args: Parameters<typeof mockUseSeekThumbnail>) => mockUseSeekThumbnail(...args),
}));

jest.mock('../src/platform/feedback', () => ({
  Toast: {show: jest.fn(), SHORT: 0, LONG: 1},
}));

jest.mock('../src/lib/storage', () => ({
  settingsStorage: {
    isAmbientVideoEnabled: () => false,
    getAmbientIntensity: () => 0.35,
    getAmbientSpread: () => 1,
    getAmbientResponseMs: () => 220,
    isVolumeBoostEnabled: () => false,
    isShowTimeRemaining: () => false,
    isHapticFeedbackEnabled: () => false,
  },
}));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}));

jest.mock('expo-brightness', () => ({
  getBrightnessAsync: jest.fn(async () => 0.5),
  restoreSystemBrightnessAsync: jest.fn(async () => undefined),
  setBrightnessAsync: jest.fn(async () => undefined),
}));

jest.mock('../src/components/media-console/components/AmbientBackground', () => 'MockAmbientBackground');

jest.mock('../src/components/media-console/components/Gestures', () => {
  const ReactMod = require('react');
  return (props: Record<string, unknown>) =>
    ReactMod.createElement('MockGestures', props);
});

jest.mock('../src/components/media-console/components/Loader', () => {
  const ReactMod = require('react');
  return {
    Loader: (props: Record<string, unknown>) =>
      ReactMod.createElement('MockLoader', props),
  };
});

jest.mock('../src/components/media-console/components/TopControls', () => {
  const ReactMod = require('react');
  return {
    TopControls: (props: Record<string, unknown>) =>
      ReactMod.createElement('MockTopControls', props),
  };
});

jest.mock('../src/components/media-console/components/BottomControls', () => {
  const ReactMod = require('react');
  return {
    BottomControls: (props: Record<string, unknown>) =>
      ReactMod.createElement('MockBottomControls', props),
  };
});

jest.mock('../src/components/media-console/components/Overlay', () => {
  const ReactMod = require('react');
  return {
    Overlay: (props: Record<string, unknown>) =>
      ReactMod.createElement('MockOverlay', props),
  };
});

jest.mock('../src/components/media-console/components/Error', () => {
  const ReactMod = require('react');
  return {
    Error: (props: Record<string, unknown>) =>
      ReactMod.createElement('MockError', props),
  };
});

import {afterEach, beforeEach, describe, expect, it} from '@jest/globals';
import React from 'react';
import {DeviceEventEmitter, Image, NativeModules, Platform, Text, View} from 'react-native';
import renderer, {act} from 'react-test-renderer';
import {VideoPlayer} from '../src/components/media-console/VideoPlayer';
import {PlayPause} from '../src/components/media-console/components/PlayPause/PlayPause';

const makeAnimations = () =>
  ({
    AnimatedView: View,
    controlsOpacity: {},
    topControl: {},
    bottomControl: {},
    showControlAnimation: jest.fn(),
    hideControlAnimation: jest.fn(),
  }) as any;

const originalIsTV = Object.getOwnPropertyDescriptor(Platform, 'isTV')!;

beforeEach(() => {
  jest.useFakeTimers();
  Object.defineProperty(Platform, 'isTV', {configurable: true, writable: true, value: false});
});

afterEach(() => {
  Object.defineProperty(Platform, 'isTV', originalIsTV);
  jest.useRealTimers();
});

describe('PlayPause button appearance', () => {
  it('renders the classic borderless 70dp icon without a circular badge on mobile', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PlayPause
          animations={makeAnimations()}
          disablePlayPause={false}
          paused={true}
          buffering={false}
          togglePlayPause={jest.fn()}
          resetControlTimeout={jest.fn()}
          showControls={true}
          primaryColor="#FFFFFF"
          controlScale={1}
        />,
      );
    });

    const icon = tree.root.findByType('MaterialIcon' as any);
    expect(icon.props.name).toBe('play-arrow');
    expect(icon.props.size).toBe(70);
    expect(icon.props.color).toBe('rgba(255,255,255,1)');

    const viewsInsideControl = tree.root
      .findAllByType(View)
      .filter(node => node.props.style?.backgroundColor === 'rgba(18, 18, 22, 0.56)');
    expect(viewsInsideControl).toHaveLength(0);

    act(() => {
      tree.update(
        <PlayPause
          animations={makeAnimations()}
          disablePlayPause={false}
          paused={false}
          buffering={false}
          togglePlayPause={jest.fn()}
          resetControlTimeout={jest.fn()}
          showControls={true}
          primaryColor="#FFFFFF"
          controlScale={1.2}
        />,
      );
    });

    const pauseIcon = tree.root.findByType('MaterialIcon' as any);
    expect(pauseIcon.props.name).toBe('pause');
    expect(pauseIcon.props.size).toBe(84);

    act(() => tree.unmount());
  });
});

describe('VideoPlayer playback state sync', () => {
  const mountPlayer = (props: Record<string, unknown> = {}) => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <VideoPlayer
          source={{uri: 'https://example.com/video.mp4'}}
          showControls={true}
          paused={false}
          {...props}
        />,
      );
    });
    const video = () => tree.root.findByType('AnimatedVideo' as any);
    const gestures = () => tree.root.findByType('MockGestures' as any);
    const load = (currentTime = 0, duration = 120) => {
      act(() => {
        video().props.onLoad({currentTime, duration, naturalSize: {width: 1920, height: 1080}});
      });
    };
    return {tree, video, gestures, load};
  };

  it('pauses Android playback on focus loss until the viewer resumes', () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
    const {tree, video, gestures, load} = mountPlayer();
    try {
      load();
      expect(video().props.paused).toBe(false);
      act(() => video().props.onAudioFocusChanged?.({hasAudioFocus: false}));
      expect(video().props.paused).toBe(true);
      act(() => video().props.onAudioFocusChanged?.({hasAudioFocus: true}));
      act(() => video().props.onPlaybackRateChange({playbackRate: 1}));
      expect(video().props.paused).toBe(true);
      act(() => gestures().props.togglePlayPause());
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
      Object.defineProperty(Platform, 'OS', {configurable: true, value: originalOS});
    }
  });

  it.each([false, true])('pauses iOS playback on interruption (seeking=%s)', seeking => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', {configurable: true, value: 'ios'});
    NativeModules.VegaAudioInterruption = {addListener: jest.fn(), removeListeners: jest.fn()};
    const {tree, video, gestures, load} = mountPlayer({horizontalSeek: true});
    try {
      load();
      expect(video().props.paused).toBe(false);
      if (seeking) act(() => gestures().props.onHorizontalSeek(10));
      act(() => DeviceEventEmitter.emit('VegaAudioInterruptionBegan'));
      if (seeking) {
        act(() => gestures().props.onHorizontalSeek(10, true));
        act(() => video().props.onSeek({currentTime: 10, seekTime: 10}));
      }
      expect(video().props.paused).toBe(true);
      act(() => {
        jest.advanceTimersByTime(1000);
        video().props.onPlaybackRateChange({playbackRate: 1});
      });
      expect(video().props.paused).toBe(true);
      act(() => gestures().props.togglePlayPause());
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
      delete NativeModules.VegaAudioInterruption;
      Object.defineProperty(Platform, 'OS', {configurable: true, value: originalOS});
    }
  });

  it.each([
    {disableGesture: false, horizontalSeek: false, horizontalSeekSeconds: 120},
    {disableGesture: true, horizontalSeek: true, horizontalSeekSeconds: 180},
  ])('allows horizontal seek and sensitivity to be configured separately (%j)', props => {
    const {tree, gestures, load} = mountPlayer(props);
    try {
      expect(gestures().props.horizontalSeek).toBe(false);
      load();
      expect(gestures().props.horizontalSeek).toBe(props.horizontalSeek);
      expect(gestures().props.horizontalSeekSeconds).toBe(props.horizontalSeekSeconds);
      expect(gestures().props.disableGesture).toBe(props.disableGesture);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('passes initial and swiped screen brightness to the glow independently of saved intensity', async () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
    const settings = require('../src/lib/storage').settingsStorage;
    const enabled = jest.spyOn(settings, 'isAmbientVideoEnabled').mockReturnValue(true);
    const {tree, gestures} = mountPlayer();
    try {
      const glow = () => tree.root.findByType('MockAmbientBackground' as any).props;
      await act(async () => {await Promise.resolve();});
      expect(glow().brightness).toBe(0.5);
      for (const level of [0.2, 0, 0.8, 1]) {
        act(() => gestures().props.onBrightnessChange(level));
        expect(glow()).toMatchObject({brightness: level, intensity: 0.35});
      }
    } finally {
      act(() => tree.unmount());
      enabled.mockRestore();
      Object.defineProperty(Platform, 'OS', {configurable: true, value: originalOS});
    }
  });

  it('previews delta, pauses while swiping, and restores playback on commit or cancel', () => {
    const onUserSeek = jest.fn();
    const {tree, video, gestures, load} = mountPlayer({
      horizontalSeek: true,
      showControls: false,
      onUserSeek,
    });
    const seekTime = () => tree.root.findAllByType(Text)
      .find(node => node.props.testID === 'swipe-seek-time')?.props.children;
    const seekDelta = () => tree.root.findAllByType(Text)
      .find(node => node.props.testID === 'swipe-seek-delta')?.props.children;
    try {
      load(38);
      expect(video().props.paused).toBe(false);

      act(() => gestures().props.onHorizontalSeek(24));
      expect(seekTime()).toBe('01:02');
      expect(seekDelta()).toBe('+00:24');
      expect(video().props.paused).toBe(true);
      expect(onUserSeek).not.toHaveBeenCalled();

      act(() => video().props.onPlaybackRateChange({playbackRate: 0}));
      act(() => video().props.onProgress({currentTime: 45, playableDuration: 72}));
      act(() => gestures().props.onHorizontalSeek(24, true));
      expect(onUserSeek).toHaveBeenLastCalledWith(62);
      expect(seekTime()).toBe('01:02');
      expect(seekDelta()).toBe('+00:24');
      expect(video().props.paused).toBe(false);
      expect(tree.root.findByType('MockBottomControls' as any).props.currentTime).toBe(62);

      act(() => gestures().props.onHorizontalSeek(-15));
      expect(seekTime()).toBe('00:47');
      expect(seekDelta()).toBe('-00:15');
      expect(video().props.paused).toBe(true);

      act(() => gestures().props.onHorizontalSeek(100));
      expect(seekTime()).toBe('02:00');
      expect(seekDelta()).toBe('+00:58');
      act(() => gestures().props.onHorizontalSeek(null));
      expect(onUserSeek).toHaveBeenCalledTimes(1);
      expect(seekTime()).toBeUndefined();
      expect(seekDelta()).toBeUndefined();
      expect(video().props.paused).toBe(false);
      expect(tree.root.findByType('MockBottomControls' as any).props.currentTime).toBe(62);

      // Stays paused if the user paused manually before swiping.
      act(() => gestures().props.togglePlayPause());
      expect(video().props.paused).toBe(true);
      act(() => gestures().props.onHorizontalSeek(10));
      expect(video().props.paused).toBe(true);
      act(() => gestures().props.onHorizontalSeek(10, true));
      expect(video().props.paused).toBe(true);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('shows the frame for the swiped position and clears it on release', () => {
    mockUseSeekThumbnail.mockImplementation((_source, _headers, time, enabled) => ({
      uri: enabled ? `file://frame-${time}.jpg` : null,
      loading: false,
    }));
    const {tree, video, gestures, load} = mountPlayer({horizontalSeek: true});
    const preview = () => tree.root.findAllByType(Image)
      .find(node => node.props.testID === 'swipe-seek-frame');

    try {
      load(38);
      expect(preview()).toBeUndefined();
      act(() => gestures().props.onHorizontalSeek(0));
      expect(mockUseSeekThumbnail).toHaveBeenLastCalledWith(
        'https://example.com/video.mp4', {}, 38000, true, 160,
      );
      expect(preview()?.props.source).toEqual({uri: 'file://frame-38000.jpg'});
      expect(video().props.paused).toBe(true);

      act(() => gestures().props.onHorizontalSeek(24));
      expect(preview()?.props.source).toEqual({uri: 'file://frame-62000.jpg'});
      act(() => gestures().props.onHorizontalSeek(24, true));
      expect(preview()).toBeUndefined();
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
      mockUseSeekThumbnail.mockImplementation(() => ({uri: null, loading: false}));
    }
  });

  it('keeps reporting hidden TV progress and restores the last sample on reveal', () => {
    (Platform as any).isTV = true;
    const onProgress = jest.fn();
    const {tree, video, load} = mountPlayer({showControls: false, onProgress});
    const controls = () => tree.root.findByType('MockBottomControls' as any);
    try {
      load();
      for (const time of [10, 25, 42]) {
        act(() => video().props.onProgress({currentTime: time, playableDuration: 72}));
      }
      expect(onProgress).toHaveBeenCalledTimes(3);
      expect(controls().props.currentTime).toBe(0);
      act(() => tree.update(
        <VideoPlayer source={{uri: 'https://example.com/video.mp4'}}
          showControls paused={false} onProgress={onProgress} />,
      ));
      expect(controls().props.currentTime).toBe(42);
      act(() => video().props.onProgress({currentTime: 43, playableDuration: 76}));
      expect(controls().props.currentTime).toBe(43);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('uses the latest hidden TV position for a relative seek', () => {
    (Platform as any).isTV = true;
    const {tree, video, load, gestures} = mountPlayer({showControls: false});
    try {
      load();
      act(() => video().props.onProgress({currentTime: 38, playableDuration: 66}));
      act(() => gestures().props.forward(15));
      expect(tree.root.findByType('MockBottomControls' as any).props.currentTime).toBe(53);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('keeps the built-in timeline idle while the TV player provides its own controls', () => {
    const originalOS = Platform.OS;
    Object.defineProperty(Platform, 'OS', {configurable: true, value: 'android'});
    (Platform as any).isTV = true;
    const onProgress = jest.fn();
    const {tree, video, load} = mountPlayer({hideAllControlls: true, onProgress});
    try {
      load();
      const before = video().props;
      expect(before.animatedProps).toBeUndefined();
      act(() => video().props.onProgress({currentTime: 51, playableDuration: 71}));
      expect(onProgress).toHaveBeenCalledWith(expect.objectContaining({currentTime: 51}));
      expect(video().props).toBe(before);
      expect(tree.root.findAllByType('MockBottomControls' as any)).toHaveLength(0);
    } finally {
      Object.defineProperty(Platform, 'OS', {configurable: true, value: originalOS});
      act(() => tree.unmount());
    }
  });

  it('stays playing when ExoPlayer emits playbackRate=0 right before onBuffer(true)', () => {
    const {tree, video, load} = mountPlayer();
    try {
      load();
      expect(video().props.paused).toBe(false);

      act(() => {
        video().props.onPlaybackRateChange({playbackRate: 0});
        video().props.onBuffer({isBuffering: true});
      });
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(video().props.paused).toBe(false);

      act(() => {
        video().props.onBuffer({isBuffering: false});
        video().props.onPlaybackRateChange({playbackRate: 1});
      });
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('stays playing after forward/rewind skips and native seek buffering', () => {
    const {tree, video, gestures, load} = mountPlayer();
    try {
      load(20, 120);

      act(() => {
        gestures().props.forward(15);
        video().props.onPlaybackRateChange({playbackRate: 0});
        video().props.onBuffer({isBuffering: true});
        video().props.onSeek({currentTime: 35, seekTime: 35});
        video().props.onBuffer({isBuffering: false});
      });
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(video().props.paused).toBe(false);

      const forwardBtn = tree.root
        .findAllByProps({accessibilityLabel: 'Forward 15 seconds'})
        .find(node => typeof node.props.onPress === 'function')!;
      act(() => {
        forwardBtn.props.onPress();
        video().props.onPlaybackRateChange({playbackRate: 0});
        video().props.onBuffer({isBuffering: true});
        video().props.onSeek({currentTime: 50, seekTime: 50});
        video().props.onBuffer({isBuffering: false});
      });
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(video().props.paused).toBe(false);

      act(() => {
        gestures().props.rewind(15);
        video().props.onPlaybackRateChange({playbackRate: 0});
        video().props.onBuffer({isBuffering: true});
        video().props.onSeek({currentTime: 35, seekTime: 35});
        video().props.onBuffer({isBuffering: false});
      });
      act(() => {
        jest.advanceTimersByTime(1000);
      });
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('keeps manual pause paused when buffering ends (no oscillation)', () => {
    const {tree, video, gestures, load} = mountPlayer();
    try {
      load();

      act(() => {
        gestures().props.togglePlayPause();
      });
      expect(video().props.paused).toBe(true);

      act(() => {
        video().props.onBuffer({isBuffering: true});
        video().props.onBuffer({isBuffering: false});
        jest.advanceTimersByTime(1000);
      });
      expect(video().props.paused).toBe(true);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('syncs genuine external pause and resume via playbackRateChange after buffer settle window', () => {
    const {tree, video, load} = mountPlayer();
    try {
      load();
      act(() => {
        jest.advanceTimersByTime(1000);
      });

      act(() => {
        video().props.onPlaybackRateChange({playbackRate: 0});
      });
      expect(video().props.paused).toBe(false);

      act(() => {
        jest.advanceTimersByTime(200);
      });
      expect(video().props.paused).toBe(true);

      act(() => {
        video().props.onPlaybackRateChange({playbackRate: 1});
      });
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
    }
  });

  it('does not get stuck paused after playbackSuspended ends', () => {
    const {tree, video, load} = mountPlayer({playbackSuspended: false});
    try {
      load();
      act(() => {
        jest.advanceTimersByTime(1000);
      });

      act(() => {
        tree.update(
          <VideoPlayer
            source={{uri: 'https://example.com/video.mp4'}}
            showControls={true}
            paused={false}
            playbackSuspended={true}
          />,
        );
      });
      expect(video().props.paused).toBe(true);

      act(() => {
        video().props.onPlaybackRateChange({playbackRate: 0});
        jest.advanceTimersByTime(500);
      });

      act(() => {
        tree.update(
          <VideoPlayer
            source={{uri: 'https://example.com/video.mp4'}}
            showControls={true}
            paused={false}
            playbackSuspended={false}
          />,
        );
        video().props.onPlaybackRateChange({playbackRate: 0});
        jest.advanceTimersByTime(500);
      });
      expect(video().props.paused).toBe(false);
    } finally {
      act(() => tree.unmount());
    }
  });
});
