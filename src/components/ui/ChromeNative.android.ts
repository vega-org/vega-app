import {
  requireNativeViewManager,
  requireOptionalNativeModule,
} from 'expo-modules-core';
import type {ChromeProps} from './ChromeNative';

export const ChromeNative = requireOptionalNativeModule('VegaChrome')
  ? requireNativeViewManager<ChromeProps>('VegaChrome')
  : null;
