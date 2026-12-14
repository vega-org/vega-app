import React from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {Text, View} from 'react-native';
import {
  cancelDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  startQueuedDownloadNow,
} from '../../../lib/downloadManager';
import useDownloadsStore, {
  selectCurrentDownloads,
} from '../../../lib/zustand/downloadsStore';
import {useShallow} from 'zustand/react/shallow';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import CurrentDownloadRow from './CurrentDownloadRow';
import {TVFocusable} from '../../../components/tv';
import {useTVFocusBorderColor} from '../../../lib/tv/useTVFocusBorderColor';
import {
  pausableDownloadIds,
  pauseQueuedDownload,
  queuedDownloadIds,
  resumableDownloadIds,
} from '../../../lib/downloadBulkActions';

const CurrentDownloadsSection = ({
  primary,
  firstActionRef,
  onFirstActionLayout,
}: {
  primary: string;
  firstActionRef?: React.RefObject<View | null>;
  onFirstActionLayout?: () => void;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const downloads = useDownloadsStore(useShallow(selectCurrentDownloads));

  if (downloads.length === 0) {
    return null;
  }

  // Pause all acts on live downloads (via pauseDownload) plus queued
  // downloads (paused in place), so the freed slots are not refilled.
  const pausableIds = pausableDownloadIds(downloads);
  const queuedIds = queuedDownloadIds(downloads);
  const resumableIds = resumableDownloadIds(downloads);

  const hasBulkActions =
    resumableIds.length > 0 || pausableIds.length > 0 || queuedIds.length > 0;

  const runBulkPause = () => {
    queuedIds.forEach(id => {
      pauseQueuedDownload(id).catch(console.error);
    });
    pausableIds.forEach(id => {
      pauseDownload(id).catch(console.error);
    });
  };

  const runBulkResume = async () => {
    for (const id of resumableIds) {
      try {
        await resumeDownload(id);
      } catch (error) {
        console.error(error);
      }
    }
  };

  return (
    <View className="mb-5">
      <View className="mb-3">
        <View className="flex-row items-center justify-between">
          <Text
            className="text-xl font-bold"
            style={{color: colors.onBackground}}>
            Current Downloads
          </Text>
          <View
            className="min-w-8 items-center px-2 py-1"
            style={{
              backgroundColor: colors.secondaryContainer,
              borderRadius: 12,
            }}>
            <Text
              className="text-xs font-bold"
              style={{color: colors.onSecondaryContainer}}>
              {downloads.length}
            </Text>
          </View>
        </View>
        {hasBulkActions ? (
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10}}>
            {resumableIds.length > 0 ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Resume ${resumableIds.length} ${
                  resumableIds.length === 1 ? 'download' : 'downloads'
                }`}
                onPress={runBulkResume}
                borderRadius={18}
                focusScale={1.05}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: 18,
                  flexDirection: 'row',
                  gap: 5,
                  paddingHorizontal: 13,
                  paddingVertical: 7,
                }}>
                <MaterialCommunityIcons
                  name="play"
                  size={16}
                  color={colors.primary}
                />
                <Text
                  className="text-sm font-medium"
                  numberOfLines={1}
                  style={{color: colors.onSurface}}>
                  Resume all
                </Text>
              </TVFocusable>
            ) : null}
            {pausableIds.length > 0 || queuedIds.length > 0 ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={`Pause ${pausableIds.length + queuedIds.length} ${
                  pausableIds.length + queuedIds.length === 1 ? 'download' : 'downloads'
                }`}
                onPress={runBulkPause}
                borderRadius={18}
                focusScale={1.05}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: 18,
                  flexDirection: 'row',
                  gap: 5,
                  paddingHorizontal: 13,
                  paddingVertical: 7,
                }}>
                <MaterialCommunityIcons
                  name="pause"
                  size={16}
                  color={colors.primary}
                />
                <Text
                  className="text-sm font-medium"
                  numberOfLines={1}
                  style={{color: colors.onSurface}}>
                  Pause all
                </Text>
              </TVFocusable>
            ) : null}
          </View>
        ) : null}
      </View>
      {downloads.map((item, index) => (
        <CurrentDownloadRow
          key={item.id}
          item={item}
          primary={primary}
          firstActionRef={index === 0 ? firstActionRef : undefined}
          onFirstActionLayout={index === 0 ? onFirstActionLayout : undefined}
          onCancel={() => cancelDownload(item.id).catch(console.error)}
          onPause={() => pauseDownload(item.id).catch(console.error)}
          onResume={() => resumeDownload(item.id).catch(console.error)}
          onRetry={() => retryDownload(item.id).catch(console.error)}
          onStartNow={() =>
            startQueuedDownloadNow(item.id).catch(console.error)
          }
        />
      ))}
    </View>
  );
};

export default CurrentDownloadsSection;
