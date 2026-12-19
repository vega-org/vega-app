import React from 'react';
import {View} from 'react-native';
import BitChordSwitch from '../ui/BitChordSwitch';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';
import {useM3Colors} from '../../theme/M3PaletteContext';
export default function MetadataEpisodeSwitch({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const colors = useM3Colors();
  return (
    <TVFocusable
      accessibilityRole="switch"
      accessibilityLabel="Episode metadata"
      accessibilityState={{checked: value}}
      onPress={() => onChange(!value)}
      borderRadius={20}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        padding: 16,
        borderRadius: 20,
        backgroundColor: colors.surfaceContainer,
      }}>
      <View style={{flex: 1, gap: 4}}>
        <AppText role="titleMedium" style={{color: colors.onSurface}}>
          Episode metadata
        </AppText>
        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
          Match season and episode numbers to show episode names, descriptions
          and thumbnails. Unmatched episodes keep provider details.
        </AppText>
      </View>
      <BitChordSwitch value={value} />
    </TVFocusable>
  );
}
