import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useQueryClient} from '@tanstack/react-query';
import React, {useEffect, useState} from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import {previewAndResolveImport} from '../../lib/library/externalListApi';
import {detectServiceFromInput} from '../../lib/library/externalListParser';
import {
  librarySourceKey,
  type ExternalListService,
  type ImportedListConfig,
} from '../../lib/library/externalListTypes';
import useExternalListStore from '../../lib/zustand/externalListStore';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {readableOnColor} from '../../theme/seeds';
import {TrackerLogo} from '../tracking/TrackerLogo';
import {TVFocusable, TVFocusGuide} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

interface ImportExternalListDialogProps {
  visible: boolean;
  onClose: () => void;
  onImported: (config: ImportedListConfig) => void;
}

const SERVICES: ReadonlyArray<{
  id: ExternalListService;
  label: string;
  hint: string;
  placeholder: string;
}> = [
  {
    id: 'trakt',
    label: 'Trakt',
    hint: 'Paste a Trakt list URL (trakt.tv/users/.../lists/... or trakt.tv/lists/...) or a public username.',
    placeholder: 'Trakt list URL or username',
  },
  {
    id: 'myanimelist',
    label: 'MyAnimeList',
    hint: 'Paste a MyAnimeList profile/animelist URL or a public username.',
    placeholder: 'MAL animelist URL or username',
  },
  {
    id: 'anilist',
    label: 'AniList',
    hint: 'Paste an AniList user/animelist URL or a public username.',
    placeholder: 'AniList user URL or username',
  },
];

const ImportExternalListDialog = ({
  visible,
  onClose,
  onImported,
}: ImportExternalListDialogProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const queryClient = useQueryClient();
  const addImportedList = useExternalListStore(state => state.addImportedList);
  const {width: screenWidth} = useWindowDimensions();

  const [service, setService] = useState<ExternalListService>('trakt');
  const [input, setInput] = useState('');
  const [customName, setCustomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    if (!visible) return;
    setService('trakt');
    setInput('');
    setCustomName('');
    setError('');
    setLoading(false);
  }, [visible]);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      event => setKeyboardHeight(event.endCoordinates.height),
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0),
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const handleInputChange = (value: string) => {
    setInput(value);
    if (error) setError('');
    const detected = detectServiceFromInput(value);
    if (detected) {
      setService(detected);
    }
  };

  const handleSubmit = () => {
    if (loading || !input.trim()) return;
    Keyboard.dismiss();
    setLoading(true);
    setError('');
    previewAndResolveImport(service, input, customName)
      .then(({configDraft, initialData}) => {
        const created = addImportedList(configDraft);
        queryClient.setQueryData(
          ['external-list', librarySourceKey({type: 'imported', id: created.id})],
          initialData,
        );
        onImported(created);
      })
      .catch(reason => {
        setError(reason instanceof Error ? reason.message : 'Failed to import list.');
      })
      .finally(() => {
        setLoading(false);
      });
  };

  const activeServiceMeta = SERVICES.find(item => item.id === service) ?? SERVICES[0];
  const dialogWidth = Math.min(screenWidth - 32, isTV ? 560 : 420);
  const canImport = !loading && input.trim().length > 0;

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent
      onRequestClose={() => {
        if (!loading) onClose();
      }}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.62)',
          flex: 1,
          justifyContent: 'center',
          paddingBottom: Platform.OS === 'android' ? keyboardHeight : 0,
          paddingHorizontal: 16,
        }}>
        <Pressable
          focusable={false}
          accessible={false}
          importantForAccessibility="no"
          style={{position: 'absolute', top: 0, bottom: 0, left: 0, right: 0}}
          onPress={() => {
            if (keyboardHeight > 0) {
              Keyboard.dismiss();
            } else if (!loading) {
              onClose();
            }
          }}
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
            padding: isTV ? 26 : 22,
            width: dialogWidth,
            gap: 14,
          }}>
          <View
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              justifyContent: 'space-between',
            }}>
            <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
              Import public list
            </AppText>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Close"
              disabled={loading}
              onPress={onClose}
              registerScreenFocus={false}
              borderRadius={18}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                height: 36,
                justifyContent: 'center',
                opacity: loading ? 0.45 : 1,
                width: 36,
              }}>
              <MaterialCommunityIcons
                name="close"
                size={22}
                color={colors.onSurfaceVariant}
              />
            </TVFocusable>
          </View>

          <View style={{flexDirection: 'row', gap: 8}}>
            {SERVICES.map(item => {
              const selected = item.id === service;
              return (
                <TVFocusable
                  key={item.id}
                  accessibilityRole="tab"
                  accessibilityState={{selected}}
                  accessibilityLabel={item.label}
                  disabled={loading}
                  onPress={() => {
                    setService(item.id);
                    if (error) setError('');
                  }}
                  registerScreenFocus={false}
                  borderRadius={16}
                  focusScale={1.04}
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
                    paddingHorizontal: 8,
                  }}>
                  <TrackerLogo id={item.id} size={24} />
                </TVFocusable>
              );
            })}
          </View>

          <TextInput
            accessibilityLabel="List URL or username"
            value={input}
            onChangeText={handleInputChange}
            placeholder={activeServiceMeta.placeholder}
            placeholderTextColor={colors.onSurfaceVariant}
            autoCapitalize="none"
            autoCorrect={false}
            editable={!loading}
            autoFocus={!isTV}
            returnKeyType="next"
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              borderColor: colors.outlineVariant,
              borderRadius: 16,
              borderWidth: 1,
              color: colors.onSurface,
              fontSize: 15,
              height: isTV ? 54 : 50,
              paddingHorizontal: 14,
            }}
          />

          <TextInput
            accessibilityLabel="Custom list name"
            value={customName}
            onChangeText={setCustomName}
            placeholder="Display name (optional)"
            placeholderTextColor={colors.onSurfaceVariant}
            editable={!loading}
            maxLength={60}
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            style={{
              backgroundColor: colors.surfaceContainerHighest,
              borderColor: colors.outlineVariant,
              borderRadius: 16,
              borderWidth: 1,
              color: colors.onSurface,
              fontSize: 15,
              height: isTV ? 54 : 50,
              paddingHorizontal: 14,
            }}
          />

          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            {activeServiceMeta.hint}
          </AppText>

          {error ? (
            <AppText role="bodySmall" style={{color: colors.error}}>
              {error}
            </AppText>
          ) : null}

          <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              disabled={loading}
              onPress={onClose}
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1.04}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 16,
                flex: 1,
                height: isTV ? 52 : 48,
                justifyContent: 'center',
                opacity: loading ? 0.45 : 1,
              }}>
              <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
                Cancel
              </AppText>
            </TVFocusable>

            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Import"
              disabled={!canImport}
              onPress={handleSubmit}
              registerScreenFocus={false}
              borderRadius={16}
              focusScale={1.04}
              focusBorderColor={focusBorderColor}
              style={{
                alignItems: 'center',
                backgroundColor: colors.primary,
                borderRadius: 16,
                flex: 1.4,
                flexDirection: 'row',
                gap: 8,
                height: isTV ? 52 : 48,
                justifyContent: 'center',
                opacity: canImport ? 1 : 0.45,
              }}>
              {loading ? (
                <LoadingIndicator size={20} color={readableOnColor(colors.primary)} />
              ) : null}
              <AppText
                role="labelLargeEmphasized"
                style={{color: readableOnColor(colors.primary)}}>
                {loading ? 'Importing…' : 'Import'}
              </AppText>
            </TVFocusable>
          </View>
        </TVFocusGuide>
      </View>
    </Modal>
  );
};

export default ImportExternalListDialog;
