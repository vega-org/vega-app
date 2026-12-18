import React from 'react';
import {Pressable, StyleSheet, View, useWindowDimensions} from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import {useNavigation} from '@react-navigation/native';
import type {BottomTabNavigationProp} from '@react-navigation/bottom-tabs';
import type {TabStackParamList} from '../../App';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {isLightHex} from '../../theme/seeds';
import {ChromeNative} from './ChromeNative';
import AppText from './Text';
import SettingsRow from './SettingsRow';

export const screenHeading = {
  fontSize: 34,
  lineHeight: 41,
  fontWeight: '800',
  letterSpacing: -0.8,
} as const;

export function RoundAction({
  label,
  icon,
  onPress,
  size = 38,
  solid = false,
}: {
  label: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  onPress: () => void;
  size?: number;
  solid?: boolean;
}) {
  const glyph = icon === 'plus' || icon === 'check';
  return (
    <Pressable
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={5}
      onPress={onPress}
      style={({pressed}) => ({
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: solid ? '#1C1C1E' : 'rgba(66,66,70,0.70)',
        opacity: pressed ? 0.65 : 1,
      })}>
      {ChromeNative && !solid && (
        <ChromeNative
          kind="rim"
          light={false}
          pointerEvents="none"
          style={StyleSheet.absoluteFill}
        />
      )}
      {ChromeNative && glyph ? (
        <ChromeNative
          kind={icon}
          light={false}
          pointerEvents="none"
          style={{width: 22, height: 22}}
        />
      ) : (
        <Icon name={icon} size={size > 44 ? 25 : 21} color="#FFF" />
      )}
    </Pressable>
  );
}

export function ProfileAction() {
  const navigation = useNavigation();
  return (
    <RoundAction
      icon="account"
      label="Open settings"
      solid
      onPress={() =>
        navigation
          .getParent<BottomTabNavigationProp<TabStackParamList>>()
          ?.navigate('SettingsStack')
      }
    />
  );
}

export function CinemaActions({
  label,
  onPress,
  saved,
  onSave,
}: {
  label: string;
  onPress: () => void;
  saved: boolean;
  onSave?: () => void;
}) {
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        marginTop: 14,
      }}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={({pressed}) => ({
          backgroundColor: '#FFF',
          opacity: pressed ? 0.75 : 1,
          borderRadius: 26,
          minHeight: 48,
          minWidth: 166,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 22,
          paddingVertical: 10,
          flexShrink: 1,
        })}>
        <AppText
          style={{
            color: '#050505',
            fontSize: 17,
            lineHeight: 22,
            fontWeight: '700',
            letterSpacing: -0.25,
          }}>
          {label}
        </AppText>
      </Pressable>
      {onSave && (
        <RoundAction
          label={saved ? 'Saved to Library' : 'Add to Library'}
          size={48}
          icon={saved ? 'check' : 'plus'}
          onPress={onSave}
        />
      )}
    </View>
  );
}

type Choice = {
  label: string;
  glyph: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  open: () => void;
};
export function SettingsChoices({rows}: {rows: Choice[]}) {
  const colors = useM3Colors();
  const light = isLightHex(colors.background);
  const {fontScale} = useWindowDimensions();
  // Use the flexible RN layout for large accessibility fonts.
  if (ChromeNative && fontScale <= 1.1) {
    return (
      <ChromeNative
        kind="rows"
        light={light}
        labels={rows.map(r => r.label)}
        glyphs={rows.map(r => r.glyph)}
        onChoose={({nativeEvent}) => rows[nativeEvent.index]?.open()}
        style={{
          marginHorizontal: -16,
          height: Math.ceil(rows.length * 54),
          marginBottom: 24,
        }}
      />
    );
  }
  return (
    <View
      style={{
        borderRadius: 14,
        overflow: 'hidden',
        backgroundColor: light ? '#F2F2F7' : '#1C1C1E',
        marginBottom: 24,
      }}>
      {rows.map((r, i) => (
        <SettingsRow
          key={r.glyph}
          title={r.label}
          icon={r.icon}
          onPress={r.open}
          divider={i < rows.length - 1}
        />
      ))}
    </View>
  );
}
