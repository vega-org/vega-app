import {MaterialCommunityIcons} from '@expo/vector-icons';
import React from 'react';
import {ScrollView, View} from 'react-native';
import Text from '../../../components/ui/Text';
import {TVFocusable, TVFocusGuide} from '../../../components/tv';
import MaterialDialogSurface from '../../../components/ui/MaterialDialogSurface';
import type {ProviderSource} from '../../../lib/storage/extensionStorage';
import {isLocalFileSourceUrl} from '../../../lib/services/localProviderBundle';
import {sourceTokenStorage} from '../../../lib/storage/sourceTokenStorage';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface SourcePickerModalProps {
  visible: boolean;
  sources: ProviderSource[];
  defaultSource?: ProviderSource;
  onDismiss: () => void;
  onSelectSource: (source: ProviderSource) => void;
  onRemoveSource: (author: string) => Promise<void>;
}

export const SourcePickerModal: React.FC<SourcePickerModalProps> = ({
  visible,
  sources,
  defaultSource,
  onDismiss,
  onSelectSource,
  onRemoveSource,
}) => {
  const colors = useM3Colors();
  const [target, setTarget] = React.useState<string>();
  const [removing, setRemoving] = React.useState(false);
  const busy = React.useRef(false);
  const [error, setError] = React.useState('');
  const cancel = () => {
    if (busy.current) return;
    if (target) { setTarget(undefined); setError(''); }
    else onDismiss();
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

  return (
    <MaterialDialogSurface
      visible={visible}
      onDismiss={cancel}
      style={{maxHeight: 560}}>
      {target ? <View>
        <Text role="titleLarge" style={{color: colors.onSurface}}>Remove source?</Text>
        <Text className="my-4" style={{color: colors.onSurfaceVariant}}>
          Remove {target} and its installed providers?
        </Text>
        {error ? <Text accessibilityRole="alert" style={{color: colors.error}}>{error}</Text> : null}
        <View className="flex-row justify-end gap-3">
          <TVFocusable accessibilityRole="button" accessibilityLabel="Cancel removal" onPress={cancel} style={{padding: 12}}>
            <Text style={{color: colors.primary}}>Cancel</Text>
          </TVFocusable>
          <TVFocusable accessibilityRole="button" accessibilityLabel="Confirm removal" disabled={removing} onPress={remove} style={{padding: 12}}>
            <Text style={{color: colors.error}}>{removing ? 'Removing…' : 'Remove'}</Text>
          </TVFocusable>
        </View>
      </View> : <TVFocusGuide autoFocus={true} trapFocusRight={true}>
        <View className="mb-3 flex-row items-center justify-between">
          <View>
            <Text
              className="text-lg font-semibold"
              style={{color: colors.onSurface}}>
              Provider source
            </Text>
            <Text
              className="mt-1 text-xs"
              style={{color: colors.onSurfaceVariant}}>
              Select or remove a source
            </Text>
          </View>
          <TVFocusable
            accessibilityLabel="Close source picker"
            onPress={onDismiss}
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

        <ScrollView focusable={false} accessible={false} nestedScrollEnabled>
        {sources.map(source => {
          const isSelected = source.author === defaultSource?.author;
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
                hasTVPreferredFocus={isSelected}
                accessibilityRole="button"
                accessibilityLabel={`Use ${source.author} source`}
                onPress={() => onSelectSource(source)}
                borderRadius={12}
                focusScale={1.02}
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingRight: 8,
                  padding: 4,
                }}>
                <View className="flex-1">
                  <View className="flex-row items-center gap-1">
                    <Text
                      className="font-semibold"
                      style={{color: colors.onSurface}}>
                      {source.author}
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
                {isSelected && (
                  <MaterialCommunityIcons
                    name="check-circle"
                    size={22}
                    color={colors.primary}
                  />
                )}
              </TVFocusable>
              <TVFocusable
                accessibilityLabel={`Remove ${source.author} source`}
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
      </TVFocusGuide>}
    </MaterialDialogSurface>
  );
};
