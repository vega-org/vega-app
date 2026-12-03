import React, {forwardRef, useLayoutEffect, useImperativeHandle, useRef} from 'react';
import {DeviceEventEmitter, findNodeHandle, NativeModules, requireNativeComponent, View, type NativeSyntheticEvent} from 'react-native';
import Video, {type VideoRef} from 'react-native-video';
import {Toast} from '../../platform/feedback';

type Props = React.ComponentProps<typeof Video>;
type Event = {event: string; payload: any};
const Surface = requireNativeComponent<any>('VegaNativeVideo');

// Compatibility path for containers AVPlayer cannot open directly.
const AetherVideo = forwardRef<VideoRef, Props>((props, forwardedRef) => {
  const view = useRef<View>(null);
  const time = useRef(0);
  const active = useRef(false);
  const source = typeof props.source === 'object' ? props.source : undefined;
  const uri = (source as any)?.uri;
  const command = (action: string, value = 0) => {
    if (!active.current) return;
    const tag = findNodeHandle(view.current);
    if (tag != null) NativeModules.VegaNativeVideoManager.command(tag, action, value);
  };
  useLayoutEffect(() => {
    active.current = true;
    time.current = 0;
    DeviceEventEmitter.emit('VegaIOSPlaybackInfo', {uri, cleared: true});
    return () => { active.current = false; DeviceEventEmitter.emit('VegaIOSPlaybackInfo', {uri, cleared: true}); };
  }, [uri]);
  useImperativeHandle(forwardedRef, () => ({
    seek: (seconds: number) => command('seek', seconds),
    pause: () => command('pause'), resume: () => command('resume'),
    setVolume: (value: number) => command('volume', value),
    getCurrentPosition: async () => time.current,
    enterPictureInPicture: () => command('pip'),
    exitPictureInPicture: () => command('exitPip'),
    restoreUserInterfaceForPictureInPictureStopCompleted: () => {},
  } as unknown as VideoRef));
  const onEvent = ({nativeEvent: {event, payload}}: NativeSyntheticEvent<Event>) => {
    if (!active.current) return;
    if (['load', 'progress', 'seek'].includes(event) && Number.isFinite(payload.currentTime)) time.current = payload.currentTime;
    if (event === 'load') DeviceEventEmitter.emit('VegaIOSPlaybackRoute', {uri, compatibility: true});
    if (event === 'info') {
      DeviceEventEmitter.emit('VegaIOSPlaybackInfo', {uri, ...payload});
      console.info('[iOSPlayback]', payload);
      return;
    }
    if (event === 'notice') { Toast.show(payload.message, Toast.LONG); return; }
    const callback = ({loadStart: props.onLoadStart, load: props.onLoad,
      progress: props.onProgress, buffer: props.onBuffer, error: props.onError,
      seek: props.onSeek, end: props.onEnd, audioTracks: props.onAudioTracks,
      textTracks: props.onTextTracks, playbackRateChange: props.onPlaybackRateChange, pip: props.onPictureInPictureStatusChanged} as Record<string, any>)[event];
    if (event === 'error') console.error('[iOSPlayback] Native error', payload);
    callback?.(payload);
  };
  return <Surface ref={view} style={props.style} source={source}
    paused={props.paused ?? false} muted={props.muted ?? false} volume={props.volume ?? 1}
    rate={props.rate ?? 1} resizeMode={props.resizeMode ?? 'contain'}
    selectedAudioTrack={props.selectedAudioTrack ?? {type: 'system'}}
    selectedTextTrack={props.selectedTextTrack ?? {type: 'disabled'}}
    subtitleDelayMs={(props as any).subtitleDelayMs ?? 0} audioDelayMs={(props as any).audioDelayMs ?? 0}
    onVegaEvent={onEvent} />;
});
AetherVideo.displayName = 'AetherVideo';
export default AetherVideo;
