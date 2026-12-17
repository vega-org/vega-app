import React from 'react';
import {StyleSheet, View} from 'react-native';
import {useM3Colors} from '../theme/M3PaletteContext';

const EpisodeListSkeleton = () => {
  const colors = useM3Colors();
  const fill = colors.surfaceContainerHighest;
  return (
    <View accessibilityRole="progressbar" accessibilityLabel="Loading episodes" accessibilityState={{busy: true}}>
      {[0, 1, 2].map(index => (
        <View key={index} style={[styles.row, {marginVertical: 6}]}>
          <View style={[styles.card, {
            height: 76,
            borderRadius: 14,
            paddingHorizontal: 12,
            backgroundColor: colors.surfaceContainer,
            borderColor: colors.outlineVariant,
          }]}>
            <View style={{width: 88, height: 56, borderRadius: 4, backgroundColor: fill}} />
            <View style={styles.text}>
              <View style={{width: '78%', height: 16, borderRadius: 4, backgroundColor: fill}} />
              <View style={{width: '56%', height: 12, marginTop: 8, borderRadius: 4, backgroundColor: fill}} />
            </View>
            <View style={{width: 32, height: 32, borderRadius: 16, backgroundColor: fill}} />
          </View>
        </View>
      ))}
    </View>
  );
};
const styles = StyleSheet.create({
  row: {width: '100%', flexDirection: 'row', alignItems: 'center', gap: 8},
  card: {flex: 1, flexDirection: 'row', alignItems: 'center', borderWidth: 1},
  text: {flex: 1, minWidth: 0, marginHorizontal: 12},
});
export default React.memo(EpisodeListSkeleton);
