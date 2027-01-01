import {PixelRatio} from 'react-native';

// A translucent hairline picks up the changing video luminance, especially in HDR.
// Keep a solid core around curves and snap the stroke to whole physical pixels.
export const controlPillOutline = {
  borderWidth: PixelRatio.roundToNearestPixel(0.75),
  borderColor: '#303030',
};

export function getControlPillOutline(opacity = 1) {
  if (opacity === 0) return undefined;
  if (opacity === 1) return controlPillOutline;
  return {...controlPillOutline, borderColor: `rgba(48,48,48,${opacity})`};
}

/** Shared geometry for player header badges and icon controls. */
export const topControlPillStyle = (scale: number) => ({
  height: 40 * scale,
  paddingVertical: 8 * scale,
  paddingHorizontal: 4,
  borderRadius: 20 * scale,
});
