import React from 'react';
import {StyleSheet, View} from 'react-native';
import type {ProfileIconDisplay} from '../../lib/account/types';

type ProfileAvatarComponent = typeof import('../account/ProfileAvatar').default;

let cachedProfileAvatar: ProfileAvatarComponent | undefined;

function getProfileAvatarComponent(): ProfileAvatarComponent {
  if (!cachedProfileAvatar) {
    cachedProfileAvatar = (
      require('../account/ProfileAvatar') as typeof import('../account/ProfileAvatar')
    ).default;
  }
  return cachedProfileAvatar;
}

interface TabProfileAvatarProps {
  icon: ProfileIconDisplay;
  size: number;
  ringColor?: string;
  compactLayout?: boolean;
}

export const TabProfileAvatar = React.memo(function TabProfileAvatar({
  icon,
  size,
  ringColor = 'transparent',
  compactLayout = false,
}: TabProfileAvatarProps) {
  const ProfileAvatar = getProfileAvatarComponent();
  const ringWidth = 1.5;
  const outerSize = size + ringWidth * 2;

  return (
    <View
      pointerEvents="none"
      style={{
        width: outerSize,
        height: outerSize,
        alignItems: 'center',
        justifyContent: 'center',
        ...(compactLayout ? {marginVertical: -ringWidth} : null),
      }}>
      <ProfileAvatar icon={icon} size={size} animate={false} />
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            borderRadius: outerSize / 2,
            borderWidth: ringWidth,
            borderColor: ringColor,
          },
        ]}
      />
    </View>
  );
});
