import React, {useState, useRef, useMemo, useEffect} from 'react';
import {
  View,
  Text,
  Image,
  TextInput,
  Pressable,
  FlatList,
  RefreshControl,
  useWindowDimensions,
  Keyboard,
  Platform,
} from 'react-native';
import {MaterialCommunityIcons as Icon} from '@expo/vector-icons';
import type {ProviderExtension as Plugin} from '../../../lib/storage/extensionStorage';
const keyOf = (p: Plugin) => (p.source?.author || '') + ':' + p.value;
const gray = '#B0B0B0';
export function PluginIcon({
  provider,
  more,
}: {
  provider?: Plugin;
  more?: number;
}) {
  const [failed, setFailed] = useState('');
  const d = Math.min(54, useWindowDimensions().width / 8);
  const name = provider?.display_name || provider?.value || '';
  const color = ['#30D158', '#64D2FF', '#FF9F0A', '#BF5AF2', '#FF6961'][
    (name.charCodeAt(0) || 0) % 5
  ];
  return (
    <View
      style={{
        width: d,
        height: d,
        borderRadius: d / 4,
        borderWidth: 1,
        borderColor: more ? '#515151' : '#292929',
        backgroundColor: more ? '#222' : '#000',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}>
      {provider?.icon && provider.icon !== failed ? (
        <Image
          source={{uri: provider.icon}}
          resizeMode="contain"
          onError={() => setFailed(provider.icon)}
          style={{width: '96%', height: '96%', borderRadius: d / 4}}
        />
      ) : (
        <Text
          style={{
            fontSize: more ? 16 : 21,
            fontWeight: '800',
            color: more ? '#fff' : color,
          }}>
          {more ? '+' + more : name.slice(0, 2).toUpperCase()}
        </Text>
      )}
    </View>
  );
}
function Section({title, onPress}: {title: string; onPress: () => void}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        marginBottom: 24,
        height: 29,
      }}>
      <Text style={{color: gray, fontSize: 16, fontWeight: '600'}}>
        {title}
      </Text>
      <Icon name="chevron-right" size={20} color={gray} />
    </Pressable>
  );
}
export default function PhonePlugins({
  items,
  installedKeys,
  renderCard,
  bottom,
  onBack,
  onRefresh,
  refreshing,
  sources,
  initialSources,
  empty,
  activate,
  notice,
}: {
  items: Plugin[];
  installedKeys: Set<string>;
  renderCard: (o: {item: Plugin}) => React.ReactElement | null;
  bottom: number;
  onBack: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  sources: React.ReactElement;
  initialSources: boolean;
  empty: string;
  activate: (item: Plugin) => void;
  notice: (message: string) => void;
}) {
  const [manage, setManage] = useState(initialSources);
  const [query, setQuery] = useState('');
  const [installedOnly, setOnly] = useState(false);
  const [listAll, setListAll] = useState(false);
  const search = useRef<TextInput>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setTyping(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const {width} = useWindowDimensions();
  const size = Math.min(54, width / 8);
  const installed = useMemo(
    () => items.filter(p => installedKeys.has(keyOf(p))),
    [items, installedKeys],
  );
  const display = useMemo(() => {
    const q = query.toLowerCase().trim();
    const filtered = (installedOnly ? installed : items).filter(p =>
      [p.display_name, p.source?.author, p.type, p.value]
        .join(' ')
        .toLowerCase()
        .includes(q),
    );
    if (q || installedOnly || listAll) return filtered;
    return filtered
      .map((p, i) => ({
        p,
        i,
        score: /^moviebox(?: web)?$/i.test(p.display_name)
          ? 2
          : installedKeys.has(keyOf(p))
            ? 1
            : 0,
      }))
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .map(o => o.p);
  }, [items, installed, installedKeys, installedOnly, listAll, query]);
  const voice = async () => {
    try {
      const intent = await import('expo-intent-launcher');
      const result = await intent.startActivityAsync(
        'android.speech.action.RECOGNIZE_SPEECH',
        {
          extra: {
            'android.speech.extra.LANGUAGE_MODEL': 'free_form',
            'android.speech.extra.PROMPT': 'Search plugins',
          },
        },
      );
      const heard = (result.extra as Record<string, unknown> | undefined)?.[
        'android.speech.extra.RESULTS'
      ];
      if (Array.isArray(heard) && typeof heard[0] === 'string')
        setQuery(heard[0]);
    } catch {
      notice(
        'Voice input is unavailable on this device. Type a plugin name instead.',
      );
    }
  };
  const toggleInstalled = () => {
    setOnly(v => !v);
    setQuery('');
  };
  const heading = installedOnly
    ? 'Installed'
    : query.trim()
      ? 'Search results'
      : listAll
        ? 'All plugins'
        : 'Popular';
  const showingSources = manage || items.length === 0;
  return (
    <View style={{flex: 1, backgroundColor: 'black'}}>
      <View
        style={{
          height: 64,
          marginBottom: typing ? size + 14 : 0,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        <Pressable
          onPress={onBack}
          accessibilityLabel="Back to settings"
          accessibilityRole="button"
          style={{
            position: 'absolute',
            left: 20,
            height: 48,
            width: 48,
            borderRadius: 24,
            backgroundColor: '#2F2F2F',
            borderColor: '#505050',
            borderWidth: 0.7,
            justifyContent: 'center',
            alignItems: 'center',
          }}>
          <Icon name="arrow-left" size={26} color="white" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage plugin sources"
          accessibilityState={{expanded: showingSources}}
          onPress={() => {
            Keyboard.dismiss();
            setManage(v => !v);
          }}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            height: 48,
            gap: 3,
          }}>
          <Text style={{fontSize: 16, fontWeight: '600', color: 'white'}}>
            Plugins
          </Text>
          <Icon
            name={showingSources ? 'chevron-up' : 'chevron-down'}
            size={20}
            color={gray}
          />
        </Pressable>
      </View>
      <FlatList
        key={[installedOnly, listAll, showingSources].join('-')}
        data={display}
        keyExtractor={keyOf}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{paddingBottom: bottom + 100}}
        initialNumToRender={8}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="white"
          />
        }
        ListHeaderComponent={
          <View>
            <View style={{display: showingSources ? 'flex' : 'none'}}>
              {sources}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh providers"
                onPress={onRefresh}
                style={{alignSelf: 'center', padding: 12}}>
                <Text style={{color: '#0A84FF'}}>Refresh providers</Text>
              </Pressable>
            </View>
            <View style={{paddingHorizontal: 20, paddingTop: 12}}>
              {!installedOnly && !query.trim() && !!installed.length && (
                <>
                  <Section title="Installed" onPress={toggleInstalled} />
                  <View
                    style={{
                      flexDirection: 'row',
                      gap: Math.min(12, width * 0.031),
                      marginTop: 10,
                      marginBottom: 35,
                    }}>
                    {installed.slice(0, installed.length > 6 ? 5 : 6).map(p => (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={'Use ' + p.display_name}
                        key={keyOf(p)}
                        onPress={() => activate(p)}>
                        <PluginIcon provider={p} />
                      </Pressable>
                    ))}
                    {installed.length > 6 && (
                      <Pressable
                        accessibilityLabel="All installed plugins"
                        onPress={toggleInstalled}>
                        <PluginIcon more={installed.length - 5} />
                      </Pressable>
                    )}
                  </View>
                </>
              )}
              <Section
                title={heading}
                onPress={() =>
                  installedOnly
                    ? toggleInstalled()
                    : query
                      ? setQuery('')
                      : setListAll(v => !v)
                }
              />
            </View>
          </View>
        }
        renderItem={({item, index}) => (
          <View>
            {index === 4 && heading === 'Popular' && (
              <View style={{marginTop: 44, marginHorizontal: 20}}>
                <Section
                  title="New & Noteworthy"
                  onPress={() => setListAll(true)}
                />
              </View>
            )}
            {renderCard({item})}
          </View>
        )}
        ListEmptyComponent={
          <View style={{padding: 20}}>
            <Text style={{fontSize: 16, color: 'white'}}>
              {query ? 'No matching plugins' : 'No providers available'}
            </Text>
            <Text style={{color: gray, marginTop: 8}}>
              {query ? 'Try a different title or source.' : empty}
            </Text>
          </View>
        }
      />
      <View
        style={{
          position: 'absolute',
          // Keep the same TextInput mounted so the IME retains focus.
          ...(typing ? {top: 64} : {bottom: Math.max(12, bottom - 6)}),
          left: 20,
          right: 20,
          height: size + 4,
          borderRadius: 34,
          borderWidth: 0.6,
          borderColor: '#555',
          backgroundColor: '#303030',
          flexDirection: 'row',
          alignItems: 'center',
        }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Focus plugin search"
          onPress={() => search.current?.focus()}
          style={{width: 52, alignItems: 'center', paddingVertical: 10}}>
          <Icon name="magnify" color="white" size={26} />
        </Pressable>
        <TextInput
          ref={search}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          autoCapitalize="none"
          placeholder="Search plugins"
          placeholderTextColor={gray}
          returnKeyType="search"
          style={{
            color: 'white',
            fontSize: 16,
            flex: 1,
            textAlign: 'center',
            paddingVertical: 0,
            height: '100%',
          }}
        />
        {query || Platform.OS === 'android' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={query ? 'Clear plugin search' : 'Voice search'}
            onPress={query ? () => setQuery('') : voice}
            style={{width: 52, alignItems: 'center', paddingVertical: 10}}>
            <Icon
              name={query ? 'close-circle' : 'microphone-outline'}
              size={25}
              color="white"
            />
          </Pressable>
        ) : (
          <View style={{width: 52}} />
        )}
      </View>
    </View>
  );
}
