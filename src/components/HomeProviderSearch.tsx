import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Keyboard, Modal, Pressable, View, findNodeHandle} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {HomeStackParamList} from '../App';
import {useBrowsingProvider} from '../lib/hooks/useVisibleProviders';
import {useM3Colors} from '../theme/M3PaletteContext';
import {isTV} from '../lib/tv';
import {TVFocusable, TVFocusGuide} from './tv';
import {
  fetchIMDbSuggestions,
  type IMDbSuggestion,
} from '../lib/services/imdbSuggestions';
import {sanitizeSearchQuery} from '../lib/utils/helpers';
import SearchSuggestions from './search/SearchSuggestions';
import SearchField, {type SearchFieldRef} from './ui/SearchField';

export default function HomeProviderSearch({searchActive, setSearchActive}: {searchActive: boolean; setSearchActive: (open: boolean) => void}) {
  const navigation = useNavigation<NativeStackNavigationProp<HomeStackParamList>>();
  const provider = useBrowsingProvider();
  const colors = useM3Colors();
  const [searchText, setSearchText] = useState('');
  const [suggestions, setSuggestions] = useState<IMDbSuggestion[]>([]);
  const searchFieldRef = useRef<SearchFieldRef>(null);
  const closeRef = useRef<View>(null);
  const clearRef = useRef<View>(null);
  const [closeNode, setCloseNode] = useState<number | null>(null);
  const [searchFieldNode, setSearchFieldNode] = useState<number | null>(null);
  const [clearNode, setClearNode] = useState<number | null>(null);
  const [firstSuggestionNode, setFirstSuggestionNode] = useState<number | null>(null);
  useEffect(() => {
    if (!searchActive) {
      return;
    }
    const frame = requestAnimationFrame(() =>
      searchFieldRef.current?.focus(),
    );
    return () => cancelAnimationFrame(frame);
  }, [searchActive]);

  const suppressSuggestionsRef = useRef(false);

  const handleTextChange = useCallback((text: string) => {
    suppressSuggestionsRef.current = false;
    setSearchText(text);
  }, []);

  const submitProviderSearch = useCallback(
    (value: string) => {
      Keyboard.dismiss();
      const query = value.trim();
      if (!query) {
        return;
      }
      setSearchActive(false);
      setSearchText('');
      setSuggestions([]);
      if (/^https?:\/\//i.test(query)) {
        navigation.navigate('Info', {
          link: query,
          provider: provider.value,
        });
        return;
      }
      navigation.navigate('ScrollList', {
        providerValue: provider.value,
        filter: query,
        title: provider.display_name,
        isSearch: true,
      });
    },
    [navigation, provider.display_name, provider.value, setSearchActive],
  );

  const handleSelectSuggestion = useCallback(
    (title: string) => {
      const cleanTitle = sanitizeSearchQuery(title);
      Keyboard.dismiss();
      suppressSuggestionsRef.current = true;
      setSuggestions([]);
      setSearchText(cleanTitle);
      submitProviderSearch(cleanTitle);
    },
    [submitProviderSearch],
  );

  // Fill the field for editing; suggestions refresh for the new text.
  const handleFillSuggestion = useCallback((title: string) => {
    setSearchText(sanitizeSearchQuery(title));
  }, []);

  // Debounced IMDb search suggestions for home page search. The timer lives in
  // the effect so the component stays compatible with React Compiler.
  useEffect(() => {
    if (!searchActive || searchText.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (suppressSuggestionsRef.current) {
        setSuggestions([]);
        return;
      }
      const results = await fetchIMDbSuggestions(searchText.trim());
      if (!cancelled) {
        setSuggestions(results);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchText, searchActive]);

  return (
    <Modal
      visible={searchActive}
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        setSearchActive(false);
        setSearchText('');
        setSuggestions([]);
      }}>
      <TVFocusGuide
        autoFocus={true}
        trapFocusLeft={true}
        trapFocusRight={true}
        trapFocusUp={true}
        trapFocusDown={true}
        style={{flex: 1, backgroundColor: colors.background}}>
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
                ref={closeRef}
                onLayout={() => {
                  const handle = findNodeHandle(closeRef.current);
                  if (handle) setCloseNode(handle);
                }}
                accessibilityLabel="Close search"
                accessibilityRole="button"
                hasTVPreferredFocus={false}
                nextFocusRight={searchFieldNode ?? undefined}
                nextFocusDown={firstSuggestionNode ?? undefined}
                borderRadius={22}
                focusScale={1.1}
                onPress={() => {
                  setSearchActive(false);
                  setSearchText('');
                  setSuggestions([]);
                }}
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
                onPress={() => {
                  setSearchActive(false);
                  setSearchText('');
                  setSuggestions([]);
                }}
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
                onChangeText={handleTextChange}
                onSubmit={submitProviderSearch}
                hasTVPreferredFocus={isTV && searchActive}
                nextFocusLeft={closeNode ?? undefined}
                nextFocusRight={searchText.length > 0 ? clearNode ?? undefined : undefined}
                nextFocusDown={firstSuggestionNode ?? undefined}
                onNodeHandle={setSearchFieldNode}
                onClear={() => {
                  suppressSuggestionsRef.current = false;
                  setSearchText('');
                  setSuggestions([]);
                }}
                placeholder={`Search in ${provider.display_name}...`}
              />
            </View>

            {isTV && searchText.length > 0 && (
              <TVFocusable
                ref={clearRef}
                onLayout={() => {
                  const handle = findNodeHandle(clearRef.current);
                  if (handle) setClearNode(handle);
                }}
                nextFocusLeft={searchFieldNode ?? undefined}
                nextFocusDown={firstSuggestionNode ?? undefined}
                accessibilityLabel="Clear search"
                accessibilityRole="button"
                borderRadius={22}
                focusScale={1.1}
                onPress={() => {
                  suppressSuggestionsRef.current = false;
                  setSearchText('');
                  setSuggestions([]);
                }}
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
              searchFieldNodeHandle={searchFieldNode}
              onFirstItemNodeHandle={setFirstSuggestionNode}
              onSelectSuggestion={handleSelectSuggestion}
              onFillSuggestion={handleFillSuggestion}
            />
          </View>
        </SafeAreaView>
      </TVFocusGuide>
    </Modal>
  );
}
