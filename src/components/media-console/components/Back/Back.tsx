import React from 'react';
import {StyleSheet} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {Control} from '../Control';

interface BackProps {
  onBack: () => void;
  resetControlTimeout?: () => void;
  showControls: boolean;
  scale?: number;
}

export const Back = ({onBack, showControls, scale = 1}: BackProps) => {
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
        backgroundColor: 'rgba(255, 255, 255, 0.12)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.22)',
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <MaterialIcons
        name="arrow-back-ios-new"
        size={18 * scale}
        color="#FFFFFF"
      />
    </Control>
  );
};
