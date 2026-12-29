import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {
  feedServiceLabel,
  type FeedCatalogDraft,
} from '../../lib/feed/feedTypes';
import {fetchConnectedList} from '../../lib/library/externalListApi';
import type {
  ExternalListService,
  ExternalListTab,
} from '../../lib/library/externalListTypes';
import {trackers} from '../../lib/tracking/registry';
import {subscribeTrackingStorage} from '../../lib/tracking/storage';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TrackerLogo} from '../tracking/TrackerLogo';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import AddCatalogLibraryView from './AddCatalogLibraryView';
import AddCatalogProviderView from './AddCatalogProviderView';
import {
  SERVICE_TABS,
  buildPersonalRows,
  getPresetsForService,
  personalTabDraft,
  type AddCatalogDbService,
  type AddCatalogTabId,
} from './addCatalogHelpers';

export type {AddCatalogDbService} from './addCatalogHelpers';

interface AddCatalogModalProps {
  visible: boolean;
  canAddContinueWatching?: boolean;
  onSelectDraft: (draft: FeedCatalogDraft) => void;
  onSelectPublicImport: (service: AddCatalogDbService) => void;
  onOpenSocialTracking: () => void;
  onOpenExtensions?: () => void;
  onClose: () => void;
}

const AddCatalogOptionRow = ({
  label,
  subtitle,
  onPress,
  icon = 'chevron-right',
}: {
  label: string;
  subtitle?: string;
  onPress: () => void;
  icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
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
      nextFocusLeft={rowHandle ?? undefined}
      nextFocusRight={rowHandle ?? undefined}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${label}, ${subtitle}` : label}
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
        minHeight: 50,
        paddingHorizontal: 14,
      }}>
      <View style={{flex: 1}}>
        <AppText role="bodyLarge" numberOfLines={1} style={{color: colors.onSurface}}>
          {label}
        </AppText>
        {subtitle ? (
          <AppText
            role="bodySmall"
            numberOfLines={1}
            style={{color: colors.onSurfaceVariant}}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      <MaterialCommunityIcons name={icon} size={20} color={colors.onSurfaceVariant} />
    </TVFocusable>
  );
};

const ServiceTabButton = ({
  tab,
  selected,
  isFirst,
  isLast,
  onPress,
}: {
  tab: (typeof SERVICE_TABS)[number];
  selected: boolean;
  isFirst: boolean;
  isLast: boolean;
  onPress: () => void;
}) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const tabRef = useRef<View | null>(null);
  const [tabHandle, setTabHandle] = useState<number | null>(null);
  const setTabNodeRef = useCallback((node: View | null) => {
    tabRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setTabHandle(prev => (prev === h ? prev : h));
  }, []);

  return (
    <TVFocusable
      ref={setTabNodeRef}
      onLayout={() => {
        if (!isTV) return;
        const h = tabRef.current ? findNodeHandle(tabRef.current) : null;
        setTabHandle(prev => (prev === h ? prev : h));
      }}
      nextFocusLeft={isFirst ? (tabHandle ?? undefined) : undefined}
      nextFocusRight={isLast ? (tabHandle ?? undefined) : undefined}
      accessibilityRole="tab"
      accessibilityState={{selected}}
      accessibilityLabel={tab.label}
      hasTVPreferredFocus={isTV && isFirst}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: selected
          ? colors.secondaryContainer
          : colors.surfaceContainerHighest,
        borderColor: selected ? colors.secondary : colors.outlineVariant,
        borderRadius: 16,
        borderWidth: 1,
        flex: 1,
        height: 44,
        justifyContent: 'center',
      }}>
      {tab.id === 'provider' ? (
        <MaterialCommunityIcons
          name="puzzle-outline"
          size={24}
          color={selected ? colors.onSecondaryContainer : colors.primary}
        />
      ) : (
        <TrackerLogo id={tab.id} size={24} />
      )}
    </TVFocusable>
  );
};

const AddCatalogModal = ({
  visible,
  canAddContinueWatching,
  onSelectDraft,
  onSelectPublicImport,
  onOpenSocialTracking,
  onOpenExtensions,
  onClose,
}: AddCatalogModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();

  const [service, setService] = useState<AddCatalogTabId>('tmdb');
  const [view, setView] = useState<'browse' | 'library'>('browse');
  const [trackingRev, setTrackingRev] = useState(0);
  const [remoteTabs, setRemoteTabs] = useState<
    Partial<Record<ExternalListService, ExternalListTab[]>>
  >({});
  const backRef = useRef<View | null>(null);
  const closeRef = useRef<View | null>(null);
  const [backHandle, setBackHandle] = useState<number | null>(null);
  const [closeHandle, setCloseHandle] = useState<number | null>(null);
  const setBackNodeRef = useCallback((node: View | null) => {
    backRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setBackHandle(prev => (prev === h ? prev : h));
  }, []);
  const setCloseNodeRef = useCallback((node: View | null) => {
    closeRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setCloseHandle(prev => (prev === h ? prev : h));
  }, []);

  useEffect(
    () => subscribeTrackingStorage(() => setTrackingRev(rev => rev + 1)),
    [],
  );

  useEffect(() => {
    if (!visible) return;
    setView('browse');
  }, [visible]);

  const connectedAccount = useMemo(() => {
    if (trackingRev < 0 || service === 'tmdb' || service === 'provider') {
      return undefined;
    }
    return trackers.find(t => t.id === service)?.account();
  }, [service, trackingRev]);

  useEffect(() => {
    if (!visible || service === 'tmdb' || service === 'provider' || !connectedAccount) {
      return;
    }
    const extService = service;
    let cancelled = false;
    fetchConnectedList(extService)
      .then(data => {
        if (!cancelled) {
          setRemoteTabs(prev => ({...prev, [extService]: data.tabs}));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [visible, service, connectedAccount]);

  const presets = useMemo(() => getPresetsForService(service), [service]);
  const personalRows = useMemo(
    () => buildPersonalRows(service, remoteTabs),
    [service, remoteTabs],
  );

  const selectAndCloseDraft = (draft: FeedCatalogDraft) => {
    onClose();
    onSelectDraft(draft);
  };

  const sheetWidth = isTV ? Math.min(screenWidth - 48, 560) : screenWidth;

  const renderRow = (
    key: string,
    label: string,
    subtitle: string | undefined,
    onPress: () => void,
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'] = 'chevron-right',
  ) => (
    <AddCatalogOptionRow
      key={key}
      label={label}
      subtitle={subtitle}
      onPress={onPress}
      icon={icon}
    />
  );

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={() => (view === 'library' ? setView('browse') : onClose())}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.64)',
          flex: 1,
          justifyContent: isTV ? 'center' : 'flex-end',
        }}>
        <Pressable
          focusable={false}
          accessible={false}
          importantForAccessibility="no"
          style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}}
          onPress={onClose}
        />
        <TVFocusGuide
          autoFocus
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: colors.outlineVariant,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderBottomLeftRadius: isTV ? 28 : 0,
            borderBottomRightRadius: isTV ? 28 : 0,
            borderWidth: isTV ? 1 : 0,
            maxHeight: screenHeight * 0.85,
            paddingBottom: isTV ? 24 : 28,
            paddingHorizontal: 20,
            paddingTop: 20,
            width: sheetWidth,
          }}>
          <View
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              gap: 10,
              marginBottom: 14,
            }}>
            {view === 'library' ? (
              <TVFocusable
                ref={setBackNodeRef}
                onLayout={() => {
                  if (!isTV) return;
                  const h = backRef.current ? findNodeHandle(backRef.current) : null;
                  setBackHandle(prev => (prev === h ? prev : h));
                }}
                nextFocusUp={backHandle ?? undefined}
                nextFocusLeft={backHandle ?? undefined}
                accessibilityRole="button"
                accessibilityLabel="Back to catalogs"
                onPress={() => setView('browse')}
                registerScreenFocus={false}
                borderRadius={16}
                focusBorderColor={focusBorderColor}
                style={{
                  alignItems: 'center',
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 16,
                  height: 36,
                  justifyContent: 'center',
                  width: 36,
                }}>
                <MaterialCommunityIcons
                  name="arrow-left"
                  size={20}
                  color={colors.onSurface}
                />
              </TVFocusable>
            ) : null}
            <AppText
              role="titleLargeEmphasized"
              style={{color: colors.onSurface, flex: 1}}>
              {view === 'library' ? 'From Library' : 'Add catalog'}
            </AppText>
            <TVFocusable
              ref={setCloseNodeRef}
              onLayout={() => {
                if (!isTV) return;
                const h = closeRef.current ? findNodeHandle(closeRef.current) : null;
                setCloseHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusUp={closeHandle ?? undefined}
              nextFocusRight={closeHandle ?? undefined}
              nextFocusLeft={
                (view === 'library' ? backHandle : closeHandle) ?? undefined
              }
              accessibilityRole="button"
              accessibilityLabel="Close add catalog"
              onPress={onClose}
              registerScreenFocus={false}
              borderRadius={18}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 18,
                height: 36,
                justifyContent: 'center',
                width: 36,
              }}>
              <MaterialCommunityIcons name="close" size={20} color={colors.onSurface} />
            </TVFocusable>
          </View>

          {view === 'browse' ? (
            <>
              <View style={{flexDirection: 'row', gap: 8, marginBottom: 8}}>
                {SERVICE_TABS.map((tab, index) => (
                  <ServiceTabButton
                    key={tab.id}
                    tab={tab}
                    selected={service === tab.id}
                    isFirst={index === 0}
                    isLast={index === SERVICE_TABS.length - 1}
                    onPress={() => setService(tab.id)}
                  />
                ))}
              </View>
              <AppText
                role="labelLargeEmphasized"
                style={{color: colors.primary, marginBottom: 10}}>
                {service === 'provider'
                  ? 'Installed Providers'
                  : feedServiceLabel(service)}
              </AppText>
            </>
          ) : null}

          <ScrollView
            focusable={false}
            accessible={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{gap: 14, paddingBottom: 8}}>
            {view === 'browse' && canAddContinueWatching
              ? renderRow(
                  'continue-watching',
                  'Continue Watching',
                  'Pick up where you left off',
                  () => selectAndCloseDraft({
                    name: 'Continue Watching',
                    service: 'library',
                    source: {kind: 'library-continue-watching'},
                  }),
                  'play-circle-outline',
                )
              : null}
            {view === 'library' ? (
              <AddCatalogLibraryView onSelectDraft={selectAndCloseDraft} />
            ) : service === 'provider' ? (
              <AddCatalogProviderView
                onSelectDraft={selectAndCloseDraft}
                onOpenExtensions={
                  onOpenExtensions
                    ? () => {
                        onClose();
                        onOpenExtensions();
                      }
                    : undefined
                }
              />
            ) : (
              <>
                <View style={{gap: 8}}>
                  <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                    Discover
                  </AppText>
                  {presets.map(preset =>
                    renderRow(preset.key, preset.title, preset.subtitle, () =>
                      selectAndCloseDraft(preset.draft),
                    ),
                  )}
                </View>

                {service !== 'tmdb' ? (
                  <View style={{gap: 8}}>
                    <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                      My Lists
                    </AppText>
                    {connectedAccount && service === 'anilist' ? renderRow(
                      'anilist-sequels',
                      'My Sequels',
                      'Follow-ups to anime you’ve started or finished',
                      () => selectAndCloseDraft({
                        name: 'My Sequels',
                        service: 'anilist',
                        source: {kind: 'anilist-sequels'},
                      }),
                    ) : null}
                    {connectedAccount ? (
                      personalRows.map(tab =>
                        renderRow(
                          `my-${tab.id}`,
                          tab.name,
                          tab.count !== undefined
                            ? `${tab.count} titles · @${connectedAccount}`
                            : `@${connectedAccount}`,
                          () => selectAndCloseDraft(personalTabDraft(service, tab)),
                        ),
                      )
                    ) : (
                      renderRow(
                        `connect-${service}`,
                        `Connect ${feedServiceLabel(service)}`,
                        'Sign in under Social & Tracking to add personal lists',
                        () => {
                          onClose();
                          onOpenSocialTracking();
                        },
                        'account-plus-outline',
                      )
                    )}
                  </View>
                ) : null}

                <View style={{gap: 8}}>
                  <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                    Other
                  </AppText>
                  {renderRow(
                    'public-list',
                    'Import public list',
                    service === 'tmdb'
                      ? 'Add a public TMDB list URL or ID'
                      : `Add a public ${feedServiceLabel(service)} list or user profile`,
                    () => {
                      onClose();
                      onSelectPublicImport(service);
                    },
                    'playlist-plus',
                  )}
                  {renderRow(
                    'from-library',
                    'From Library',
                    'Use a Library category or imported list',
                    () => setView('library'),
                    'bookmark-outline',
                  )}
                </View>
              </>
            )}
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default AddCatalogModal;
