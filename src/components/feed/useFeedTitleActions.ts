import {useCallback, useMemo, useState} from 'react';
import ReactNativeHapticFeedback, {
  HapticFeedbackTypes,
} from 'react-native-haptic-feedback';
import type {FeedItem} from '../../lib/feed/feedTypes';
import {externalContent} from '../../lib/library/externalContent';
import type {Content} from '../../lib/tracking/types';
import {
  canonicalAttachmentKeys,
  resolveExternalAttachment,
  toExternalRouteContext,
  type ExternalItemAttachment,
  type ExternalListItem,
  type ExternalListRouteContext,
} from '../../lib/library/externalListTypes';
import {localContentId} from '../../lib/localContent/library';
import {settingsStorage} from '../../lib/storage';
import type {WatchListItem} from '../../lib/storage/WatchListStorage';
import useContentStore from '../../lib/zustand/contentStore';
import useExternalListStore, {
  linkExternalItemToTracker,
} from '../../lib/zustand/externalListStore';
import useLocalContentStore from '../../lib/zustand/localContentStore';

type FeedNavigator = {
  navigate: (screen: any, params?: any) => void;
};

function defaultExternalSubtitle(item: ExternalListItem): string | undefined {
  if (item.year && item.rating) return `${item.year} · ★ ${item.rating.toFixed(1)}`;
  if (item.year) return String(item.year);
  if (item.rating) return `★ ${item.rating.toFixed(1)}`;
  if (item.status) return item.status;
  return undefined;
}

export function useFeedTitleActions(navigation: FeedNavigator) {
  const attachments = useExternalListStore(state => state.attachments);
  const attachItem = useExternalListStore(state => state.attachItem);
  const detachItem = useExternalListStore(state => state.detachItem);
  const installedProviders = useContentStore(state => state.installedProviders);
  const localTitles = useLocalContentStore(state => state.titles);

  const [attachTarget, setAttachTarget] = useState<ExternalListRouteContext>();
  const [menuTarget, setMenuTarget] = useState<ExternalListItem>();
  const [saveDialogItem, setSaveDialogItem] = useState<{
    item: WatchListItem;
    content?: Content;
  }>();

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

  const triggerTick = useCallback(() => {
    if (settingsStorage.isHapticFeedbackEnabled()) {
      ReactNativeHapticFeedback.trigger(HapticFeedbackTypes.effectTick, {
        enableVibrateFallback: true,
        ignoreAndroidSystemSettings: false,
      });
    }
  }, []);

  const resolveValidAttachment = useCallback(
    (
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
    },
    [attachments, installedProviderNames, localTitleIds],
  );

  const openAttachedInfo = useCallback(
    (item: ExternalListRouteContext, attachment: ExternalItemAttachment) => {
      navigation.navigate('Info', {
        link: attachment.link,
        provider: attachment.provider,
        poster: attachment.poster || item.poster,
        externalItem: item,
      });
    },
    [navigation],
  );

  const getCardDisplay = useCallback(
    (
      feedItem: FeedItem,
    ): {
      title: string;
      poster?: string;
      subtitle?: string;
      borderRadius?: number;
      cornerTag?: string;
    } => {
      if (feedItem.kind === 'library' || feedItem.kind === 'provider') {
        const providerName =
          feedItem.provider === 'local'
            ? 'Local'
            : installedProviderNames.get(feedItem.provider) || feedItem.provider;
        return {
          title: feedItem.title,
          poster: feedItem.poster,
          subtitle: feedItem.subtitle || providerName,
          ...(feedItem.kind === 'provider'
            ? {
                borderRadius: feedItem.borderRadius,
                cornerTag: feedItem.cornerTag,
              }
            : {}),
        };
      }
      const {providerLabel} = resolveValidAttachment(feedItem.item);
      return {
        title: feedItem.item.title,
        poster: feedItem.item.poster,
        subtitle: providerLabel || defaultExternalSubtitle(feedItem.item),
      };
    },
    [installedProviderNames, resolveValidAttachment],
  );

  const handleItemPress = useCallback(
    (feedItem: FeedItem) => {
      if (feedItem.kind === 'library' || feedItem.kind === 'provider') {
        navigation.navigate('Info', {
          link: feedItem.link,
          provider: feedItem.provider,
          poster: feedItem.poster,
        });
        return;
      }
      const routeItem = toExternalRouteContext(feedItem.item);
      const {attachment} = resolveValidAttachment(routeItem);
      if (attachment) {
        openAttachedInfo(routeItem, attachment);
      } else {
        const {link, provider} = externalContent(feedItem.item);
        navigation.navigate('Info', {
          link,
          provider,
          poster: routeItem.poster,
          externalItem: routeItem,
        });
      }
    },
    [navigation, openAttachedInfo, resolveValidAttachment],
  );

  const handleItemMenu = useCallback(
    (feedItem: FeedItem) => {
      triggerTick();
      if (feedItem.kind === 'library' || feedItem.kind === 'provider') {
        const item = {
          title: feedItem.title,
          poster: feedItem.poster || '',
          link: feedItem.link,
          provider: feedItem.provider,
        };
        setSaveDialogItem({
          item,
          content: feedItem.kind === 'provider' && feedItem.heroItem
            ? {...externalContent(feedItem.heroItem), ...item} : undefined,
        });
        return;
      }
      setMenuTarget(feedItem.item);
    },
    [triggerTick],
  );

  const activeAttachmentInfo = attachTarget
    ? resolveValidAttachment(attachTarget)
    : {};
  const menuAttachmentInfo = menuTarget
    ? resolveValidAttachment(menuTarget)
    : {};

  return {
    getCardDisplay,
    handleItemPress,
    handleItemMenu,
    modalProps: {
      attachTarget,
      attachAttachment: activeAttachmentInfo.attachment,
      menuTarget,
      menuAttachment: menuAttachmentInfo.attachment,
      menuProviderLabel: menuAttachmentInfo.providerLabel,
      saveDialogItem,
      onCloseAttach: () => setAttachTarget(undefined),
      onImportLocalFolder: (target: ExternalListRouteContext) => {
        setAttachTarget(undefined);
        navigation.navigate('LocalContent', {attachExternalItem: target});
      },
      onAttach: (draft: Omit<ExternalItemAttachment, 'attachedAt'>) => {
        if (!attachTarget) return;
        attachItem(attachTarget.key, {...draft, imported: attachTarget}, canonicalAttachmentKeys(attachTarget));
        linkExternalItemToTracker(attachTarget, draft);
        const nextTarget = attachTarget;
        setAttachTarget(undefined);
        openAttachedInfo(nextTarget, {...draft, attachedAt: Date.now()});
      },
      onCloseMenu: () => setMenuTarget(undefined),
      onChangeSource: () => {
        if (!menuTarget) return;
        setAttachTarget(toExternalRouteContext(menuTarget));
      },
      onOpenTitle: () => {
        if (!menuTarget || !menuAttachmentInfo.attachment) return;
        openAttachedInfo(
          toExternalRouteContext(menuTarget),
          menuAttachmentInfo.attachment,
        );
      },
      onSaveToLibrary: () => {
        if (!menuTarget) return;
        const content = externalContent(menuTarget);
        const {attachment} = menuAttachmentInfo;
        const item: WatchListItem = {
          title: menuTarget.title,
          poster: attachment?.poster || menuTarget.poster || '',
          link: attachment?.link ?? content.link,
          provider: attachment?.provider ?? content.provider,
          ...(!attachment && {externalItem: toExternalRouteContext(menuTarget)}),
        };
        setSaveDialogItem({item, content: {
          ...content, link: item.link,
          provider: attachment?.provider ?? menuTarget.providerValue ?? content.provider,
        }});
      },
      onRemoveAttachment: () => {
        if (!menuTarget) return;
        detachItem(menuTarget.key, canonicalAttachmentKeys(menuTarget));
      },
      onCloseSaveDialog: () => setSaveDialogItem(undefined),
    },
  };
}
