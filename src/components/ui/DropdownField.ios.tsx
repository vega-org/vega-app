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
      disabled={disabled} onPress={() => setOpen(true)} style={{minHeight: 48, padding: 12, borderColor: c.outlineVariant, borderWidth: 1, borderRadius: 12, opacity: disabled ? 0.4 : 1}}>
      <Text style={{color: c.onSurface}}>{selected === undefined ? placeholder : getLabel(selected)} ▾</Text>
    </Pressable>
    <MaterialDialogSurface visible={open} onDismiss={() => setOpen(false)}>
      <Text style={{color: c.onSurface, fontSize: 20, marginBottom: 12}}>{placeholder}</Text>
      <ScrollView style={{maxHeight: 360}} keyboardShouldPersistTaps="handled">
        {options.map(option => <Pressable key={getKey(option)} accessibilityRole="radio" accessibilityState={{checked: getKey(option) === key}} onPress={() => {onChange(option); setOpen(false);}} style={{padding: 14, minHeight: 48}}>
          <Text numberOfLines={showFullOptionLabels ? undefined : 2} style={{color: getKey(option) === key ? c.primary : c.onSurface}}>{getLabel(option)}</Text>
        </Pressable>)}
      </ScrollView>
      <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={{minHeight: 44, justifyContent: 'center', alignItems: 'flex-end'}}><Text style={{color: c.primary}}>Cancel</Text></Pressable>
    </MaterialDialogSurface>
  </View>;
}
