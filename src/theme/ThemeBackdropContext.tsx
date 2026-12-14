import React, {createContext, useContext} from 'react';
import type {ResolvedAmbientBackdrop} from './ambientPalette';

export type ThemeBackdropComponent = React.ComponentType;

const NullBackdrop: ThemeBackdropComponent = () => null;

export const ThemeBackdropContext =
  createContext<ThemeBackdropComponent>(NullBackdrop);

export const useThemeBackdrop = (): ThemeBackdropComponent =>
  useContext(ThemeBackdropContext);

export const AmbientBackdropContext =
  createContext<ResolvedAmbientBackdrop | null>(null);

export const useAmbientBackdrop = (): ResolvedAmbientBackdrop | null =>
  useContext(AmbientBackdropContext);
