import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import {useFocusEffect} from '@react-navigation/native';
import type {NativeStackScreenProps} from '@react-navigation/native-stack';
import React, {useCallback, useMemo, useState} from 'react';
import {BackHandler, FlatList, Image, Platform, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import type {SettingsStackParamList} from '../../App';
import {useFloatingTabBarInset} from '../../components/navigation/FloatingTabBarInsetContext';
import {TVFocusable, TVFocusGuide} from '../../components/tv';
import ScreenSafeArea from '../../components/ui/ScreenSafeArea';
import SettingsSection from '../../components/ui/SettingsSection';
import SettingsSwitchRow from '../../components/ui/SettingsSwitchRow';
import {useSettingsTopBlur} from '../../components/ui/SettingsTopBlur';
import AppText from '../../components/ui/Text';
import {
  clearWatchHistory,
  getWatchHistory,
  isNsfwWatchHistoryEnabled,
  isWatchHistoryEnabled,
  removeWatchHistoryItems,
  setNsfwWatchHistoryEnabled,
  setWatchHistoryEnabled,
  visitKey,
  type Visit,
} from '../../lib/player/watchHistory';
import {isTV} from '../../lib/tv';
import {tvScrollAnimationEnabled} from '../../lib/tv/performance';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {showAppDialog} from '../../lib/zustand/appDialogStore';
import {useM3Colors} from '../../theme/M3PaletteContext';

type Props = NativeStackScreenProps<SettingsStackParamList, 'WatchHistory'>;

function formatDateHeader(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined,
  });
}

export default function WatchHistoryScreen({navigation}: Props) {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const {top} = useSafeAreaInsets();
  const floatingTabBarInset = useFloatingTabBarInset();
  const {onScroll: handleTopBlurScroll, blurElement} = useSettingsTopBlur();

  const [enabled, setEnabled] = useState(isWatchHistoryEnabled);
  const [nsfwEnabled, setNsfwEnabled] = useState(isNsfwWatchHistoryEnabled);
  const [log, setLog] = useState<Visit[]>(getWatchHistory);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());

  useFocusEffect(
    useCallback(() => {
      setEnabled(isWatchHistoryEnabled());
      setNsfwEnabled(isNsfwWatchHistoryEnabled());
      setLog(getWatchHistory());
    }, []),
  );

  useFocusEffect(
    useCallback(() => {
      if (!selectionMode) return;
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        setSelectionMode(false);
        setSelectedKeys(new Set());
        return true;
      });
      return () => sub.remove();
    }, [selectionMode]),
  );

  const visible = useMemo(
    () => log.filter(entry => !entry.adult || nsfwEnabled),
    [log, nsfwEnabled],
  );

  const allSelected =
    visible.length > 0 && visible.every(entry => selectedKeys.has(visitKey(entry)));

  const exitSelection = () => {
    setSelectionMode(false);
    setSelectedKeys(new Set());
  };

  const toggleSelect = (key: string) => {
    setSelectedKeys(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(visible.map(visitKey)));
    }
  };

  const confirmDeleteSelected = () => {
    if (selectedKeys.size === 0) return;
    const count = selectedKeys.size;
    showAppDialog({
      title: `Delete ${count} ${count === 1 ? 'item' : 'items'}?`,
      message: 'Remove the selected entries from your watch history on this device.',
      variant: 'warning',
      actions: [
        {label: 'Cancel', variant: 'default'},
        {
          label: 'Delete',
          variant: 'destructive',
          onPress: () => {
            setLog(removeWatchHistoryItems(selectedKeys));
            exitSelection();
          },
        },
      ],
    });
  };

  const confirmClearAll = () => {
    if (log.length === 0) return;
    showAppDialog({
      title: 'Clear all watch history?',
      message:
        'Remove all watch history entries on this device, including hidden NSFW entries. Continue Watching is not affected.',
      variant: 'warning',
      actions: [
        {label: 'Cancel', variant: 'default'},
        {
          label: 'Clear all',
          variant: 'destructive',
          onPress: () => {
            clearWatchHistory();
            setLog([]);
            exitSelection();
          },
        },
      ],
    });
  };

  const iconButtonStyle = {
    width: isTV ? 44 : 38,
    height: isTV ? 44 : 38,
    borderRadius: isTV ? 22 : 19,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    backgroundColor: colors.surfaceContainerHigh,
  };

  const listHeader = (
    <View style={{marginBottom: 8}}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 20,
        }}>
        {selectionMode ? (
          <>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1}}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Exit selection"
                onPress={exitSelection}
                borderRadius={19}
                focusBorderColor={focusBorderColor}
                style={iconButtonStyle}>
                <MaterialCommunityIcons name="close" size={22} color={colors.onSurface} />
              </TVFocusable>
              <AppText role="titleLargeEmphasized" style={{color: colors.onBackground}}>
                {selectedKeys.size} selected
              </AppText>
            </View>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={allSelected ? 'Deselect all' : 'Select all'}
                onPress={toggleSelectAll}
                borderRadius={19}
                focusBorderColor={focusBorderColor}
                style={iconButtonStyle}>
                <MaterialIcons
                  name="select-all"
                  size={22}
                  color={allSelected ? colors.primary : colors.onSurface}
                />
              </TVFocusable>
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel="Delete selected"
                disabled={selectedKeys.size === 0}
                onPress={confirmDeleteSelected}
                borderRadius={19}
                focusBorderColor={focusBorderColor}
                style={{
                  ...iconButtonStyle,
                  backgroundColor:
                    selectedKeys.size > 0
                      ? colors.errorContainer
                      : colors.surfaceContainerHigh,
                  opacity: selectedKeys.size > 0 ? 1 : 0.45,
                }}>
                <MaterialCommunityIcons
                  name="trash-can-outline"
                  size={20}
                  color={
                    selectedKeys.size > 0
                      ? colors.onErrorContainer
                      : colors.onSurfaceVariant
                  }
                />
              </TVFocusable>
            </View>
          </>
        ) : (
          <>
            <AppText
              role="headlineLargeEmphasized"
              numberOfLines={1}
              style={{flex: 1, color: colors.onBackground}}>
              Watch history
            </AppText>
            {log.length > 0 && (
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                {visible.length > 0 && (
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel="Select history items"
                    onPress={() => setSelectionMode(true)}
                    borderRadius={19}
                    focusBorderColor={focusBorderColor}
                    style={iconButtonStyle}>
                    <MaterialCommunityIcons
                      name="checkbox-multiple-marked-outline"
                      size={20}
                      color={colors.primary}
                    />
                  </TVFocusable>
                )}
                <TVFocusable
                  accessibilityRole="button"
                  accessibilityLabel="Clear all watch history"
                  onPress={confirmClearAll}
                  borderRadius={19}
                  focusBorderColor={focusBorderColor}
                  style={iconButtonStyle}>
                  <MaterialCommunityIcons
                    name="delete-sweep-outline"
                    size={20}
                    color={colors.error}
                  />
                </TVFocusable>
              </View>
            )}
          </>
        )}
      </View>

      <SettingsSection title="History settings">
        <SettingsSwitchRow
          title="Record watch history"
          description="Save watched titles and last watched episode on this device. Separate from Continue Watching."
          value={enabled}
          onValueChange={next => {
            setWatchHistoryEnabled(next);
            setEnabled(next);
          }}
        />
        <SettingsSwitchRow
          title="Record NSFW history"
          description="Allow recording NSFW titles and titles from 18+ providers"
          value={nsfwEnabled}
          divider={false}
          onValueChange={next => {
            setNsfwWatchHistoryEnabled(next);
            setNsfwEnabled(next);
          }}
        />
      </SettingsSection>
    </View>
  );

  return (
    <ScreenSafeArea
      className="bg-m3-background"
      {...(Platform.OS === 'ios' && !isTV ? {edges: ['left', 'right'] as const} : {})}>
      <TVFocusGuide
        autoFocus={true}
        trapFocusUp={true}
        trapFocusRight={true}
        trapFocusDown={true}
        style={{flex: 1}}>
        <FlatList
          data={visible}
          scrollAnimationEnabled={tvScrollAnimationEnabled}
          keyExtractor={visitKey}
          showsVerticalScrollIndicator={false}
          onScroll={handleTopBlurScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingHorizontal: 20,
            paddingTop: 15 + (Platform.OS === 'ios' && !isTV ? top : 0),
            paddingBottom: 28 + floatingTabBarInset,
            flexGrow: 1,
          }}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <View style={{alignItems: 'center', paddingVertical: 32, gap: 6}}>
              <AppText role="titleSmall" style={{color: colors.onSurface}}>
                No watch history
              </AppText>
              <AppText
                role="bodySmall"
                style={{color: colors.onSurfaceVariant, textAlign: 'center'}}>
                {enabled
                  ? 'Titles you watch will appear here with their last watched episode.'
                  : 'Turn on Record watch history above to save what you watch.'}
              </AppText>
            </View>
          }
          renderItem={({item, index}) => {
            const key = visitKey(item);
            const selected = selectedKeys.has(key);
            const date = new Date(item.at);
            const isFirstOfDay =
              index === 0 ||
              date.toDateString() !== new Date(visible[index - 1].at).toDateString();
            const episodeLabel =
              item.episode && item.episode !== item.title ? item.episode : undefined;
            const timeLabel = date.toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <View>
                {isFirstOfDay && (
                  <AppText
                    role="labelLarge"
                    style={{
                      color: colors.primary,
                      marginTop: index === 0 ? 4 : 14,
                      marginBottom: 8,
                    }}>
                    {formatDateHeader(item.at)}
                  </AppText>
                )}
                <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8}}>
                  <TVFocusable
                    accessibilityRole="button"
                    accessibilityLabel={
                      selectionMode
                        ? `${selected ? 'Deselect' : 'Select'} ${item.title}`
                        : item.title
                    }
                    accessibilityState={selectionMode ? {selected} : undefined}
                    onPress={() => {
                      if (selectionMode) {
                        toggleSelect(key);
                        return;
                      }
                      if (item.link) {
                        navigation.navigate('Info', {
                          link: item.link,
                          provider: item.provider,
                          poster: item.poster,
                        });
                      }
                    }}
                    onLongPress={() => {
                      if (!selectionMode) {
                        setSelectionMode(true);
                        setSelectedKeys(new Set([key]));
                      }
                    }}
                    borderRadius={16}
                    focusScale={1.02}
                    focusBorderColor={focusBorderColor}
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 10,
                      borderRadius: 16,
                      backgroundColor: selected
                        ? colors.primaryContainer
                        : colors.surfaceContainerLow,
                    }}>
                    {selectionMode && (
                      <MaterialCommunityIcons
                        name={selected ? 'checkbox-marked-circle' : 'checkbox-blank-circle-outline'}
                        size={22}
                        color={selected ? colors.primary : colors.onSurfaceVariant}
                      />
                    )}
                    <View
                      style={{
                        width: 52,
                        height: 76,
                        borderRadius: 10,
                        overflow: 'hidden',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: colors.surfaceContainerHigh,
                      }}>
                      {item.poster ? (
                        <Image
                          source={{uri: item.poster}}
                          style={{width: 52, height: 76}}
                          resizeMode="cover"
                        />
                      ) : (
                        <MaterialCommunityIcons
                          name="movie-outline"
                          size={22}
                          color={colors.onSurfaceVariant}
                        />
                      )}
                    </View>
                    <View style={{flex: 1, gap: 4}}>
                      <AppText
                        role="titleSmall"
                        numberOfLines={2}
                        style={{
                          color: selected ? colors.onPrimaryContainer : colors.onSurface,
                        }}>
                        {item.title}
                      </AppText>
                      {episodeLabel ? (
                        <AppText
                          role="bodySmall"
                          numberOfLines={1}
                          style={{
                            color: selected
                              ? colors.onPrimaryContainer
                              : colors.onSurfaceVariant,
                          }}>
                          {episodeLabel}
                        </AppText>
                      ) : null}
                      <AppText
                        role="labelSmall"
                        style={{
                          color: selected
                            ? colors.onPrimaryContainer
                            : colors.onSurfaceVariant,
                        }}>
                        {timeLabel}
                      </AppText>
                    </View>
                  </TVFocusable>
                  {!selectionMode && (
                    <TVFocusable
                      accessibilityRole="button"
                      accessibilityLabel={`Remove ${item.title} from history`}
                      onPress={() => setLog(removeWatchHistoryItems(new Set([key])))}
                      borderRadius={18}
                      focusScale={1.08}
                      focusBorderColor={focusBorderColor}
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 18,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      <MaterialCommunityIcons
                        name="close"
                        size={18}
                        color={colors.onSurfaceVariant}
                      />
                    </TVFocusable>
                  )}
                </View>
              </View>
            );
          }}
        />
        {blurElement}
      </TVFocusGuide>
    </ScreenSafeArea>
  );
}
