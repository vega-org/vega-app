import {MaterialCommunityIcons} from '@expo/vector-icons';
import React from 'react';
import {ScrollView, View} from 'react-native';
import Text from '../../../components/ui/Text';
import {TVFocusable, TVFocusGuide} from '../../../components/tv';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import {getProviderSourceDisplayName} from '../../../lib/providers/providerSources';
import type {ProviderSource} from '../../../lib/storage/extensionStorage';
import {isLocalFileSourceUrl} from '../../../lib/services/localProviderBundle';
import {sourceTokenStorage} from '../../../lib/storage/sourceTokenStorage';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface SourcePickerModalProps {
  visible: boolean;
  sources: ProviderSource[];
  selectedAuthors: string[];
  onDismiss: () => void;
  onApplySelection: (selectedAuthors: string[]) => void | Promise<void>;
  onRemoveSource: (author: string) => Promise<void>;
}

export const SourcePickerModal: React.FC<SourcePickerModalProps> = ({
  visible,
  sources,
  selectedAuthors,
  onDismiss,
  onApplySelection,
  onRemoveSource,
}) => {
  const colors = useM3Colors();
  const [target, setTarget] = React.useState<string>();
  const [removing, setRemoving] = React.useState(false);
  const busy = React.useRef(false);
  const [error, setError] = React.useState('');
  const [draftSelected, setDraftSelected] = React.useState<string[]>(
    () => selectedAuthors,
  );

  React.useEffect(() => {
    if (visible) {
      setDraftSelected(selectedAuthors);
    } else {
      setTarget(undefined);
      setError('');
    }
    // Reset local draft only when the dialog opens or closes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const sourcesKey = sources.map(s => s.author).join('\0');
  React.useEffect(() => {
    const validAuthors = new Set(sources.map(s => s.author));
    setDraftSelected(prev => {
      const hadItems = prev.length > 0;
      const filtered = prev.filter(author => validAuthors.has(author));
      if (hadItems && filtered.length === 0 && selectedAuthors.length > 0) {
        return selectedAuthors;
      }
      return filtered.length === prev.length ? prev : filtered;
    });
    // Prune removed authors when the available source list changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey]);

  const cancel = () => {
    if (busy.current) return;
    if (target) {
      setTarget(undefined);
      setError('');
    } else {
      onDismiss();
    }
  };

  const remove = async () => {
    if (!target || busy.current) return;
    busy.current = true;
    setRemoving(true);
    try {
      await onRemoveSource(target);
      setTarget(undefined);
      setError('');
    } catch {
      setError('Could not finish removing this source. Try again.');
    } finally {
      busy.current = false;
      setRemoving(false);
    }
  };

  const toggleSource = (author: string) => {
    setDraftSelected(prev =>
      prev.includes(author)
        ? prev.filter(item => item !== author)
        : [...prev, author],
    );
  };

  const targetSource = target
    ? sources.find(source => source.author === target)
    : undefined;
  const targetDisplayName = targetSource
    ? getProviderSourceDisplayName(targetSource)
    : target;
  const preferredFocusIndex = Math.max(
    0,
    sources.findIndex(source => selectedAuthors.includes(source.author)),
  );

  return (
    <MaterialDialogSurface
      visible={visible}
      onDismiss={cancel}
      style={{maxHeight: 560}}>
      {target ? (
        <View>
          <Text role="titleLarge" style={{color: colors.onSurface}}>
            Remove source?
          </Text>
          <Text className="my-4" style={{color: colors.onSurfaceVariant}}>
            Remove {targetDisplayName} and its installed providers?
          </Text>
          {error ? (
            <Text accessibilityRole="alert" style={{color: colors.error}}>
              {error}
            </Text>
          ) : null}
          <View className="flex-row justify-end gap-3">
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancel removal"
              onPress={cancel}
              style={{padding: 12}}>
              <Text style={{color: colors.primary}}>Cancel</Text>
            </TVFocusable>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Confirm removal"
              disabled={removing}
              onPress={remove}
              style={{padding: 12}}>
              <Text style={{color: colors.error}}>
                {removing ? 'Removing…' : 'Remove'}
              </Text>
            </TVFocusable>
          </View>
        </View>
      ) : (
        <TVFocusGuide autoFocus={true} trapFocusRight={true}>
          <View className="mb-3 flex-row items-center justify-between">
            <View className="mr-2 flex-1">
              <Text
                className="text-lg font-semibold"
                style={{color: colors.onSurface}}>
                Provider sources
              </Text>
              <Text
                className="mt-1 text-xs"
                style={{color: colors.onSurfaceVariant}}>
                {draftSelected.length} of {sources.length} selected
              </Text>
            </View>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Close source picker"
              onPress={cancel}
              borderRadius={14}
              focusScale={1.1}
              style={{
                height: 40,
                width: 40,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 14,
              }}>
              <MaterialCommunityIcons
                name="close"
                size={24}
                color={colors.onSurfaceVariant}
              />
            </TVFocusable>
          </View>

          <ScrollView
            focusable={false}
            accessible={false}
            nestedScrollEnabled
            style={{maxHeight: 340}}>
            {sources.map((source, index) => {
              const displayName = getProviderSourceDisplayName(source);
              const isSelected = draftSelected.includes(source.author);
              return (
                <View
                  key={source.author}
                  className="mb-2 flex-row items-center border px-3 py-3"
                  style={{
                    backgroundColor: colors.surfaceContainerHighest,
                    borderColor: isSelected
                      ? colors.primary
                      : colors.outlineVariant,
                    borderRadius: 16,
                    borderWidth: isSelected ? 2 : 1,
                  }}>
                  <TVFocusable
                    hasTVPreferredFocus={index === preferredFocusIndex}
                    accessibilityRole="checkbox"
                    accessibilityState={{checked: isSelected}}
                    accessibilityLabel={`${
                      isSelected ? 'Deselect' : 'Select'
                    } ${displayName} source`}
                    onPress={() => toggleSource(source.author)}
                    borderRadius={12}
                    focusScale={1.02}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingRight: 8,
                      padding: 4,
                    }}>
                    <MaterialCommunityIcons
                      name={
                        isSelected
                          ? 'checkbox-marked'
                          : 'checkbox-blank-outline'
                      }
                      size={22}
                      color={
                        isSelected ? colors.primary : colors.onSurfaceVariant
                      }
                      style={{marginRight: 10}}
                    />
                    <View className="flex-1">
                      <View className="flex-row items-center gap-1">
                        <Text
                          className="font-semibold"
                          style={{color: colors.onSurface, flexShrink: 1}}
                          numberOfLines={1}>
                          {displayName}
                        </Text>
                        {isLocalFileSourceUrl(source.url) && (
                          <MaterialCommunityIcons
                            name="file-code-outline"
                            size={14}
                            color={colors.onSurfaceVariant}
                            accessibilityLabel="Local file source"
                          />
                        )}
                        {sourceTokenStorage.has(source.author) && (
                          <MaterialCommunityIcons
                            name="lock"
                            size={14}
                            color={colors.onSurfaceVariant}
                            accessibilityLabel="Private source"
                          />
                        )}
                      </View>
                      <Text
                        className="mt-1 text-xs"
                        style={{color: colors.onSurfaceVariant}}
                        numberOfLines={1}>
                        {isLocalFileSourceUrl(source.url)
                          ? 'Local JSON file (offline)'
                          : source.url}
                      </Text>
                    </View>
                  </TVFocusable>
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${displayName} source`}
                    onPress={() => setTarget(source.author)}
                    borderRadius={14}
                    focusScale={1.1}
                    style={{
                      height: 40,
                      width: 40,
                      marginLeft: 12,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: colors.errorContainer,
                      borderRadius: 14,
                    }}>
                    <MaterialCommunityIcons
                      name="trash-can-outline"
                      size={20}
                      color={colors.onErrorContainer}
                    />
                  </TVFocusable>
                </View>
              );
            })}
          </ScrollView>

          <View className="mt-4 flex-row gap-2">
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Cancel source selection"
              onPress={cancel}
              borderRadius={16}
              focusScale={1.04}
              style={{
                height: 44,
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderRadius: 16,
              }}>
              <Text className="font-medium" style={{color: colors.onSurface}}>
                Cancel
              </Text>
            </TVFocusable>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Apply source selection"
              onPress={() => {
                const selectedSet = new Set(draftSelected);
                const orderedSelected = sources
                  .filter(source => selectedSet.has(source.author))
                  .map(source => source.author);
                onApplySelection(orderedSelected);
              }}
              borderRadius={16}
              focusScale={1.04}
              style={{
                height: 44,
                flex: 1,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.primary,
                borderRadius: 16,
              }}>
              <Text
                className="font-medium"
                style={{color: colors.onPrimary || colors.onSurface}}>
                Done
              </Text>
            </TVFocusable>
          </View>
        </TVFocusGuide>
      )}
    </MaterialDialogSurface>
  );
};
