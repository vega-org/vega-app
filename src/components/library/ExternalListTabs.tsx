import React from 'react';
import {ScrollView} from 'react-native';
import type {ExternalListTab} from '../../lib/library/externalListTypes';
import {isTV} from '../../lib/tv';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable} from '../tv';
import AppText from '../ui/Text';
import LibraryIcon from './LibraryIcon';

interface ExternalListTabsProps {
  tabs: readonly ExternalListTab[];
  activeTabId?: string;
  hasTrailingAction?: boolean;
  onSelectTab: (tabId: string) => void;
}

const ExternalListTabs = ({
  tabs,
  activeTabId,
  hasTrailingAction = false,
  onSelectTab,
}: ExternalListTabsProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();

  if (tabs.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{flex: 1}}
      contentContainerStyle={{
        gap: 8,
        paddingLeft: isTV ? 12 : 6,
        paddingRight: hasTrailingAction ? 6 : (isTV ? 48 : 6),
        paddingVertical: 4,
      }}>
      {tabs.map(tab => {
        const selected = tab.id === activeTabId;
        return (
          <TVFocusable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{selected}}
            accessibilityLabel={
              tab.count !== undefined ? `${tab.name}, ${tab.count} titles` : tab.name
            }
            onPress={() => onSelectTab(tab.id)}
            borderRadius={18}
            focusScale={1.06}
            focusBorderColor={focusBorderColor}
            style={{
              alignItems: 'center',
              backgroundColor: selected
                ? colors.secondaryContainer
                : colors.surfaceContainerHigh,
              borderColor: selected ? colors.secondary : colors.outlineVariant,
              borderRadius: 18,
              borderWidth: 1,
              flexDirection: 'row',
              gap: 7,
              height: isTV ? 44 : 38,
              paddingLeft: 10,
              paddingRight: 12,
            }}>
            {tab.icon ? (
              <LibraryIcon
                icon={tab.icon}
                size={isTV ? 19 : 17}
                glyphColor={selected ? colors.onSecondaryContainer : colors.primary}
              />
            ) : null}
            <AppText
              role="labelLargeEmphasized"
              numberOfLines={1}
              style={{
                color: selected ? colors.onSecondaryContainer : colors.onSurface,
                maxWidth: 160,
              }}>
              {tab.name}
            </AppText>
            {tab.count !== undefined ? (
              <AppText
                role="labelMedium"
                style={{
                  color: selected
                    ? colors.onSecondaryContainer
                    : colors.onSurfaceVariant,
                  opacity: 0.8,
                }}>
                {tab.count}
              </AppText>
            ) : null}
          </TVFocusable>
        );
      })}
    </ScrollView>
  );
};

export default ExternalListTabs;
