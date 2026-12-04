import {Alert, NativeModules, Platform, ToastAndroid} from 'react-native';
export const Toast = {
  SHORT: 0, LONG: 1,
  show(message: string, duration = 0) {
    if (Platform.OS === 'android') ToastAndroid.show(message, duration);
    else if (NativeModules.VegaIOS?.showToast) NativeModules.VegaIOS.showToast(message, duration === 1 ? 4 : 2);
    else Alert.alert('Vega', message);
  },
};
