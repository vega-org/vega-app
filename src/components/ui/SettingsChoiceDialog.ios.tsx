import React from 'react';
import {Pressable, ScrollView, StyleSheet, useWindowDimensions, View} from 'react-native';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useM3Colors} from '../../theme/M3PaletteContext';
import MaterialDialogSurface from './MaterialDialogSurface';
import AppText from './Text';

type Props<T extends string> = {
  title: string;
  choices: readonly {value: T; label: string; description: string}[];
  selected: T;
  onSelect: (value: T) => void;
  onDismiss: () => void;
  scrollable?: boolean;
};

export default function SettingsChoiceDialog<T extends string>({
  title,
  choices,
  selected,
  onSelect,
  onDismiss,
  scrollable = false,
}: Props<T>) {
  const colors = useM3Colors();
  const {height} = useWindowDimensions();

  const rows = (
    <View
      style={{
        borderRadius: 16,
        overflow: 'hidden',
        backgroundColor: colors.surfaceContainer,
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: colors.outlineVariant,
      }}>
      {choices.map((choice, index) => {
        const checked = choice.value === selected;
        return (
          <View key={choice.value}>
            <Pressable
              accessibilityRole="radio"
              accessibilityLabel={`${choice.label}. ${choice.description}`}
              accessibilityState={{checked}}
              onPress={() => onSelect(choice.value)}
              style={({pressed}) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 14,
                paddingVertical: 12,
                backgroundColor: pressed
                  ? colors.surfaceContainerHighest
                  : 'transparent',
              })}>
              <View style={{flex: 1}}>
                <AppText
                  role="bodyLarge"
                  style={{
                    color: checked ? colors.primary : colors.onSurface,
                    fontWeight: checked ? '600' : '400',
                  }}>
                  {choice.label}
                </AppText>
                {choice.description ? (
                  <AppText
                    role="bodySmall"
                    style={{color: colors.onSurfaceVariant, marginTop: 2}}>
                    {choice.description}
                  </AppText>
                ) : null}
              </View>
              {checked ? (
                <MaterialIcons name="check" size={20} color={colors.primary} />
              ) : null}
            </Pressable>
            {index < choices.length - 1 ? (
              <View
                style={{
                  height: StyleSheet.hairlineWidth,
                  marginLeft: 14,
                  backgroundColor: colors.outlineVariant,
                }}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );

  return (
    <MaterialDialogSurface visible onDismiss={onDismiss}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
        }}>
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          {title}
        </AppText>
        <Pressable accessibilityRole="button" onPress={onDismiss} hitSlop={8}>
          <AppText
            role="labelLarge"
            style={{color: colors.primary, fontWeight: '600'}}>
            Done
          </AppText>
        </Pressable>
      </View>
      {scrollable ? (
        <ScrollView style={{maxHeight: height * 0.58}} showsVerticalScrollIndicator={false}>
          {rows}
        </ScrollView>
      ) : (
        rows
      )}
    </MaterialDialogSurface>
  );
}
