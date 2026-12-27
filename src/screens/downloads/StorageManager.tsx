import React, {useEffect, useMemo, useRef, useState} from 'react';
import {FlatList, StyleSheet, Text, View} from 'react-native';
import {CollectionPanel, PanelButton} from '../../components/CollectionPanel';
import {DownloadedMediaGroup} from '../../lib/downloadLibrary';
import {isWatched} from '../../lib/player/upNext';
import {watchProgressStorage} from '../../lib/storage';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {deleteDownloadedMediaGroups} from './utils/deleteDownloadGroups';

const EXTRA_SEGMENT_COLORS = [
  '#38BDF8',
  '#34D399',
  '#FBBF24',
  '#FB7185',
  '#A78BFA',
  '#FB923C',
] as const;
const OTHER_SEGMENT_COLOR = '#94A3B8';

export function downloadBytes(group: DownloadedMediaGroup) {
  return group.items.reduce(
    (sum, item) =>
      sum + Math.max(0, item.downloadedBytes || item.totalBytes || 0),
    0,
  );
}

function size(bytes: number) {
  if (!bytes) return '0 MB';
  return bytes >= 1073741824
    ? (bytes / 1073741824).toFixed(2) + ' GB'
    : Math.ceil(bytes / 1048576) + ' MB';
}

export default function StorageManager({
  groups,
  close,
  open,
}: {
  groups: DownloadedMediaGroup[];
  close: () => void;
  open: (id: string) => void;
}) {
  const c = useM3Colors();
  const [watched, setWatched] = useState(false);
  const deleting = useRef(false);
  const [diskRefresh, setDiskRefresh] = useState(0);
  const [freeDiskBytes, setFreeDiskBytes] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const updateFreeSpace = (bytes: number | null) => {
      if (mounted) {
        setFreeDiskBytes(bytes);
      }
    };
    try {
      const FileSystem = require('expo-file-system/legacy');
      FileSystem?.getFreeDiskStorageAsync?.()
        .then((bytes: number) => {
          updateFreeSpace(Number.isFinite(bytes) && bytes >= 0 ? bytes : null);
        })
        .catch(() => updateFreeSpace(null));
    } catch {
      updateFreeSpace(null);
    }
    return () => {
      mounted = false;
    };
  }, [diskRefresh]);

  const palette = useMemo(
    () => [c.primary, ...EXTRA_SEGMENT_COLORS],
    [c.primary],
  );

  const allVegaBytes = useMemo(
    () => groups.reduce((sum, group) => sum + downloadBytes(group), 0),
    [groups],
  );
  const allVideoCount = useMemo(
    () => groups.reduce((sum, group) => sum + group.items.length, 0),
    [groups],
  );

  const rows = useMemo(
    () =>
      groups
        .map(group => {
          const items = watched
            ? group.items.filter(item =>
                [item.sourceLink, item.filePath].some(link => {
                  if (!link) return false;
                  const progress = watchProgressStorage.getProgress(
                    link,
                    item.provider,
                  );
                  return isWatched(progress?.position, progress?.duration);
                }),
              )
            : group.items;
          return {...group, items, bytes: downloadBytes({...group, items})};
        })
        .filter(group => group.items.length)
        .sort((a, b) => b.bytes - a.bytes)
        .map((row, index) => ({
          ...row,
          color:
            index < palette.length ? palette[index] : OTHER_SEGMENT_COLOR,
        })),
    [groups, watched, palette],
  );

  const total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const visibleVideoCount = rows.reduce((sum, row) => sum + row.items.length, 0);

  const segments = useMemo(() => {
    const primaryRows = rows.slice(0, palette.length).filter(r => r.bytes > 0);
    const otherBytes = rows
      .slice(palette.length)
      .reduce((sum, r) => sum + r.bytes, 0);
    const result = primaryRows.map(r => ({
      key: r.id,
      bytes: r.bytes,
      color: r.color,
    }));
    if (otherBytes > 0) {
      result.push({
        key: '__other__',
        bytes: otherBytes,
        color: OTHER_SEGMENT_COLOR,
      });
    }
    return result;
  }, [rows, palette.length]);

  const remove = (row: (typeof rows)[number]) => {
    if (deleting.current) return;
    showAppDialog({
      title: 'Remove downloads?',
      message:
        'Delete ' +
        row.items.length +
        (watched ? ' watched' : '') +
        (row.items.length === 1 ? ' video from ' : ' videos from ') +
        row.title +
        ' and their downloaded subtitles?',
      actions: [
        {label: 'Cancel', variant: 'default'},
        {
          label: 'Delete',
          variant: 'destructive',
          onPress: () => {
            if (deleting.current) return;
            deleting.current = true;
            return deleteDownloadedMediaGroups([row])
              .catch(error => {
                showAppDialog({
                  title: 'Could not remove all downloads',
                  message: error.message,
                  actions: [{label: 'OK'}],
                });
              })
              .finally(() => {
                deleting.current = false;
                setDiskRefresh(value => value + 1);
              });
          },
        },
      ],
    });
  };

  return (
    <CollectionPanel title="Storage manager" close={close}>
      <FlatList
        data={rows}
        keyExtractor={row => row.id}
        ListHeaderComponent={
          <View style={styles.header}>
            <View
              style={[
                styles.summaryCard,
                {
                  backgroundColor: c.surfaceContainerHigh,
                  borderColor: c.outlineVariant,
                },
              ]}>
              <View style={styles.summaryTopRow}>
                <Text
                  style={[styles.summaryLabel, {color: c.onSurfaceVariant}]}>
                  Vega downloads
                </Text>
                {freeDiskBytes !== null ? (
                  <Text
                    style={[styles.summaryLabel, {color: c.onSurfaceVariant}]}>
                    {size(freeDiskBytes)} free
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.totalValue, {color: c.onSurface}]}>
                {size(allVegaBytes)}
              </Text>
              <Text style={{color: c.onSurfaceVariant, fontSize: 13}}>
                {watched
                  ? `${size(total)} watched (${visibleVideoCount} of ${allVideoCount} videos)`
                  : `${allVideoCount} ${allVideoCount === 1 ? 'video' : 'videos'} · Largest first`}
              </Text>
              <View
                style={[
                  styles.segmentedTrack,
                  {backgroundColor: c.surfaceContainerHighest ?? 'rgba(255,255,255,0.1)'},
                ]}>
                {total > 0
                  ? segments.map(segment => (
                      <View
                        key={segment.key}
                        style={[
                          styles.segment,
                          {
                            flex: segment.bytes,
                            backgroundColor: segment.color,
                          },
                        ]}
                      />
                    ))
                  : null}
              </View>
            </View>
            <View style={styles.filterRow}>
              <PanelButton
                title="All downloads"
                active={!watched}
                onPress={() => setWatched(false)}
              />
              <PanelButton
                title="Watched only"
                active={watched}
                onPress={() => setWatched(true)}
              />
            </View>
          </View>
        }
        ListEmptyComponent={
          <Text style={{color: c.onSurfaceVariant}}>No matching downloads</Text>
        }
        renderItem={({item}) => {
          const share = total > 0 ? Math.max(1, Math.round((100 * item.bytes) / total)) : 0;
          return (
            <View
              style={[
                styles.rowCard,
                {borderBottomColor: c.outlineVariant},
              ]}>
              <View style={styles.rowHeader}>
                <View
                  style={[styles.colorDot, {backgroundColor: item.color}]}
                />
                <View style={styles.rowTitleWrap}>
                  <Text
                    numberOfLines={1}
                    style={[styles.rowTitle, {color: c.onSurface}]}>
                    {item.title}
                  </Text>
                  <Text style={{color: c.onSurfaceVariant, fontSize: 13}}>
                    {item.items.length}{' '}
                    {item.items.length === 1 ? 'video' : 'videos'} · {share}%
                  </Text>
                </View>
                <Text style={[styles.rowSize, {color: c.onSurface}]}>
                  {size(item.bytes)}
                </Text>
              </View>
              <View style={styles.rowActions}>
                <PanelButton title="Details" onPress={() => open(item.id)} />
                <PanelButton
                  title={watched ? 'Delete watched' : 'Delete all'}
                  onPress={() => remove(item)}
                />
              </View>
            </View>
          );
        }}
      />
    </CollectionPanel>
  );
}

const styles = StyleSheet.create({
  header: {gap: 12, marginBottom: 10},
  summaryCard: {
    padding: 14,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 6,
  },
  summaryTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  totalValue: {
    fontWeight: '700',
    fontSize: 28,
  },
  segmentedTrack: {
    height: 12,
    borderRadius: 6,
    overflow: 'hidden',
    flexDirection: 'row',
    gap: 2,
    marginTop: 8,
  },
  segment: {
    height: '100%',
    minWidth: 4,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 6,
    flexWrap: 'wrap',
  },
  rowCard: {
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  colorDot: {
    width: 11,
    height: 11,
    borderRadius: 6,
  },
  rowTitleWrap: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontWeight: '600',
    fontSize: 15,
  },
  rowSize: {
    fontWeight: '700',
    fontSize: 14,
  },
  rowActions: {
    flexDirection: 'row',
    gap: 8,
  },
});
