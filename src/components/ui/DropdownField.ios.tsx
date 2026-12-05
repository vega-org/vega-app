import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState} from 'react';
import {Pressable, ScrollView, Text, View, type ViewStyle} from 'react-native';
import MaterialDialogSurface from './MaterialDialogSurface';
import {useM3Colors} from '../../theme/M3PaletteContext';
interface DropdownFieldProps<T> {
  options: readonly T[];
  value?: T;
  getKey: (option: T) => string;
  getLabel: (option: T) => string;
  onChange: (option: T) => void;
  placeholder?: string;
  showFullOptionLabels?: boolean;
  style?: ViewStyle;
  disabled?: boolean;
}


export default function DropdownField<T>({options, value, getKey, getLabel, onChange, placeholder = 'Select', style, disabled, showFullOptionLabels}: DropdownFieldProps<T>) {
  const [open, setOpen] = useState(false); const c = useM3Colors();
  const key = value === undefined ? undefined : getKey(value);
  const selected = options.find(option => getKey(option) === key);
  return <View style={style}>
    <Pressable accessibilityRole="button" accessibilityLabel={selected === undefined ? placeholder : getLabel(selected)} accessibilityState={{disabled, expanded: open}}
      disabled={disabled} onPress={() => setOpen(true)} style={({pressed}) => ({
        minHeight: 48,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderColor: c.outlineVariant,
        borderWidth: 1,
        borderRadius: 12,
        opacity: disabled ? 0.4 : 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: pressed ? c.surfaceContainerHighest : 'transparent',
      })}>
      <Text numberOfLines={1} style={{color: selected === undefined ? c.onSurfaceVariant : c.onSurface, flex: 1, marginRight: 8}}>
        {selected === undefined ? placeholder : getLabel(selected)}
      </Text>
      <MaterialCommunityIcons name="chevron-down" size={20} color={c.onSurfaceVariant} />
    </Pressable>
    <MaterialDialogSurface visible={open} onDismiss={() => setOpen(false)}>
      <Text style={{color: c.onSurface, fontSize: 20, marginBottom: 12}}>{placeholder}</Text>
      <ScrollView style={{maxHeight: 360}} keyboardShouldPersistTaps="handled">
        {options.map(option => {
          const isSelected = getKey(option) === key;
          return <Pressable key={getKey(option)} accessibilityRole="radio" accessibilityState={{checked: isSelected}} onPress={() => {onChange(option); setOpen(false);}} style={({pressed}) => ({
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 14,
            paddingVertical: 12,
            minHeight: 48,
            borderRadius: 12,
            backgroundColor: pressed ? c.surfaceContainerHighest : isSelected ? c.secondaryContainer : 'transparent',
          })}>
            <Text numberOfLines={showFullOptionLabels ? undefined : 2} style={{color: isSelected ? c.onSecondaryContainer : c.onSurface, fontWeight: isSelected ? '600' : '400', flex: 1, marginRight: 12}}>
              {getLabel(option)}
            </Text>
            {isSelected ? <MaterialCommunityIcons name="check" size={20} color={c.primary} /> : null}
          </Pressable>;
        })}
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={({pressed}) => ({minHeight: 44, justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 8, opacity: pressed ? 0.7 : 1})}><Text style={{color: c.primary}}>Cancel</Text></Pressable>
    </MaterialDialogSurface>
  </View>;
}
