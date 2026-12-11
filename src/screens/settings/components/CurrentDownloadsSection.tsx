import React from 'react';
import {Text, View} from 'react-native';
import {
  cancelDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  startQueuedDownloadNow,
} from '../../../lib/downloadManager';
import {
  pausableDownloadIds,
  resumableDownloadIds,
} from '../../../lib/downloadBulkActions';
import useDownloadsStore, {
  selectCurrentDownloads,
} from '../../../lib/zustand/downloadsStore';
import {useShallow} from 'zustand/react/shallow';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import CurrentDownloadRow from './CurrentDownloadRow';
import {TVFocusable} from '../../../components/tv';
import {useTVFocusBorderColor} from '../../../lib/tv/useTVFocusBorderColor';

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

  const pausableIds = pausableDownloadIds(downloads);
  const resumableIds = resumableDownloadIds(downloads);

  const runBulk = (ids: string[], action: (id: string) => Promise<void>) => {
    // One failure must not stop the remaining downloads.
    ids.forEach(id => {
      action(id).catch(console.error);
    });
  };

  return (
    <View className="mb-5">
      <View className="mb-3 flex-row items-center justify-between">
        <Text
          className="text-xl font-bold"
          style={{color: colors.onBackground}}>
          Current Downloads
        </Text>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
          {resumableIds.length > 0 ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Resume ${resumableIds.length} ${
                resumableIds.length === 1 ? 'download' : 'downloads'
              }`}
              onPress={() => runBulk(resumableIds, resumeDownload)}
              borderRadius={14}
              focusScale={1.05}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.surfaceContainerHighest,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}>
              <Text className="text-sm font-bold" style={{color: colors.onSurface}}>
                Resume all
              </Text>
            </TVFocusable>
          ) : null}
          {pausableIds.length > 0 ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Pause ${pausableIds.length} ${
                pausableIds.length === 1 ? 'download' : 'downloads'
              }`}
              onPress={() => runBulk(pausableIds, pauseDownload)}
              borderRadius={14}
              focusScale={1.05}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.surfaceContainerHighest,
                paddingHorizontal: 12,
                paddingVertical: 8,
              }}>
              <Text className="text-sm font-bold" style={{color: colors.onSurface}}>
                Pause all
              </Text>
            </TVFocusable>
          ) : null}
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
