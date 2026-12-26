import React, {useState} from 'react';
import {Alert, Modal, Pressable, ScrollView, Switch, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {accountSyncEngine} from '../../lib/account/syncEngine';
import {createCategoryMap} from '../../lib/account/syncStateStore';
import {SYNC_CATEGORIES, type SyncCategory, type SyncSummaryResponse} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusGuide} from '../tv';
import {getSwitchColors} from '../ui/switchColors';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

export const VISIBLE_SYNC_CATEGORIES: readonly SyncCategory[] = [
  'settings',
  'history',
  'progress',
  'library',
  'imports',
  'sources',
  'providers',
  'feed',
  'follows',
];

export const CATEGORY_LABELS: Record<SyncCategory, string> = {
  settings: 'Settings',
  history: 'Watch history',
  progress: 'Continue Watching',
  library: 'Library & collections',
  imports: 'Imported lists',
  sources: 'Provider sources (inventory)',
  providers: 'Installed providers (inventory)',
  feed: 'Feed tab',
  follows: 'Followed shows',
  status: 'Personal watch status',
  ratings: 'My ratings',
  lists: 'Custom lists',
  notes: 'Private watch notes',
};

interface Props {
  visible: boolean;
  summary: SyncSummaryResponse | null;
  localCounts: Record<SyncCategory, number>;
  onComplete: (openRestoreReview?: boolean) => void;
}

export default function SyncOnboardingModal({
  visible,
  summary,
  localCounts,
  onComplete,
}: Props) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [customizing, setCustomizing] = useState(false);
  const [selected, setSelected] = useState<Record<SyncCategory, boolean>>(() =>
    createCategoryMap(() => true),
  );
  const [mergeGuest, setMergeGuest] = useState(true);
  const [busy, setBusy] = useState(false);

  const cloudCounts = new Map<SyncCategory, number>();
  for (const c of summary?.categories ?? []) {
    cloudCounts.set(c.category, c.recordCount);
  }
  const hasCloudProviders =
    (cloudCounts.get('sources') ?? 0) > 0 || (cloudCounts.get('providers') ?? 0) > 0;
  const hasGuestData = Object.values(localCounts).some(n => n > 0);

  const finish = async (mode: 'all' | 'custom' | 'local') => {
    setBusy(true);
    try {
      await accountSyncEngine.completeOnboarding({
        mode,
        categories: mode === 'custom' ? selected : undefined,
        mergeGuestData: mode !== 'local' && hasGuestData && mergeGuest,
      });
      onComplete(mode !== 'local' && hasCloudProviders);
    } catch (error) {
      Alert.alert('Sync setup failed', error instanceof Error ? error.message : 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => {}}>
      <View style={{flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'flex-end'}}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingTop: 22,
            paddingHorizontal: 20,
            paddingBottom: Math.max(18, insets.bottom + 10),
            maxHeight: '88%',
          }}>
          <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
            Choose what to sync
          </AppText>
          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 4, marginBottom: 14}}>
            Pick which Vega data to keep in sync across your devices.
          </AppText>

          <ScrollView
            showsVerticalScrollIndicator={false}
            style={{flexShrink: 1}}
            contentContainerStyle={{paddingBottom: 12}}>
            {hasGuestData ? (
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{checked: mergeGuest}}
                onPress={() => setMergeGuest(prev => !prev)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 14,
                  paddingVertical: 13,
                  borderRadius: 18,
                  backgroundColor: colors.surfaceContainer,
                  marginBottom: 12,
                }}>
                <View style={{flex: 1, paddingRight: 12}}>
                  <AppText role="bodyLarge" style={{color: colors.onSurface}}>
                    Merge local guest data
                  </AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 2}}>
                    Import your existing data on this device into your account.
                  </AppText>
                </View>
                <Switch
                  value={mergeGuest}
                  onValueChange={setMergeGuest}
                  {...getSwitchColors(colors, mergeGuest)}
                />
              </Pressable>
            ) : null}

            {customizing ? (
              <View
                style={{
                  borderRadius: 20,
                  backgroundColor: colors.surfaceContainer,
                  overflow: 'hidden',
                }}>
                {VISIBLE_SYNC_CATEGORIES.map((category, idx) => {
                  const local = localCounts[category] ?? 0;
                  const cloud = cloudCounts.get(category) ?? 0;
                  const checked = selected[category];
                  return (
                    <Pressable
                      key={category}
                      accessibilityRole="switch"
                      accessibilityState={{checked}}
                      onPress={() => setSelected(prev => ({...prev, [category]: !prev[category]}))}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingVertical: 12,
                        paddingHorizontal: 14,
                        borderBottomWidth: idx < VISIBLE_SYNC_CATEGORIES.length - 1 ? 1 : 0,
                        borderBottomColor: colors.outlineVariant,
                      }}>
                      <View style={{flex: 1, paddingRight: 10}}>
                        <AppText role="bodyLarge" style={{color: colors.onSurface}}>
                          {CATEGORY_LABELS[category]}
                        </AppText>
                        <AppText role="bodySmall" style={{color: colors.onSurfaceVariant, marginTop: 2}}>
                          {`Local: ${local} • Cloud: ${cloud}`}
                        </AppText>
                      </View>
                      <Switch
                        value={checked}
                        onValueChange={val => setSelected(prev => ({...prev, [category]: val}))}
                        {...getSwitchColors(colors, checked)}
                      />
                    </Pressable>
                  );
                })}
              </View>
            ) : null}
          </ScrollView>

          <View
            style={{
              gap: 10,
              paddingTop: 12,
              borderTopWidth: customizing ? 1 : 0,
              borderTopColor: colors.outlineVariant,
            }}>
            {customizing ? (
              <AccountActionButton
                label={busy ? 'Setting up…' : 'Save selection & sync'}
                icon="check"
                loading={busy}
                onPress={() => void finish('custom')}
              />
            ) : (
              <AccountActionButton
                label={busy ? 'Setting up…' : 'Sync all'}
                icon="cloud-sync-outline"
                loading={busy}
                onPress={() => void finish('all')}
              />
            )}
            <AccountActionButton
              label={customizing ? 'Back to quick setup' : 'Choose categories'}
              icon={customizing ? 'arrow-left' : 'tune-variant'}
              variant="tonal"
              disabled={busy}
              onPress={() => setCustomizing(prev => !prev)}
            />
            <AccountActionButton
              label="Stay local for now"
              variant="text"
              compact
              disabled={busy}
              onPress={() => void finish('local')}
            />
          </View>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
