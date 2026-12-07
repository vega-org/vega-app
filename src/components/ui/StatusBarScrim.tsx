import React from 'react';
import {View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useM3Colors} from '../../theme/M3PaletteContext';

const StatusBarScrim = ({visible}: {visible: boolean}) => {
  const insets = useSafeAreaInsets();
  const colors = useM3Colors();

  return (
    <View
      pointerEvents="none"
      style={{
        backgroundColor: visible ? colors.background : 'transparent',
        height: insets.top,
        left: 0,
        position: 'absolute',
        right: 0,
        top: 0,
        zIndex: 1000,
      }}
    />
  );
};

export default StatusBarScrim;
