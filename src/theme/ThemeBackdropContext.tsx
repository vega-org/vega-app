import React, {createContext, useContext} from 'react';

export type ThemeBackdropComponent = React.ComponentType;

const NullBackdrop: ThemeBackdropComponent = () => null;

export const ThemeBackdropContext =
  createContext<ThemeBackdropComponent>(NullBackdrop);

export const useThemeBackdrop = (): ThemeBackdropComponent =>
  useContext(ThemeBackdropContext);
