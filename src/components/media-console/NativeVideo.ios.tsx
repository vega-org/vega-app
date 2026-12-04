import React, {forwardRef, useLayoutEffect, useRef, useState} from 'react';
import {DeviceEventEmitter} from 'react-native';
import Video, {type VideoRef} from 'react-native-video';
import CompatibilityVideo from './CompatibilityVideo.ios';
import {canTryContainerCompatibility, iosPlaybackSessionKey, needsContainerCompatibility} from '../../lib/player/iosPlaybackRoute';

type Props = React.ComponentProps<typeof Video>;

const PlaybackSession = forwardRef<VideoRef, Props>((props, ref) => {
  const required = needsContainerCompatibility(props.source, props.drm);
  const [route, setRoute] = useState<{compatibility: boolean; startPosition?: number}>(() => ({compatibility: required}));
  const compatibility = route.compatibility;
  const active = useRef(false);
  const loaded = useRef(false);
  const attempted = useRef(compatibility);
  const source = typeof props.source === 'object' ? props.source : undefined;
  const uri = source?.uri;
  const position = useRef((source?.startPosition ?? 0) / 1000);
  useLayoutEffect(() => {
    if (required && !compatibility) {
      attempted.current = true;
      setRoute({compatibility: true, startPosition: position.current * 1000});
    }
  }, [required, compatibility]);
  useLayoutEffect(() => {
    active.current = true;
    DeviceEventEmitter.emit('VegaIOSPlaybackRoute', {uri, compatibility: false});
    // Do not infer HDR from a filename or resolution on the direct native path.
    DeviceEventEmitter.emit('VegaIOSPlaybackInfo', {uri, cleared: true});
    return () => {
      active.current = false;
      DeviceEventEmitter.emit('VegaIOSPlaybackInfo', {uri, cleared: true});
    };
  }, [uri]);

  if (compatibility) return <CompatibilityVideo {...props} ref={ref}
    source={source && route.startPosition !== undefined ? {...source, startPosition: route.startPosition} : props.source} />;

  // On iOS this component uses AVPlayer + AVPlayerLayer. Preserve the full
  // command ref, FairPlay, tracks, PiP, background audio and event API.
  return <Video {...props} ref={ref}
    // The app's opacity setting means subtitle BACKGROUND opacity on Android.
    // RNV iOS interprets zero as suppressing all captions, so keep native captions.
    subtitleStyle={{opacity: 1}}
    source={required && source ? {...source, textTracks: []} : props.source}
    onProgress={event => {
      if (!active.current || attempted.current) return;
      position.current = event.currentTime;
      props.onProgress?.(event);
    }}
    onLoad={event => {
      if (!active.current || attempted.current) return;
      DeviceEventEmitter.emit('VegaIOSPlaybackRoute', {uri, compatibility: false});
      loaded.current = true;
      position.current = event.currentTime;
      props.onLoad?.(event);
    }}
    onError={event => {
      if (!active.current || attempted.current) return;
      if (!loaded.current && canTryContainerCompatibility(props.source, props.drm, event)) {
        attempted.current = true;
        setRoute({compatibility: true});
      } else {
        props.onError?.(event);
      }
    }} />;
});
PlaybackSession.displayName = 'AVPlayerSession';

const NativeVideo = forwardRef<VideoRef, Props>((props, ref) =>
  <PlaybackSession key={iosPlaybackSessionKey(props.source, props.drm)} {...props} ref={ref} />,
);
NativeVideo.displayName = 'NativeVideo';
export default NativeVideo;
