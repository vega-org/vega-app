import {requireNativeComponent, UIManager, type ViewProps} from 'react-native';
import {isLowMemoryTV} from '../../lib/tv/performance';

type Props = ViewProps & {
  ringColor: string;
  ringRadius: number;
  ringWidth: number;
  focusScale: number;
};

// An OTA bundle can run on an older binary. Keep the JS ring in that case.
const name = 'VegaTvFocusRing';
export const NativeTVFocusRing =
  isLowMemoryTV && UIManager?.hasViewManagerConfig?.(name)
    ? requireNativeComponent<Props>(name)
    : null;
