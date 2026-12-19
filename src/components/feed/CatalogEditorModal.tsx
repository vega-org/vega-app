import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
  findNodeHandle,
} from 'react-native';
import {
  feedServiceLabel,
  normalizeFeedFilters,
  type FeedCatalog,
  type FeedCatalogDraft,
  type FeedCatalogFilters,
  type FeedCatalogSource,
  type FeedService,
} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import TVTextField from '../tv/TVTextField';
import AppText from '../ui/Text';
import type {AddCatalogDbService} from './addCatalogHelpers';
import CatalogFilterControls from './CatalogFilterControls';
import CatalogPublicImportSection, {
  resolvePublicCatalogDraft,
} from './CatalogPublicImportSection';
import {FeedServiceBadge} from './FeedServiceBadge';

interface CatalogEditorModalProps {
  visible: boolean;
  editingCatalog?: FeedCatalog;
  draft?: FeedCatalogDraft;
  publicImportService?: AddCatalogDbService;
  onSaveEdit: (
    catalogId: string,
    patch: {name: string; filters?: FeedCatalogFilters},
  ) => void;
  onSaveNew: (draft: FeedCatalogDraft) => void;
  onClose: () => void;
}

const CatalogEditorModal = ({
  visible,
  editingCatalog,
  draft,
  publicImportService,
  onSaveEdit,
  onSaveNew,
  onClose,
}: CatalogEditorModalProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {width: screenWidth, height: screenHeight} = useWindowDimensions();

  const [name, setName] = useState('');
  const [nameTouched, setNameTouched] = useState(false);
  const [filters, setFilters] = useState<FeedCatalogFilters>({});
  const [publicInput, setPublicInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const closeRef = useRef<View | null>(null);
  const cancelRef = useRef<View | null>(null);
  const saveRef = useRef<View | null>(null);
  const [closeHandle, setCloseHandle] = useState<number | null>(null);
  const [cancelHandle, setCancelHandle] = useState<number | null>(null);
  const [saveHandle, setSaveHandle] = useState<number | null>(null);

  const setCloseNodeRef = useCallback((node: View | null) => {
    closeRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setCloseHandle(prev => (prev === h ? prev : h));
  }, []);
  const setCancelNodeRef = useCallback((node: View | null) => {
    cancelRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setCancelHandle(prev => (prev === h ? prev : h));
  }, []);
  const setSaveNodeRef = useCallback((node: View | null) => {
    saveRef.current = node;
    if (!isTV) return;
    const h = node ? findNodeHandle(node) : null;
    setSaveHandle(prev => (prev === h ? prev : h));
  }, []);

  useEffect(() => {
    if (!visible) return;
    setError('');
    setBusy(false);
    setPublicInput('');
    setNameTouched(false);
    if (editingCatalog) {
      setName(editingCatalog.name);
      setFilters(editingCatalog.filters ?? {});
    } else if (draft) {
      setName(draft.name);
      setFilters(draft.filters ?? {});
    } else if (publicImportService) {
      setName('');
      setFilters({});
    }
  }, [visible, editingCatalog, draft, publicImportService]);

  const activeService: FeedService | undefined =
    editingCatalog?.service ?? draft?.service ?? publicImportService;
  const activeSource: FeedCatalogSource | undefined =
    editingCatalog?.source ?? draft?.source;

  if (!activeService) return null;

  const isPublicImport = Boolean(publicImportService && !editingCatalog && !draft);
  const dialogWidth = Math.min(screenWidth - 28, isTV ? 580 : 440);

  const handleSave = () => {
    if (busy) return;
    setError('');

    if (editingCatalog) {
      const trimmed = name.trim();
      if (!trimmed) {
        setError('Enter a catalog name.');
        return;
      }
      onSaveEdit(editingCatalog.id, {
        name: trimmed,
        filters: normalizeFeedFilters(filters),
      });
      onClose();
      return;
    }

    if (draft) {
      const trimmed = name.trim();
      if (!trimmed) {
        setError('Enter a catalog name.');
        return;
      }
      onSaveNew({
        ...draft,
        name: trimmed,
        filters: normalizeFeedFilters(filters),
      });
      onClose();
      return;
    }

    if (!publicImportService) return;
    const raw = publicInput.trim();
    if (!raw) {
      setError('Enter a public list URL, ID or username.');
      return;
    }

    setBusy(true);
    resolvePublicCatalogDraft(publicImportService, raw, name)
      .then(resolved => {
        onSaveNew(resolved);
        onClose();
      })
      .catch(err => {
        setError(err instanceof Error ? err.message : 'Could not load public list.');
      })
      .then(() => {
        setBusy(false);
      });
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={onClose}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.66)',
          flex: 1,
          justifyContent: 'center',
          paddingHorizontal: 14,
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
            borderRadius: 28,
            borderWidth: isTV ? 1 : 0,
            maxHeight: screenHeight * 0.86,
            padding: 20,
            width: dialogWidth,
          }}>
          <View
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              gap: 10,
              marginBottom: 14,
            }}>
            <FeedServiceBadge
              service={activeService}
              catalog={editingCatalog ?? draft}
              size={22}
            />
            <AppText
              role="titleLargeEmphasized"
              numberOfLines={1}
              style={{color: colors.onSurface, flex: 1}}>
              {editingCatalog
                ? 'Edit catalog'
                : isPublicImport
                  ? `Import ${feedServiceLabel(activeService)} list`
                  : 'Customize catalog'}
            </AppText>
            <TVFocusable
              ref={setCloseNodeRef}
              onLayout={() => {
                if (!isTV) return;
                const h = closeRef.current ? findNodeHandle(closeRef.current) : null;
                setCloseHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusUp={closeHandle ?? undefined}
              nextFocusLeft={closeHandle ?? undefined}
              nextFocusRight={closeHandle ?? undefined}
              accessibilityRole="button"
              accessibilityLabel="Close editor"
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

          <ScrollView
            focusable={false}
            accessible={false}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{gap: 14, paddingBottom: 8}}>
            {isPublicImport && publicImportService ? (
              <CatalogPublicImportSection
                service={publicImportService}
                value={publicInput}
                busy={busy}
                canAutoFillName={!nameTouched && !name.trim()}
                onChangeText={setPublicInput}
                onAutoFillName={setName}
                onBusyChange={setBusy}
                onError={setError}
              />
            ) : null}

            <View style={{gap: 8}}>
              <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
                Catalog name
              </AppText>
              <TVTextField
                accessibilityLabel="Catalog name"
                focusBorderColor={focusBorderColor}
                placeholder={isPublicImport ? 'Optional custom name' : 'Enter catalog name'}
                placeholderTextColor={colors.onSurfaceVariant}
                value={name}
                onChangeText={value => {
                  setNameTouched(true);
                  setName(value);
                }}
                style={{
                  backgroundColor: colors.surfaceContainerHighest,
                  borderColor: colors.outlineVariant,
                  borderRadius: 14,
                  borderWidth: 1,
                  color: colors.onSurface,
                  fontSize: 15,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                }}
              />
            </View>

            {activeSource ? (
              <CatalogFilterControls
                service={activeService}
                source={activeSource}
                filters={filters}
                onChange={setFilters}
              />
            ) : null}

            {error ? (
              <AppText role="bodySmall" style={{color: colors.error}}>
                {error}
              </AppText>
            ) : null}
          </ScrollView>

          <View
            style={{
              flexDirection: 'row',
              gap: 10,
              justifyContent: 'flex-end',
              marginTop: 14,
            }}>
            <TVFocusable
              ref={setCancelNodeRef}
              onLayout={() => {
                if (!isTV) return;
                const h = cancelRef.current ? findNodeHandle(cancelRef.current) : null;
                setCancelHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusDown={cancelHandle ?? undefined}
              nextFocusLeft={cancelHandle ?? undefined}
              nextFocusRight={saveHandle ?? undefined}
              accessibilityRole="button"
              accessibilityLabel="Cancel editing catalog"
              onPress={onClose}
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 16,
                paddingHorizontal: 18,
                paddingVertical: 11,
              }}>
              <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                Cancel
              </AppText>
            </TVFocusable>
            <TVFocusable
              ref={setSaveNodeRef}
              onLayout={() => {
                if (!isTV) return;
                const h = saveRef.current ? findNodeHandle(saveRef.current) : null;
                setSaveHandle(prev => (prev === h ? prev : h));
              }}
              nextFocusDown={saveHandle ?? undefined}
              nextFocusRight={saveHandle ?? undefined}
              nextFocusLeft={cancelHandle ?? undefined}
              accessibilityRole="button"
              accessibilityLabel={editingCatalog ? 'Save catalog' : 'Add to Feed'}
              hasTVPreferredFocus={isTV}
              onPress={handleSave}
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.primary,
                borderRadius: 16,
                flexDirection: 'row',
                gap: 8,
                paddingHorizontal: 20,
                paddingVertical: 11,
              }}>
              {busy ? (
                <ActivityIndicator size="small" color={colors.onPrimary} />
              ) : null}
              <AppText role="labelLargeEmphasized" style={{color: colors.onPrimary}}>
                {editingCatalog ? 'Save' : 'Add catalog'}
              </AppText>
            </TVFocusable>
          </View>
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default CatalogEditorModal;
