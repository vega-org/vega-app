import type {PlayerControlStyle} from '../../../lib/player/controlStyle';
import {getControlPillOutline} from '../../../lib/player/topControlPillStyle';
import React, {memo} from 'react';
import {
  SafeAreaView,
  StyleSheet,
  View,
  GestureResponderHandlers,
  type LayoutChangeEvent,
} from 'react-native';
import {Volume} from './Volume';
import {Back} from './Back';
import {NullControl} from './NullControl';
import type {VideoAnimations} from '../types';
import {Title} from './Title';

const HEADER_SIDE_MARGIN = 12;

interface TopControlProps {
  title: {primary: string; secondary?: string};
  headerStatus?: string;
  headerRightInset?: number;
  onLayout?: (event: LayoutChangeEvent) => void;
  controlScale?: number;
  controlAppearance?: PlayerControlStyle;
  showControls: boolean;
  panHandlers: GestureResponderHandlers;
  animations: VideoAnimations;
  disableBack: boolean;
  disableVolume: boolean;
  volumeFillWidth: number;
  volumeTrackWidth: number;
  volumePosition: number;
  onBack: () => void;
  resetControlTimeout: () => void;
}

export const TopControls = memo(
  ({
    title,
    headerStatus,
    headerRightInset = 0,
    onLayout,
    controlScale = 1,
    controlAppearance,
    showControls,
    panHandlers,
    animations: {AnimatedView, controlsOpacity, topControl},
    disableBack,
    disableVolume,
    volumeFillWidth,
    volumePosition,
    volumeTrackWidth,
    onBack,
    resetControlTimeout,
  }: TopControlProps) => {
    const controlOpacity = controlAppearance?.controlOpacity ?? 1;
    const backControl = disableBack ? (
      <NullControl />
    ) : (
      <Back
        scale={controlScale}
        opacity={controlOpacity}
        outlineOpacity={controlAppearance?.outlineOpacity}
        showControls={showControls}
        onBack={onBack}
        resetControlTimeout={resetControlTimeout}
      />
    );

    const volumeControl = disableVolume ? (
      <NullControl />
    ) : (
      <Volume
        volumeFillWidth={volumeFillWidth}
        volumeTrackWidth={volumeTrackWidth}
        volumePosition={volumePosition}
        volumePanHandlers={panHandlers}
      />
    );

    const titleBackground = controlAppearance?.titleBackground;
    return (
      <AnimatedView
        pointerEvents={showControls ? 'box-none' : 'none'}
        style={[_styles.top, controlsOpacity, topControl]}>
        <SafeAreaView onLayout={onLayout} style={_styles.topControlGroup}>
          <View
            style={[
              _styles.sideControl,
              {marginRight: Math.max(0, headerRightInset - HEADER_SIDE_MARGIN)},
            ]}>
            <View
              collapsable={false}
              testID="player-title-background"
              style={[
                {
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 10 * controlScale,
                  flexShrink: 1,
                  maxWidth: '100%',
                },
                titleBackground && {
                  borderRadius: 28 * controlScale,
                  overflow: 'hidden',
                  paddingLeft: 8 * controlScale,
                  paddingRight: 20 * controlScale,
                  paddingVertical: 4 * controlScale,
                  ...getControlPillOutline(controlAppearance.outlineOpacity),
                  backgroundColor: `rgba(0,0,0,${controlAppearance.backgroundOpacity})`,
                },
              ]}>
              {backControl}
              <Title
                {...title}
                status={headerStatus}
                scale={controlScale}
                opacity={controlOpacity}
              />
            </View>
          </View>
          <View style={[_styles.pullRight, {opacity: controlOpacity}]}>
            {volumeControl}
          </View>
        </SafeAreaView>
      </AnimatedView>
    );
  },
);

const _styles = StyleSheet.create({
  pullRight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  top: {
    flex: 1,
    alignItems: 'stretch',
    justifyContent: 'flex-start',
  },
  topControlGroup: {
    alignSelf: 'stretch',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexDirection: 'row',
    marginHorizontal: HEADER_SIDE_MARGIN,
    marginTop: 12,
    marginBottom: 18,
  },
  sideControl: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'flex-start',
  },
});
