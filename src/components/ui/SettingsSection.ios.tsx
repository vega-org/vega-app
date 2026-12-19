import React, {ReactNode} from 'react';
import {StyleSheet, View} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from './Text';

interface SettingsSectionProps {
  title: string;
  children: ReactNode;
  headerAction?: ReactNode;
}

const SettingsSection = ({
  title,
  children,
  headerAction,
}: SettingsSectionProps) => {
  const colors = useM3Colors();

  return (
    <View style={{marginBottom: 22}}>
      <View
        style={{
          marginBottom: 8,
          paddingHorizontal: 14,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}>
        <AppText
          role="labelMedium"
          style={{
            color: colors.onSurfaceVariant,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            fontWeight: '600',
          }}>
          {title}
        </AppText>
        {headerAction}
      </View>
      <View
        style={{
          borderRadius: 14,
          overflow: 'hidden',
          backgroundColor:
            colors.background.toUpperCase() === '#000000'
              ? '#1C1C1E'
              : colors.surfaceContainerLow,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.outlineVariant,
        }}>
        {children}
      </View>
    </View>
  );
};

export default SettingsSection;
