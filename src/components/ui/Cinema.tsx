import React from 'react';
import {
  PixelRatio,
  TouchableOpacity,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import type Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Ionicons from '@expo/vector-icons/Ionicons';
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
  size = 34,
  solid = false,
}: {
  label: string;
  icon: React.ComponentProps<typeof Icon>['name'];
  onPress: () => void;
  size?: number;
  solid?: boolean;
}) {
  const glyph = icon === 'plus' || icon === 'check' || icon === 'chevron-left';
  const names: Partial<
    Record<typeof icon, React.ComponentProps<typeof Ionicons>['name']>
  > = {
    account: 'person',
    'chevron-left': 'chevron-back',
    'arrow-left': 'chevron-back',
    'share-variant': 'share-outline',
    'dots-horizontal': 'ellipsis-horizontal',
    pencil: 'pencil',
    'view-list': 'list',
    'view-grid': 'grid-outline',
    plus: 'add',
    check: 'checkmark',
  };
  return (
    <TouchableOpacity
      accessibilityLabel={label}
      accessibilityRole="button"
      hitSlop={5}
      onPress={onPress}
      activeOpacity={0.64}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: solid ? (icon === 'chevron-left' ? '#0D0D0F' : '#1C1C1E') : 'rgba(66,66,70,0.70)',
        overflow: 'hidden',
        borderColor: '#FFFFFF26',
        borderWidth: StyleSheet.hairlineWidth,
      }}>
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
        <Ionicons
          name={names[icon] ?? 'ellipse-outline'}
          size={size > 44 ? 25 : 20}
          color="#FFF"
        />
      )}
    </TouchableOpacity>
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
      <TouchableOpacity
        accessibilityRole="button"
        onPress={onPress}
        activeOpacity={0.64}
        style={{
          backgroundColor: '#FFF',
          flexDirection: 'row',
          gap: 7,
          borderRadius: 26,
          minHeight: 48,
          minWidth: 165,
          justifyContent: 'center',
          alignItems: 'center',
          paddingHorizontal: 22,
          paddingVertical: 10,
          flexShrink: 1,
        }}>
        <Ionicons
          name={label === 'More Info' ? 'information-circle-outline' : 'play'}
          size={20}
          color="#050505"
        />
        <AppText
          numberOfLines={1}
          adjustsFontSizeToFit
          style={{
            flexShrink: 1,
            color: '#050505',
            fontSize: 17,
            lineHeight: 22,
            fontWeight: '700',
            letterSpacing: -0.25,
          }}>
          {label}
        </AppText>
      </TouchableOpacity>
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
          height:
            (rows.length * PixelRatio.getPixelSizeForLayoutSize(52) +
              (rows.length - 1) * PixelRatio.getPixelSizeForLayoutSize(0.5)) /
            PixelRatio.get(),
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
