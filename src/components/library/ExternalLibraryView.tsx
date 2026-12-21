import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import React, {useEffect, useMemo, useState} from 'react';
import {BackHandler, FlatList, RefreshControl, ScrollView, View} from 'react-native';
import {useMutation, useQueryClient} from '@tanstack/react-query';
import {removeTraktItems, traktRemovalPath} from '../../lib/library/externalListApi';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import {IconAction} from '../tracking/Controls';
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
  type ExternalListTab,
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
  onActiveTabChange?: (tab?: ExternalListTab) => void;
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
  onActiveTabChange,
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
    connectedAccount,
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

  useEffect(() => {
    onActiveTabChange?.(activeTab);
  }, [activeTab, onActiveTabChange]);

  useEffect(() => {
    return () => {
      onActiveTabChange?.(undefined);
    };
  }, [onActiveTabChange]);

  const client = useQueryClient();
  const [selected, setSelected] = useState<Set<string>>();
  const editable = activeSource.type === 'connected' && activeSource.service === 'trakt' &&
    connectedAccount && activeTab && traktRemovalPath(activeTab);
  const showSelectButton = Boolean(editable) && visibleItems.length > 0;
  const selectedItems = selected ? visibleItems.filter(item => selected.has(item.key)) : [];
  const removal = useMutation({
    mutationFn: ({account, tab, items}: {
      account: string; tab: NonNullable<typeof activeTab>; items: ExternalListItem[];
    }) => removeTraktItems(account, tab, items),
    retry: false,
    onSuccess: () => setSelected(undefined),
    onError: error => showAppDialog({
      title: 'Trakt removal incomplete', message: error.message, actions: [{label: 'OK'}],
    }),
    onSettled: async (_, __, {account, tab}) => {
      await Promise.all([
        client.invalidateQueries({queryKey: ['external-list', 'connected:trakt', account]}),
        client.invalidateQueries({queryKey: ['external-list-tab', 'connected:trakt', tab.id, account]}),
        client.invalidateQueries({queryKey: ['feed-catalog', 'personal']}),
      ]);
    },
  });
  useEffect(() => {
    setSelected(undefined);
  }, [connectedAccount, activeTab?.id, activeSource.type, searchQuery]);
  useEffect(() => {
    if (!selected) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelected(undefined);
      return true;
    });
    return () => back.remove();
  }, [selected]);

  const toggleItem = (key: string) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const confirmRemoval = () => {
    if (!editable || !activeTab || !connectedAccount || !selectedItems.length || removal.isPending) return;
    const count = selectedItems.length;
    showAppDialog({
      title: 'Remove from ' + activeTab.name + '?',
      message: `Remove ${count} ${count === 1 ? 'title' : 'titles'} from ${activeTab.name} on Trakt (@${connectedAccount})?`,
      variant: 'warning',
      actions: [
        {label: 'Cancel'},
        {label: 'Remove', variant: 'destructive', onPress: () => {
          removal.mutate({account: connectedAccount, tab: activeTab, items: selectedItems});
        }},
      ],
    });
  };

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
        selectionMode={!!selected}
        selected={selected?.has(item.key)}
        onPress={() => {
          if (selected) {
            if (!removal.isPending) toggleItem(item.key);
            return;
          }
          if (attachment) {
            openAttachedInfo(toExternalRouteContext(item), attachment);
          } else {
            setAttachTarget(toExternalRouteContext(item));
          }
        }}
        onLongPress={() => {
          triggerTick();
          if (editable) {
            if (!removal.isPending) toggleItem(item.key);
            return;
          }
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
      {selected && editable ? (
        <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: 14}}>
          <IconAction icon="close" label="Exit selection" onPress={() => setSelected(undefined)}/>
          <AppText role="labelLarge" style={{flex: 1, color: colors.onSurface}}>
            {selectedItems.length} selected
          </AppText>
          {selectedItems.length === 1 && (
            <IconAction icon="dots-vertical" label="Title options" disabled={removal.isPending}
              onPress={() => { setMenuTarget(selectedItems[0]); setSelected(undefined); }}/>
          )}
          <IconAction icon="select-inverse" label="Invert selection" disabled={removal.isPending}
            onPress={() => setSelected(new Set(visibleItems.filter(item => !selected.has(item.key)).map(item => item.key)))}/>
          <IconAction icon="select-all" label={selectedItems.length === visibleItems.length ? 'Deselect all' : 'Select all'}
            disabled={removal.isPending} onPress={() => setSelected(new Set(
              selectedItems.length === visibleItems.length ? [] : visibleItems.map(item => item.key),
            ))}/>
          {removal.isPending ? <LoadingIndicator size={22}/> :
            <IconAction icon="trash-can-outline" danger label="Remove selected titles"
              disabled={!selectedItems.length} onPress={confirmRemoval}/>}
        </View>
      ) : tabs.length > 0 || showSelectButton ? (
        <View style={{alignItems: 'center', flexDirection: 'row', gap: 8, marginBottom: 14}}>
          <ExternalListTabs
            tabs={tabs}
            activeTabId={activeTab?.id}
            hasTrailingAction={showSelectButton}
            onSelectTab={tabId => {
              if (tabId === activeTab?.id) return;
              triggerTick();
              selectTab(tabId);
            }}
          />
          {showSelectButton && (
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Select items"
              disabled={removal.isPending}
              onPress={() => setSelected(new Set())}
              borderRadius={18}
              focusScale={1.08}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHigh,
                borderRadius: 18,
                flexDirection: 'row',
                gap: 6,
                height: isTV ? 44 : 36,
                justifyContent: 'center',
                marginRight: isTV ? 48 : 6,
                opacity: removal.isPending ? 0.4 : 1,
                paddingHorizontal: isTV ? 14 : 0,
                width: isTV ? undefined : 36,
              }}>
              <MaterialCommunityIcons
                name="checkbox-multiple-marked-outline"
                size={19}
                color={colors.primary}
              />
              {isTV ? (
                <AppText role="labelLargeEmphasized" style={{color: colors.primary}}>
                  Select
                </AppText>
              ) : null}
            </TVFocusable>
          )}
        </View>
      ) : null}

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
      ) : isTV ? (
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
      ) : (
        <ScrollView
          style={{flex: 1}}
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: 'center',
            paddingTop: 64,
            paddingHorizontal: 24,
            paddingBottom: 50 + floatingTabBarInset,
          }}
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
          showsVerticalScrollIndicator={false}>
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
        </ScrollView>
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
