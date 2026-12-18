import Ionicons from '@expo/vector-icons/Ionicons';
import React, {forwardRef, useImperativeHandle, useRef} from 'react';
import {TextInput, View, Pressable, findNodeHandle} from 'react-native';
import {useM3Colors} from '../../theme/M3PaletteContext';
interface SearchFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  onSubmit: (value: string) => void;
  onClear?: () => void;
  onFocusChange?: (focused: boolean) => void;
  placeholder?: string;
  nextFocusDown?: number | null;
  nextFocusUp?: number | null;
  nextFocusLeft?: number | null;
  nextFocusRight?: number | null;
  onNodeHandle?: (handle: number | null) => void;
  hasTVPreferredFocus?: boolean;
}

export interface SearchFieldRef {
  focus: () => void;
  blur: () => void;
  getNodeHandle: () => number | null;
}

export default forwardRef<SearchFieldRef, SearchFieldProps>(
  function SearchField(
    {
      value,
      onChangeText,
      onSubmit,
      onClear,
      onFocusChange,
      placeholder = 'Search',
      onNodeHandle,
    },
    ref,
  ) {
    const input = useRef<TextInput>(null);
    const c = useM3Colors();
    useImperativeHandle(ref, () => ({
      focus: () => input.current?.focus(),
      blur: () => input.current?.blur(),
      getNodeHandle: () => findNodeHandle(input.current),
    }));
    return (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          width: '100%',
          borderRadius: 10,
          backgroundColor: c.background.toUpperCase() === '#000000' ? '#1C1C1E' : c.surfaceContainerHigh,
          paddingHorizontal: 14,
        }}>
        <Ionicons
          name="search-outline"
          size={22}
          color={c.onSurfaceVariant}
          style={{marginRight: 10}}
        />
        <TextInput
          ref={input}
          accessibilityLabel={placeholder}
          value={value}
          onChangeText={onChangeText}
          onLayout={() => onNodeHandle?.(findNodeHandle(input.current))}
          onSubmitEditing={() => onSubmit(value)}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          placeholder={placeholder}
          placeholderTextColor={c.onSurfaceVariant}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          selectionColor={c.primary}
          style={{flex: 1, minHeight: 56, fontSize: 17, color: c.onSurface}}
        />
        {!!value && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            onPress={() => {
              onChangeText('');
              onClear?.();
            }}
            style={{
              minHeight: 44,
              minWidth: 44,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <Ionicons
              name="close-circle"
              size={20}
              color={c.onSurfaceVariant}
            />
          </Pressable>
        )}
      </View>
    );
  },
);
