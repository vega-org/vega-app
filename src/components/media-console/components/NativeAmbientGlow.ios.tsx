import React from 'react';
import type {ViewProps} from 'react-native';
import type {AmbientBars, AmbientColors} from '../../../lib/player/ambient';
// The caller renders ambient effects on Android only. Avoid loading the
// Android view manager when Metro evaluates this module on iOS.
export default function NativeAmbientGlow(_props: ViewProps & {
  palette: AmbientColors; bars: AmbientBars; intensity: number; spread: number; responseMs: number;
}) { return null; }
