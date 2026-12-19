import React, {useEffect, useMemo, useState} from 'react';
import {View, Pressable, Modal, FlatList, ScrollView} from 'react-native';
import {SafeAreaInsetsContext} from 'react-native-safe-area-context';
import type {
  EpisodeLinkTarget,
  FetchEpisodeStreams,
} from '../../lib/episodeLinks';
import type {Stream} from '../../lib/providers/types';
import type {EpisodeSelection} from './useEpisodeSelection';

import Ionicons from '@expo/vector-icons/Ionicons';
import AppText from '../ui/Text';

const audio = (stream: Stream) => {
  const source = stream as Stream & {
    language?: unknown;
    audioLanguage?: unknown;
  };
  const value = source.audioLanguage ?? source.language;
  return typeof value === 'string' ? value.trim() : undefined;
};

export default function EpisodeDownloadPicker({
  openRequest,
  items,
  selection,
  fetchStreams,
}: {
  openRequest?: {link?: string};
  items: EpisodeLinkTarget[];
  selection: EpisodeSelection;
  fetchStreams: FetchEpisodeStreams;
}) {
  const bottom = React.useContext(SafeAreaInsetsContext)?.bottom ?? 0;

  const [menu, setMenu] = useState<'Quality' | 'Language' | null>(null);
  const [open, setOpen] = useState(false);
  const [sample, setSample] = useState<Stream[]>([]);
  const [quality, setQuality] = useState('');
  const [language, setLanguage] = useState('');
  const start = selection.start;
  useEffect(() => {
    if (!openRequest) return;
    start(openRequest.link);
    setOpen(true);
  }, [openRequest, start]);
  const first =
    openRequest?.link && items.some(x => x.link === openRequest.link)
      ? openRequest.link
      : items[0]?.link;
  useEffect(() => {
    if (!open || !first) return;
    const controller = new AbortController();
    setSample([]);
    setMenu(null);
    setQuality('');
    setLanguage('');
    fetchStreams(first, controller.signal)
      .then(streams => {
        if (!controller.signal.aborted) setSample(streams ?? []);
      })
      .catch(() => {
        /* Provider default remains available. */
      });
    return () => controller.abort();
  }, [open, first, fetchStreams]);
  const qualities = useMemo(
    () => Array.from(new Set(sample.map(s => s.quality).filter(Boolean))),
    [sample],
  );
  const languages = useMemo(
    () =>
      Array.from(
        new Set(
          sample
            .filter(s => !quality || s.quality === quality)
            .map(audio)
            .filter(Boolean),
        ),
      ),
    [sample, quality],
  );
  const dismiss = () => {
    setOpen(false);
    selection.exit();
  };
  useEffect(() => {
    if (!selection.active) setOpen(false);
  }, [selection.active]);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Download episodes"
        onPress={() => {
          selection.start();
          setOpen(true);
        }}
        style={{
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
        }}>
        <Ionicons name="arrow-down-circle-outline" size={21} color="#0A84FF" />
      </Pressable>
      <Modal
        transparent
        visible={open && selection.active}
        animationType="slide"
        onRequestClose={dismiss}>
        <View
          style={{
            flex: 1,
            justifyContent: 'flex-end',
            backgroundColor: '#0008',
          }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close"
            onPress={dismiss}
            style={{flex: 1}}
          />
          <View
            style={{
              maxHeight: '78%',
              backgroundColor: '#1C1C1E',
              borderTopLeftRadius: 28,
              borderTopRightRadius: 28,
              padding: 16,
              paddingBottom: bottom + 16,
            }}>
            <View
              style={{
                alignSelf: 'center',
                backgroundColor: '#67676A',
                width: 36,
                height: 4,
                borderRadius: 2,
                marginBottom: 12,
              }}
            />
            <AppText
              style={{
                color: '#fff',
                fontSize: 18,
                fontWeight: '600',
                marginBottom: 12,
              }}>
              Select episodes
            </AppText>
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}>
              {(['Quality', 'Language'] as const).map(key => {
                const selected = key === 'Quality' ? quality : language;
                const values = key === 'Quality' ? qualities : languages;
                return (
                  <Pressable
                    key={key}
                    accessibilityLabel={key}
                    accessibilityRole="button"
                    accessibilityState={{
                      expanded: menu === key,
                      disabled: !values.length,
                    }}
                    disabled={!values.length}
                    style={{
                      flexDirection: 'row',
                      gap: 5,
                      alignItems: 'center',
                      minHeight: 38,
                      flexShrink: 1,
                    }}
                    onPress={() => setMenu(menu === key ? null : key)}>
                    <AppText style={{color: '#BCBCC2', fontSize: 13}}>
                      {key}
                    </AppText>
                    <AppText
                      numberOfLines={1}
                      style={{color: '#0A84FF', fontSize: 13, flexShrink: 1}}>
                      {selected || 'Auto'}
                    </AppText>
                    {!!values.length && (
                      <Ionicons
                        name={menu === key ? 'chevron-up' : 'chevron-down'}
                        color={'#BCBCC2'}
                        size={13}
                      />
                    )}
                  </Pressable>
                );
              })}
            </View>
            {!!menu && (
              <ScrollView
                horizontal
                style={{flexGrow: 0}}
                contentContainerStyle={{gap: 8}}>
                {['', ...(menu === 'Quality' ? qualities : languages)].map(
                  value => (
                    <Pressable
                      key={value || 'auto'}
                      accessibilityRole="button"
                      style={{
                        backgroundColor: '#353539',
                        paddingHorizontal: 14,
                        justifyContent: 'center',
                        borderRadius: 18,
                        minHeight: 36,
                      }}
                      onPress={() => {
                        if (menu === 'Quality') {
                          setQuality(value || '');
                          setLanguage('');
                        } else setLanguage(value || '');
                        setMenu(null);
                      }}>
                      <AppText style={{color: '#fff'}}>
                        {value || 'Auto'}
                      </AppText>
                    </Pressable>
                  ),
                )}
              </ScrollView>
            )}
            <FlatList
              data={items}
              keyExtractor={(item, i) => item.link + i}
              numColumns={6}
              style={{flexGrow: 0, marginHorizontal: -11, marginVertical: 10}}
              renderItem={({item, index}) => {
                const chosen = selection.selected.has(item.link);
                return (
                  <View style={{width: '16.666%', padding: 6.5}}>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityLabel={
                        item.title || 'Episode ' + (index + 1)
                      }
                      accessibilityState={{checked: chosen}}
                      onPress={() => selection.toggle(item.link)}
                      style={{
                        aspectRatio: 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderRadius: 12,
                        backgroundColor: chosen ? '#0A84FF' : '#323235',
                      }}>
                      <AppText
                        style={{
                          color: '#fff',
                          fontSize: 18,
                          fontWeight: '700',
                        }}>
                        {index + 1}
                      </AppText>
                      <Ionicons
                        name={
                          chosen
                            ? 'checkmark-circle'
                            : 'arrow-down-circle-outline'
                        }
                        size={13}
                        color={chosen ? '#fff' : '#0A84FF'}
                        style={{position: 'absolute', bottom: 4, right: 4}}
                      />
                    </Pressable>
                  </View>
                );
              }}
            />
            {(!!quality || !!language) && (
              <AppText style={{color: '#BCBCC2'}}>
                Options from the preview episode. Episodes without a match will
                be skipped.
              </AppText>
            )}
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 12,
              }}>
              <Pressable onPress={selection.toggleAll} hitSlop={8}>
                <AppText style={{color: '#fff'}}>
                  {selection.allSelected ? 'Clear all' : 'Select all'}
                </AppText>
              </Pressable>
              <Pressable
                accessibilityLabel="Queue selected episodes"
                disabled={!selection.selectedCount || !!selection.progress}
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  void selection
                    .downloadMatching(streams =>
                      streams.find(
                        s =>
                          (!quality || s.quality === quality) &&
                          (!language || audio(s) === language),
                      ),
                    )
                    .finally(selection.exit);
                }}
                style={{
                  paddingVertical: 12,
                  paddingHorizontal: 20,
                  borderRadius: 24,
                  backgroundColor: 'white',
                  opacity: selection.selectedCount ? 1 : 0.45,
                }}>
                <AppText style={{color: 'black', fontWeight: '700'}}>
                  Download ({selection.selectedCount})
                </AppText>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}
