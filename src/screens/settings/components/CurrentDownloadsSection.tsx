import React, {useMemo, useState} from 'react';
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
import SettingsChoiceDialog from '../../../components/ui/SettingsChoiceDialog';
import {
  pausableDownloadIds,
  pauseQueuedDownload,
  queuedDownloadIds,
  resumableDownloadIds,
} from '../../../lib/downloadBulkActions';
import {
  DOWNLOAD_SORT_OPTIONS,
  type DownloadSortOrder,
  getSavedDownloadSort,
  saveDownloadSort,
  sortDownloads,
} from '../../../lib/downloadSort';

const CurrentDownloadsSection = ({
  primary,
  includeIds,
  firstActionRef,
  onFirstActionLayout,
}: {
  primary: string;
  includeIds?: string[];
  firstActionRef?: React.RefObject<View | null>;
  onFirstActionLayout?: () => void;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const current = useDownloadsStore(useShallow(selectCurrentDownloads));
  const downloads = useMemo(
    () =>
      includeIds ? current.filter(it => includeIds.includes(it.id)) : current,
    [current, includeIds],
  );
  const [sortBy, setSortBy] = useState<DownloadSortOrder>(getSavedDownloadSort);
  const [showSortPicker, setShowSortPicker] = useState(false);

  const sortedDownloads = useMemo(
    () => sortDownloads(downloads, sortBy),
    [downloads, sortBy],
  );

  if (downloads.length === 0) {
    return null;
  }

  // Pause all acts on queued downloads (paused in place) first, then live
  // downloads (via pauseDownload), so freeing slots does not refill them.
  const pausableIds = pausableDownloadIds(sortedDownloads);
  const queuedIds = queuedDownloadIds(sortedDownloads);
  const resumableIds = resumableDownloadIds(sortedDownloads);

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

  const handleSelectSort = (nextSort: DownloadSortOrder) => {
    setSortBy(nextSort);
    saveDownloadSort(nextSort);
    setShowSortPicker(false);
  };

  const currentSortOption =
    DOWNLOAD_SORT_OPTIONS.find(opt => opt.value === sortBy) ||
    DOWNLOAD_SORT_OPTIONS[0];

  const pillStyle = {
    alignItems: 'center' as const,
    backgroundColor: colors.surfaceContainerHigh,
    borderRadius: 18,
    flexDirection: 'row' as const,
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 7,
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
              {sortedDownloads.length}
            </Text>
          </View>
        </View>
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            marginTop: 10,
          }}>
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
              style={pillStyle}>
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
                pausableIds.length + queuedIds.length === 1
                  ? 'download'
                  : 'downloads'
              }`}
              onPress={runBulkPause}
              borderRadius={18}
              focusScale={1.05}
              focusBorderColor={focusBorderColor}
              style={pillStyle}>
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
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={`Sort downloads, currently ${currentSortOption.label}`}
            onPress={() => setShowSortPicker(true)}
            borderRadius={18}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={pillStyle}>
            <MaterialCommunityIcons
              name="sort"
              size={16}
              color={colors.primary}
            />
            <Text
              className="text-sm font-medium"
              numberOfLines={1}
              style={{color: colors.onSurface}}>
              {currentSortOption.label}
            </Text>
            <MaterialCommunityIcons
              name="chevron-down"
              size={16}
              color={colors.onSurfaceVariant}
            />
          </TVFocusable>
        </View>
      </View>

      {showSortPicker ? (
        <SettingsChoiceDialog
          title="Sort downloads by"
          scrollable
          choices={DOWNLOAD_SORT_OPTIONS}
          selected={sortBy}
          onSelect={handleSelectSort}
          onDismiss={() => setShowSortPicker(false)}
        />
      ) : null}

      {sortedDownloads.map((item, index) => (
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
