import React from 'react';
import {FlatList, View} from 'react-native';
import {isTV} from '../../lib/tv';
import {SettingsSearchScrollView, useSettingsSearchTarget} from './SettingsSearchTarget';
import SettingsSection from './SettingsSection';
import {useSettingsTopBlur} from './SettingsTopBlur';
import Surface from './Surface';
import AppText from './Text';
import {scheduleDeferredRender} from '../../lib/performance/idleWork';
import {useFloatingTabBarInset} from '../navigation/FloatingTabBarInsetContext';
import {useThemeBackdrop} from '../../theme/ThemeBackdropContext';

// React.Children does not descend into fragments: flatten them explicitly so
// platform/conditional groups do not mount a whole section as one list row.
export const flattenSettingsChildren = (children: React.ReactNode): React.ReactNode[] =>
  React.Children.toArray(children).flatMap(child =>
    React.isValidElement<{children?: React.ReactNode}>(child) && child.type === React.Fragment
      ? flattenSettingsChildren(child.props.children)
      : [child],
  );

// Row and section windowing keeps native controls outside the initial viewport
// out of the cold mount. TV retains a continuous tree for directional focus.
const SettingsPage = ({children, searchFallback}: {
  children: React.ReactNode;
  searchFallback?: Readonly<Record<string, string>>;
}) => {
  const ThemeBackdrop = useThemeBackdrop();
  const searchTarget = useSettingsSearchTarget();
  const floatingTabBarInset = useFloatingTabBarInset();
  const {topInset, onScroll: handleTopBlurScroll, blurElement} = useSettingsTopBlur();
  const [ready, setReady] = React.useState(isTV);
  React.useEffect(() => {
    if (isTV || searchTarget) return;
    // Keep native control mounts out of the navigation animation.
    return scheduleDeferredRender(() => setReady(true));
  }, [searchTarget]);
  const items = flattenSettingsChildren(children);
  if (isTV || searchTarget) {
    return (
      <View className="flex-1 bg-m3-background">
        <ThemeBackdrop />
        <SettingsSearchScrollView searchFallback={searchFallback} focusable={false} accessible={false}
          className="h-full w-full"
          showsVerticalScrollIndicator={false}
          onScroll={handleTopBlurScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{paddingBottom: 40 + floatingTabBarInset, paddingTop: 20 + topInset}}>
          <View style={{paddingHorizontal: isTV ? 20 : 16}}>{items}</View>
        </SettingsSearchScrollView>
        {blurElement}
      </View>
    );
  }
  const rows = items.flatMap<React.ReactNode>(item => {
    if (!React.isValidElement<{title: string; children: React.ReactNode}>(item) || item.type !== SettingsSection) return [item];
    const sectionRows = flattenSettingsChildren(item.props.children);
    return [
      <AppText key={String(item.key) + ':title'} style={{fontWeight: '600', fontSize: 11, marginBottom: 8, paddingLeft: 4}} className="text-m3-on-surface-variant">{item.props.title.toUpperCase()}</AppText>,
      ...sectionRows.map((child, index) => (
        <Surface key={String(item.key) + ':row:' + index} level="low"
          style={{
            overflow: 'hidden',
            borderTopLeftRadius: index === 0 ? 14 : 0,
            borderTopRightRadius: index === 0 ? 14 : 0,
            borderBottomLeftRadius: index === sectionRows.length - 1 ? 14 : 0,
            borderBottomRightRadius: index === sectionRows.length - 1 ? 14 : 0,
            marginBottom: index === sectionRows.length - 1 ? 24 : 0,
          }}>{child}</Surface>
      )),
    ];
  });
  return (
    <View className="flex-1 bg-m3-background">
      <ThemeBackdrop />
      <FlatList
        className="flex-1 w-full"
        data={ready ? rows : rows.slice(0, 4)}
        renderItem={({item}) => <>{item}</>}
        keyExtractor={(item, index) =>
          React.isValidElement(item) && item.key !== null ? String(item.key) : String(index)
        }
        initialNumToRender={4}
        maxToRenderPerBatch={1}
        updateCellsBatchingPeriod={50}
        windowSize={3}
        removeClippedSubviews={false}
        showsVerticalScrollIndicator={false}
        onScroll={handleTopBlurScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{paddingHorizontal: isTV ? 20 : 16, paddingBottom: 40 + floatingTabBarInset, paddingTop: 20 + topInset}}
      />
      {blurElement}
    </View>
  );
};
export default SettingsPage;
