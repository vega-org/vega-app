import type {PlaybackTimeline} from '../../../lib/player/liveTimeline';
import React, {Dispatch, SetStateAction} from 'react';
import {
  // ImageBackground,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  GestureResponderHandlers,
} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {NullControl} from './NullControl';
import {Seekbar} from './Seekbar';
import type {VideoAnimations} from '../types';
import type {SkipInterval} from '../../../lib/providers/types';
import {activeChapterFor, type Chapter} from '../../../lib/player/chapters';
import {getControlPillOutline} from '../../../lib/player/topControlPillStyle';
import {controlForegroundColor} from '../../../lib/player/controlStyle';
import {styles} from './styles';

interface BottomControlsProps {
  showControls: boolean;
  controlScale?: number;
  seekbarScale?: number;
  controlOpacity?: number;
  outlineOpacity?: number;
  animations: VideoAnimations;
  panHandlers: GestureResponderHandlers;
  disableTimer: boolean;
  disableSeekbar: boolean;
  showDuration: boolean;
  showHours: boolean;
  paused: boolean;
  showTimeRemaining: boolean;
  currentTime: number;
  duration: number;
  timeline?: PlaybackTimeline;
  seekColor: string;
  toggleTimer: () => void;
  resetControlTimeout: () => void;
  seekerFillWidth: number;
  seekerPosition: number;
  setSeekerWidth: Dispatch<SetStateAction<number>>;
  isFullscreen: boolean;
  disableFullscreen: boolean;
  toggleFullscreen: () => void;
  cachedPosition: number;
  seeking: boolean;
  seekPreviewTime: number;
  seekThumbnailUri: string | null;
  seekThumbnailLoading: boolean;
  seekSnapPosition: number | null;
  skips?: SkipInterval[];
  chapters?: Chapter[];
  onPressChapters?: () => void;
}

export const BottomControls = ({
  showControls,
  controlScale = 1,
  seekbarScale = 1,
  controlOpacity = 1,
  outlineOpacity,
  animations: {AnimatedView, ...animations},
  panHandlers,
  disableSeekbar,
  duration,
  timeline,
  seekColor,
  showDuration,
  showHours,
  showTimeRemaining,
  currentTime,
  toggleTimer,
  resetControlTimeout,
  seekerFillWidth,
  seekerPosition,
  setSeekerWidth,
  cachedPosition,
  seeking,
  seekPreviewTime,
  seekThumbnailUri,
  seekThumbnailLoading,
  seekSnapPosition,
  skips,
  chapters,
  onPressChapters,
}: BottomControlsProps) => {
  const currentChapter = activeChapterFor(chapters, seeking ? seekPreviewTime : currentTime);
  const showChapterPill =
    !disableSeekbar &&
    !timeline?.isLive &&
    Boolean(chapters?.length) &&
    Boolean(onPressChapters);
  const seekbarControl = disableSeekbar ? (
    <NullControl />
  ) : (
    <Seekbar
      controlScale={controlScale}
      seekbarScale={seekbarScale}
      controlOpacity={controlOpacity}
      seekerFillWidth={seekerFillWidth}
      seekerPosition={seekerPosition}
      seekColor={seekColor}
      seekerPanHandlers={panHandlers}
      setSeekerWidth={setSeekerWidth}
      cachedPosition={cachedPosition}
      showDuration={showDuration}
      showHours={showHours}
      showTimeRemaining={showTimeRemaining}
      duration={duration}
      timeline={timeline}
      time={currentTime}
      toggleTimer={toggleTimer}
      resetControlTimeout={resetControlTimeout}
      seeking={seeking}
      previewTime={seekPreviewTime}
      thumbnailUri={seekThumbnailUri}
      thumbnailLoading={seekThumbnailLoading}
      snapPosition={seekSnapPosition}
      skips={skips}
      chapters={chapters}
    />
  );

  return (
    <AnimatedView
      pointerEvents={showControls ? 'box-none' : 'none'}
      style={[
        _styles.bottom,
        animations.controlsOpacity,
        animations.bottomControl,
      ]}>
      <SafeAreaView style={styles.seekBarContainer}>
        {showChapterPill ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              currentChapter
                ? `Chapters: ${currentChapter.title}`
                : 'Open chapters'
            }
            onPress={() => {
              resetControlTimeout();
              onPressChapters?.();
            }}
            style={[
              _styles.chapterPill,
              getControlPillOutline(outlineOpacity),
              {backgroundColor: `rgba(18,18,22,${0.72 * controlOpacity})`},
            ]}>
            <MaterialCommunityIcons
              name="format-list-bulleted"
              size={14 * controlScale}
              color={controlForegroundColor(controlOpacity, 0.86)}
            />
            <Text
              numberOfLines={1}
              style={[
                _styles.chapterPillText,
                {fontSize: 12 * controlScale, color: controlForegroundColor(controlOpacity)},
              ]}>
              {currentChapter ? currentChapter.title : 'Chapters'}
            </Text>
            <MaterialCommunityIcons
              name="chevron-right"
              size={15 * controlScale}
              color={controlForegroundColor(controlOpacity, 0.72)}
            />
          </Pressable>
        ) : null}
        {seekbarControl}
      </SafeAreaView>
    </AnimatedView>
  );
};

const _styles = StyleSheet.create({
  bottom: {
    alignItems: 'stretch',
    flex: 2,
    justifyContent: 'flex-end',
  },
  chapterPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '72%',
    marginLeft: 14,
    marginBottom: 6,
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 999,
  },
  chapterPillText: {
    flexShrink: 1,
    fontWeight: '600',
  },
  bottomControlGroup: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginLeft: 12,
    marginRight: 12,
    marginBottom: 0,
  },
});
