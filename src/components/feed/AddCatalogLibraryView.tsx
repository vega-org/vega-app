import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {View} from 'react-native';
import type {FeedCatalogDraft} from '../../lib/feed/feedTypes';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import useExternalListStore from '../../lib/zustand/externalListStore';
import useWatchListStore from '../../lib/zustand/watchListStore';
import {useM3Colors} from '../../theme/M3PaletteContext';
import LibraryIcon from '../library/LibraryIcon';
import {TrackerLogo} from '../tracking/TrackerLogo';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';

interface AddCatalogLibraryViewProps {
  onSelectDraft: (draft: FeedCatalogDraft) => void;
}

const AddCatalogLibraryView = ({onSelectDraft}: AddCatalogLibraryViewProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const collections = useWatchListStore(state => state.collections);
  const importedLists = useExternalListStore(state => state.importedLists);

  const renderRow = (
    key: string,
    title: string,
    subtitle: string | undefined,
    leading: React.ReactNode,
    onPress: () => void,
  ) => (
    <TVFocusable
      key={key}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={onPress}
      registerScreenFocus={false}
      borderRadius={16}
      focusScale={1.02}
      focusBorderColor={focusBorderColor}
      style={{
        alignItems: 'center',
        backgroundColor: colors.surfaceContainerHighest,
        borderRadius: 16,
        flexDirection: 'row',
        gap: 12,
        minHeight: 54,
        paddingHorizontal: 14,
      }}>
      {leading}
      <View style={{flex: 1}}>
        <AppText role="bodyLarge" numberOfLines={1} style={{color: colors.onSurface}}>
          {title}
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
      <MaterialCommunityIcons
        name="chevron-right"
        size={20}
        color={colors.onSurfaceVariant}
      />
    </TVFocusable>
  );

  return (
    <View style={{gap: 12}}>
      <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
        Local categories
      </AppText>
      <View style={{gap: 8}}>
        {renderRow(
          'lib-all',
          'All Library Titles',
          'Saved & local titles',
          <MaterialCommunityIcons name="bookmark" size={22} color={colors.primary} />,
          () =>
            onSelectDraft({
              name: 'My Library',
              service: 'library',
              source: {kind: 'library-local', collectionId: '__all__'},
            }),
        )}
        {collections.map(col =>
          renderRow(
            `lib-col-${col.id}`,
            col.name,
            'Library category',
            <LibraryIcon
              icon={col.icon}
              color={col.color}
              size={20}
              glyphColor={col.color || colors.primary}
            />,
            () =>
              onSelectDraft({
                name: col.name,
                service: 'library',
                source: {kind: 'library-local', collectionId: col.id},
              }),
          ),
        )}
      </View>

      {importedLists.length > 0 ? (
        <>
          <AppText
            role="labelLarge"
            style={{color: colors.onSurfaceVariant, marginTop: 6}}>
            Imported external lists
          </AppText>
          <View style={{gap: 8}}>
            {importedLists.map(item =>
              renderRow(
                `lib-imp-${item.id}`,
                item.name,
                item.subtitle || 'Imported list',
                <TrackerLogo id={item.service} size={22} />,
                () =>
                  onSelectDraft({
                    name: item.name,
                    service: item.service,
                    source: {kind: 'library-imported', importedListId: item.id},
                  }),
              ),
            )}
          </View>
        </>
      ) : null}
    </View>
  );
};

export default AddCatalogLibraryView;
