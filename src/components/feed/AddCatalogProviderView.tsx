import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {View, findNodeHandle} from 'react-native';
import type {FeedCatalogDraft} from '../../lib/feed/feedTypes';
import {useCatalogInstalledProviders} from '../../lib/hooks/useVisibleProviders';
import {isCatalogOnlyProvider} from '../../lib/providers/capabilities';
import type {Catalog} from '../../lib/providers/types';
import {providerManager} from '../../lib/services/ProviderManager';
import type {ProviderExtension} from '../../lib/storage/extensionStorage';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import ProviderCatalogBadge from '../ProviderCatalogBadge';
import ProviderIcon from '../ProviderIcon';
import {TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

interface AddCatalogProviderViewProps {
  onSelectDraft: (draft: FeedCatalogDraft) => void;
  onOpenExtensions?: () => void;
}

const TrappedProviderRow = ({
  children,
  accessibilityLabel,
  onPress,
  minHeight,
  preferredFocus = false,
}: {
  children: React.ReactNode;
  accessibilityLabel: string;
  onPress: () => void;
  minHeight: number;
  preferredFocus?: boolean;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const rowRef = useRef<View | null>(null);
  const [rowHandle, setRowHandle] = useState<number | null>(null);
  const setRowNodeRef = useCallback((node: View | null) => {
    rowRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setRowHandle(prev => (prev === h ? prev : h));
  }, []);

  return (
    <TVFocusable
      ref={setRowNodeRef}
      onLayout={() => {
        if (!isTV) return;
        const h = rowRef.current ? findNodeHandle(rowRef.current) : null;
        setRowHandle(prev => (prev === h ? prev : h));
      }}
      hasTVPreferredFocus={isTV && preferredFocus}
      nextFocusLeft={rowHandle ?? undefined}
      nextFocusRight={rowHandle ?? undefined}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: colors.surfaceContainerHighest,
        borderRadius: 16,
        flexDirection: 'row',
        gap: 12,
        minHeight,
        paddingHorizontal: 14,
      }}>
      {children}
    </TVFocusable>
  );
};

const AddCatalogProviderView = ({
  onSelectDraft,
  onOpenExtensions,
}: AddCatalogProviderViewProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const visibleProviders = useCatalogInstalledProviders();

  const [selectedProvider, setSelectedProvider] = useState<ProviderExtension>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [catalogs, setCatalogs] = useState<Catalog[]>([]);
  const [genres, setGenres] = useState<Catalog[]>([]);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!selectedProvider) {
      setCatalogs([]);
      setGenres([]);
      setError('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setCatalogs([]);
    setGenres([]);

    providerManager
      .getCatalogAndGenres({
        providerValue: selectedProvider.value,
        signal: controller.signal,
      })
      .then(result => {
        if (cancelled) return;
        setCatalogs(result.catalog);
        setGenres(result.genres);
      })
      .catch(err => {
        if (cancelled || controller.signal.aborted) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load catalogs for this provider.',
        );
      })
      .then(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [selectedProvider, reloadTick]);

  const handleChooseEntry = (
    entry: Catalog,
    categoryType: 'catalog' | 'genre',
  ) => {
    if (!selectedProvider) return;
    const catalogOnly = isCatalogOnlyProvider(selectedProvider);
    onSelectDraft({
      name: `${selectedProvider.display_name} · ${entry.title}`,
      service: 'provider',
      source: {
        kind: 'provider-catalog',
        providerValue: selectedProvider.value,
        providerName: selectedProvider.display_name,
        providerIcon: selectedProvider.icon || undefined,
        filter: entry.filter,
        categoryType,
        ...(catalogOnly ? {catalogOnly: true} : {}),
        ...(entry.hero ? {hero: true} : {}),
        ...(entry.filters ? {filterConfig: entry.filters} : {}),
        ...(entry.customFilters?.length ? {customFilters: entry.customFilters} : {}),
      },
    });
  };

  if (!selectedProvider) {
    if (visibleProviders.length === 0) {
      return (
        <View style={{alignItems: 'center', gap: 10, paddingVertical: 24}}>
          <MaterialCommunityIcons
            name="puzzle-outline"
            size={44}
            color={colors.onSurfaceVariant}
          />
          <AppText
            role="titleMedium"
            style={{color: colors.onSurface, textAlign: 'center'}}>
            No providers installed
          </AppText>
          <AppText
            role="bodySmall"
            style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
            Install providers in Extensions to add their catalogs and genres to
            Feed.
          </AppText>
          {onOpenExtensions ? (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Open Extensions"
              onPress={onOpenExtensions}
              registerScreenFocus={false}
              borderRadius={14}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.primaryContainer,
                borderRadius: 14,
                marginTop: 4,
                paddingHorizontal: 16,
                paddingVertical: 10,
              }}>
              <AppText
                role="labelLargeEmphasized"
                style={{color: colors.onPrimaryContainer}}>
                Open Extensions
              </AppText>
            </TVFocusable>
          ) : null}
        </View>
      );
    }

    return (
      <View style={{gap: 8}}>
        <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
          Installed providers
        </AppText>
        {visibleProviders.map(provider => (
          <TrappedProviderRow
            key={provider.value}
            accessibilityLabel={provider.display_name}
            minHeight={54}
            onPress={() => setSelectedProvider(provider)}>
            <ProviderIcon
              uri={provider.icon}
              name={provider.display_name}
              size={30}
              background={colors.secondaryContainer}
              color={colors.onSecondaryContainer}
            />
            <View style={{flex: 1}}>
              <View style={{flexDirection: 'row', alignItems: 'center'}}>
                <AppText
                  role="bodyLarge"
                  numberOfLines={1}
                  style={{color: colors.onSurface, flexShrink: 1}}>
                  {provider.display_name}
                </AppText>
                {isCatalogOnlyProvider(provider) ? <ProviderCatalogBadge /> : null}
              </View>
              <AppText
                role="bodySmall"
                numberOfLines={1}
                style={{color: colors.onSurfaceVariant}}>
                {isCatalogOnlyProvider(provider)
                  ? 'Catalog extension'
                  : 'Catalogs & genres'}
              </AppText>
            </View>
            <MaterialCommunityIcons
              name="chevron-right"
              size={20}
              color={colors.onSurfaceVariant}
            />
          </TrappedProviderRow>
        ))}
      </View>
    );
  }

  return (
    <View style={{gap: 12}}>
      <View style={{alignItems: 'center', flexDirection: 'row', gap: 10}}>
        <TVFocusable
          hasTVPreferredFocus={isTV}
          accessibilityRole="button"
          accessibilityLabel="Back to providers"
          onPress={() => setSelectedProvider(undefined)}
          registerScreenFocus={false}
          borderRadius={14}
          focusBorderColor={focusBorderColor}
          style={{
            alignItems: 'center',
            backgroundColor: colors.surfaceContainerHighest,
            borderRadius: 14,
            height: 34,
            justifyContent: 'center',
            width: 34,
          }}>
          <MaterialCommunityIcons
            name="arrow-left"
            size={18}
            color={colors.onSurface}
          />
        </TVFocusable>
        <ProviderIcon
          uri={selectedProvider.icon}
          name={selectedProvider.display_name}
          size={24}
          background={colors.secondaryContainer}
          color={colors.onSecondaryContainer}
        />
        <AppText
          role="titleMediumEmphasized"
          numberOfLines={1}
          style={{color: colors.onSurface, flex: 1}}>
          {selectedProvider.display_name}
        </AppText>
      </View>

      {loading ? (
        <View style={{alignItems: 'center', gap: 10, paddingVertical: 24}}>
          <LoadingIndicator size={30} />
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            Loading catalogs…
          </AppText>
        </View>
      ) : error ? (
        <View style={{alignItems: 'center', gap: 10, paddingVertical: 20}}>
          <AppText
            role="bodySmall"
            style={{color: colors.error, textAlign: 'center'}}>
            {error}
          </AppText>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Retry provider catalogs"
            onPress={() => setReloadTick(t => t + 1)}
            registerScreenFocus={false}
            borderRadius={14}
            focusScale={1}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.primaryContainer,
              borderRadius: 14,
              paddingHorizontal: 16,
              paddingVertical: 9,
            }}>
            <AppText
              role="labelLargeEmphasized"
              style={{color: colors.onPrimaryContainer}}>
              Retry
            </AppText>
          </TVFocusable>
        </View>
      ) : catalogs.length === 0 && genres.length === 0 ? (
        <AppText
          role="bodyMedium"
          style={{
            color: colors.onSurfaceVariant,
            paddingVertical: 20,
            textAlign: 'center',
          }}>
          No catalogs or genres found for this provider.
        </AppText>
      ) : (
        <>
          {catalogs.length > 0 ? (
            <View style={{gap: 8}}>
              <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                Catalogs
              </AppText>
              {catalogs.map((entry, idx) => (
                <TrappedProviderRow
                  key={`cat-${entry.filter}-${idx}`}
                  accessibilityLabel={`Catalog: ${entry.title}`}
                  minHeight={48}
                  onPress={() => handleChooseEntry(entry, 'catalog')}>
                  <AppText
                    role="bodyLarge"
                    numberOfLines={1}
                    style={{color: colors.onSurface, flex: 1}}>
                    {entry.title}
                  </AppText>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={20}
                    color={colors.onSurfaceVariant}
                  />
                </TrappedProviderRow>
              ))}
            </View>
          ) : null}

          {genres.length > 0 ? (
            <View style={{gap: 8}}>
              <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                Genres
              </AppText>
              {genres.map((entry, idx) => (
                <TrappedProviderRow
                  key={`gen-${entry.filter}-${idx}`}
                  accessibilityLabel={`Genre: ${entry.title}`}
                  minHeight={48}
                  onPress={() => handleChooseEntry(entry, 'genre')}>
                  <AppText
                    role="bodyLarge"
                    numberOfLines={1}
                    style={{color: colors.onSurface, flex: 1}}>
                    {entry.title}
                  </AppText>
                  <MaterialCommunityIcons
                    name="chevron-right"
                    size={20}
                    color={colors.onSurfaceVariant}
                  />
                </TrappedProviderRow>
              ))}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
};

export default AddCatalogProviderView;
