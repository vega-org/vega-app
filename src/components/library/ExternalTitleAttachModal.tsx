import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Image,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {useStreamingInstalledProviders} from '../../lib/hooks/useVisibleProviders';
import {
  externalServiceLabel,
  type ExternalItemAttachment,
  type ExternalListRouteContext,
} from '../../lib/library/externalListTypes';
import {matchesLibraryQuery, splitLibrarySearchQuery} from '../../lib/library/search';
import type {LocalTitle} from '../../lib/localContent/model';
import type {ProviderExtension} from '../../lib/storage/extensionStorage';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useContentStore from '../../lib/zustand/contentStore';
import useLocalContentStore from '../../lib/zustand/localContentStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import ProviderIcon from '../ProviderIcon';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import ExternalTitleLocalPicker from './ExternalTitleLocalPicker';
import ExternalTitleProviderSearch from './ExternalTitleProviderSearch';

interface ExternalTitleAttachModalProps {
  visible: boolean;
  item?: ExternalListRouteContext;
  currentAttachment?: ExternalItemAttachment;
  onAttach: (attachment: Omit<ExternalItemAttachment, 'attachedAt'>) => void;
  onImportLocalFolder: (item: ExternalListRouteContext) => void;
  onClose: () => void;
}

type ModalView = 'sources' | 'local-existing' | 'search';

function buildSummaryLine(item: ExternalListRouteContext): string {
  const parts: string[] = [item.kind === 'movie' ? 'Movie' : 'Series'];
  if (item.year) parts.push(String(item.year));
  if (item.status) parts.push(item.status);
  if (item.progress !== undefined) {
    parts.push(
      item.totalEpisodes ? `${item.progress}/${item.totalEpisodes} ep` : `${item.progress} ep`,
    );
  }
  if (item.rating) parts.push(`★ ${item.rating.toFixed(1)}`);
  return parts.join(' · ');
}

const ExternalTitleAttachModal = ({
  visible,
  item,
  currentAttachment,
  onAttach,
  onImportLocalFolder,
  onClose,
}: ExternalTitleAttachModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();
  const visibleProviders = useStreamingInstalledProviders();
  const activeProviderValue = useContentStore(state => state.provider?.value);
  const localTitles = useLocalContentStore(state => state.titles);

  const [view, setView] = useState<ModalView>('sources');
  const [selectedProvider, setSelectedProvider] = useState<ProviderExtension>();
  const closeRef = useRef<View | null>(null);
  const [closeHandle, setCloseHandle] = useState<number | null>(null);
  const setCloseNodeRef = useCallback((node: View | null) => {
    closeRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setCloseHandle(prev => (prev === h ? prev : h));
  }, []);

  const orderedProviders = useMemo(
    () => [
      ...visibleProviders.filter(p => p.value === activeProviderValue),
      ...visibleProviders.filter(p => p.value !== activeProviderValue),
    ],
    [visibleProviders, activeProviderValue],
  );

  const sortedLocalTitles = useMemo(() => {
    if (!item) return localTitles;
    const tokens = splitLibrarySearchQuery(item.title);
    const altTokens = item.altTitle ? splitLibrarySearchQuery(item.altTitle) : [];
    const matchesItem = (t: LocalTitle) => {
      const text = t.metadata?.title || t.name;
      return (
        (tokens.length > 0 && matchesLibraryQuery(text, tokens)) ||
        (altTokens.length > 0 && matchesLibraryQuery(text, altTokens))
      );
    };
    return [...localTitles].sort((a, b) => Number(matchesItem(b)) - Number(matchesItem(a)));
  }, [item, localTitles]);

  useEffect(() => {
    if (!visible) return;
    setView('sources');
    setSelectedProvider(undefined);
  }, [visible, item?.key]);

  const handleBackOrClose = () => {
    if (view !== 'sources') {
      setView('sources');
      return;
    }
    onClose();
  };

  if (!item) return null;

  const dialogWidth = Math.min(screenWidth - 28, isTV ? 620 : 440);
  const maxBodyHeight = screenHeight * 0.56;
  const linkedProviderName = currentAttachment
    ? currentAttachment.provider === 'local'
      ? 'Local content'
      : visibleProviders.find(p => p.value === currentAttachment.provider)?.display_name ||
        currentAttachment.provider
    : undefined;

  const renderActionRow = ({
    keyProp,
    label,
    subtitle,
    leading,
    onPress,
    selected = false,
    preferredFocus = false,
  }: {
    keyProp: string;
    label: string;
    subtitle?: string;
    leading: React.ReactNode;
    onPress: () => void;
    selected?: boolean;
    preferredFocus?: boolean;
  }) => (
    <TVFocusable
      key={keyProp}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hasTVPreferredFocus={isTV && preferredFocus}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1.02}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: selected
          ? colors.secondaryContainer
          : colors.surfaceContainerHighest,
        borderRadius: 16,
        flexDirection: 'row',
        gap: 12,
        minHeight: 54,
        paddingHorizontal: 12,
      }}>
      {leading}
      <View style={{flex: 1}}>
        <AppText
          role="bodyLarge"
          numberOfLines={1}
          style={{color: selected ? colors.onSecondaryContainer : colors.onSurface}}>
          {label}
        </AppText>
        {subtitle ? (
          <AppText
            role="bodySmall"
            numberOfLines={1}
            style={{
              color: selected ? colors.onSecondaryContainer : colors.onSurfaceVariant,
            }}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {selected ? (
        <AppText role="labelSmallEmphasized" style={{color: colors.onSecondaryContainer}}>
          Linked
        </AppText>
      ) : null}
      <MaterialCommunityIcons
        name="chevron-right"
        size={20}
        color={selected ? colors.onSecondaryContainer : colors.onSurfaceVariant}
      />
    </TVFocusable>
  );

  const iconTile = (
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'],
    bg: string,
    fg: string,
  ) => (
    <View
      style={{
        alignItems: 'center',
        backgroundColor: bg,
        borderRadius: 10,
        height: 32,
        justifyContent: 'center',
        width: 32,
      }}>
      <MaterialCommunityIcons name={icon} size={18} color={fg} />
    </View>
  );

  const headerTitle =
    view === 'local-existing'
      ? 'Local titles'
      : currentAttachment
        ? 'Change linked source'
        : 'Import';

  const frameStyle = {
    backgroundColor: colors.surfaceContainerHigh,
    borderColor: colors.outlineVariant,
    borderRadius: 28,
    borderWidth: isTV ? 1 : 0,
    maxHeight: screenHeight * 0.88,
    padding: isTV ? 26 : 20,
    width: dialogWidth,
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={handleBackOrClose}>
      <View style={{alignItems: 'center', backgroundColor: 'rgba(0, 0, 0, 0.66)', flex: 1, justifyContent: 'center', paddingHorizontal: 14}}>
        <Pressable focusable={false} accessible={false} importantForAccessibility="no"
          style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}} onPress={onClose} />
        <TVFocusGuide autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={frameStyle}>
          <View style={{alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 14}}>
            {view !== 'sources' ? (
              <TVFocusable accessibilityRole="button" accessibilityLabel="Back to sources" onPress={handleBackOrClose}
                registerScreenFocus={false} borderRadius={16} focusBorderColor={focusBorderColor}
                style={{alignItems: 'center', backgroundColor: colors.surfaceContainerHighest, borderRadius: 16, height: 36, justifyContent: 'center', width: 36}}>
                <MaterialCommunityIcons name="arrow-left" size={20} color={colors.onSurface} />
              </TVFocusable>
            ) : null}

            {view === 'search' && selectedProvider ? (
              <View style={{alignItems: 'center', flex: 1, flexDirection: 'row', gap: 10}}>
                <ProviderIcon uri={selectedProvider.icon} name={selectedProvider.display_name} size={26}
                  background={colors.secondaryContainer} color={colors.onSecondaryContainer} />
                <AppText role="titleLargeEmphasized" numberOfLines={1} style={{color: colors.onSurface, flex: 1}}>
                  {selectedProvider.display_name}
                </AppText>
              </View>
            ) : (
              <AppText role="titleLargeEmphasized" numberOfLines={1} style={{color: colors.onSurface, flex: 1}}>
                {headerTitle}
              </AppText>
            )}

            {item.url && view === 'sources' ? (
              <TVFocusable accessibilityRole="button" accessibilityLabel={`Open on ${externalServiceLabel(item.service)}`}
                onPress={() => { Linking.openURL(item.url!).catch(() => {}); }} registerScreenFocus={false}
                borderRadius={18} focusBorderColor={focusBorderColor}
                style={{alignItems: 'center', height: 36, justifyContent: 'center', width: 36}}>
                <MaterialCommunityIcons name="web" size={21} color={colors.onSurfaceVariant} />
              </TVFocusable>
            ) : null}

            <TVFocusable
              ref={setCloseNodeRef}
              onLayout={() => {
                if (!isTV) return;
                const h = closeRef.current ? findNodeHandle(closeRef.current) : null;
                setCloseHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusUp={closeHandle ?? undefined}
              nextFocusRight={closeHandle ?? undefined}
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={onClose}
              registerScreenFocus={false} borderRadius={18} focusBorderColor={focusBorderColor}
              style={{alignItems: 'center', height: 36, justifyContent: 'center', width: 36}}>
              <MaterialCommunityIcons name="close" size={22} color={colors.onSurfaceVariant} />
            </TVFocusable>
          </View>

          {view === 'sources' ? (
            <>
              <View style={{alignItems: 'center', backgroundColor: colors.surfaceContainer, borderRadius: 18, flexDirection: 'row', gap: 12, marginBottom: 14, padding: 10}}>
                <View style={{alignItems: 'center', backgroundColor: colors.surfaceContainerHighest, borderRadius: 10, height: 66, justifyContent: 'center', overflow: 'hidden', width: 44}}>
                  {item.poster ? (
                    <Image source={{uri: item.poster}} resizeMode="cover" style={{height: '100%', width: '100%'}} />
                  ) : (
                    <MaterialCommunityIcons name="movie-open-outline" size={22} color={colors.primary} />
                  )}
                </View>
                <View style={{flex: 1, gap: 2}}>
                  <AppText role="titleSmallEmphasized" numberOfLines={2} style={{color: colors.onSurface}}>
                    {item.title}
                  </AppText>
                  <AppText role="bodySmall" numberOfLines={1} style={{color: colors.onSurfaceVariant}}>
                    {buildSummaryLine(item)}
                  </AppText>
                  {linkedProviderName ? (
                    <AppText role="labelSmallEmphasized" numberOfLines={1} style={{color: colors.primary, marginTop: 2}}>
                      Linked: {linkedProviderName}
                    </AppText>
                  ) : null}
                </View>
              </View>

              <ScrollView
                focusable={false}
                accessible={false}
                style={{flexGrow: 0, maxHeight: maxBodyHeight}}
                contentContainerStyle={{gap: 8}}
                showsVerticalScrollIndicator={false}>
                <AppText role="labelMediumEmphasized" style={{color: colors.onSurfaceVariant, paddingHorizontal: 4}}>
                  Local
                </AppText>
                {renderActionRow({
                  keyProp: 'local-import',
                  label: 'Import local content',
                  subtitle: 'Pick a video folder on this device',
                  leading: iconTile('folder-play-outline', colors.primaryContainer, colors.onPrimaryContainer),
                  onPress: () => onImportLocalFolder(item),
                  preferredFocus: true,
                })}
                {sortedLocalTitles.length > 0
                  ? renderActionRow({
                      keyProp: 'local-existing',
                      label: 'Choose existing local title',
                      subtitle: `${sortedLocalTitles.length} local ${sortedLocalTitles.length === 1 ? 'title' : 'titles'}`,
                      leading: iconTile('folder-outline', colors.secondaryContainer, colors.onSecondaryContainer),
                      onPress: () => setView('local-existing'),
                    })
                  : null}

                <AppText role="labelMediumEmphasized" style={{color: colors.onSurfaceVariant, marginTop: 8, paddingHorizontal: 4}}>
                  Providers
                </AppText>
                {orderedProviders.length === 0 ? (
                  <View style={{backgroundColor: colors.surfaceContainer, borderRadius: 16, padding: 14}}>
                    <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                      No providers
                    </AppText>
                  </View>
                ) : (
                  orderedProviders.map(provider =>
                    renderActionRow({
                      keyProp: provider.value,
                      label: provider.display_name,
                      selected: currentAttachment?.provider === provider.value,
                      leading: (
                        <ProviderIcon
                          uri={provider.icon}
                          name={provider.display_name}
                          size={32}
                          background={colors.secondaryContainer}
                          color={colors.onSecondaryContainer}
                        />
                      ),
                      onPress: () => {
                        setSelectedProvider(provider);
                        setView('search');
                      },
                    }),
                  )
                )}
              </ScrollView>
            </>
          ) : view === 'local-existing' ? (
            <ExternalTitleLocalPicker
              item={item}
              titles={sortedLocalTitles}
              maxBodyHeight={maxBodyHeight + 40}
              onSelect={onAttach}
            />
          ) : selectedProvider ? (
            <ExternalTitleProviderSearch
              item={item}
              provider={selectedProvider}
              maxBodyHeight={maxBodyHeight}
              onSelectPost={onAttach}
            />
          ) : null}
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default ExternalTitleAttachModal;
