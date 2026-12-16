import {scheduleWhenIdle} from '../../../lib/performance/idleWork';
import React, {useEffect, useMemo, useState} from 'react';
import {View} from 'react-native';
import {MaterialCommunityIcons, MaterialIcons} from '@expo/vector-icons';
import {
  extensionStorage,
  ProviderExtension,
  ProviderSource,
} from '../../../lib/storage/extensionStorage';
import {
  getProviderSourceDisplayName,
  resolveSelectedProviderSources,
} from '../../../lib/providers/providerSources';
import {
  deleteLocalProviderBundle,
  pickAndImportLocalProviderFile,
} from '../../../lib/services/localProviderBundle';
import {createProviderSource} from '../../../lib/utils/helpers';
import {
  normalizeSourceToken,
  sourceTokenStorage,
} from '../../../lib/storage/sourceTokenStorage';
import {
  clearPendingSourceToken,
  getPendingSourceToken,
} from '../../../lib/services/sourceIntent';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import AppDialog from '../../../components/AppDialog';
import Text from '../../../components/ui/Text';
import {TVFocusable} from '../../../components/tv';
import {isTV} from '../../../lib/tv/constants';
import {AddSourceModal} from './AddSourceModal';
import {SourcePickerModal} from './SourcePickerModal';

const RAW_GITHUB_PREFIX = 'https://raw.githubusercontent.com/';
const INVALID_SOURCE_MESSAGE =
  'Enter a GitHub, Codeberg, Bitbucket or GitLab repo URL, an HTTP or HTTPS link to a manifest.json, or an author name such as author, author@cb, author@bb or author@gl.';

type Props = {
  primary: string;
  visible: boolean;
  sourcesRevision?: number;
  onSourceChanged: (
    sources: ProviderSource[],
    options?: {
      skipRefresh?: boolean;
      refreshAuthors?: string[];
      forceRefresh?: boolean;
      clearedProviderValues?: string[];
      autoInstalledProvider?: ProviderExtension;
    },
  ) => void | Promise<void>;
  // Source URL from the add source intent. Opens the add dialog prefilled.
  pendingSource?: string;
  pendingSourceRequestId?: number;
};

const ProviderSourceManager = ({
  primary,
  visible,
  sourcesRevision,
  onSourceChanged,
  pendingSource,
  pendingSourceRequestId,
}: Props) => {
  const colors = useM3Colors();
  const [sources, setSources] = useState<ProviderSource[]>([]);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [showSourcePicker, setShowSourcePicker] = useState(false);
  const [invalidSourceMessage, setInvalidSourceMessage] = useState<string>();
  const [importingFile, setImportingFile] = useState(false);
  const [prefillValue, setPrefillValue] = useState<string>();
  const [prefillToken, setPrefillToken] = useState<string>();

  const selectedSources = useMemo(() => {
    return resolveSelectedProviderSources(sources);
  }, [sources]);

  const reloadSources = (): ProviderSource[] => {
    const nextSources = extensionStorage.getProviderSources();
    setSources(nextSources);
    if (nextSources.length === 0) setShowSourcePicker(false);
    return nextSources;
  };

  useEffect(() => {
    if (visible && sourcesRevision) {
      reloadSources();
    }
  }, [visible, sourcesRevision]);

  useEffect(() => {
    if (!visible) {
      return;
    }

    const currentSources = extensionStorage.getProviderSources();
    setSources(currentSources);

    if (currentSources.length === 0) {
      // Opening a native modal while the stack screen is attaching can lose
      // its Fabric surface on TV. Wait for the navigation transition to finish.
      return scheduleWhenIdle(() => setShowAddDialog(true), 300, true);
    }
  }, [visible]);

  useEffect(() => {
    if (!pendingSource) {
      return;
    }
    setShowSourcePicker(false);
    setPrefillValue(pendingSource);
    setPrefillToken(getPendingSourceToken(pendingSourceRequestId));
    setShowAddDialog(true);
  }, [pendingSource, pendingSourceRequestId]);

  const closeAddDialog = () => {
    setShowAddDialog(false);
    setPrefillValue(undefined);
    setPrefillToken(undefined);
    clearPendingSourceToken();
  };

  const handleApplySelection = async (selectedAuthors: string[]) => {
    const prevAuthors = new Set(selectedSources.map(item => item.author));
    setShowSourcePicker(false);
    extensionStorage.setSelectedProviderSources?.(selectedAuthors);
    const nextSources = reloadSources();
    const nextSelected = resolveSelectedProviderSources(nextSources);
    const newlySelectedAuthors = nextSelected
      .map(item => item.author)
      .filter(author => !prevAuthors.has(author));
    await onSourceChanged(nextSelected, {
      refreshAuthors: newlySelectedAuthors,
      forceRefresh: false,
    });
    reloadSources();
  };

  // token is undefined for a public source.
  const handleConfirmAdd = async (value: string, token?: string) => {
    try {
      const source = createProviderSource(value);
      if (token !== undefined) {
        const normalizedToken = normalizeSourceToken(token);
        if (!normalizedToken) {
          setInvalidSourceMessage('Enter a valid GitHub token.');
          return;
        }
        // GitHub raw files and custom HTTP/HTTPS sources take a token; the other
        // hosts use their own auth schemes.
        if (!source.url.startsWith(RAW_GITHUB_PREFIX) && !source.manifestUrl) {
          setInvalidSourceMessage(
            'Private sources are supported only on GitHub or a custom manifest URL.',
          );
          return;
        }
        sourceTokenStorage.set(source.author, normalizedToken);
      } else {
        sourceTokenStorage.delete(source.author);
      }
      extensionStorage.addProviderSources(
        source.author,
        source.url,
        source.manifestUrl,
        source.name,
      );
      extensionStorage.setDefaultProviderSource(source.author);
      closeAddDialog();
      const nextSources = reloadSources();
      const nextSelected = resolveSelectedProviderSources(nextSources);
      await onSourceChanged(nextSelected, {
        refreshAuthors: [source.author],
        forceRefresh: true,
      });
      reloadSources();
    } catch {
      setInvalidSourceMessage(INVALID_SOURCE_MESSAGE);
    }
  };

  const handleImportFile = async () => {
    if (importingFile) {
      return;
    }
    setImportingFile(true);
    try {
      const result = await pickAndImportLocalProviderFile();
      if (!result) {
        return;
      }

      closeAddDialog();
      const nextSources = reloadSources();
      const nextSelected = resolveSelectedProviderSources(nextSources);
      await onSourceChanged(nextSelected, {
        skipRefresh: result.providers.length > 0,
        refreshAuthors: result.providers.length > 0 ? [] : [result.source.author],
        forceRefresh: true,
        clearedProviderValues: result.providers.map(p => p.value),
        autoInstalledProvider: result.autoInstalledProvider,
      });
      reloadSources();
    } catch (error) {
      setInvalidSourceMessage(
        error instanceof Error
          ? error.message
          : 'Failed to import provider JSON file.',
      );
    } finally {
      setImportingFile(false);
    }
  };

  const confirmRemoveSource = async (targetAuthor: string) => {

    const installed = extensionStorage.getInstalledProviders();
    const removedInstalled = installed.filter(
      item => item.source?.author === targetAuthor,
    );
    for (const item of removedInstalled) {
      extensionStorage.removeProviderModules(item.value, targetAuthor);
    }
    const remainingInstalled = installed.filter(
      item => item.source?.author !== targetAuthor,
    );
    extensionStorage.setInstalledProviders(remainingInstalled);

    extensionStorage.removeProviderSource(targetAuthor);
    await deleteLocalProviderBundle(targetAuthor);
    const nextSources = reloadSources();
    const nextSelected = resolveSelectedProviderSources(nextSources);
    await onSourceChanged(nextSelected, {
      refreshAuthors: nextSelected.map(item => item.author),
      forceRefresh: false,
      clearedProviderValues: removedInstalled.map(item => item.value),
    });
    reloadSources();
  };

  if (!visible) {
    return null;
  }

  const sourceCaption =
    selectedSources.length > 1
      ? `Active sources (${selectedSources.length})`
      : sources.length > 0 && selectedSources.length === 0
        ? 'Active sources'
        : 'Active source';
  const summaryText =
    sources.length === 0
      ? 'Add a provider source'
      : selectedSources.length === 0
        ? 'No sources selected'
        : selectedSources.length === 1
          ? getProviderSourceDisplayName(selectedSources[0])
          : selectedSources.map(getProviderSourceDisplayName).join(', ');

  return (
    <View className="px-5">
      <Text
        role="labelLarge"
        className="mb-2"
        style={{color: colors.onSurfaceVariant}}>
        Provider sources
      </Text>
      <View className="flex-row items-stretch gap-2">
        {/* Active source selector card */}
        <View className="flex-1" style={{overflow: isTV ? 'visible' : 'hidden'}}>
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Select provider sources"
            onPress={() => sources.length ? setShowSourcePicker(true) : setShowAddDialog(true)}
            borderRadius={20}
            focusScale={1.03}
            style={{
              height: 64,
              flexDirection: 'row',
              alignItems: 'center',
              paddingHorizontal: 16,
              backgroundColor: colors.surfaceContainerHigh,
              borderColor: colors.outlineVariant,
              borderRadius: 20,
              borderWidth: 1,
            }}>
            <View
              className="h-10 w-10 items-center justify-center"
              style={{
                backgroundColor: colors.secondaryContainer,
                borderColor: colors.outlineVariant,
                borderRadius: 15,
                borderWidth: 1,
              }}>
              <MaterialCommunityIcons
                name="source-repository"
                size={20}
                color={colors.onSecondaryContainer}
              />
            </View>
            <View className="ml-3 flex-1">
              <Text
                className="text-xs font-medium"
                style={{color: colors.onSurfaceVariant}}>
                {sourceCaption}
              </Text>
              <Text
                className="mt-0.5 text-base font-bold"
                style={{
                  color:
                    selectedSources.length > 0
                      ? colors.onSurface
                      : colors.onSurfaceVariant,
                }}
                numberOfLines={1}>
                {summaryText}
              </Text>
            </View>
            <MaterialIcons
              name="expand-more"
              size={24}
              color={colors.onSurfaceVariant}
            />
          </TVFocusable>
        </View>

        {/* Plus button to add a source */}
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel="Add provider source"
          onPress={() => setShowAddDialog(true)}
          borderRadius={20}
          focusScale={1.08}
          style={{
            height: 64,
            width: 64,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: colors.outlineVariant,
            borderRadius: 20,
            borderWidth: 1,
          }}>
          <MaterialCommunityIcons name="plus" size={28} color={primary} />
        </TVFocusable>
      </View>

      {showSourcePicker && <SourcePickerModal
        visible
        sources={sources}
        selectedAuthors={selectedSources.map(item => item.author)}
        onDismiss={() => setShowSourcePicker(false)}
        onApplySelection={handleApplySelection}
        onRemoveSource={confirmRemoveSource}
      />}

      {showAddDialog && <AddSourceModal
        visible
        initialValue={prefillValue}
        initialToken={prefillToken}
        importingFile={importingFile}
        onClose={closeAddDialog}
        onAdd={handleConfirmAdd}
        onImportFile={handleImportFile}
      />}

      <AppDialog
        visible={Boolean(invalidSourceMessage)}
        title="Invalid source"
        message={invalidSourceMessage || ''}
        primary={primary}
        variant="error"
        onDismiss={() => setInvalidSourceMessage(undefined)}
      />

    </View>
  );
};

export default ProviderSourceManager;
