import React from 'react';
import {ActivityIndicator, View, type ViewStyle} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
interface LoadingIndicatorProps {
  contained?: boolean;
  size?: number;
  color?: string;
  style?: ViewStyle;
}


export default function LoadingIndicator({contained, size = 45, color, style}: LoadingIndicatorProps) {
  const c = useM3Colors();
  return <View style={[{width: size, height: size, borderRadius: size / 2, backgroundColor: contained ? c.primaryContainer : 'transparent', alignItems: 'center', justifyContent: 'center'}, style]}><ActivityIndicator size="large" color={color || c.primary} /></View>;
}
