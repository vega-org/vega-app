import type React from 'react';
import type {NativeScrollEvent, NativeSyntheticEvent} from 'react-native';

export interface SettingsTopBlurState {
  topInset: number;
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  blurElement: React.ReactNode;
}

export function useSettingsTopBlur(
  onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void,
): SettingsTopBlurState {
  return {
    topInset: 0,
    onScroll,
    blurElement: null,
  };
}
