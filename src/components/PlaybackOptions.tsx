import React from 'react';
import {Text} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {TVFocusable} from './tv';

export default function PlaybackOptions({
  color,
  chapterCount,
  openChapters,
  replay,
}: {
  color: string;
  chapterCount?: number;
  openChapters?: () => void;
  replay?: () => void;
}) {
  const actionRow = (
    key: string,
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'],
    title: string,
    onPress: () => void,
  ) => (
    <TVFocusable
      key={key}
      registerScreenFocus={false}
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      borderRadius={16}
      focusBorderColor={color}
      style={{
        minHeight: 48,
        marginTop: 6,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 16,
        backgroundColor: 'rgba(255,255,255,0.07)',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
      }}>
      <MaterialCommunityIcons name={icon} size={20} color={color} />
      <Text style={{color: 'white', flex: 1, fontWeight: '500'}}>{title}</Text>
    </TVFocusable>
  );

  return (
    <>
      {replay && actionRow('replay', 'replay', 'Replay last 10 seconds with subtitles', replay)}
      {openChapters && chapterCount && chapterCount > 0
        ? actionRow(
            'chapters',
            'format-list-bulleted',
            `Chapters (${chapterCount})`,
            openChapters,
          )
        : null}
    </>
  );
}
