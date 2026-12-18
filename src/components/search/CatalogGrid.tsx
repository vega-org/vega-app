import React, {useMemo, useState} from 'react';
import {
  FlatList,
  Image,
  Pressable,
  ScrollView,
  View,
  useWindowDimensions,
} from 'react-native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import type {SearchStackParamList} from '../../App';
import {useM3Colors} from '../../theme/M3PaletteContext';
import AppText from '../ui/Text';
import {useFloatingTabBarInset} from '../navigation/FloatingTabBarInsetContext';
import {
  facets,
  valuesFor,
  filterCatalog,
  type Entry,
  type Facet,
  type Filters,
} from '../../lib/search/catalogFilters';

const labels = {
  type: 'Type',
  genre: 'Genre',
  sourceName: 'Provider',
  language: 'Language',
  region: 'Region',
  year: 'Released',
};
export default function CatalogGrid({
  navigation,
  posts,
  query,
  footer,
}: {
  navigation: NativeStackNavigationProp<SearchStackParamList>;
  posts: Entry[];
  query?: string;
  footer?: React.ReactElement;
}) {
  const colors = useM3Colors();

  const inset = useFloatingTabBarInset();
  const {width} = useWindowDimensions();
  const columns = width >= 600 ? 5 : 3;
  const [filters, setFilters] = useState<Filters>({});
  const [expanded, setExpanded] = useState(false);
  const [order, setOrder] = useState<'Default' | 'A–Z' | 'Newest'>('Default');
  const options = useMemo(
    () =>
      facets
        .map(key => ({
          key,
          values: Array.from(new Set(posts.flatMap(p => valuesFor(p, key)))),
        }))
        .filter(row => row.values.length > 1),
    [posts],
  );
  const results = useMemo(
    () => filterCatalog(posts, filters, order),
    [posts, filters, order],
  );
  const more = options.some(row => facets.indexOf(row.key) > 2);
  const years = options.some(row => row.key === 'year');
  const choose = (key: Facet, value?: string) =>
    setFilters(prev => ({...prev, [key]: value}));
  const gap = query ? 9 : 12;
  return (
    <FlatList
      key={columns}
      numColumns={columns}
      data={results}
      keyExtractor={(p, i) => JSON.stringify([p.source, p.link, i])}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        paddingHorizontal: query ? 14 : 20,
        paddingBottom: inset + 28,
        paddingTop: 8,
      }}
      columnWrapperStyle={{gap, marginBottom: gap}}
      ListHeaderComponent={
        query ? (
          <View style={{gap: 10, marginBottom: 16}}>
            {options.map(({key, values}) =>
              facets.indexOf(key) < 3 || expanded || filters[key] ? (
                <ScrollView
                  key={key}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{gap: 8}}>
                  {[undefined, ...values].map(v => {
                    const chosen = filters[key] === v;
                    return (
                      <Pressable
                        key={v ?? '__all'}
                        accessibilityRole="button"
                        accessibilityState={{selected: chosen}}
                        onPress={() => choose(key, v)}
                        style={{
                          backgroundColor: chosen
                            ? '#403929'
                            : colors.surfaceContainerHigh,
                          borderRadius: 7,
                          paddingHorizontal: 15,
                          minHeight: 38,
                          justifyContent: 'center',
                        }}>
                        <AppText
                          style={{
                            color: chosen ? '#FFDB84' : colors.onBackground,
                            fontSize: 14,
                          }}>
                          {v ?? 'All ' + labels[key]}
                        </AppText>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              ) : null,
            )}
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
              {more ? (
                <Pressable
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityState={{expanded}}
                  onPress={() => setExpanded(!expanded)}>
                  <AppText style={{color: colors.onBackground}}>
                    {expanded ? 'Less Filters −' : 'More Filters +'}
                  </AppText>
                </Pressable>
              ) : (
                <AppText style={{color: colors.onSurfaceVariant}}>
                  {results.length} results
                </AppText>
              )}
              <Pressable
                hitSlop={6}
                accessibilityRole="button"
                onPress={() =>
                  setOrder(
                    order === 'Default'
                      ? 'A–Z'
                      : order === 'A–Z' && years
                        ? 'Newest'
                        : 'Default',
                  )
                }
                style={{
                  borderWidth: 1,
                  borderColor: colors.outline,
                  borderRadius: 20,
                  paddingHorizontal: 14,
                  paddingVertical: 5,
                }}>
                <AppText style={{color: colors.onBackground}}>
                  ⇅ {order}
                </AppText>
              </Pressable>
            </View>
          </View>
        ) : null
      }
      ListEmptyComponent={
        query ? (
          <Pressable
            onPress={() => setFilters({})}
            style={{paddingVertical: 24}}>
            <AppText style={{color: colors.onBackground, textAlign: 'center'}}>
              No matches · Reset filters
            </AppText>
          </Pressable>
        ) : null
      }
      ListFooterComponent={footer}
      renderItem={({item}) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={item.title + ', ' + item.sourceName}
          style={({pressed}) => ({
            width: (width - (query ? 28 : 40) - (columns - 1) * gap) / columns,
            opacity: pressed ? 0.7 : 1,
          })}
          onPress={() =>
            navigation.navigate('Info', {
              link: item.link,
              provider: item.source,
              poster: item.image,
            })
          }>
          <View
            style={{
              aspectRatio: 2 / 3,
              borderRadius: query ? 6 : 14,
              overflow: 'hidden',
              borderWidth: 0.6,
              borderColor: '#FFFFFF30',
              backgroundColor: colors.surfaceContainerHigh,
            }}>
            {item.image ? (
              <Image
                source={{uri: item.image}}
                resizeMode="cover"
                resizeMethod="resize"
                style={{width: '100%', height: '100%'}}
              />
            ) : (
              <AppText style={{color: colors.onSurface, padding: 8}}>
                {item.title}
              </AppText>
            )}
            {query && !!(item.cornerTag || item.tag) && (
              <AppText
                numberOfLines={1}
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  maxWidth: '100%',
                  backgroundColor: '#0009',
                  paddingHorizontal: 5,
                  fontSize: 11,
                  color: '#48D9FF',
                }}>
                {item.cornerTag || item.tag}
              </AppText>
            )}
          </View>
          {query && (
            <>
              <AppText
                numberOfLines={2}
                style={{
                  color: colors.onBackground,
                  marginTop: 5,
                  fontSize: 13,
                }}>
                {item.title}
              </AppText>
              <AppText
                numberOfLines={1}
                style={{color: colors.onSurfaceVariant, fontSize: 11}}>
                {item.sourceName}
              </AppText>
            </>
          )}
        </Pressable>
      )}
    />
  );
}
