import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useState} from 'react';
import {
  TouchableOpacity,
  ScrollView,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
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

export default function DropdownField<T>({
  options,
  value,
  getKey,
  getLabel,
  onChange,
  placeholder = 'Select',
  style,
  disabled,
  showFullOptionLabels,
}: DropdownFieldProps<T>) {
  const [open, setOpen] = useState(false);
  const c = useM3Colors();
  const key = value === undefined ? undefined : getKey(value);
  const selected = options.find(option => getKey(option) === key);

  return (
    <View style={style}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={
          selected === undefined ? placeholder : getLabel(selected)
        }
        accessibilityState={{disabled, expanded: open}}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={{
          minHeight: 50,
          paddingHorizontal: 14,
          paddingVertical: 12,
          borderColor: c.outlineVariant,
          borderWidth: 1,
          borderRadius: 14,
          opacity: disabled ? 0.4 : 1,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: c.surfaceContainer,
        }}>
        <Text
          numberOfLines={1}
          style={{
            color: selected === undefined ? c.onSurfaceVariant : c.onSurface,
            fontSize: 15,
            fontWeight: selected === undefined ? '400' : '600',
            flex: 1,
            marginRight: 10,
          }}>
          {selected === undefined ? placeholder : getLabel(selected)}
        </Text>
        <MaterialCommunityIcons
          name="chevron-down"
          size={20}
          color={c.onSurfaceVariant}
        />
      </TouchableOpacity>
      {open && (
        <MaterialDialogSurface visible={open} onDismiss={() => setOpen(false)}>
          <Text
            style={{
              color: c.onSurface,
              fontSize: 19,
              fontWeight: '700',
              marginBottom: 16,
            }}>
            {placeholder}
          </Text>
          <ScrollView
            style={{maxHeight: 440}}
            contentContainerStyle={{gap: 10, paddingVertical: 4}}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled">
            {options.map(option => {
              const isSelected = getKey(option) === key;
              return (
                <TouchableOpacity
                  key={getKey(option)}
                  accessibilityRole="radio"
                  accessibilityState={{checked: isSelected}}
                  onPress={() => {
                    onChange(option);
                    setOpen(false);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    minHeight: 54,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: isSelected ? c.primary : c.outlineVariant,
                    backgroundColor: isSelected
                      ? c.secondaryContainer
                      : c.surfaceContainer,
                  }}>
                  <Text
                    numberOfLines={showFullOptionLabels ? undefined : 2}
                    style={{
                      color: isSelected ? c.onSecondaryContainer : c.onSurface,
                      fontSize: 15,
                      lineHeight: 20,
                      fontWeight: isSelected ? '600' : '400',
                      flex: 1,
                      marginRight: 12,
                    }}>
                    {getLabel(option)}
                  </Text>
                  {isSelected ? (
                    <MaterialCommunityIcons
                      name="check-circle"
                      size={20}
                      color={c.primary}
                    />
                  ) : null}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setOpen(false)}
            style={{
              minHeight: 44,
              marginTop: 14,
              justifyContent: 'center',
              alignItems: 'flex-end',
              paddingHorizontal: 10,
            }}>
            <Text style={{color: c.primary, fontSize: 15, fontWeight: '600'}}>
              Cancel
            </Text>
          </TouchableOpacity>
        </MaterialDialogSurface>
      )}
    </View>
  );
}
