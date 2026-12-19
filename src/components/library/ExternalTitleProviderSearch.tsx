import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useRef, useState} from 'react';
import {Image, ScrollView, View} from 'react-native';
import type {
  ExternalItemAttachment,
  ExternalListRouteContext,
} from '../../lib/library/externalListTypes';
import type {Post} from '../../lib/providers/types';
import {providerManager} from '../../lib/services/ProviderManager';
import type {ProviderExtension} from '../../lib/storage/extensionStorage';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import TVTextField from '../tv/TVTextField';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

interface ExternalTitleProviderSearchProps {
  item: ExternalListRouteContext;
  provider: ProviderExtension;
  maxBodyHeight: number;
  onSelectPost: (attachment: Omit<ExternalItemAttachment, 'attachedAt'>) => void;
}

const SEASON_SUFFIX =
  /\s*(?:[-:]\s*)?(?:\b(?:season|part|cour)\s*\d+\b|\b\d+(?:st|nd|rd|th)\s+(?:season|part|cour)\b|\bs\d{1,2}\b|\bfinal\s+season\b|\bthe\s+movie\b|\bmovie\b|\bova\b|\bona\b|\bspecials?\b|\b(?:ii|iii|iv|v|vi)\b)\s*$/i;

/** Strip year, season, part and subtitle details, leaving the series name. */
export function baseTitle(title: string): string {
  let base = title
    .replace(/\s*[([]\s*\d{4}\s*[)\]]/g, '')
    .replace(/\s+\b(?:19|20)\d{2}\b\s*$/, '');
  for (let i = 0; i < 4; i++) {
    const next = base.replace(SEASON_SUFFIX, '');
    if (next === base) break;
    base = next;
  }
  base = base.split(/\s*[:：]\s+|\s+[-–—]\s+/)[0];
  return base.replace(/[\s:\-–—,.]+$/, '').trim();
}

export function titleSuggestions(title: string, altTitle?: string): string[] {
  const seen = new Set([title.trim().toLowerCase()]);
  const out: string[] = [];
  for (const candidate of [altTitle, baseTitle(title), altTitle && baseTitle(altTitle)]) {
    const clean = candidate?.trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
  }
  return out;
}

type TestState = {status: 'testing' | 'ok' | 'fail'; message: string};

/** Open the post, then resolve the first playable link to at least one stream. */
export async function testProviderPost(
  providerValue: string,
  link: string,
  signal: AbortSignal,
): Promise<string> {
  const info = await providerManager.getMetaData({link, provider: providerValue, signal});
  const linkList = info?.linkList ?? [];
  if (linkList.length === 0) throw new Error('No episodes or links found');
  let streamLink: string | undefined;
  for (const entry of linkList) {
    streamLink = entry.directLinks?.find(direct => direct.link)?.link;
    if (streamLink) break;
    if (entry.episodesLink) {
      const episodes = await providerManager.getEpisodes({
        url: entry.episodesLink,
        providerValue,
        signal,
        silent: true,
      });
      streamLink = episodes.find(episode => episode.link)?.link;
      if (streamLink) break;
    }
  }
  if (!streamLink) throw new Error('No playable link found');
  const streams = await providerManager.getStream({
    link: streamLink,
    type: info.type || 'movie',
    providerValue,
    signal,
  });
  if (!streams?.length) throw new Error('No streams found');
  return `Works · ${streams.length} stream${streams.length === 1 ? '' : 's'}`;
}

const ExternalTitleProviderSearch = ({
  item,
  provider,
  maxBodyHeight,
  onSelectPost,
}: ExternalTitleProviderSearchProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const [searchQuery, setSearchQuery] = useState(item.title);
  const [submittedQuery, setSubmittedQuery] = useState(item.title);
  const [results, setResults] = useState<Post[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchAttempt, setSearchAttempt] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const suggestions = titleSuggestions(item.title, item.altTitle);
  const [tests, setTests] = useState<Record<string, TestState>>({});
  const testAborts = useRef<AbortController[]>([]);

  useEffect(() => {
    testAborts.current.forEach(controller => controller.abort());
    testAborts.current = [];
    setTests({});
  }, [provider.value, submittedQuery]);

  useEffect(() => () => testAborts.current.forEach(controller => controller.abort()), []);

  const runTest = (link: string) => {
    const controller = new AbortController();
    testAborts.current.push(controller);
    setTests(prev => ({...prev, [link]: {status: 'testing', message: 'Testing…'}}));
    testProviderPost(provider.value, link, controller.signal)
      .then(message => ({status: 'ok' as const, message}))
      .catch(reason => ({
        status: 'fail' as const,
        message: reason instanceof Error ? reason.message : 'Test failed',
      }))
      .then(result => {
        if (!controller.signal.aborted) setTests(prev => ({...prev, [link]: result}));
      });
  };

  useEffect(() => {
    setSearchQuery(item.title);
    setSubmittedQuery(item.title);
    setResults([]);
    setSearchError('');
  }, [item.key, item.title, provider.value]);

  useEffect(() => {
    const clean = submittedQuery.trim();
    if (!clean) {
      setResults([]);
      setSearching(false);
      setSearchError('');
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setSearching(true);
    setSearchError('');

    providerManager
      .getSearchPosts({
        searchQuery: clean,
        page: 1,
        providerValue: provider.value,
        signal: controller.signal,
      })
      .then(posts => {
        if (!controller.signal.aborted) {
          setResults(posts);
        }
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setResults([]);
        setSearchError(
          reason instanceof Error ? reason.message : 'Failed to search provider.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      });

    return () => {
      controller.abort();
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    };
  }, [provider.value, submittedQuery, searchAttempt]);

  return (
    <View style={{gap: 10}}>
      <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
        <TVTextField
          accessibilityLabel="Search provider"
          focusBorderColor={focusBorderColor}
          value={searchQuery}
          onChangeText={setSearchQuery}
          onSubmitEditing={() => setSubmittedQuery(searchQuery.trim())}
          placeholder="Search title…"
          placeholderTextColor={colors.onSurfaceVariant}
          returnKeyType="search"
          style={{
            backgroundColor: colors.surfaceContainerHighest,
            borderColor: colors.outlineVariant,
            borderRadius: 14,
            borderWidth: 1,
            color: colors.onSurface,
            flex: 1,
            fontSize: 15,
            height: 46,
            paddingHorizontal: 12,
          }}
        />
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel="Search"
          onPress={() => {
            const next = searchQuery.trim();
            if (next === submittedQuery) {
              setSearchAttempt(value => value + 1);
            } else {
              setSubmittedQuery(next);
            }
          }}
          registerScreenFocus={false}
          borderRadius={14}
          focusScale={1}
          focusBorderColor={focusBorderColor}
          style={{
            alignItems: 'center',
            backgroundColor: colors.primaryContainer,
            borderRadius: 14,
            height: 46,
            justifyContent: 'center',
            width: 46,
          }}>
          <MaterialCommunityIcons
            name="magnify"
            size={22}
            color={colors.onPrimaryContainer}
          />
        </TVFocusable>
      </View>

      {suggestions.length > 0 ? (
        <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
          {suggestions.map(suggestion => (
        <TVFocusable
          key={suggestion}
          accessibilityRole="button"
          accessibilityLabel={`Try ${suggestion}`}
          onPress={() => {
            setSearchQuery(suggestion);
            setSubmittedQuery(suggestion);
          }}
          registerScreenFocus={false}
          borderRadius={12}
          focusScale={1}
          focusBorderColor={focusBorderColor}
          style={{
            alignSelf: 'flex-start',
            backgroundColor: colors.surfaceContainer,
            borderColor: colors.outlineVariant,
            borderRadius: 12,
            borderWidth: 1,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}>
          <AppText role="labelSmall" numberOfLines={1} style={{color: colors.primary}}>
            Try: {suggestion}
          </AppText>
        </TVFocusable>
          ))}
        </View>
      ) : null}

      <ScrollView
        focusable={false}
        accessible={false}
        style={{flexGrow: 0, maxHeight: maxBodyHeight}}
        contentContainerStyle={{gap: 8}}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {searching ? (
          <View style={{alignItems: 'center', gap: 10, paddingVertical: 28}}>
            <LoadingIndicator size={32} />
            <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
              Searching {provider.display_name}…
            </AppText>
          </View>
        ) : searchError ? (
          <View style={{alignItems: 'center', gap: 10, paddingVertical: 20}}>
            <AppText
              role="bodyMedium"
              style={{color: colors.error, textAlign: 'center'}}>
              {searchError}
            </AppText>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Retry search"
              onPress={() => setSearchAttempt(value => value + 1)}
              registerScreenFocus={false}
              borderRadius={14}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 14,
                paddingHorizontal: 16,
                paddingVertical: 10,
              }}>
              <AppText role="labelLargeEmphasized" style={{color: colors.primary}}>
                Retry
              </AppText>
            </TVFocusable>
          </View>
        ) : results.length === 0 ? (
          <View style={{alignItems: 'center', paddingVertical: 24}}>
            <AppText
              role="bodyMedium"
              style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
              No matches found on {provider.display_name}. Try editing the search title.
            </AppText>
          </View>
        ) : (
          results.map((post, index) => {
            const test = tests[post.link];
            const testColor = test?.status === 'ok' ? colors.primary
              : test?.status === 'fail' ? colors.error : colors.onSurfaceVariant;
            return (
            <View key={`${post.link}:${index}`}
              style={{alignItems: 'center', flexDirection: 'row', gap: 8}}>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Select ${post.title}`}
              hasTVPreferredFocus={isTV && index === 0}
              onPress={() =>
                onSelectPost({
                  provider: provider.value,
                  link: post.link,
                  title: post.title,
                  poster: post.image || item.poster,
                })
              }
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 16,
                flex: 1,
                flexDirection: 'row',
                gap: 12,
                padding: 10,
              }}>
              <View
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainer,
                  borderRadius: 8,
                  height: 60,
                  justifyContent: 'center',
                  overflow: 'hidden',
                  width: 42,
                }}>
                {post.image ? (
                  <Image
                    source={{uri: post.image}}
                    resizeMode="cover"
                    style={{height: '100%', width: '100%'}}
                  />
                ) : (
                  <MaterialCommunityIcons
                    name="movie-open-outline"
                    size={20}
                    color={colors.onSurfaceVariant}
                  />
                )}
              </View>
              <View style={{flex: 1, gap: 2}}>
                <AppText
                  role="bodyMedium"
                  numberOfLines={2}
                  style={{color: colors.onSurface}}>
                  {post.title}
                </AppText>
                {post.tag ? (
                  <AppText
                    role="labelSmall"
                    numberOfLines={1}
                    style={{color: colors.onSurfaceVariant}}>
                    {post.tag}
                  </AppText>
                ) : null}
                {test ? (
                  <AppText role="labelSmall" numberOfLines={2} style={{color: testColor}}>
                    {test.message}
                  </AppText>
                ) : null}
              </View>
            </TVFocusable>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel={`Test ${post.title}`}
              disabled={test?.status === 'testing'}
              onPress={() => runTest(post.link)}
              registerScreenFocus={false}
              borderRadius={14}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 14,
                gap: 2,
                justifyContent: 'center',
                alignSelf: 'stretch',
                paddingHorizontal: 10,
              }}>
              {test?.status === 'testing' ? <LoadingIndicator size={20}/> : (
                <MaterialCommunityIcons
                  name={test?.status === 'ok' ? 'check-circle-outline'
                    : test?.status === 'fail' ? 'alert-circle-outline' : 'play-circle-outline'}
                  size={22}
                  color={test ? testColor : colors.primary}
                />
              )}
              <AppText role="labelSmall" style={{color: colors.onSurfaceVariant}}>
                Test
              </AppText>
            </TVFocusable>
            </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
};

export default ExternalTitleProviderSearch;
