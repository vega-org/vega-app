import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useRef, useState} from 'react';
import {Image, ScrollView, TextInput, View} from 'react-native';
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
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

interface ExternalTitleProviderSearchProps {
  item: ExternalListRouteContext;
  provider: ProviderExtension;
  maxBodyHeight: number;
  onSelectPost: (attachment: Omit<ExternalItemAttachment, 'attachedAt'>) => void;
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
        <TextInput
          accessibilityLabel="Search provider"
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

      {item.altTitle ? (
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel={`Try ${item.altTitle}`}
          onPress={() => {
            setSearchQuery(item.altTitle!);
            setSubmittedQuery(item.altTitle!);
          }}
          registerScreenFocus={false}
          borderRadius={12}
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
            Try: {item.altTitle}
          </AppText>
        </TVFocusable>
      ) : null}

      <ScrollView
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
          results.map((post, index) => (
            <TVFocusable
              key={`${post.link}:${index}`}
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
              focusScale={1.02}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 16,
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
                  role="bodyLarge"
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
              </View>
            </TVFocusable>
          ))
        )}
      </ScrollView>
    </View>
  );
};

export default ExternalTitleProviderSearch;
