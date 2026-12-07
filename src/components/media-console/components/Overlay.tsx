import React from 'react';
import {StyleSheet} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import type {VideoAnimations} from '../types';

export const Overlay = ({
  animations: {AnimatedView, controlsOpacity},
}: {
  animations: VideoAnimations;
}) => {
  return (
    <AnimatedView
      pointerEvents="none"
      style={[_styles.overlay, controlsOpacity]}>
      <LinearGradient
        pointerEvents="none"
        colors={[
          'rgba(0, 0, 0, 0.78)',
          'rgba(0, 0, 0, 0.22)',
          'rgba(0, 0, 0, 0.22)',
          'rgba(0, 0, 0, 0.84)',
        ]}
        locations={[0, 0.28, 0.68, 1]}
        style={StyleSheet.absoluteFill}
      />
    </AnimatedView>
  );
};

const _styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    bottom: 0,
    opacity: 0,
  },
});
