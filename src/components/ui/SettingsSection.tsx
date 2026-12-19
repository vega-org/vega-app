import CupertinoSettingsSection from './SettingsSection.ios';
import React, {ReactNode} from 'react';
import {View} from 'react-native';
import Surface from './Surface';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';
import AppText from './Text';
import {isTV} from '../../lib/tv';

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
  if (!isTV)
    return (
      <View style={{marginBottom: 26}}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            paddingHorizontal: 4,
          }}>
          <AppText
            style={{
              fontWeight: '600',
              fontSize: 11,
              color: colors.onSurfaceVariant,
            }}>
            {title.toUpperCase()}
          </AppText>
          {headerAction}
        </View>
        <View
          style={{
            backgroundColor: isLightHex(colors.background)
              ? '#F2F2F7'
              : '#1C1C1E',
            borderRadius: 14,
            overflow: 'hidden',
          }}>
          {children}
        </View>
      </View>
    );
  return (
    <View className="mb-6">
      <View className="mb-3 flex-row items-center justify-between">
        <AppText role="labelLarge" className="text-m3-on-surface-variant">
          {title}
        </AppText>
        {headerAction}
      </View>
      <Surface level="low" className={isTV ? undefined : 'overflow-hidden'}>
        {children}
      </Surface>
    </View>
  );
};

export default isTV ? SettingsSection : CupertinoSettingsSection;
