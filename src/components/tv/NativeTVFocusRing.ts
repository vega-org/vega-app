import {requireNativeComponent, UIManager, type ViewProps} from 'react-native';
import {isAndroidTV} from '../../lib/tv/constants';
import {isLowMemoryTV} from '../../lib/tv/performance';

type Props = ViewProps & {
  ringColor: string;
  ringRadius: number;
  ringWidth: number;
  focusScale: number;
  animateFocus?: boolean;
};

// An OTA bundle can run on an older binary. Keep the JS ring in that case.
const name = 'VegaTvFocusRing';
export const NativeTVFocusRing =
  isAndroidTV && UIManager?.hasViewManagerConfig?.(name)
    ? requireNativeComponent<Props>(name)
    : null;
export const nativeFocusRingAnimated = !isLowMemoryTV;
