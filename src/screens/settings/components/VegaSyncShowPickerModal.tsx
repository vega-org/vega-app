import React, {useMemo, useState} from 'react';
import {ScrollView, TextInput, useWindowDimensions, View} from 'react-native';
import Button from '../../../components/ui/Button';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import AppText from '../../../components/ui/Text';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface VegaSyncShowPickerModalProps {
  visible: boolean;
  availableShows: string[];
  selectedShows: string[];
  onSave: (selected: string[]) => void;
  onClose: () => void;
}

export function VegaSyncShowPickerModal({
  visible,
  availableShows,
  selectedShows,
  onSave,
  onClose,
}: VegaSyncShowPickerModalProps) {
  const colors = useM3Colors();
  const {width, height} = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState<string[]>(selectedShows);
  const [customShow, setCustomShow] = useState('');

  React.useEffect(() => {
    if (visible) {
      setDraft(selectedShows);
      setQuery('');
      setCustomShow('');
    }
  }, [selectedShows, visible]);

  const allOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const name of [...availableShows, ...draft]) {
      const trimmed = name.trim();
      if (trimmed) map.set(trimmed.toLowerCase(), trimmed);
    }
    const q = query.trim().toLowerCase();
    return [...map.values()]
      .filter(name => !q || name.toLowerCase().includes(q))
      .sort((a, b) => a.localeCompare(b));
  }, [availableShows, draft, query]);

  if (!visible) return null;

  const isSelected = (name: string) =>
    draft.some(item => item.trim().toLowerCase() === name.trim().toLowerCase());

  const toggle = (name: string) => {
    setDraft(prev => {
      const norm = name.trim().toLowerCase();
      return prev.some(item => item.trim().toLowerCase() === norm)
        ? prev.filter(item => item.trim().toLowerCase() !== norm)
        : [...prev, name.trim()];
    });
  };

  const addCustom = () => {
    const trimmed = customShow.trim();
    if (!trimmed) return;
    if (!isSelected(trimmed)) setDraft(prev => [...prev, trimmed]);
    setCustomShow('');
  };

  return (
    <MaterialDialogSurface
      visible={visible}
      onDismiss={onClose}
      style={{width: Math.min(380, width - 36), maxHeight: height - 80}}>
      <View style={{gap: 12}}>
        <AppText role="titleLarge" style={{color: colors.onSurface}}>
          Select shows to auto-sync
        </AppText>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search shows..."
          placeholderTextColor={colors.onSurfaceVariant}
          style={{
            borderWidth: 1,
            borderColor: colors.outlineVariant,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            color: colors.onSurface,
            backgroundColor: colors.surfaceContainerLow,
          }}
        />
        <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
          <TextInput
            value={customShow}
            onChangeText={setCustomShow}
            placeholder="Add show name..."
            placeholderTextColor={colors.onSurfaceVariant}
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 8,
              color: colors.onSurface,
              backgroundColor: colors.surfaceContainerLow,
            }}
          />
          <Button variant="outlined" onPress={addCustom} disabled={!customShow.trim()}>
            Add
          </Button>
        </View>
        <ScrollView style={{maxHeight: Math.min(260, height * 0.35)}}>
          {allOptions.length === 0 ? (
            <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, paddingVertical: 8}}>
              No shows found. Add a show name above.
            </AppText>
          ) : (
            allOptions.map(name => {
              const selected = isSelected(name);
              return (
                <View
                  key={name.toLowerCase()}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.outlineVariant,
                  }}>
                  <AppText
                    role="bodyMedium"
                    numberOfLines={1}
                    style={{color: colors.onSurface, flex: 1, paddingRight: 8}}>
                    {name}
                  </AppText>
                  <Button
                    variant={selected ? 'filled' : 'outlined'}
                    onPress={() => toggle(name)}>
                    {selected ? 'Selected' : 'Select'}
                  </Button>
                </View>
              );
            })
          )}
        </ScrollView>
        <View style={{flexDirection: 'row', justifyContent: 'flex-end', gap: 8}}>
          <Button variant="text" onPress={onClose}>
            Cancel
          </Button>
          <Button onPress={() => onSave(draft)}>
            {`Save (${draft.length})`}
          </Button>
        </View>
      </View>
    </MaterialDialogSurface>
  );
}
