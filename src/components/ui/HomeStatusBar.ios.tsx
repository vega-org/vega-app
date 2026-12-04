import React from 'react';
import {requireNativeComponent, type ViewProps} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';

const StatusBarMaterial = requireNativeComponent<ViewProps>('VegaHomeStatusMaterial');

export default function HomeStatusBar(_props: {visible: boolean}) {
  const {top} = useSafeAreaInsets();
  if (top <= 0) return null;
  return <StatusBarMaterial
    accessible={false}
    accessibilityElementsHidden
    pointerEvents="none"
    style={{position: 'absolute', left: 0, right: 0, top: 0, height: top + 10}}
  />;
}
