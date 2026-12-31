import React from 'react';
import {getControlPillOutline} from '../../../../lib/player/topControlPillStyle';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {controlForegroundColor} from '../../../../lib/player/controlStyle';
import {Control} from '../Control';

interface BackProps {
  onBack: () => void;
  resetControlTimeout?: () => void;
  showControls: boolean;
  scale?: number;
  opacity?: number;
  outlineOpacity?: number;
}

export const Back = ({onBack, showControls, scale = 1, opacity = 1, outlineOpacity}: BackProps) => {
  return (
    <Control
      callback={onBack}
      disabled={!showControls}
      accessibilityRole="button"
      accessibilityLabel="Back"
      style={{
        width: 40 * scale,
        height: 40 * scale,
        padding: 0,
        borderRadius: 20 * scale,
        backgroundColor: controlForegroundColor(opacity, 0.12),
        ...getControlPillOutline(outlineOpacity),
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <MaterialIcons
        name="arrow-back-ios-new"
        size={18 * scale}
        color={controlForegroundColor(opacity)}
      />
    </Control>
  );
};
