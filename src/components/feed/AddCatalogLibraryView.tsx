import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useRef, useState} from 'react';
import {View, findNodeHandle} from 'react-native';
import type {FeedCatalogDraft} from '../../lib/feed/feedTypes';
import {isTV} from '../../lib/tv';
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

const LibraryCatalogRow = ({
  title,
  subtitle,
  leading,
  onPress,
}: {
  title: string;
  subtitle?: string;
  leading: React.ReactNode;
  onPress: () => void;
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
};

const AddCatalogLibraryView = ({onSelectDraft}: AddCatalogLibraryViewProps) => {
  const colors = useM3Colors();
  const collections = useWatchListStore(state => state.collections);
  const importedLists = useExternalListStore(state => state.importedLists);

  return (
    <View style={{gap: 12}}>
      <AppText role="labelLarge" style={{color: colors.onSurfaceVariant}}>
        Local categories
      </AppText>
      <View style={{gap: 8}}>
        <LibraryCatalogRow
          title="All Library Titles"
          subtitle="Saved & local titles"
          leading={<MaterialCommunityIcons name="bookmark" size={22} color={colors.primary} />}
          onPress={() =>
            onSelectDraft({
              name: 'My Library',
              service: 'library',
              source: {kind: 'library-local', collectionId: '__all__'},
            })
          }
        />
        {collections.map(col => (
          <LibraryCatalogRow
            key={`lib-col-${col.id}`}
            title={col.name}
            subtitle="Library category"
            leading={
              <LibraryIcon
                icon={col.icon}
                color={col.color}
                size={20}
                glyphColor={col.color || colors.primary}
              />
            }
            onPress={() =>
              onSelectDraft({
                name: col.name,
                service: 'library',
                source: {kind: 'library-local', collectionId: col.id},
              })
            }
          />
        ))}
      </View>

      {importedLists.length > 0 ? (
        <>
          <AppText
            role="labelLarge"
            style={{color: colors.onSurfaceVariant, marginTop: 6}}>
            Imported external lists
          </AppText>
          <View style={{gap: 8}}>
            {importedLists.map(item => (
              <LibraryCatalogRow
                key={`lib-imp-${item.id}`}
                title={item.name}
                subtitle={item.subtitle || 'Imported list'}
                leading={<TrackerLogo id={item.service} size={22} />}
                onPress={() =>
                  onSelectDraft({
                    name: item.name,
                    service: item.service,
                    source: {kind: 'library-imported', importedListId: item.id},
                  })
                }
              />
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
};

export default AddCatalogLibraryView;
