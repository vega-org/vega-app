import React, {useSyncExternalStore} from 'react';
import {findNodeHandle, Text, View, type LayoutChangeEvent} from 'react-native';
import type {PlayerControlStyle} from '../../lib/player/controlStyle';
import {liveTimeLabel, type PlaybackTimeline} from '../../lib/player/liveTimeline';
import {activeChapterFor, type Chapter} from '../../lib/player/chapters';
import TVFocusPressable from './TVFocusPressable';

// One clock per player instance. A hidden timeline has no subscribers, and
// on remount React reads the latest sample before displaying the controls.
export function createPlaybackClock() {
  let time = 0;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => time,
    set(next: number) {
      if (next === time) return;
      time = next;
      listeners.forEach(notify => notify());
    },
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => {listeners.delete(notify);};
    },
  };
}

const formatTVTimelineTime = (time: number): string => {
  if (!Number.isFinite(time) || time < 0) return '00:00';
  const seconds = Math.floor(time);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  const minuteText = minutes.toString().padStart(2, '0');
  const secondText = remainder.toString().padStart(2, '0');
  return hours > 0
    ? `${hours}:${minuteText}:${secondText}`
    : `${minuteText}:${secondText}`;
};

const noopSubscribe = () => () => {};

type Props = {
  clock: ReturnType<typeof createPlaybackClock>;
  window: PlaybackTimeline;
  scrubPosition: number | null;
  showTimeRemaining: boolean;
  appearance: PlayerControlStyle;
  primary: string;
  handle: number | null;
  onHandle: (handle: number | null) => void;
  onTopInset?: (distanceFromBottom: number) => void;
  nextUp: number | null;
  nextDown: number | null;
  focusProps: React.ComponentProps<typeof TVFocusPressable>;
  onPress: () => void;
  visible?: boolean;
  chapters?: Chapter[];
};

export function TVPlayerTimeline({
  clock, window, scrubPosition, showTimeRemaining, appearance, primary,
  handle, onHandle, onTopInset, nextUp, nextDown, focusProps, onPress, visible = true, chapters,
}: Props) {
  const ref = React.useRef<View>(null);
  const [trackWidth, setTrackWidth] = React.useState(0);
  const handleTrackLayout = React.useCallback((event: LayoutChangeEvent) => {
    const next = event.nativeEvent.layout.width;
    if (next > 0) setTrackWidth(prev => (prev === next ? prev : next));
  }, []);
  const getDisplayTime = React.useCallback(
    () => (window.isLive ? clock.getSnapshot() : Math.floor(Math.max(0, clock.getSnapshot()))),
    [clock, window.isLive],
  );
  const time = useSyncExternalStore(
    visible && scrubPosition === null ? clock.subscribe : noopSubscribe,
    getDisplayTime,
  );
  const position = scrubPosition ?? time;
  const currentChapter = activeChapterFor(chapters, position);
  const {duration, isLive, canSeek} = window;
  const elapsed = formatTVTimelineTime(position);
  const remaining = formatTVTimelineTime(Math.max(0, duration - position));
  const total = formatTVTimelineTime(duration);
  const end = duration <= 0 ? '--:--' : showTimeRemaining ? '-' + remaining : total;
  const percent = duration > 0 ? Math.min(100, Math.max(0, 100 * position / duration)) : 0;
  const height = 5 * appearance.scale * appearance.seekbarScale;
  const bottom = 62 * appearance.scale;
  const accessibilityTime = duration <= 0 ? 'unknown duration'
    : showTimeRemaining ? '-' + remaining + ' remaining' : total + ' total';
  const containerStyle = React.useMemo(
    () => [
      {
        position: 'absolute' as const,
        left: '10%' as const,
        right: '10%' as const,
        bottom,
        padding: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: 'transparent',
        backgroundColor: 'rgba(20,20,20,0.65)',
        opacity: appearance.controlOpacity,
        zIndex: 65,
      },
      !visible && {display: 'none' as const},
    ],
    [bottom, appearance.controlOpacity, visible],
  );
  const trackStyle = React.useMemo(
    () => ({
      height,
      borderRadius: height / 2,
      backgroundColor: 'rgba(255,255,255,0.35)',
      overflow: 'hidden' as const,
    }),
    [height],
  );
  const fillStyle = React.useMemo(
    () =>
      trackWidth > 0
        ? {
            height,
            width: trackWidth,
            borderRadius: height / 2,
            backgroundColor: primary,
            transform: [{translateX: -trackWidth * (1 - percent / 100)}],
          }
        : {
            height,
            width: `${percent}%` as const,
            borderRadius: height / 2,
            backgroundColor: primary,
          },
    [height, percent, primary, trackWidth],
  );
  const textStyle = React.useMemo(
    () => ({
      color: 'white',
      fontSize: 14 * appearance.scale,
      fontVariant: ['tabular-nums' as const],
      marginTop: 6,
      textAlign: 'center' as const,
    }),
    [appearance.scale],
  );
  return (
    <TVFocusPressable
      {...focusProps}
      ref={ref}
      focusable={visible ? focusProps.focusable : false}
      isTVSelectable={visible ? focusProps.isTVSelectable : false}
      pointerEvents={visible ? 'auto' : 'none'}
      focusWidth={2}
      onLayout={event => {
        onHandle(findNodeHandle(ref.current));
        const measured = event.nativeEvent.layout.height;
        if (visible && measured > 0) onTopInset?.(bottom + measured);
      }}
      nextFocusLeft={handle ?? undefined}
      nextFocusRight={handle ?? undefined}
      nextFocusUp={nextUp ?? undefined}
      nextFocusDown={nextDown ?? undefined}
      accessibilityRole="adjustable"
      accessibilityLabel={isLive
        ? canSeek ? 'Live DVR timeline. Left and right preview, select seeks or returns to live.' : 'LIVE. Seeking unavailable.'
        : 'Video timeline. Left and right preview, select seeks, back cancels.'}
      accessibilityValue={{text: isLive ? liveTimeLabel(position, window) : elapsed + ' of ' + accessibilityTime}}
      onPress={onPress}
      style={containerStyle}>
      <View onLayout={handleTrackLayout} style={trackStyle}>
        <View style={fillStyle} />
        {duration > 0 && trackWidth > 0 && chapters?.length
          ? chapters.map((chapter, index) => {
              if (chapter.start <= 0 || chapter.start >= duration) return null;
              const left = Math.max(0, (chapter.start / duration) * trackWidth - 1.5);
              return (
                <View
                  key={`tv-chapter-${index}-${chapter.start}`}
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left,
                    top: 0,
                    width: 3,
                    height,
                    backgroundColor: '#000000',
                  }}
                />
              );
            })
          : null}
      </View>
      {!isLive && (
        <Text numberOfLines={1} style={textStyle}>
          {elapsed} / {end}
          {currentChapter ? `  ·  ${currentChapter.title}` : ''}
          {scrubPosition !== null ? '  •  Select to seek · Back to cancel' : ''}
        </Text>
      )}
    </TVFocusPressable>
  );
}
