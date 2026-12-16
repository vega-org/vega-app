import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useState} from 'react';
import {Image, Text, View} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {Swipeable} from 'react-native-gesture-handler';
import {TVFocusable} from '../../../components/tv';
import {useTVFocusBorderColor} from '../../../lib/tv/useTVFocusBorderColor';
import {
  formatDownloadBytes,
  formatDownloadEta,
  formatDownloadProgressLabel,
  formatDownloadSpeed,
} from '../../../lib/downloadFormatting';
import type {
  DownloadItem,
  DownloadStatus,
} from '../../../lib/zustand/downloadsStore';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import FluidCollapsible from '../../../components/ui/FluidCollapsible';
import DownloadProgressBar from './DownloadProgressBar';
import DownloadConnectionsPanel from './DownloadConnectionsPanel';
import useDownloadConnectionsStore from '../../../lib/zustand/downloadConnectionsStore';

const statusLabels: Record<DownloadStatus, string> = {
  queued: 'Queued',
  starting: 'Starting',
  downloading: 'Downloading',
  pausing: 'Pausing',
  paused: 'Paused',
  finalizing: 'Finalizing',
  completed: 'Completed',
  interrupted: 'Interrupted',
  error: 'Failed',
  missing: 'Missing',
  canceling: 'Canceling',
};

const SWIPE_ACTION_WIDTH = 84;

const renderSwipeAction = (
  icon: string,
  label: string,
  color: string,
  backgroundColor: string,
  onPress: () => void,
  testID?: string,
): React.ReactElement => (
  <TVFocusable
    testID={testID}
    accessibilityRole="button"
    accessibilityLabel={label}
    onPress={onPress}
    borderRadius={0}
    style={{
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor,
      minWidth: SWIPE_ACTION_WIDTH,
      paddingVertical: 16,
      paddingHorizontal: 8,
    }}>
    <MaterialCommunityIcons name={icon as any} size={24} color={color} />
    <Text
      className="mt-1 text-xs font-medium"
      numberOfLines={1}
      style={{color}}>
      {label}
    </Text>
  </TVFocusable>
);

const getSubtitle = (item: DownloadItem): string => {
  if (item.type === 'movie') {
    return 'Movie';
  }
  return (
    [item.seasonTitle, item.episodeName].filter(Boolean).join(' • ') ||
    'Episode'
  );
};

const CurrentDownloadRow = ({
  item,
  primary,
  onCancel,
  onPause,
  onResume,
  onRetry,
  onStartNow,
  firstActionRef,
  onFirstActionLayout,
}: {
  item: DownloadItem;
  primary: string;
  onCancel: () => void;
  onPause: () => void;
  onResume: () => void;
  onRetry: () => void;
  onStartNow: () => void;
  firstActionRef?: React.RefObject<View | null>;
  onFirstActionLayout?: () => void;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const progress =
    item.totalBytes > 0 ? item.downloadedBytes / item.totalBytes : 0;
  const failed = item.status === 'error' || item.status === 'interrupted';
  const canCancel = item.status !== 'canceling';
  const details = useDownloadConnectionsStore(
    state => state.details[item.id],
  );
  const [expanded, setExpanded] = useState(false);
  const reduceMotion = useReducedMotion();
  const chevronProgress = useSharedValue(0);
  const canExpand =
    !!details && (Boolean(details.parts?.length) || item.totalBytes > 0);
  const eta =
    item.status === 'downloading' &&
    item.speed > 0 &&
    item.totalBytes > item.downloadedBytes
      ? formatDownloadEta(item.totalBytes - item.downloadedBytes, item.speed)
      : '';

  useEffect(() => {
    if (reduceMotion) {
      chevronProgress.value = expanded ? 1 : 0;
      return;
    }
    chevronProgress.value = withTiming(expanded ? 1 : 0, {
      duration: 220,
      easing: Easing.out(Easing.cubic),
    });
  }, [chevronProgress, expanded, reduceMotion]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{rotate: `${chevronProgress.value * 180}deg`}],
  }));

  const toggleDetails = () => {
    setExpanded(value => !value);
  };

  // Build right swipe actions (primary actions - swipe left to reveal)
  const rightActions = React.useMemo(() => {
    const actions = [];
    if (item.canPause && item.status === 'downloading') {
      actions.push(
        renderSwipeAction(
          'pause',
          'Pause',
          colors.onErrorContainer,
          colors.errorContainer,
          onPause,
          `swipe-pause-${item.id}`,
        ),
      );
    } else if (item.canResume && item.status === 'paused') {
      actions.push(
        renderSwipeAction(
          'play',
          'Resume',
          colors.onSecondaryContainer,
          colors.secondaryContainer,
          onResume,
          `swipe-resume-${item.id}`,
        ),
      );
    }
    if (canCancel) {
      actions.push(
        renderSwipeAction(
          'close',
          'Cancel',
          colors.onErrorContainer,
          colors.errorContainer,
          onCancel,
          `swipe-cancel-${item.id}`,
        ),
      );
    }
    return actions;
  }, [item, canCancel, colors, onPause, onResume, onCancel]);

  // Build left swipe actions (secondary actions - swipe right to reveal)
  const leftActions = React.useMemo(() => {
    const actions = [];
    if (item.status === 'queued') {
      actions.push(
        renderSwipeAction(
          'play-circle-outline',
          'Start',
          colors.onSecondaryContainer,
          colors.secondaryContainer,
          onStartNow,
          `swipe-start-${item.id}`,
        ),
      );
    } else if (failed && item.retryable) {
      actions.push(
        renderSwipeAction(
          'refresh',
          'Retry',
          colors.onSecondaryContainer,
          colors.secondaryContainer,
          onRetry,
          `swipe-retry-${item.id}`,
        ),
      );
    }
    return actions;
  }, [item, failed, colors, onStartNow, onRetry]);

  return (
    <Swipeable
      renderRightActions={() => (
        <View style={{flexDirection: 'row', flex: 1}}>{rightActions}</View>
      )}
      renderLeftActions={leftActions.length > 0 ? () => (
        <View style={{flexDirection: 'row-reverse', flex: 1}}>{leftActions.reverse()}</View>
      ) : undefined}
      leftThreshold={SWIPE_ACTION_WIDTH}
      rightThreshold={SWIPE_ACTION_WIDTH * rightActions.length}
      overshootFriction={2}
      friction={3}
      containerStyle={{marginBottom: 12, borderRadius: 20, overflow: 'hidden'}}
    >
      <View
        className="mb-3 p-3"
        style={{
          backgroundColor: colors.surfaceContainerHigh,
          borderColor: colors.outlineVariant,
          borderRadius: 20,
          borderWidth: 1,
        }}>
      <View style={{flexDirection: 'row'}}>
        <View
          className="h-24 w-16 overflow-hidden"
          style={{
            backgroundColor: colors.surfaceContainerHighest,
            borderRadius: 16,
          }}>
          {item.poster ? (
            <Image
              source={{uri: item.poster}}
              className="h-full w-full"
              resizeMode="cover"
              resizeMethod="resize"
            />
          ) : (
            <View className="h-full w-full items-center justify-center">
              <MaterialCommunityIcons
                name="movie-open-outline"
                size={26}
                color={primary}
              />
            </View>
          )}
        </View>
        <View className="ml-3 flex-1">
          <View className="flex-row items-start justify-between gap-2">
            <View className="flex-1">
              <Text
                className="text-base font-semibold"
                style={{color: colors.onSurface}}
                numberOfLines={2}>
                {item.title}
              </Text>
              <Text
                className="mt-1 text-xs"
                style={{color: colors.onSurfaceVariant}}
                numberOfLines={1}>
                {getSubtitle(item)}
              </Text>
            </View>
            <View className="flex-row items-center">
              <Text
                className="text-xs font-medium"
                style={{
                  color: failed ? colors.error : colors.onSurfaceVariant,
                }}>
                {statusLabels[item.status]}
              </Text>
            </View>
          </View>

          <View className="mt-3">
            <DownloadProgressBar
              parts={details?.parts}
              progress={progress}
              color={failed ? colors.error : primary}
            />
            <View className="mt-2 flex-row justify-between gap-2">
              <Text
                className="text-xs"
                style={{color: colors.onSurfaceVariant}}>
                {item.sourceType === 'hls' || item.videoType === 'm3u8'
                  ? formatDownloadProgressLabel(item)
                  : `${formatDownloadBytes(item.downloadedBytes)}${
                      item.totalBytes > 0
                        ? ` / ${formatDownloadBytes(item.totalBytes)}`
                        : ''
                    }`}
              </Text>
              {item.speed > 0 && (
                <Text
                  className="text-xs"
                  style={{color: colors.onSurfaceVariant}}>
                  {formatDownloadSpeed(item.speed)}
                  {eta ? ` · ${eta}` : ''}
                </Text>
              )}
            </View>
          </View>
        </View>
      </View>

      {canExpand && (
        <TVFocusable
          testID={`download-details-${item.id}`}
          accessibilityRole="button"
          accessibilityLabel={`${expanded ? 'Hide' : 'Show'} download details for ${item.title}`}
          accessibilityState={{expanded}}
          onPress={toggleDetails}
          borderRadius={12}
          focusBorderColor={focusBorderColor}
          style={{
            minHeight: 44,
            alignSelf: 'flex-start',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 4,
          }}>
          <Text
            className="text-sm font-medium"
            style={{color: colors.onSurfaceVariant}}>
            {details?.parts?.length
              ? `Parts (${details.connections}/${details.parts.length})`
              : 'Connections'}
          </Text>
          <Animated.View style={chevronStyle}>
            <MaterialCommunityIcons
              name="chevron-down"
              size={18}
              color={colors.onSurfaceVariant}
            />
          </Animated.View>
        </TVFocusable>
      )}

      {canExpand && details && (
        <FluidCollapsible expanded={expanded}>
          <DownloadConnectionsPanel
            details={details}
            totalBytes={item.totalBytes}
            primary={primary}
          />
        </FluidCollapsible>
      )}

      {failed && item.errorMessage && (
        <Text className="mt-3 text-sm" style={{color: colors.error}}>
          {item.errorMessage}
        </Text>
      )}

      <View className="mt-3 flex-row justify-end gap-2">
        {item.status === 'queued' && (
          <TVFocusable
            testID={`start-now-download-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Start ${item.title} now`}
            onPress={onStartNow}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: colors.secondaryContainer,
              borderRadius: 14,
              flexDirection: 'row',
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}>
            <MaterialCommunityIcons
              name="play-circle-outline"
              size={18}
              color={colors.onSecondaryContainer}
            />
            <Text
              className="ml-1 text-sm font-bold"
              numberOfLines={1}
              style={{color: colors.onSecondaryContainer}}>
              Start now
            </Text>
          </TVFocusable>
        )}
        {item.canPause && item.status === 'downloading' && (
          <TVFocusable
            testID={`pause-download-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Pause download ${item.title}`}
            onPress={onPause}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 14,
              flexDirection: 'row',
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}>
            <MaterialCommunityIcons name="pause" size={18} color={primary} />
            <Text
              className="ml-1 text-sm font-medium"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              Pause
            </Text>
          </TVFocusable>
        )}
        {item.canResume && item.status === 'paused' && (
          <TVFocusable
            testID={`resume-download-${item.id}`}
            accessibilityRole="button"
            accessibilityLabel={`Resume download ${item.title}`}
            onPress={onResume}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 14,
              flexDirection: 'row',
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}>
            <MaterialCommunityIcons name="play" size={18} color={primary} />
            <Text
              className="ml-1 text-sm font-medium"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              Resume
            </Text>
          </TVFocusable>
        )}
        {failed && item.retryable && (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={`Retry download ${item.title}`}
            onPress={onRetry}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: colors.surfaceContainerHighest,
              borderRadius: 14,
              flexDirection: 'row',
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}>
            <MaterialCommunityIcons name="refresh" size={18} color={primary} />
            <Text
              className="ml-1 text-sm font-medium"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              Retry
            </Text>
          </TVFocusable>
        )}
        {canCancel && (
          <TVFocusable
            ref={firstActionRef}
            onLayout={onFirstActionLayout}
            hasTVPreferredFocus={Boolean(firstActionRef)}
            accessibilityRole="button"
            accessibilityLabel={`Cancel download ${item.title}`}
            onPress={onCancel}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor="#FFFFFF"
            style={{
              alignItems: 'center',
              backgroundColor: colors.errorContainer,
              borderRadius: 14,
              flexDirection: 'row',
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}>
            <MaterialCommunityIcons
              name="close"
              size={18}
              color={colors.onErrorContainer}
            />
            <Text
              className="ml-1 text-sm font-medium"
              numberOfLines={1}
              style={{color: colors.onErrorContainer}}>
              Cancel
            </Text>
          </TVFocusable>
        )}
      </View>
    </View>
  </Swipeable>
);
};

export default CurrentDownloadRow;
