import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {Image, ScrollView, View} from 'react-native';
import type {
  ExternalItemAttachment,
  ExternalListRouteContext,
} from '../../lib/library/externalListTypes';
import {localContentLink} from '../../lib/localContent/library';
import type {LocalTitle} from '../../lib/localContent/model';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';

interface ExternalTitleLocalPickerProps {
  item: ExternalListRouteContext;
  titles: readonly LocalTitle[];
  maxBodyHeight: number;
  onSelect: (attachment: Omit<ExternalItemAttachment, 'attachedAt'>) => void;
}

const ExternalTitleLocalPicker = ({
  item,
  titles,
  maxBodyHeight,
  onSelect,
}: ExternalTitleLocalPickerProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();

  return (
    <ScrollView
      focusable={false}
      accessible={false}
      style={{flexGrow: 0, maxHeight: maxBodyHeight}}
      contentContainerStyle={{gap: 8}}
      showsVerticalScrollIndicator={false}>
      {titles.map((localTitle, index) => {
        const title = localTitle.metadata?.title || localTitle.name;
        const poster = localTitle.metadata?.poster;
        return (
          <TVFocusable
            key={localTitle.id}
            accessibilityRole="button"
            accessibilityLabel={title}
            hasTVPreferredFocus={isTV && index === 0}
            onPress={() =>
              onSelect({
                provider: 'local',
                link: localContentLink(localTitle.id),
                title,
                poster: poster || item.poster,
              })
            }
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
              padding: 10,
            }}>
            <View
              style={{
                alignItems: 'center',
                backgroundColor: colors.surfaceContainer,
                borderRadius: 8,
                height: 54,
                justifyContent: 'center',
                overflow: 'hidden',
                width: 36,
              }}>
              {poster ? (
                <Image
                  source={{uri: poster}}
                  resizeMode="cover"
                  style={{height: '100%', width: '100%'}}
                />
              ) : (
                <MaterialCommunityIcons
                  name="folder-play-outline"
                  size={18}
                  color={colors.primary}
                />
              )}
            </View>
            <View style={{flex: 1}}>
              <AppText
                role="bodyLarge"
                numberOfLines={2}
                style={{color: colors.onSurface}}>
                {title}
              </AppText>
              <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                {localTitle.episodes.length} files
              </AppText>
            </View>
          </TVFocusable>
        );
      })}
    </ScrollView>
  );
};

export default ExternalTitleLocalPicker;
