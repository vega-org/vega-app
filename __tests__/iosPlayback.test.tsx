import React, {createRef} from 'react';
import TestRenderer, {act} from 'react-test-renderer';
import {DeviceEventEmitter, NativeModules} from 'react-native';
import type {VideoRef} from 'react-native-video';
import VideoSurface from '../src/components/media-console/VideoSurface.ios';
import {canTryContainerCompatibility, iosPlaybackSessionKey, needsContainerCompatibility} from '../src/lib/player/iosPlaybackRoute';
import fs from 'node:fs';
import path from 'node:path';

jest.mock('react-native-reanimated', () => ({
  __esModule: true, default: {createAnimatedComponent: () => {throw Error('A command ref is not a host view');}},
}));
jest.mock('react-native', () => {
  const React = require('react');
  return {
    Appearance: {getColorScheme: () => 'dark', setColorScheme: jest.fn(), addChangeListener: () => ({remove: jest.fn()})},
    AppState: {currentState: 'active', addEventListener: () => ({remove: jest.fn()})},
    AccessibilityInfo: {isReduceMotionEnabled: async () => false, addEventListener: () => ({remove: jest.fn()})},
    Dimensions: {get: () => ({width: 390, height: 844}), addEventListener: () => ({remove: jest.fn()})},
    Platform: {OS: 'ios', select: (spec: Record<string, unknown>) => spec.ios ?? spec.default},
    StyleSheet: {flatten: (s: unknown) => s, create: <T,>(s: T) => s},
    DeviceEventEmitter: {emit: jest.fn()},
    NativeModules: {VegaNativeVideoManager: {command: jest.fn()}},
    findNodeHandle: (view: any) => view?.nativeTag ?? null,
    requireNativeComponent: () => React.forwardRef((props: any, ref: any) => {
      React.useImperativeHandle(ref, () => ({nativeTag: 42}));
      return React.createElement('CompatibilitySurface', props);
    }),
  };
});
jest.mock('../src/platform/feedback', () => ({Toast: {show: jest.fn(), LONG: 1}}));
jest.mock('react-native-video', () => {
  const React = require('react');
  return {__esModule: true, default: React.forwardRef((props: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      seek: jest.fn(), pause: jest.fn(), resume: jest.fn(), setVolume: jest.fn(),
      getCurrentPosition: async () => 12,
      enterPictureInPicture: jest.fn(), exitPictureInPicture: jest.fn(),
      restoreUserInterfaceForPictureInPictureStopCompleted: jest.fn(),
    }));
    return React.createElement('AVPlayer', props);
  })};
});

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let renderer: TestRenderer.ReactTestRenderer | undefined;
const source = {uri: 'https://example.test/movie.mp4', headers: {Referer: 'origin', Authorization: 'test-only'}, startPosition: 7000};
const formatError = {error: {domain: 'AVFoundationErrorDomain', code: -11828}};
const host = (name = 'AVPlayer') => renderer!.root.findByType(name as any);
async function mount(props: any = {}, ref = createRef<VideoRef>()) {
  await act(async () => {renderer = TestRenderer.create(<VideoSurface source={source} {...props} ref={ref} />);});
  return ref;
}
afterEach(async () => {
  if (renderer) await act(async () => renderer!.unmount());
  renderer = undefined;
  jest.clearAllMocks();
});

test('iOS surface is imported without wrapping its command ref in Reanimated', () => {
  const player = fs.readFileSync(path.join(__dirname, '../src/components/media-console/VideoPlayer.tsx'), 'utf8');
  expect(player).toContain("import AnimatedVideo from './VideoSurface'");
  expect(player).not.toMatch(/createAnimatedComponent/);
});

test('AVPlayer receives source headers, native controls, transport and subtitle props', async () => {
  const onSeek = jest.fn(), onPip = jest.fn(), onRate = jest.fn();
  const ref = await mount({paused: true, volume: .4, rate: 1.5, playInBackground: true,
    enterPictureInPictureOnLeave: true, selectedTextTrack: {type: 'disabled'},
    onSeek, onPictureInPictureStatusChanged: onPip, onPlaybackRateChange: onRate});
  expect(host().props).toMatchObject({source, paused: true, volume: .4, rate: 1.5,
    playInBackground: true, enterPictureInPictureOnLeave: true, selectedTextTrack: {type: 'disabled'}});
  ref.current!.seek(22); ref.current!.pause(); ref.current!.resume(); ref.current!.setVolume(.3);
  ref.current!.enterPictureInPicture(); ref.current!.exitPictureInPicture();
  ref.current!.restoreUserInterfaceForPictureInPictureStopCompleted(true);
  expect(ref.current!.seek).toHaveBeenCalledWith(22);
  expect(await ref.current!.getCurrentPosition()).toBe(12);
  host().props.onSeek({currentTime: 22}); host().props.onPictureInPictureStatusChanged({isActive: true});
  host().props.onPlaybackRateChange({playbackRate: 1.5});
  expect(onSeek).toHaveBeenCalled(); expect(onPip).toHaveBeenCalled(); expect(onRate).toHaveBeenCalled();
  await act(async () => renderer!.unmount()); renderer = undefined;
  expect(ref.current).toBeNull();
});

test.each(['https://host/movie.m3u8', 'file:///movie.mov', 'https://host/download?id=1'])('AVPlayer is the default for %s', async uri => {
  await mount({source: {uri}}); expect(host()).toBeDefined();
});

test('known MKV uses compatibility and its commands target the native view', async () => {
  const onRate = jest.fn();
  const ref = await mount({source: {uri: 'https://host/Movie.MKV?token=test'}, onPlaybackRateChange: onRate});
  expect(renderer!.root.findAllByType('AVPlayer' as any)).toHaveLength(0);
  ref.current!.seek(30); ref.current!.pause(); ref.current!.resume();
  expect(NativeModules.VegaNativeVideoManager.command.mock.calls).toEqual([[42, 'seek', 30], [42, 'pause', 0], [42, 'resume', 0]]);
  await act(async () => host('CompatibilitySurface').props.onVegaEvent({nativeEvent: {event: 'seek', payload: {currentTime: 30}}}));
  expect(await ref.current!.getCurrentPosition()).toBe(30);
  host('CompatibilitySurface').props.onVegaEvent({nativeEvent: {event: 'playbackRateChange', payload: {playbackRate: 1}}});
  expect(onRate).toHaveBeenCalledWith({playbackRate: 1});
});

test('an unsupported startup format falls back once, preserving headers and restart position', async () => {
  const onError = jest.fn(); await mount({onError}); const old = host().props.onError;
  await act(async () => old(formatError));
  expect(host('CompatibilitySurface').props.source).toEqual(source);
  expect(onError).not.toHaveBeenCalled();
  await act(async () => old(formatError));
  const failure = {error: {domain: 'VegaPlayback', code: 12}};
  const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  host('CompatibilitySurface').props.onVegaEvent({nativeEvent: {event: 'error', payload: failure}});
  expect(onError).toHaveBeenCalledTimes(1); expect(onError).toHaveBeenCalledWith(failure);
  consoleError.mockRestore();
});

test.each([-1001, -1003, -1200, -1100])('network error %s is not disguised as a codec failure', async code => {
  const onError = jest.fn(); await mount({onError}); const error = {error: {domain: 'NSURLErrorDomain', code}};
  await act(async () => host().props.onError(error));
  expect(host()).toBeDefined(); expect(onError).toHaveBeenCalledWith(error);
});

test('errors after successful playback go to normal resume/retry handling', async () => {
  const onError = jest.fn(); await mount({onError});
  await act(async () => host().props.onLoad({currentTime: 70}));
  await act(async () => host().props.onError(formatError));
  expect(host()).toBeDefined(); expect(onError).toHaveBeenCalledWith(formatError);
});

test('FairPlay and bundled numeric assets stay with AVPlayer', async () => {
  const onError = jest.fn(); await mount({source: {...source, drm: {type: 'fairplay'}}, onError});
  await act(async () => host().props.onError(formatError)); expect(onError).toHaveBeenCalledWith(formatError);
  await act(async () => renderer!.update(<VideoSurface source={3} />)); expect(host().props.source).toBe(3);
});

test('source switching resets fallback and discards events from the old session', async () => {
  const onError = jest.fn(), onLoad = jest.fn(); await mount({onError, onLoad});
  const oldError = host().props.onError, oldLoad = host().props.onLoad;
  await act(async () => oldError(formatError));
  await act(async () => renderer!.update(<VideoSurface source={{uri: 'https://host/next.mp4'}} onError={onError} onLoad={onLoad} />));
  await act(async () => {oldError(formatError); oldLoad({currentTime: 1});});
  expect(host().props.source.uri).toContain('next.mp4'); expect(onError).not.toHaveBeenCalled(); expect(onLoad).not.toHaveBeenCalled();
});

test('adding an external subtitle moves to compatibility at the live position', async () => {
  await mount(); await act(async () => host().props.onProgress({currentTime: 95}));
  const textTracks = [{uri: 'file:///sub.srt', type: 'application/x-subrip', title: 'English', language: 'en'}];
  await act(async () => renderer!.update(<VideoSurface source={{...source, textTracks} as any} />));
  expect(host('CompatibilitySurface').props.source).toMatchObject({startPosition: 95000, textTracks, headers: source.headers});
});

test('repeated mount and unmount releases both kinds of imperative refs', async () => {
  for (let i = 0; i < 6; i++) {
    const ref = await mount({source: {uri: `https://host/${i}.${i % 2 ? 'mkv' : 'mp4'}`}});
    expect(typeof ref.current!.seek).toBe('function');
    await act(async () => renderer!.unmount()); renderer = undefined; expect(ref.current).toBeNull();
  }
});

test('source identity changes for credentials, but not subtitle, metadata or buffer updates', () => {
  const key = iosPlaybackSessionKey(source);
  expect(iosPlaybackSessionKey({...source, textTracks: [{uri: 'new'}], metadata: {title: 'new'}, bufferConfig: {}})).toBe(key);
  expect(iosPlaybackSessionKey({...source, headers: {Authorization: 'test-only', Referer: 'origin'}})).toBe(key);
  expect(iosPlaybackSessionKey({...source, headers: {Authorization: 'new'}})).not.toBe(key);
  expect(iosPlaybackSessionKey({...source, startPosition: 0})).not.toBe(key);
  expect(needsContainerCompatibility({uri: 'https://host/file.mkv', type: 'm3u8'})).toBe(false);
  expect(canTryContainerCompatibility(source, undefined, {error: 'resource unavailable'})).toBe(false);
  expect(canTryContainerCompatibility(1, undefined, formatError)).toBe(false);
  expect(DeviceEventEmitter.emit).not.toHaveBeenCalled();
});


test('a transparent Android subtitle background never suppresses native iOS captions', async () => {
  await mount({subtitleStyle: {opacity: 0, fontSize: 22}});
  expect(host().props.subtitleStyle).toEqual({opacity: 1});
});


test('disposed compatibility sessions ignore callbacks and retained command handles', async () => {
  const onProgress = jest.fn();
  const ref = await mount({source: {uri: 'https://host/video.mkv'}, onProgress});
  const commands = ref.current!;
  const event = host('CompatibilitySurface').props.onVegaEvent;
  await act(async () => renderer!.unmount()); renderer = undefined;
  jest.clearAllMocks();
  commands.seek(50);
  event({nativeEvent: {event: 'progress', payload: {currentTime: 50}}});
  expect(NativeModules.VegaNativeVideoManager.command).not.toHaveBeenCalled();
  expect(onProgress).not.toHaveBeenCalled();
});
