import type {PlaybackTimeline} from '../../../../lib/player/liveTimeline';
import React, {
  Dispatch,
  SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ActivityIndicator,
  View,
  GestureResponderHandlers,
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
} from 'react-native';
import {styles} from './styles';
import {controlForegroundColor} from '../../../../lib/player/controlStyle';
import {formatTime} from '../../utils';
import type {SkipInterval} from '../../../../lib/providers/types';
import {activeChapterFor, type Chapter} from '../../../../lib/player/chapters';

interface SeekbarProps {
  controlScale?: number;
  seekbarScale?: number;
  controlOpacity?: number;
  seekerFillWidth: number;
  seekerPosition: number;
  seekColor: string;
  cachedPosition: number;
  seekerPanHandlers: GestureResponderHandlers;
  setSeekerWidth: Dispatch<SetStateAction<number>>;
  time?: number;
  duration: number;
  timeline?: PlaybackTimeline;
  showDuration: boolean;
  showTimeRemaining: boolean;
  showHours: boolean;
  toggleTimer: () => void;
  resetControlTimeout: () => void;
  seeking: boolean;
  previewTime: number;
  thumbnailUri: string | null;
  thumbnailLoading: boolean;
  snapPosition: number | null;
  skips?: SkipInterval[];
  chapters?: Chapter[];
}

const PREVIEW_WIDTH = 160;

export const Seekbar = ({
  seekColor,
  controlScale = 1,
  seekbarScale = 1,
  controlOpacity = 1,
  seekerFillWidth,
  seekerPosition,
  cachedPosition,
  seekerPanHandlers,
  setSeekerWidth,
  showDuration,
  showHours,
  showTimeRemaining,
  time,
  duration,
  timeline,
  toggleTimer,
  resetControlTimeout,
  seeking,
  previewTime,
  thumbnailUri,
  thumbnailLoading,
  snapPosition,
  skips,
  chapters,
}: SeekbarProps) => {
  // Keep the playback position from before the drag: `time` follows the thumb
  // while seeking and cannot serve as the offset baseline.
  const seekOrigin = useRef(time);
  useEffect(() => {
    if (!seeking) seekOrigin.current = time;
  }, [seeking, time]);
  const size = controlScale * seekbarScale;
  const [trackWidth, setTrackWidth] = useState(0);
  const previewLeft = useMemo(
    () =>
      Math.max(
        0,
        Math.min(
          Math.max(0, trackWidth - PREVIEW_WIDTH),
          seekerPosition - PREVIEW_WIDTH / 2,
        ),
      ),
    [seekerPosition, trackWidth],
  );
  const live = timeline?.isLive === true;
  const canSeek = timeline?.canSeek ?? duration > 0;
  const previewChapter = useMemo(
    () => (seeking ? activeChapterFor(chapters, previewTime) : undefined),
    [seeking, chapters, previewTime],
  );
  const timestampStyle = {
    color: controlForegroundColor(controlOpacity),
    fontSize: 12 * controlScale,
    lineHeight: 16 * controlScale,
    includeFontPadding: false,
    fontWeight: '600' as const,
    fontVariant: ['tabular-nums' as const],
    letterSpacing: 0.2,
  };

  return (
    <View
      style={{
        // Bottom row retains a 44dp touch target when controls shrink.
        marginBottom: 10 + Math.max(44, 44 * controlScale) + controlScale,
        paddingHorizontal: 12,
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
      }}>
      {!live && <Pressable
        hitSlop={12}
        // TV uses the Player timeline; this toggle has no focus ring there.
        focusable={!Platform.isTV}
        accessibilityRole="button"
        accessibilityLabel={
          showTimeRemaining ? 'Show total duration' : 'Show remaining time'
        }
        onPress={() => {
          toggleTimer();
          resetControlTimeout();
        }}>
        <Text style={timestampStyle}>
          {formatTime({
            duration,
            time,
            showDuration,
            showHours,
            showTimeRemaining: false,
          })}
        </Text>
      </Pressable>}
      <View
        style={{
          ...styles.container,
          width: '80%',
          height: 20 * size,
          alignSelf: 'center',
          flexShrink: 1,
          minWidth: 0,
          opacity: canSeek ? 1 : 0.35,
        }}
        collapsable={false}
        {...(canSeek ? seekerPanHandlers : {})}
        pointerEvents={canSeek ? 'auto' : 'none'}>
        {seeking && trackWidth > 0 ? (
          <View
            style={[styles.preview, {left: previewLeft, bottom: 30 * size}]}
            pointerEvents="none">
            {thumbnailUri ? (
              <Image
                key={thumbnailUri}
                source={{uri: thumbnailUri}}
                style={styles.previewImage}
                resizeMode="cover"
              />
            ) : (
              <View style={styles.previewPlaceholder} />
            )}
            {Platform.OS === 'ios' && !Platform.isTV && !live ? (
              <Text style={styles.previewHint}>
                Slide up for fine seeking
              </Text>
            ) : null}
            {thumbnailLoading ? (
              <View style={styles.previewLoading}>
                <ActivityIndicator size="small" color="#fff" />
              </View>
            ) : null}
            {previewChapter ? (
              <View style={styles.previewChapterContainer}>
                <Text numberOfLines={1} style={styles.previewChapter}>
                  {previewChapter.title}
                </Text>
              </View>
            ) : null}
            <View style={styles.previewTimestampContainer}>
              <Text style={styles.previewTimestamp}>
                {(() => {
                  const formattedPreview = formatTime({
                    duration,
                    time: previewTime,
                    showDuration,
                    showHours,
                    showTimeRemaining: false,
                  });
                  if (
                    seekOrigin.current !== undefined &&
                    Math.abs(previewTime - seekOrigin.current) >= 1
                  ) {
                    const diff = Math.round(previewTime - seekOrigin.current);
                    const diffSign = diff > 0 ? '+' : '-';
                    const absDiff = Math.abs(diff);
                    const diffFormatted = formatTime({
                      duration: absDiff,
                      time: absDiff,
                      showDuration: false,
                      showHours: absDiff >= 3600,
                      showTimeRemaining: false,
                    });
                    return `${formattedPreview} (${diffSign}${diffFormatted})`;
                  }
                  return formattedPreview;
                })()}
              </Text>
            </View>
          </View>
        ) : null}
        {/* Apply control opacity once to the whole bar so the track never shows through the knob. */}
        {/* Offscreen compositing clips to bounds, so pad the layer past the
            track ends and let the knob draw fully at 0% and 100%. */}
        <View
          style={{
            position: 'absolute',
            top: -12 * size,
            bottom: -12 * size,
            left: -12 * size,
            right: -12 * size,
            opacity: controlOpacity,
          }}
          needsOffscreenAlphaCompositing={controlOpacity < 1}
          pointerEvents="none">
        <View style={{flex: 1, margin: 12 * size}} pointerEvents="none">
        <View
          style={[
            styles.track,
            {
              height: 2 * size,
              top: 9 * size,
              borderRadius: size,
            },
          ]}
          onLayout={event => {
            const width = event.nativeEvent.layout.width;
            if (width > 0 && Math.abs(width - trackWidth) > 1) {
              setTrackWidth(width);
              setSeekerWidth(width);
            }
          }}
          pointerEvents="none">
          <View
            style={{
              width: cachedPosition,
              backgroundColor: 'rgba(255, 255, 255, 0.34)',
              height: 2 * size,
              position: 'absolute',
              top: 0,
              borderRadius: size,
            }}
            pointerEvents="none"
          />
          <View
            style={[
              styles.fill,
              {
                width: seekerFillWidth,
                height: 2 * size,
                borderRadius: size,
                backgroundColor: seekColor || '#FFF',
              },
            ]}
            pointerEvents="none"
          />
          {duration > 0 && trackWidth > 0 && skips && skips.length > 0
            ? skips.map((skip, idx) => {
                const gaps = [];
                if (skip.from > 0 && skip.from < duration) {
                  const leftPos = (skip.from / duration) * trackWidth;
                  gaps.push(
                    <View
                      key={`skip-from-${idx}-${skip.from}`}
                      style={{
                        position: 'absolute',
                        left: Math.max(0, leftPos - 1.5 * size),
                        top: 0,
                        width: 3 * size,
                        height: 2 * size,
                        backgroundColor: '#000000',
                        zIndex: 3,
                      }}
                      pointerEvents="none"
                    />,
                  );
                }
                if (skip.to > 0 && skip.to < duration) {
                  const leftPos = (skip.to / duration) * trackWidth;
                  gaps.push(
                    <View
                      key={`skip-to-${idx}-${skip.to}`}
                      style={{
                        position: 'absolute',
                        left: Math.max(0, leftPos - 1.5 * size),
                        top: 0,
                        width: 3 * size,
                        height: 2 * size,
                        backgroundColor: '#000000',
                        zIndex: 3,
                      }}
                      pointerEvents="none"
                    />,
                  );
                }
                return gaps;
              })
            : null}
          {duration > 0 && trackWidth > 0 && chapters && chapters.length > 0
            ? chapters.map((chapter, idx) => {
                if (chapter.start <= 0 || chapter.start >= duration) return null;
                const overlapsSkip = skips?.some(
                  skip =>
                    Math.abs(skip.from - chapter.start) < 0.75 ||
                    Math.abs(skip.to - chapter.start) < 0.75,
                );
                if (overlapsSkip) return null;
                const leftPos = (chapter.start / duration) * trackWidth;
                return (
                  <View
                    key={`chapter-${idx}-${chapter.start}`}
                    style={{
                      position: 'absolute',
                      left: Math.max(0, leftPos - 1.25 * size),
                      top: 0,
                      width: 2.5 * size,
                      height: 2 * size,
                      backgroundColor: '#000000',
                      zIndex: 3,
                    }}
                    pointerEvents="none"
                  />
                );
              })
            : null}
        </View>
        {seeking && snapPosition !== null ? (
          <View
            style={[
              styles.snapMarker,
              {
                left: snapPosition - size,
                top: 4 * size,
                width: 2 * size,
                height: 12 * size,
                borderRadius: size,
              },
            ]}
            pointerEvents="none"
          />
        ) : null}
        <View
          style={[
            styles.handle,
            {
              left: seekerPosition,
              top: 0,
              marginLeft: -12 * size,
              width: 24 * size,
              height: 24 * size,
            },
          ]}
          pointerEvents="none">
          {seeking ? (
            <View
              style={{
                position: 'absolute',
                top: 0,
                left: 2 * size,
                width: 20 * size,
                height: 20 * size,
                borderRadius: 10 * size,
                backgroundColor: 'rgba(255, 255, 255, 0.24)',
              }}
              pointerEvents="none"
            />
          ) : null}
          <View
            style={[
              styles.circle,
              {
                backgroundColor: seekColor || '#FFF',
                top: 6 * size,
                left: 8 * size,
                width: 8 * size,
                height: 8 * size,
                borderRadius: 4 * size,
              },
            ]}
            pointerEvents="none"
          />
        </View>
        </View>
        </View>
      </View>
      {!live && <Pressable
        hitSlop={12}
        focusable={!Platform.isTV}
        accessibilityRole="button"
        accessibilityLabel={
          showTimeRemaining ? 'Show total duration' : 'Show remaining time'
        }
        onPress={() => {
          toggleTimer();
          resetControlTimeout();
        }}>
        <Text style={timestampStyle}>
          {formatTime({
            duration,
            time: showTimeRemaining
              ? Math.max(0, duration - (time ?? 0))
              : duration,
            showDuration,
            showHours,
            showTimeRemaining,
          })}
        </Text>
      </Pressable>}
    </View>
  );
};
