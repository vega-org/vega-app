import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Keyboard, Modal, Pressable, View} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useM3Colors} from '../theme/M3PaletteContext';
import {isTV} from '../lib/tv';
import {TVFocusable} from './tv';
import {
  fetchIMDbSuggestions,
  type IMDbSuggestion,
} from '../lib/services/imdbSuggestions';
import {sanitizeSearchQuery} from '../lib/utils/helpers';
import SearchSuggestions from './search/SearchSuggestions';
import SearchField, {type SearchFieldRef} from './ui/SearchField';

export default function SearchDialog({placeholder, initialQuery = '', onSearch, onClose}: {
  placeholder: string;
  initialQuery?: string;
  onSearch: (query: string) => void;
  onClose: () => void;
}) {
  const colors = useM3Colors();
  const [searchText, setSearchText] = useState(initialQuery);
  const [suggestions, setSuggestions] = useState<IMDbSuggestion[]>([]);
  const searchFieldRef = useRef<SearchFieldRef>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() =>
      searchFieldRef.current?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const submit = (value: string) => {
    const query = value.trim();
    if (!query) return;
    Keyboard.dismiss();
    onClose();
    onSearch(query);
  };

  // Fill the field for editing; suggestions refresh for the new text.
  const handleFillSuggestion = useCallback((title: string) => {
    setSearchText(sanitizeSearchQuery(title));
  }, []);

  // Debounced IMDb search suggestions. The timer lives in
  // the effect so the component stays compatible with React Compiler.
  useEffect(() => {
    if (searchText.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const results = await fetchIMDbSuggestions(searchText.trim(), controller.signal);
      if (!controller.signal.aborted) {
        setSuggestions(results);
      }
    }, 250);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [searchText]);

  return (
    <Modal
      visible
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <SafeAreaView
        style={{flex: 1, backgroundColor: colors.background}}
        edges={['top', 'left', 'right']}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: 10,
            gap: 8,
          }}>
          {isTV ? (
            <TVFocusable
              accessibilityLabel="Close search"
              accessibilityRole="button"
              hasTVPreferredFocus={true}
              borderRadius={22}
              focusScale={1.1}
              onPress={onClose}
              style={{
                alignItems: 'center',
                borderRadius: 22,
                height: 44,
                justifyContent: 'center',
                width: 44,
              }}>
              <MaterialCommunityIcons
                name="arrow-left"
                size={26}
                color={colors.onSurface}
              />
            </TVFocusable>
          ) : (
            <Pressable
              accessibilityLabel="Close search"
              accessibilityRole="button"
              onPress={onClose}
              style={({pressed}) => ({
                alignItems: 'center',
                height: 48,
                justifyContent: 'center',
                opacity: pressed ? 0.62 : 1,
                width: 44,
              })}>
              <MaterialCommunityIcons
                name="arrow-left"
                size={26}
                color={colors.onSurface}
              />
            </Pressable>
          )}

          <View style={{flex: 1}}>
            <SearchField
              ref={searchFieldRef}
              value={searchText}
              onChangeText={setSearchText}
              onSubmit={submit}
              onClear={() => setSearchText('')}
              placeholder={placeholder}
            />
          </View>

          {isTV && searchText.length > 0 && (
            <TVFocusable
              accessibilityLabel="Clear search"
              accessibilityRole="button"
              borderRadius={22}
              focusScale={1.1}
              onPress={() => setSearchText('')}
              style={{
                alignItems: 'center',
                borderRadius: 22,
                height: 44,
                justifyContent: 'center',
                width: 44,
              }}>
              <MaterialCommunityIcons
                name="close"
                size={22}
                color={colors.onSurfaceVariant}
              />
            </TVFocusable>
          )}
        </View>

        {/* Real-time Search Suggestions */}
        <View style={{flex: 1}}>
          <SearchSuggestions
            suggestions={suggestions}
            onSelectSuggestion={title => submit(sanitizeSearchQuery(title))}
            onFillSuggestion={handleFillSuggestion}
          />
        </View>
      </SafeAreaView>
    </Modal>
  );
}
