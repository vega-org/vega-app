import React from 'react';
import {useIsFocused} from '@react-navigation/native';
import {StatusBar, type StatusBarProps} from 'expo-status-bar';

const FocusedStatusBar = React.memo(function FocusedStatusBar(
  props: StatusBarProps,
) {
  const isFocused = useIsFocused();
  return isFocused ? <StatusBar {...props} /> : null;
});

export default FocusedStatusBar;
