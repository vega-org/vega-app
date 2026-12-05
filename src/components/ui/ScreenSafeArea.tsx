import React from 'react';
import {SafeAreaView, type SafeAreaViewProps} from 'react-native-safe-area-context';
import {isTV} from '../../lib/tv';
import {useThemeBackdrop} from '../../theme/ThemeBackdropContext';

// Standard pages keep controls below the status bar. The tab bar owns the
// bottom inset; full-screen artwork and players handle their own overlays.
const ScreenSafeArea = ({style, children, ...props}: SafeAreaViewProps) => {
  const ThemeBackdrop = useThemeBackdrop();
  return (
    <SafeAreaView
      edges={isTV ? [] : ['top', 'left', 'right']}
      {...props}
      style={[{flex: 1}, style]}>
      <ThemeBackdrop />
      {children}
    </SafeAreaView>
  );
};

export default ScreenSafeArea;
