import type {ComponentType} from 'react';
import type {ViewProps} from 'react-native';

export type ChromeProps = ViewProps & {
  kind: string;
  light: boolean;
  targetTag?: number;
  checked?: boolean;
  labels?: string[];
  glyphs?: string[];
  onChoose?: (event: {nativeEvent: {index: number}}) => void;
};
export const ChromeNative: ComponentType<ChromeProps> | null = null;
