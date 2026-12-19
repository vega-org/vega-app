import React, {useRef} from 'react';
import {View, Text, Pressable} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {isTV} from '../../../lib/tv';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import ManagedEpisodeRow from '../../../components/ManagedEpisodeRow';
import LocalVideoThumbnail from '../../../components/local-content/LocalVideoThumbnail';
import {formatDownloadBytes} from '../../../lib/downloadFormatting';
import type {DownloadItem} from '../../../lib/zustand/downloadsStore';

interface DownloadedEpisodeRowProps {
  item: DownloadItem;
  isDeleting: boolean;
  isCompleted?: boolean;
  onPlay: (item: DownloadItem) => void;
  onBeforePlay?: (control: View | null) => void;
  onDelete: (item: DownloadItem) => void;
  selecting?: boolean;
  selected?: boolean;
  onToggleSelection?: (item: DownloadItem) => void;
  onStartSelection?: (item: DownloadItem) => void;
}

export const DownloadedEpisodeRow: React.FC<DownloadedEpisodeRowProps> = ({
  item,
  isDeleting,
  isCompleted = false,
  onPlay,
  onBeforePlay,
  onDelete,
  selecting = false,
  selected = false,
  onToggleSelection,
  onStartSelection,
}) => {
  const controlRef = useRef<View>(null);
  const colors = useM3Colors();
  const name = item.episodeName || item.title;
  if (!isTV)
    return (
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 12}}>
        <Pressable
          accessibilityLabel={(selecting ? 'Select ' : 'Play ') + name}
          accessibilityRole="button"
          disabled={isDeleting}
          onLongPress={() => onStartSelection?.(item)}
          onPress={() => (selecting ? onToggleSelection?.(item) : onPlay(item))}
          style={{
            flexDirection: 'row',
            flex: 1,
            gap: 12,
            alignItems: 'center',
          }}>
          <View
            style={{
              width: 85,
              height: 48,
              borderRadius: 8,
              overflow: 'hidden',
            }}>
            <LocalVideoThumbnail uri={item.filePath} />
          </View>
          <View
            style={{
              flex: 1,
              minHeight: 68,
              borderBottomWidth: 0.5,
              borderColor: '#7774',
              justifyContent: 'center',
            }}>
            <Text
              numberOfLines={1}
              style={{fontSize: 16, color: colors.onBackground}}>
              {name}
            </Text>
            <Text
              numberOfLines={1}
              style={{fontSize: 13, color: colors.onSurfaceVariant}}>
              {[
                item.episodeIndex != null && item.type === 'series'
                  ? 'Episode ' + (item.episodeIndex + 1)
                  : '',
                formatDownloadBytes(item.totalBytes),
                isCompleted ? 'Watched' : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>
        </Pressable>
        <Pressable
          disabled={isDeleting}
          accessibilityRole="button"
          accessibilityLabel={(selecting ? 'Toggle ' : 'Delete ') + name}
          onPress={() =>
            selecting ? onToggleSelection?.(item) : onDelete(item)
          }
          style={{paddingVertical: 12, paddingLeft: 8}}>
          <Ionicons
            color={selected ? '#0A84FF' : colors.onBackground}
            size={18}
            name={
              selecting
                ? selected
                  ? 'checkmark-circle'
                  : 'ellipse-outline'
                : 'ellipsis-vertical'
            }
          />
        </Pressable>
      </View>
    );
  return (
    <ManagedEpisodeRow
      controlRef={controlRef}
      title={item.episodeName || item.title}
      description={formatDownloadBytes(item.totalBytes)}
      thumbnail={<LocalVideoThumbnail uri={item.filePath} />}
      selecting={selecting}
      selected={selected}
      busy={isDeleting}
      isCompleted={isCompleted}
      onPress={() => {
        if (selecting) onToggleSelection?.(item);
        else {
          onBeforePlay?.(controlRef.current);
          onPlay(item);
        }
      }}
      onLongPress={() => onStartSelection?.(item)}
      onDelete={() => onDelete(item)}
    />
  );
};
export default React.memo(DownloadedEpisodeRow);
