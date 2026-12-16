import React from 'react';
import {StyleSheet} from 'react-native';
import type {ThemeMode} from '../../../lib/storage';
import ThemeSegmentedControl, {
  type ThemeSegmentedOption,
} from './ThemeSegmentedControl';

const THEME_MODES: ReadonlyArray<ThemeSegmentedOption<ThemeMode>> = [
  {
    value: 'system',
    label: 'Auto',
    icon: 'theme-light-dark',
    testID: 'theme-mode-system',
    accessibilityLabel: 'Auto theme mode',
  },
  {
    value: 'dark',
    label: 'Dark',
    icon: 'weather-night',
    testID: 'theme-mode-dark',
    accessibilityLabel: 'Dark theme mode',
  },
  {
    value: 'light',
    label: 'Light',
    icon: 'white-balance-sunny',
    testID: 'theme-mode-light',
    accessibilityLabel: 'Light theme mode',
  },
];

interface ThemeModeSelectorProps {
  mode: ThemeMode;
  onSelect: (mode: ThemeMode) => void;
}

const ThemeModeSelector: React.FC<ThemeModeSelectorProps> = ({
  mode,
  onSelect,
}) => (
  <ThemeSegmentedControl
    options={THEME_MODES}
    value={mode}
    onSelect={onSelect}
    style={styles.track}
  />
);

const styles = StyleSheet.create({
  track: {
    marginTop: 14,
  },
});

export default ThemeModeSelector;
