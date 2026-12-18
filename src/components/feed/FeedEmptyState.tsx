import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {View} from 'react-native';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';

interface FeedEmptyStateProps {
  hasHiddenCatalogs: boolean;
  onAddCatalog: () => void;
  onManageCatalogs: () => void;
  onRestoreDefaults: () => void;
}

const FeedEmptyState = ({
  hasHiddenCatalogs,
  onAddCatalog,
  onManageCatalogs,
  onRestoreDefaults,
}: FeedEmptyStateProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();

  return (
    <View
      style={{
        alignItems: 'center',
        flex: 1,
        gap: 12,
        justifyContent: 'center',
        paddingHorizontal: 28,
      }}>
      <MaterialCommunityIcons
        name="compass-off-outline"
        size={64}
        color={colors.onSurfaceVariant}
      />
      <AppText
        role="titleMediumEmphasized"
        style={{color: colors.onSurface, textAlign: 'center'}}>
        {hasHiddenCatalogs ? 'All Feed catalogs are hidden' : 'Your Feed is empty'}
      </AppText>
      <AppText
        role="bodyMedium"
        style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
        Add discovery rows or lists from TMDB, Trakt, AniList, MyAnimeList,
        installed providers, or your Library.
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 10,
          justifyContent: 'center',
          marginTop: 6,
        }}>
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel="Add first catalog"
          onPress={onAddCatalog}
          borderRadius={16}
          focusBorderColor={focusBorderColor}
          style={{
            backgroundColor: colors.primary,
            borderRadius: 16,
            paddingHorizontal: 18,
            paddingVertical: 11,
          }}>
          <AppText role="labelLargeEmphasized" style={{color: colors.onPrimary}}>
            Add catalog
          </AppText>
        </TVFocusable>
        {hasHiddenCatalogs ? (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Show hidden catalogs"
            onPress={onManageCatalogs}
            borderRadius={16}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 16,
              paddingHorizontal: 18,
              paddingVertical: 11,
            }}>
            <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
              Manage catalogs
            </AppText>
          </TVFocusable>
        ) : (
          <TVFocusable
            accessibilityRole="button"
            accessibilityLabel="Restore default catalogs"
            onPress={onRestoreDefaults}
            borderRadius={16}
            focusBorderColor={focusBorderColor}
            style={{
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 16,
              paddingHorizontal: 18,
              paddingVertical: 11,
            }}>
            <AppText role="labelLargeEmphasized" style={{color: colors.onSurface}}>
              Restore defaults
            </AppText>
          </TVFocusable>
        )}
      </View>
    </View>
  );
};

export default FeedEmptyState;
