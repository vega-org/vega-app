import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useMemo, useState} from 'react';
import {FlatList, RefreshControl, ScrollView, View} from 'react-native';
import ReactNativeHapticFeedback, {
  HapticFeedbackTypes,
} from 'react-native-haptic-feedback';
import type {WatchListStackParamList} from '../../App';
import {
  canonicalAttachmentKeys,
  resolveExternalAttachment,
  toExternalRouteContext,
  type ExternalItemAttachment,
  type ExternalListItem,
  type ExternalListRouteContext,
  type LibrarySourceSelection,
} from '../../lib/library/externalListTypes';
import {
  useExternalListView,
  type ExternalLibrarySort,
} from '../../lib/library/useExternalListView';
import {localContentId} from '../../lib/localContent/library';
import {settingsStorage} from '../../lib/storage';
import type {WatchListItem} from '../../lib/storage/WatchListStorage';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useContentStore from '../../lib/zustand/contentStore';
import useExternalListStore, {
  linkExternalItemToTracker,
} from '../../lib/zustand/externalListStore';
import useLocalContentStore from '../../lib/zustand/localContentStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import MediaPosterCard from '../MediaPosterCard';
import {useFloatingTabBarInset} from '../navigation/FloatingTabBarInsetContext';
import {TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';
import ExternalListTabs from './ExternalListTabs';
import ExternalTitleAttachModal from './ExternalTitleAttachModal';
import ExternalTitleMenuModal from './ExternalTitleMenuModal';
import LibraryCollectionDialog from './LibraryCollectionDialog';

interface ExternalLibraryViewProps {
  activeSource: Exclude<LibrarySourceSelection, {type: 'local'}>;
  searchQuery: string;
  sort: ExternalLibrarySort;
  itemWidth: number;
  numColumns: number;
  itemSpacing: number;
  onOpenConnectAccounts: () => void;
}

function defaultSubtitleForItem(item: ExternalListItem): string | undefined {
  if (item.progress !== undefined && item.totalEpisodes) {
    return `Ep ${item.progress}/${item.totalEpisodes}`;
  }
  if (item.progress !== undefined) {
    return `Ep ${item.progress}`;
  }
  if (item.status) return item.status;
  if (item.year) return String(item.year);
  return undefined;
}

const ExternalLibraryView = ({
  activeSource,
  searchQuery,
  sort,
  itemWidth,
  numColumns,
  itemSpacing,
  onOpenConnectAccounts,
}: ExternalLibraryViewProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const floatingTabBarInset = useFloatingTabBarInset();
  const navigation =
    useNavigation<NativeStackNavigationProp<WatchListStackParamList>>();

  const attachments = useExternalListStore(state => state.attachments);
  const attachItem = useExternalListStore(state => state.attachItem);
  const detachItem = useExternalListStore(state => state.detachItem);
  const installedProviders = useContentStore(state => state.installedProviders);
  const localTitles = useLocalContentStore(state => state.titles);

  const [attachTarget, setAttachTarget] = useState<ExternalListRouteContext>();
  const [menuTarget, setMenuTarget] = useState<ExternalListItem>();
  const [saveDialogItem, setSaveDialogItem] = useState<WatchListItem>();

  const {
    tabs,
    activeTab,
    selectTab,
    visibleItems,
    isLoading,
    isRefreshing,
    error,
    refresh,
    searchTokens,
  } = useExternalListView({activeSource, searchQuery, sort});

  const installedProviderNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const provider of installedProviders) {
      map.set(provider.value, provider.display_name);
    }
    return map;
  }, [installedProviders]);

  const localTitleIds = useMemo(
    () => new Set(localTitles.map(title => title.id)),
    [localTitles],
  );

  const resolveValidAttachment = (
    item: Pick<
      ExternalListRouteContext,
      'key' | 'service' | 'kind' | 'remoteId' | 'tmdbId' | 'imdbId'
    >,
  ): {attachment?: ExternalItemAttachment; providerLabel?: string} => {
    const raw = resolveExternalAttachment(attachments, item);
    if (!raw) return {};
    if (raw.provider === 'local') {
      const id = localContentId(raw.link);
      if (!id || !localTitleIds.has(id)) return {};
      return {attachment: raw, providerLabel: 'Local'};
    }
    const displayName = installedProviderNames.get(raw.provider);
    if (!displayName) return {};
    return {attachment: raw, providerLabel: displayName};
  };

  const triggerTick = () => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger(HapticFeedbackTypes.effectTick, {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  };

  const openAttachedInfo = (
    item: ExternalListRouteContext,
    attachment: ExternalItemAttachment,
  ) => {
    navigation.navigate('Info', {
      link: attachment.link,
      provider: attachment.provider,
      poster: attachment.poster || item.poster,
      externalItem: item,
    });
  };

  const renderCard = ({item}: {item: ExternalListItem}) => {
    const {attachment, providerLabel} = resolveValidAttachment(item);
    return (
      <MediaPosterCard
        title={item.title}
        poster={item.poster}
        subtitle={providerLabel || defaultSubtitleForItem(item)}
        width={itemWidth}
        onPress={() => {
          if (attachment) {
            openAttachedInfo(toExternalRouteContext(item), attachment);
          } else {
            setAttachTarget(toExternalRouteContext(item));
          }
        }}
        onLongPress={() => {
          triggerTick();
          setMenuTarget(item);
        }}
      />
    );
  };

  const activeAttachmentInfo = attachTarget
    ? resolveValidAttachment(attachTarget)
    : {};
  const menuAttachmentInfo = menuTarget
    ? resolveValidAttachment(menuTarget)
    : {};
  const isAuthError = Boolean(
    error?.message && /reconnect|sign in|connect .* first/i.test(error.message),
  );

  return (
    <View style={{flex: 1}}>
      <ExternalListTabs
        tabs={tabs}
        activeTabId={activeTab?.id}
        onSelectTab={tabId => {
          if (tabId === activeTab?.id) return;
          triggerTick();
          selectTab(tabId);
        }}
      />

      {isLoading && visibleItems.length === 0 ? (
        <View style={{alignItems: 'center', flex: 1, justifyContent: 'center', gap: 12}}>
          <LoadingIndicator size={38} />
          <AppText role="bodyMedium" style={{color: colors.onSurfaceVariant}}>
            Loading list…
          </AppText>
        </View>
      ) : error && visibleItems.length === 0 ? (
        <View
          style={{
            alignItems: 'center',
            flex: 1,
            justifyContent: 'center',
            paddingHorizontal: 28,
            gap: 12,
          }}>
          <MaterialCommunityIcons
            name="cloud-alert-outline"
            size={56}
            color={colors.onSurfaceVariant}
          />
          <AppText
            role="titleMedium"
            style={{color: colors.onSurface, textAlign: 'center'}}>
            Could not load list
          </AppText>
          <AppText
            role="bodyMedium"
            style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
            {error.message}
          </AppText>
          <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Retry"
              onPress={() => {
                refresh().catch(() => {});
              }}
              borderRadius={16}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.primaryContainer,
                borderRadius: 16,
                paddingHorizontal: 18,
                paddingVertical: 10,
              }}>
              <AppText
                role="labelLargeEmphasized"
                style={{color: colors.onPrimaryContainer}}>
                Retry
              </AppText>
            </TVFocusable>
            {isAuthError ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Open Social & Tracking"
                onPress={onOpenConnectAccounts}
                borderRadius={16}
                focusBorderColor={focusBorderColor}
                style={{
                  backgroundColor: colors.surfaceContainerHigh,
                  borderRadius: 16,
                  paddingHorizontal: 18,
                  paddingVertical: 10,
                }}>
                <AppText
                  role="labelLargeEmphasized"
                  style={{color: colors.onSurface}}>
                  Social & Tracking
                </AppText>
              </TVFocusable>
            ) : null}
          </View>
        </View>
      ) : visibleItems.length > 0 ? (
        isTV ? (
          <ScrollView
            style={{flex: 1}}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{paddingBottom: 50}}>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: itemSpacing}}>
              {visibleItems.map(item => (
                <React.Fragment key={item.key}>
                  {renderCard({item})}
                </React.Fragment>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            style={{flex: 1, minHeight: 0}}
            key={`ext-cols-${numColumns}-${activeTab?.id ?? 'default'}`}
            data={visibleItems}
            renderItem={renderCard}
            keyExtractor={item => item.key}
            numColumns={numColumns}
            windowSize={7}
            maxToRenderPerBatch={8}
            initialNumToRender={numColumns * 4}
            columnWrapperStyle={
              numColumns > 1
                ? {gap: itemSpacing, justifyContent: 'flex-start'}
                : undefined
            }
            contentContainerStyle={{paddingBottom: 50 + floatingTabBarInset}}
            refreshControl={
              <RefreshControl
                colors={[colors.primary]}
                progressBackgroundColor={colors.surfaceContainer}
                refreshing={isRefreshing}
                onRefresh={() => {
                  refresh().catch(() => {});
                }}
              />
            }
            removeClippedSubviews={false}
            showsVerticalScrollIndicator={false}
          />
        )
      ) : (
        <View style={{alignItems: 'center', marginTop: 64, paddingHorizontal: 24}}>
          <MaterialCommunityIcons
            name={searchTokens.length > 0 ? 'magnify-close' : 'playlist-remove'}
            size={64}
            color={colors.onSurfaceVariant}
          />
          <AppText
            role="titleMedium"
            style={{color: colors.onSurface, marginTop: 14, textAlign: 'center'}}>
            {searchTokens.length > 0
              ? `No matches for "${searchQuery.trim()}"`
              : `${activeTab?.name || 'List'} is empty`}
          </AppText>
        </View>
      )}

      <ExternalTitleAttachModal
        visible={Boolean(attachTarget)}
        item={attachTarget}
        currentAttachment={activeAttachmentInfo.attachment}
        onClose={() => setAttachTarget(undefined)}
        onImportLocalFolder={target => {
          setAttachTarget(undefined);
          navigation.navigate('LocalContent', {attachExternalItem: target});
        }}
        onAttach={draft => {
          if (!attachTarget) return;
          attachItem(attachTarget.key, {...draft, imported: attachTarget}, canonicalAttachmentKeys(attachTarget));
          linkExternalItemToTracker(attachTarget, draft);
          const nextTarget = attachTarget;
          setAttachTarget(undefined);
          openAttachedInfo(nextTarget, {...draft, attachedAt: Date.now()});
        }}
      />

      <ExternalTitleMenuModal
        visible={Boolean(menuTarget)}
        item={menuTarget}
        attachment={menuAttachmentInfo.attachment}
        providerLabel={menuAttachmentInfo.providerLabel}
        onClose={() => setMenuTarget(undefined)}
        onChangeSource={() => {
          if (!menuTarget) return;
          setAttachTarget(toExternalRouteContext(menuTarget));
        }}
        onOpenTitle={() => {
          if (!menuTarget || !menuAttachmentInfo.attachment) return;
          openAttachedInfo(
            toExternalRouteContext(menuTarget),
            menuAttachmentInfo.attachment,
          );
        }}
        onSaveToLibrary={() => {
          if (!menuTarget || !menuAttachmentInfo.attachment) return;
          setSaveDialogItem({
            title: menuTarget.title,
            poster: menuAttachmentInfo.attachment.poster || menuTarget.poster || '',
            link: menuAttachmentInfo.attachment.link,
            provider: menuAttachmentInfo.attachment.provider,
          });
        }}
        onRemoveAttachment={() => {
          if (!menuTarget) return;
          detachItem(menuTarget.key, canonicalAttachmentKeys(menuTarget));
        }}
      />

      <LibraryCollectionDialog
        visible={Boolean(saveDialogItem)}
        item={saveDialogItem}
        onClose={() => setSaveDialogItem(undefined)}
      />
    </View>
  );
};

export default ExternalLibraryView;
