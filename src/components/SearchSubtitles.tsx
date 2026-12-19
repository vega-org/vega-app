import {
  View,
  Pressable,
  Modal,
  TextInput,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  Keyboard,
  BackHandler,
  Platform,
  type KeyboardTypeOptions,
  type ReturnKeyTypeOptions,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {Toast} from '../platform/feedback';
import {SafeAreaView} from 'react-native-safe-area-context';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, {useEffect, useRef, useState} from 'react';
import {TextTrackType} from 'react-native-video';
import DropdownField from './ui/DropdownField';
import AppText from './ui/Text';
import {useM3Colors} from '../theme/M3PaletteContext';
import {isTV} from '../lib/tv';
import {TVFocusable} from './tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import PlayerMenuRow from './PlayerMenuRow';

const SubtitleTextField = ({
  value,
  onChangeText,
  placeholder,
  placeholderTextColor,
  accessibilityLabel,
  keyboardType,
  returnKeyType,
  onSubmitEditing,
  containerStyle,
  focusBorderColor,
  textColor,
}: {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  placeholderTextColor: string;
  accessibilityLabel?: string;
  keyboardType?: KeyboardTypeOptions;
  returnKeyType?: ReturnKeyTypeOptions;
  onSubmitEditing?: () => void;
  containerStyle: ViewStyle;
  focusBorderColor: string;
  textColor?: string;
}) => {
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (!isTV || !editing) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 50);
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => {
      Keyboard.dismiss();
      setEditing(false);
      return true;
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setEditing(false);
    });
    return () => {
      clearTimeout(timer);
      backSub.remove();
      hideSub.remove();
    };
  }, [editing]);

  if (!isTV) {
    return (
      <TextInput
        accessibilityLabel={accessibilityLabel}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        keyboardType={keyboardType}
        returnKeyType={returnKeyType}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmitEditing}
        value={value}
        style={[
          containerStyle as TextStyle,
          {color: textColor || '#FFFFFF', fontSize: 16, paddingHorizontal: 16},
        ]}
      />
    );
  }

  if (editing) {
    return (
      <View
        style={[
          containerStyle,
          {
            borderColor: focusBorderColor,
            borderWidth: 2.5,
            justifyContent: 'center',
            paddingHorizontal: 16,
          },
        ]}>
        <TextInput
          ref={inputRef}
          autoFocus
          accessibilityLabel={accessibilityLabel}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor}
          keyboardType={keyboardType}
          returnKeyType={returnKeyType}
          onChangeText={onChangeText}
          onSubmitEditing={() => {
            Keyboard.dismiss();
            setEditing(false);
            onSubmitEditing?.();
          }}
          onBlur={() => setEditing(false)}
          value={value}
          style={{color: textColor || '#FFFFFF', fontSize: 16, paddingVertical: 0}}
        />
      </View>
    );
  }

  return (
    <TVFocusable
      registerScreenFocus={false}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || placeholder}
      borderRadius={16}
      focusBorderColor={focusBorderColor}
      onPress={() => setEditing(true)}
      style={[
        containerStyle,
        {justifyContent: 'center', paddingHorizontal: 16},
      ]}>
      <AppText
        numberOfLines={1}
        style={{
          color: value ? (textColor || '#FFFFFF') : placeholderTextColor,
          fontSize: 16,
        }}>
        {value || placeholder}
      </AppText>
    </TVFocusable>
  );
};

export interface FoundSubtitle {
  type: TextTrackType;
  language: string;
  title: string;
  uri: string;
}

const SearchSubtitles = ({
  searchQuery,
  setSearchQuery,
  onAddSubtitle,
  renderTrigger,
}: {
  searchQuery: string;
  setSearchQuery: (text: string) => void;
  onAddSubtitle: (track: FoundSubtitle) => void;
  /** Replaces the default menu row that opens the search. */
  renderTrigger?: (open: () => void) => React.ReactNode;
}) => {
  const colors = useM3Colors();
  const primary = colors.primary;
  const focusBorderColor = useTVFocusBorderColor(primary);
  const [searchModalVisible, setSearchModalVisible] = useState(false);
  const [season, setSeason] = useState('');
  const [episode, setEpisode] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [subId, setSubId] = useState('eng');
  const [focusedControl, setFocusedControl] = useState<string | null>(null);

  const subLanguageIds = [
    {name: 'English', id: 'eng'},
    {name: 'Spanish', id: 'spa'},
    {name: 'French', id: 'fre'},
    {name: 'German', id: 'ger'},
    {name: 'Italian', id: 'ita'},
    {name: 'Portuguese', id: 'por'},
    {name: 'Russian', id: 'rus'},
    {name: 'Chinese', id: 'chi'},
    {name: 'Japanese', id: 'jpn'},
    {name: 'Korean', id: 'kor'},
    {name: 'Arabic', id: 'ara'},
    {name: 'Hindi', id: 'hin'},
    {name: 'Dutch', id: 'dut'},
    {name: 'Swedish', id: 'swe'},
    {name: 'Polish', id: 'pol'},
    {name: 'Turkish', id: 'tur'},
    {name: 'Danish', id: 'dan'},
    {name: 'Norwegian', id: 'nor'},
    {name: 'Finnish', id: 'fin'},
    {name: 'Vietnamese', id: 'vie'},
    {name: 'Indonesian', id: 'ind'},
  ];

  const searchSubtitles = async () => {
    if (loading || !searchQuery.trim()) return;
    try {
      setError('');
      setLoading(true);
      console.log(
        'openSubtitles',
        `https://rest.opensubtitles.org/search${
          episode ? '/episode-' + episode : ''
        }${
          (searchQuery?.startsWith('tt') ? '/imdbid-' : '/query-') +
          encodeURIComponent(searchQuery.toLocaleLowerCase())
        }${season ? '/season-' + season : ''}${
          subId ? '/sublanguageid-' + subId : ''
        }`,
      );
      const response = await fetch(
        `https://rest.opensubtitles.org/search${
          episode ? '/episode-' + episode : ''
        }${
          (searchQuery?.startsWith('tt') ? '/imdbid-' : '/query-') +
          encodeURIComponent(searchQuery.toLocaleLowerCase())
        }${season ? '/season-' + season : ''}${
          subId ? '/sublanguageid-' + subId : ''
        }`,
        {
          method: 'GET',
          headers: {
            'x-user-agent': 'VLSub 0.10.2',
          },
        },
      );
      console.log('openSubtitles⭐', response);
      if (!response.ok) throw new Error(`Subtitle search failed (${response.status})`);
      const data = await response.json();
      if (!Array.isArray(data)) throw new Error('Unexpected subtitle search response');
      setLoading(false);
      if (data?.length === 0) {
        setError('No Results Found');
        setSearchResults([]);
        return;
      }
      setSearchResults(data);
    } catch (e: any) {
      console.log('openSubtitles err', e);
      setLoading(false);
      setError(e?.message);
      Toast.show('Error fetching subtitles', Toast.SHORT);
    }
  };
  return (
    <View>
      {renderTrigger ? (
        renderTrigger(() => setSearchModalVisible(true))
      ) : (
        <PlayerMenuRow
          title="Search subtitles online"
          detail="Find subtitles for this video"
          accentColor={primary}
          icon="travel-explore"
          onPress={() => setSearchModalVisible(true)}
        />
      )}
      <Modal
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        visible={searchModalVisible}
        onRequestClose={() => {
          setSearchModalVisible(false);
        }}>
        <SafeAreaView
          edges={['top', 'bottom', 'left', 'right']}
          style={{flex: 1, backgroundColor: colors.background}}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            style={{flex: 1}}>
          <View
            style={{flex: 1, alignSelf: 'center', width: '100%', maxWidth: 1120, paddingHorizontal: 16, minWidth: 0}}>
            <View className="flex-row items-center py-3">
              <Pressable
                accessibilityLabel="Close subtitle search"
                accessibilityRole="button"
                focusable={true}
                isTVSelectable={true}
                hasTVPreferredFocus={true}
                onFocus={() => setFocusedControl('close')}
                onBlur={() => setFocusedControl(null)}
                style={{
                  height: 44,
                  width: 44,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: 22,
                  backgroundColor: focusedControl === 'close'
                    ? colors.surfaceContainerHighest
                    : colors.surfaceContainerHigh,
                  borderWidth: focusedControl === 'close' ? 2 : 0,
                  borderColor: focusBorderColor,

                }}
                onPress={() => setSearchModalVisible(false)}>
                <MaterialIcons name="arrow-back" size={25} color={colors.onSurface} />
              </Pressable>
              <View className="ml-3" style={{flex: 1, minWidth: 0}}>
                <AppText className="text-xl font-bold" style={{color: colors.onSurface}}>
                  Search subtitles
                </AppText>
                <AppText className="text-xs" style={{color: colors.onSurfaceVariant}}>
                  Search by title or IMDb ID
                </AppText>
              </View>
            </View>

            <ScrollView
              style={{flex: 1, minWidth: 0}}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              contentContainerStyle={{flexGrow: 1, paddingBottom: 24}}>
            <View
              className="rounded-3xl p-3"
              style={{
                backgroundColor: colors.surfaceContainerLow,
                borderColor: colors.outlineVariant,
                borderWidth: 1,
              }}>
              <SubtitleTextField
                accessibilityLabel="Title or IMDb ID"
                placeholder="Title or IMDb ID"
                placeholderTextColor={colors.onSurfaceVariant}
                textColor={colors.onSurface}
                returnKeyType="search"
                focusBorderColor={focusBorderColor}
                containerStyle={{
                  height: 56,
                  borderRadius: 16,
                  backgroundColor: colors.surfaceContainerHigh,
                  borderColor: colors.outlineVariant,
                  borderWidth: 1,
                }}
                onChangeText={text => setSearchQuery(text)}
                onSubmitEditing={searchSubtitles}
                value={searchQuery}
              />

              <View style={{marginTop: 12, gap: 12}}>
                <DropdownField
                  placeholder="Subtitle language"
                  options={subLanguageIds}
                  value={subLanguageIds.find(option => option.id === subId)}
                  getKey={option => option.id}
                  getLabel={option => option.name}
                  onChange={option => setSubId(option.id)}
                />
                <View style={{flexDirection: 'row', gap: 12}}>
                  <SubtitleTextField
                    accessibilityLabel="Season number (optional)"
                    placeholder="Season"
                    placeholderTextColor={colors.onSurfaceVariant}
                    textColor={colors.onSurface}
                    keyboardType="numeric"
                    focusBorderColor={focusBorderColor}
                    containerStyle={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 56,
                      borderRadius: 16,
                      backgroundColor: colors.surfaceContainerHigh,
                      borderColor: colors.outlineVariant,
                      borderWidth: 1,
                    }}
                    onChangeText={setSeason}
                    value={season}
                  />
                  <SubtitleTextField
                    accessibilityLabel="Episode number (optional)"
                    placeholder="Episode"
                    placeholderTextColor={colors.onSurfaceVariant}
                    textColor={colors.onSurface}
                    keyboardType="numeric"
                    focusBorderColor={focusBorderColor}
                    containerStyle={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 56,
                      borderRadius: 16,
                      backgroundColor: colors.surfaceContainerHigh,
                      borderColor: colors.outlineVariant,
                      borderWidth: 1,
                    }}
                    onChangeText={setEpisode}
                    value={episode}
                  />
                </View>
                <Pressable
                  accessibilityLabel="Search subtitles"
                  accessibilityRole="button"
                  accessibilityState={{disabled: loading || !searchQuery.trim(), busy: loading}}
                  focusable={true}
                  isTVSelectable={true}
                  disabled={loading || !searchQuery.trim()}
                  onFocus={() => setFocusedControl('search')}
                  onBlur={() => setFocusedControl(null)}
                  style={{
                    minHeight: 56, width: '100%', flexDirection: 'row', gap: 8,
                    alignItems: 'center', justifyContent: 'center', borderRadius: 16,
                    paddingHorizontal: 20, paddingVertical: 12,
                    backgroundColor: loading || !searchQuery.trim() ? colors.surfaceContainerHighest : colors.primary,
                    borderWidth: 3, borderColor: focusedControl === 'search' ? focusBorderColor : 'transparent',
                  }}
                  onPress={searchSubtitles}>
                  {loading ? (
                    <ActivityIndicator size="small" color={colors.onSurfaceVariant} />
                  ) : (
                    <MaterialIcons name="search" size={24}
                      color={!searchQuery.trim() ? colors.onSurfaceVariant : colors.onPrimary} />
                  )}
                  <AppText role="labelLarge" style={{fontWeight: '700',
                    color: loading || !searchQuery.trim() ? colors.onSurfaceVariant : colors.onPrimary}}>
                    {loading ? 'Searching…' : 'Search'}
                  </AppText>
                </Pressable>
              </View>
            </View>

            <View style={{flex: 1, marginTop: 12, minHeight: 160}}>
              {loading ? (
                <View style={{flex: 1, minHeight: 160, alignItems: 'center', justifyContent: 'center'}}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              ) : (
                searchResults.map((result: any) => (
                  <Pressable
                    key={result?.IDSubtitleFile}
                    focusable={true}
                    isTVSelectable={true}
                    onFocus={() => setFocusedControl(String(result?.IDSubtitleFile))}
                    onBlur={() => setFocusedControl(null)}
                    style={{
                      marginVertical: 6, flexDirection: 'row', alignItems: 'center',
                      borderRadius: 16, padding: 12,
                      backgroundColor: focusedControl === String(result?.IDSubtitleFile)
                        ? colors.surfaceContainerHighest
                        : colors.surfaceContainer,
                      borderColor: focusedControl === String(result?.IDSubtitleFile)
                        ? focusBorderColor
                        : colors.outlineVariant,
                      borderWidth: focusedControl === String(result?.IDSubtitleFile) ? 2.5 : 1,
                    }}
                    onPress={() => {
                      setSearchModalVisible(false);
                      onAddSubtitle({
                        type: TextTrackType.SUBRIP,
                        language: result?.ISO639,
                        title:
                          result?.InfoReleaseGroup +
                          ' ' +
                          result?.UserNickName,
                        uri: result?.SubDownloadLink?.replace('.gz', ''),
                      });
                    }}>
                    <View
                      className="mr-3 min-w-14 items-center rounded-xl px-2 py-2"
                      style={{backgroundColor: colors.primaryContainer}}>
                      <AppText
                        className="text-xs font-bold uppercase"
                        style={{color: colors.onPrimaryContainer}}>
                        {result?.ISO639 || result?.SubLanguageID || 'SUB'}
                      </AppText>
                    </View>
                    <View className="min-w-0 flex-1">
                      <AppText
                        className="text-base font-semibold"
                        style={{color: colors.onSurface}}
                        numberOfLines={1}>
                        {result?.MovieName?.trim() || 'Untitled subtitle'}
                      </AppText>
                      <AppText
                        className="mt-1 text-xs"
                        style={{color: colors.onSurfaceVariant}}
                        numberOfLines={1}>
                        {[result?.InfoReleaseGroup, result?.UserNickName]
                          .filter(Boolean)
                          .join(' · ')}
                      </AppText>
                    </View>
                    {(Number(result?.SeriesSeason) > 0 ||
                      Number(result?.SeriesEpisode) > 0) && (
                      <View className="mx-3 flex-row" style={{gap: 6}}>
                        {Number(result?.SeriesSeason) > 0 && (
                          <AppText
                            className="rounded-lg px-2 py-1 text-xs"
                            style={{
                              backgroundColor: colors.surfaceContainerHigh,
                              color: colors.onSurfaceVariant,
                            }}>
                            S{result?.SeriesSeason}
                          </AppText>
                        )}
                        {Number(result?.SeriesEpisode) > 0 && (
                          <AppText
                            className="rounded-lg px-2 py-1 text-xs"
                            style={{
                              backgroundColor: colors.surfaceContainerHigh,
                              color: colors.onSurfaceVariant,
                            }}>
                            E{result?.SeriesEpisode}
                          </AppText>
                        )}
                      </View>
                    )}
                    <MaterialIcons name="add" size={22} color={primary} />
                  </Pressable>
                ))
              )}
              {searchResults.length === 0 && !loading && (
                <View className="w-full h-full justify-center items-center">
                  <MaterialIcons
                    name={error ? 'error-outline' : 'subtitles'}
                    size={38}
                    color={error ? colors.error : colors.onSurfaceVariant}
                  />
                  <AppText
                    className="mt-3 text-base font-semibold"
                    style={{
                      color: error ? colors.error : colors.onSurfaceVariant,
                    }}>
                    {error || 'Search to find available subtitles'}
                  </AppText>
                </View>
              )}
            </View>
            </ScrollView>
          </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
};

export default SearchSubtitles;
