import React from 'react';
import {View} from 'react-native';
import type {
  FeedCatalogDraft,
  FeedCatalogSource,
} from '../../lib/feed/feedTypes';
import {previewTmdbPublicList} from '../../lib/feed/tmdbCatalogApi';
import {previewAndResolveImport} from '../../lib/library/externalListApi';
import type {ExternalListService} from '../../lib/library/externalListTypes';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import TVTextField from '../tv/TVTextField';
import AppText from '../ui/Text';
import type {AddCatalogDbService} from './addCatalogHelpers';

function importPlaceholder(service: AddCatalogDbService): string {
  switch (service) {
    case 'tmdb':
      return 'TMDB list URL or ID (e.g. 8276511)';
    case 'trakt':
      return 'Trakt list URL, slug or @username';
    case 'myanimelist':
      return 'MyAnimeList username';
    case 'anilist':
      return 'AniList username or @username';
  }
}

function buildPublicListSource(
  resolvedDraft: Awaited<ReturnType<typeof previewAndResolveImport>>['configDraft'],
): FeedCatalogSource {
  const {target} = resolvedDraft;
  if (target.type === 'anilist-user') {
    return {
      kind: 'anilist-public-list',
      username: target.username,
      listFilter: target.listFilter,
    };
  }
  if (target.type === 'mal-user') {
    return {kind: 'mal-public-list', username: target.username};
  }
  return {kind: 'trakt-public-list', target};
}

export async function resolvePublicCatalogDraft(
  service: AddCatalogDbService,
  rawInput: string,
  customName: string,
): Promise<FeedCatalogDraft> {
  const trimmedName = customName.trim();
  if (service === 'tmdb') {
    const res = await previewTmdbPublicList(rawInput);
    return {
      name: trimmedName || res.resolvedName || res.defaultName,
      service: 'tmdb',
      source: {kind: 'tmdb-list', listId: res.listId},
    };
  }
  const extService: ExternalListService = service;
  const res = await previewAndResolveImport(
    extService,
    rawInput,
    trimmedName || undefined,
  );
  return {
    name: trimmedName || res.configDraft.name,
    service: extService,
    source: buildPublicListSource(res.configDraft),
  };
}

interface CatalogPublicImportSectionProps {
  service: AddCatalogDbService;
  value: string;
  busy: boolean;
  canAutoFillName: boolean;
  onChangeText: (text: string) => void;
  onAutoFillName: (suggestedName: string) => void;
  onBusyChange: (busy: boolean) => void;
  onError: (message: string) => void;
}

const CatalogPublicImportSection = ({
  service,
  value,
  busy,
  canAutoFillName,
  onChangeText,
  onAutoFillName,
  onBusyChange,
  onError,
}: CatalogPublicImportSectionProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();

  const handleFind = () => {
    if (busy) return;
    const raw = value.trim();
    if (!raw) {
      onError('Enter a public list URL, ID or username.');
      return;
    }
    onError('');
    onBusyChange(true);
    resolvePublicCatalogDraft(service, raw, '')
      .then(draft => {
        if (canAutoFillName) {
          onAutoFillName(draft.name);
        }
      })
      .catch(err => {
        onError(
          err instanceof Error ? err.message : 'Could not load public list.',
        );
      })
      .then(() => {
        onBusyChange(false);
      });
  };

  return (
    <View style={{gap: 8}}>
      <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
        List URL, ID or username
      </AppText>
      <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
        <TVTextField
          accessibilityLabel="Public list input"
          focusBorderColor={focusBorderColor}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder={importPlaceholder(service)}
          placeholderTextColor={colors.onSurfaceVariant}
          value={value}
          onChangeText={onChangeText}
          style={{
            backgroundColor: colors.surfaceContainerHighest,
            borderColor: colors.outlineVariant,
            borderRadius: 14,
            borderWidth: 1,
            color: colors.onSurface,
            flex: 1,
            fontSize: 15,
            paddingHorizontal: 14,
            paddingVertical: 10,
          }}
        />
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel="Check list"
          onPress={handleFind}
          registerScreenFocus={false}
          borderRadius={14}
          focusScale={1}
          focusBorderColor={focusBorderColor}
          style={{
            backgroundColor: colors.secondaryContainer,
            borderRadius: 14,
            paddingHorizontal: 12,
            paddingVertical: 11,
          }}>
          <AppText
            role="labelLargeEmphasized"
            style={{color: colors.onSecondaryContainer}}>
            Find
          </AppText>
        </TVFocusable>
      </View>
    </View>
  );
};

export default CatalogPublicImportSection;
