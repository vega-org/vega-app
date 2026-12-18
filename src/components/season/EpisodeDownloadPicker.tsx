import React, {useEffect, useMemo, useState} from 'react';
import {View, Pressable, Modal, FlatList, ScrollView} from 'react-native';
import {SafeAreaInsetsContext} from 'react-native-safe-area-context';
import type {
  EpisodeLinkTarget,
  FetchEpisodeStreams,
} from '../../lib/episodeLinks';
import type {Stream} from '../../lib/providers/types';
import type {EpisodeSelection} from './useEpisodeSelection';
import {useM3Colors} from '../../theme/M3PaletteContext';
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
  items,
  selection,
  fetchStreams,
}: {
  items: EpisodeLinkTarget[];
  selection: EpisodeSelection;
  fetchStreams: FetchEpisodeStreams;
}) {
  const bottom = React.useContext(SafeAreaInsetsContext)?.bottom ?? 0;
  const colors = useM3Colors();
  const [open, setOpen] = useState(false);
  const [sample, setSample] = useState<Stream[]>([]);
  const [quality, setQuality] = useState('');
  const [language, setLanguage] = useState('');
  const first = items[0]?.link;
  useEffect(() => {
    if (!open || !first) return;
    const controller = new AbortController();
    setSample([]);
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
        style={{paddingVertical: 12}}>
        <AppText
          style={{color: colors.onBackground, fontWeight: '600', fontSize: 16}}>
          Download episodes ↓
        </AppText>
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
              backgroundColor: colors.surfaceContainerHigh,
              borderTopLeftRadius: 20,
              borderTopRightRadius: 20,
              padding: 16,
              paddingBottom: bottom + 16,
            }}>
            <AppText
              style={{
                color: colors.onBackground,
                fontSize: 18,
                fontWeight: '600',
                marginBottom: 12,
              }}>
              Select episodes
            </AppText>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{flexGrow: 0}}
              contentContainerStyle={{
                gap: 16,
                alignItems: 'center',
                paddingVertical: 10,
              }}>
              <AppText style={{color: colors.onSurfaceVariant}}>
                Quality
              </AppText>
              {['', ...qualities].map(value => (
                <Pressable
                  key={value || 'default'}
                  hitSlop={6}
                  onPress={() => {
                    setQuality(value || '');
                    setLanguage('');
                  }}>
                  <AppText
                    style={{
                      color:
                        value === quality ? '#EFAD47' : colors.onBackground,
                      fontWeight: '600',
                    }}>
                    {value || 'Auto'}
                  </AppText>
                </Pressable>
              ))}
            </ScrollView>
            {!!languages.length && (
              <ScrollView
                horizontal
                style={{flexGrow: 0}}
                contentContainerStyle={{
                  gap: 16,
                  alignItems: 'center',
                  paddingVertical: 10,
                }}>
                <AppText style={{color: colors.onSurfaceVariant}}>
                  Language
                </AppText>
                {['', ...languages].map(value => (
                  <Pressable
                    key={value || 'default'}
                    hitSlop={6}
                    onPress={() => setLanguage(value || '')}>
                    <AppText
                      style={{
                        color:
                          value === language ? '#EFAD47' : colors.onBackground,
                      }}>
                      {value || 'Auto'}
                    </AppText>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <FlatList
              data={items}
              keyExtractor={(item, i) => item.link + i}
              numColumns={6}
              style={{flexGrow: 0, marginVertical: 10}}
              renderItem={({item, index}) => {
                const chosen = selection.selected.has(item.link);
                return (
                  <View style={{width: '16.666%', padding: 3}}>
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
                        borderRadius: 7,
                        backgroundColor: chosen ? '#FFDA82' : colors.background,
                      }}>
                      <AppText
                        style={{
                          color: chosen ? 'black' : colors.onBackground,
                          fontSize: 16,
                          fontWeight: '700',
                        }}>
                        {index + 1}
                      </AppText>
                    </Pressable>
                  </View>
                );
              }}
            />
            {(!!quality || !!language) && (
              <AppText style={{color: colors.onSurfaceVariant}}>
                Options from the first episode. Episodes without a match will be
                skipped.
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
                <AppText style={{color: colors.onBackground}}>
                  {selection.allSelected ? 'Clear all' : 'Select all'}
                </AppText>
              </Pressable>
              <Pressable
                accessibilityLabel="Queue selected episodes"
                disabled={!selection.selectedCount || !!selection.progress}
                accessibilityRole="button"
                onPress={() => {
                  setOpen(false);
                  void selection.downloadMatching(streams =>
                    streams.find(
                      s =>
                        (!quality || s.quality === quality) &&
                        (!language || audio(s) === language),
                    ),
                  );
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
