import {dismissToast, postToast} from './toastChannel';
import {Alert, NativeModules, Platform} from 'react-native';
export const Toast = {
  SHORT: 0,
  LONG: 1,
  show(message: string, duration = 0) {
    if (Platform.OS === 'android')
      postToast(message, duration === 1 ? 4000 : 2200);
    else if (NativeModules.VegaIOS?.showToast) {
      dismissToast();
      NativeModules.VegaIOS.showToast(message, duration === 1 ? 4 : 2);
    } else {
      dismissToast();
      Alert.alert('Vega', message);
    }
  },
};
