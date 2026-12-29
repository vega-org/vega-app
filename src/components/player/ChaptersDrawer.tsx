import React, {useEffect, useRef} from 'react';
import {FlatList, Pressable, StyleSheet, Text, View} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {TVFocusable, TVFocusGuide} from '../tv';
import {isTV} from '../../lib/tv';
import {
  activeChapterFor,
  timestamp,
  type Chapter,
} from '../../lib/player/chapters';

interface ChaptersDrawerProps {
  visible: boolean;
  chapters: Chapter[];
  currentTime: number;
  primary: string;
  portrait: boolean;
  onSelect: (time: number) => void;
  onClose: () => void;
}

const ITEM_HEIGHT = 60;

export default function ChaptersDrawer({
  visible,
  chapters,
  currentTime,
  primary,
  portrait,
  onSelect,
  onClose,
}: ChaptersDrawerProps) {
  const listRef = useRef<FlatList<Chapter>>(null);
  const translateX = useSharedValue(380);
  const backdropOpacity = useSharedValue(0);

  const activeChapter = activeChapterFor(chapters, currentTime);
  const activeIndex = activeChapter
    ? chapters.findIndex(c => c.start === activeChapter.start)
    : -1;

  useEffect(() => {
    translateX.value = withTiming(visible ? 0 : 380, {
      duration: 240,
      easing: Easing.out(Easing.cubic),
    });
    backdropOpacity.value = withTiming(visible ? 1 : 0, {duration: 200});
  }, [visible, translateX, backdropOpacity]);

  useEffect(() => {
    if (!visible || activeIndex < 0) return;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({
        index: activeIndex,
        animated: true,
        viewPosition: 0.35,
      });
    }, 120);
    return () => clearTimeout(timer);
  }, [visible, activeIndex]);

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  const drawerStyle = useAnimatedStyle(() => ({
    transform: [{translateX: translateX.value}],
  }));

  if (!visible && !chapters.length) return null;

  return (
    <>
      <Animated.View
        style={[styles.backdrop, backdropStyle]}
        pointerEvents={visible ? 'auto' : 'none'}
        onTouchEnd={onClose}
      />
      <Animated.View
        accessibilityElementsHidden={!visible}
        importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
        style={[
          styles.drawer,
          {maxWidth: portrait ? '92%' : '80%'},
          drawerStyle,
        ]}
        pointerEvents={visible ? 'auto' : 'none'}>
        <TVFocusGuide
          key={visible ? 'chapters-open' : 'chapters-closed'}
          autoFocus={visible}
          trapFocusLeft={visible}
          trapFocusRight={visible}
          trapFocusUp={visible}
          trapFocusDown={visible}
          style={styles.flex}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <MaterialCommunityIcons
                name="format-list-bulleted"
                size={22}
                color={primary}
              />
              <Text style={styles.headerTitle}>Chapters</Text>
              <View style={styles.countBadge}>
                <Text style={styles.countText}>{chapters.length}</Text>
              </View>
            </View>
            {isTV ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Close chapters"
                disabled={!visible}
                onPress={onClose}
                focusScale={1}
                borderRadius={20}
                style={styles.closeButtonTV}>
                <MaterialIcons name="close" size={20} color="#FFFFFF" />
              </TVFocusable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close chapters"
                onPress={onClose}
                hitSlop={{top: 10, bottom: 10, left: 10, right: 10}}
                style={styles.closeButton}>
                <MaterialIcons name="close" size={20} color="#FFFFFF" />
              </Pressable>
            )}
          </View>

          <FlatList
            ref={listRef}
            data={chapters}
            keyExtractor={(item, index) => `${item.start}-${index}`}
            initialNumToRender={12}
            contentContainerStyle={styles.listContent}
            getItemLayout={(_data, index) => ({
              length: ITEM_HEIGHT,
              offset: ITEM_HEIGHT * index,
              index,
            })}
            onScrollToIndexFailed={() => {}}
            renderItem={({item, index}) => {
              const isCurrent = index === activeIndex;
              return (
                <TVFocusable
                  registerScreenFocus={false}
                  disabled={!visible}
                  hasTVPreferredFocus={visible && (isCurrent || (activeIndex < 0 && index === 0))}
                  accessibilityRole="button"
                  accessibilityLabel={`${timestamp(item.start)} ${item.title}`}
                  accessibilityState={{selected: isCurrent}}
                  onPress={() => onSelect(item.start)}
                  borderRadius={14}
                  focusBorderColor={primary}
                  style={[
                    styles.row,
                    isCurrent && {
                      backgroundColor: 'rgba(255, 255, 255, 0.14)',
                      borderColor: primary,
                    },
                  ]}>
                  <View
                    style={[
                      styles.timeBadge,
                      isCurrent && {backgroundColor: primary},
                    ]}>
                    <Text
                      style={[
                        styles.timeText,
                        isCurrent && styles.timeTextActive,
                      ]}>
                      {timestamp(item.start)}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[styles.rowTitle, isCurrent && styles.rowTitleActive]}>
                    {item.title}
                  </Text>
                </TVFocusable>
              );
            }}
          />
        </TVFocusGuide>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  flex: {flex: 1},
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    zIndex: 90,
  },
  drawer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: 340,
    backgroundColor: 'rgba(18, 18, 22, 0.96)',
    borderLeftWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    zIndex: 100,
    elevation: 24,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  countBadge: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  countText: {
    color: 'rgba(255, 255, 255, 0.72)',
    fontSize: 12,
    fontWeight: '600',
  },
  closeButton: {
    padding: 4,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  closeButtonTV: {
    padding: 8,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  listContent: {
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  row: {
    minHeight: 52,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  timeBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
  },
  timeText: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  timeTextActive: {
    color: '#141418',
    fontWeight: '700',
  },
  rowTitle: {
    flex: 1,
    color: 'rgba(255, 255, 255, 0.88)',
    fontSize: 14,
    fontWeight: '500',
  },
  rowTitleActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
