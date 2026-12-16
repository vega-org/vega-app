import React, {useState, useMemo, useEffect} from 'react';
import {Text, View, FlatList} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {MMKV} from '../../../lib/Mmkv';
import {
  cancelDownload,
  pauseDownload,
  resumeDownload,
  retryDownload,
  startQueuedDownloadNow,
} from '../../../lib/downloadManager';
import {pauseQueuedDownload} from '../../../lib/downloadBulkActions';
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
  queuedDownloadIds,
  resumableDownloadIds,
} from '../../../lib/downloadBulkActions';

const SORT_KEY = 'current-downloads-sort-order';

type SortOption = {
  value: string;
  label: string;
  description: string;
};

const SORT_OPTIONS: SortOption[] = [
  {value: 'date-desc', label: 'Newest first', description: 'Recently added downloads at top'},
  {value: 'date-asc', label: 'Oldest first', description: 'Oldest downloads at top'},
  {value: 'progress-desc', label: 'Progress: High → Low', description: 'Most complete downloads first'},
  {value: 'progress-asc', label: 'Progress: Low → High', description: 'Least complete downloads first'},
  {value: 'size-desc', label: 'Size: Large → Small', description: 'Largest downloads first'},
  {value: 'size-asc', label: 'Size: Small → Large', description: 'Smallest downloads first'},
  {value: 'name-asc', label: 'Name: A → Z', description: 'Alphabetical by title'},
  {value: 'name-desc', label: 'Name: Z → A', description: 'Reverse alphabetical by title'},
  {value: 'speed-desc', label: 'Speed: Fast → Slow', description: 'Fastest downloads first'},
  {value: 'speed-asc', label: 'Speed: Slow → Fast', description: 'Slowest downloads first'},
];

const getSavedSort = (): string => {
  try {
    return MMKV.getString(SORT_KEY) || 'date-desc';
  } catch {
    return 'date-desc';
  }
};

const saveSort = (value: string): void => {
  try {
    MMKV.setString(SORT_KEY, value);
  } catch {
    // Ignore storage errors
  }
};

const sortDownloads = (items: ReturnType<typeof selectCurrentDownloads>, sortBy: string) => {
  const sorted = [...items];
  switch (sortBy) {
    case 'date-asc':
      return sorted.sort((a, b) => a.createdAt - b.createdAt);
    case 'date-desc':
      return sorted.sort((a, b) => b.createdAt - a.createdAt);
    case 'progress-asc':
      return sorted.sort((a, b) => {
        const pa = a.totalBytes > 0 ? a.downloadedBytes / a.totalBytes : 0;
        const pb = b.totalBytes > 0 ? b.downloadedBytes / b.totalBytes : 0;
        return pa - pb;
      });
    case 'progress-desc':
      return sorted.sort((a, b) => {
        const pa = a.totalBytes > 0 ? a.downloadedBytes / a.totalBytes : 0;
        const pb = b.totalBytes > 0 ? b.downloadedBytes / b.totalBytes : 0;
        return pb - pa;
      });
    case 'size-asc':
      return sorted.sort((a, b) => a.totalBytes - b.totalBytes);
    case 'size-desc':
      return sorted.sort((a, b) => b.totalBytes - a.totalBytes);
    case 'name-asc':
      return sorted.sort((a, b) => a.title.localeCompare(b.title));
    case 'name-desc':
      return sorted.sort((a, b) => b.title.localeCompare(a.title));
    case 'speed-asc':
      return sorted.sort((a, b) => a.speed - b.speed);
    case 'speed-desc':
      return sorted.sort((a, b) => b.speed - a.speed);
    default:
      return sorted;
  }
};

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
  const [sortBy, setSortBy] = useState<string>(getSavedSort);
  const [showSortPicker, setShowSortPicker] = useState(false);

  useEffect(() => {
    saveSort(sortBy);
  }, [sortBy]);

  if (downloads.length === 0) {
    return null;
  }

  const sortedDownloads = useMemo(() => sortDownloads(downloads, sortBy), [downloads, sortBy]);

  // Pause all acts on live downloads (via pauseDownload) plus queued
  // downloads (paused in place), so the freed slots are not refilled.
  const pausableIds = pausableDownloadIds(sortedDownloads);
  const queuedIds = queuedDownloadIds(sortedDownloads);
  const resumableIds = resumableDownloadIds(sortedDownloads);

  const runBulkPause = () => {
    pausableIds.forEach(id => {
      pauseDownload(id).catch(console.error);
    });
    queuedIds.forEach(id => {
      pauseQueuedDownload(id).catch(console.error);
    });
  };

  const runBulkResume = () => {
    resumableIds.forEach(id => {
      resumeDownload(id).catch(console.error);
    });
  };

  const currentSortOption = SORT_OPTIONS.find(opt => opt.value === sortBy) || SORT_OPTIONS[0];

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
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8}}>
          {resumableIds.length > 0 ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Resume ${resumableIds.length} ${
                resumableIds.length === 1 ? 'download' : 'downloads'
              }`}
              onPress={runBulkResume}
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
          {pausableIds.length > 0 || queuedIds.length > 0 ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Pause ${pausableIds.length + queuedIds.length} ${
                pausableIds.length + queuedIds.length === 1 ? 'download' : 'downloads'
              }`}
              onPress={runBulkPause}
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
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel={`Sort downloads, currently ${currentSortOption.label}`}
            onPress={() => setShowSortPicker(true)}
            borderRadius={14}
            focusScale={1.05}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              paddingHorizontal: 12,
              paddingVertical: 8,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}>
            <MaterialCommunityIcons name="sort" size={18} color={colors.onSurface} />
            <Text className="text-sm font-medium" style={{color: colors.onSurface}}>
              {currentSortOption.label}
            </Text>
            <MaterialCommunityIcons name="chevron-down" size={16} color={colors.onSurfaceVariant} />
          </TVFocusable>
        </View>
      </View>

      {showSortPicker && (
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0,0,0,0.3)',
            justifyContent: 'center',
            alignItems: 'center',
            zIndex: 100,
          }}
          onTouchStart={() => setShowSortPicker(false)}
        >
          <View
            style={{
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 16,
              padding: 8,
              minWidth: 280,
              maxHeight: '70%',
              shadowColor: '#000000',
              shadowOffset: {width: 0, height: 4},
              shadowOpacity: 0.3,
              shadowRadius: 8,
              elevation: 8,
            }}
            onTouchStart={e => e.stopPropagation()}
          >
            <Text className="text-md font-bold mb-4" style={{color: colors.onSurface, textAlign: 'center'}}>
              Sort downloads by
            </Text>
            <FlatList
              data={SORT_OPTIONS}
              keyExtractor={item => item.value}
              renderItem={({item}) => (
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel={`${item.label}, ${item.description}`}
                  accessibilityState={{selected: item.value === sortBy}}
                  onPress={() => {
                    setSortBy(item.value);
                    setShowSortPicker(false);
                  }}
                  borderRadius={10}
                  focusScale={1.02}
                  focusBorderColor={focusBorderColor}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 12,
                    backgroundColor: item.value === sortBy ? colors.primaryContainer : 'transparent',
                  }}>
                  <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
                    <View style={{flex: 1}}>
                      <Text className="text-base font-medium" style={{color: item.value === sortBy ? colors.onPrimaryContainer : colors.onSurface}}>
                        {item.label}
                      </Text>
                      <Text className="text-xs mt-1" style={{color: item.value === sortBy ? colors.onPrimaryContainer : colors.onSurfaceVariant}}>
                        {item.description}
                      </Text>
                    </View>
                    {item.value === sortBy && (
                      <MaterialCommunityIcons name="check" size={20} color={colors.primary} />
                    )}
                  </View>
                </TVFocusable>
              )}
            />
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Close sort picker"
              onPress={() => setShowSortPicker(false)}
              borderRadius={10}
              focusScale={1.02}
              focusBorderColor={focusBorderColor}
              style={{
                marginTop: 8,
                paddingVertical: 10,
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
              }}>
              <Text className="text-sm font-medium" style={{color: colors.onSurface}}>
                Done
              </Text>
            </TVFocusable>
          </View>
        </View>
      )}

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
