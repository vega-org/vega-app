import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {Platform, Pressable, View} from 'react-native';
import ProfileAvatar from '../../../components/account/ProfileAvatar';
import {TVFocusable} from '../../../components/tv';
import {rippleColor} from '../../../components/ui/rippleColor';
import AppText from '../../../components/ui/Text';
import usePersonalTrackingStore from '../../../lib/account/personalTrackingStore';
import useSyncStateStore from '../../../lib/account/syncStateStore';
import {isTV} from '../../../lib/tv';
import {useM3Colors} from '../../../theme/M3PaletteContext';

interface AccountSettingsCardProps {
  onPress: () => void;
}

const AccountSettingsCard = React.memo(function AccountSettingsCard({
  onPress,
}: AccountSettingsCardProps) {
  const colors = useM3Colors();
  const signedIn = useSyncStateStore(s => s.signedIn);
  const onboardingComplete = useSyncStateStore(s => s.onboardingComplete);
  const account = useSyncStateStore(s => s.account);
  const primaryProfile = useSyncStateStore(s => s.primaryProfile);
  const isSyncing = useSyncStateStore(s => s.isSyncing);
  const paused = useSyncStateStore(s => s.paused);
  const liveConnected = useSyncStateStore(s => s.liveConnected);
  const lastSyncError = useSyncStateStore(s => s.lastSyncError);
  const conflictCount = useSyncStateStore(s => s.conflicts.length);
  const pendingInventory = useSyncStateStore(s => s.pendingProviderInventory);
  const incognitoMode = usePersonalTrackingStore(s => s.incognitoMode);

  const pendingRestoreCount =
    pendingInventory.sources.filter(s => !s.alreadyConfigured).length +
    pendingInventory.providers.filter(p => !p.alreadyInstalled).length;

  const title = signedIn
    ? primaryProfile?.displayName || account?.username || 'Vega Account'
    : 'Vega Account';

  const statusText = (() => {
    if (!signedIn) {
      return 'Sign in to sync library, history & settings';
    }
    const handle = account?.username ? `@${account.username}` : 'Signed in';
    if (!onboardingComplete) return `${handle} • Finish sync setup`;
    if (incognitoMode) return `${handle} • Incognito on`;
    if (lastSyncError) return `${handle} • Sync issue`;
    if (isSyncing) return `${handle} • Syncing…`;
    if (paused) return `${handle} • Sync paused`;
    if (liveConnected) return `${handle} • Cloud sync active`;
    return `${handle} • Cloud sync`;
  })();

  const highlightSubtitle = signedIn && (!onboardingComplete || Boolean(lastSyncError));
  const attentionCount = signedIn ? pendingRestoreCount + conflictCount : 0;

  const body = (focused = false) => (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 14,
        gap: 14,
        backgroundColor: focused ? colors.surfaceContainerHigh : 'transparent',
      }}>
      {signedIn ? (
        <View style={{position: 'relative'}}>
          {primaryProfile ? (
            <ProfileAvatar icon={primaryProfile.icon} size={50} animate={false} />
          ) : (
            <View
              style={{
                width: 50,
                height: 50,
                borderRadius: 25,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.surfaceContainerHigh,
              }}>
              <MaterialCommunityIcons
                name="account-outline"
                size={26}
                color={colors.onSurfaceVariant}
              />
            </View>
          )}
          {liveConnected && !paused && !incognitoMode ? (
            <View
              style={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: 14,
                height: 14,
                borderRadius: 7,
                backgroundColor: colors.primary,
                borderWidth: 2.5,
                borderColor: colors.surfaceContainerLow,
              }}
            />
          ) : null}
        </View>
      ) : (
        <View
          style={{
            width: 50,
            height: 50,
            borderRadius: 25,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.primaryContainer,
          }}>
          <MaterialCommunityIcons
            name="account-circle-outline"
            size={28}
            color={colors.onPrimaryContainer}
          />
        </View>
      )}

      <View style={{flex: 1, minWidth: 0}}>
        <AppText role="titleMediumEmphasized" numberOfLines={1} style={{color: colors.onSurface}}>
          {title}
        </AppText>
        <AppText
          role="bodySmall"
          numberOfLines={1}
          style={{
            marginTop: 2,
            color: highlightSubtitle
              ? lastSyncError
                ? colors.error
                : colors.primary
              : colors.onSurfaceVariant,
          }}>
          {statusText}
        </AppText>
      </View>

      {!signedIn ? (
        <View
          style={{
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 999,
            backgroundColor: colors.primary,
          }}>
          <AppText role="labelMediumEmphasized" style={{color: colors.onPrimary}}>
            Sign in
          </AppText>
        </View>
      ) : (
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
          {attentionCount > 0 ? (
            <View
              style={{
                minWidth: 22,
                height: 22,
                paddingHorizontal: 6,
                borderRadius: 11,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.primaryContainer,
              }}>
              <AppText role="labelSmallEmphasized" style={{color: colors.onPrimaryContainer}}>
                {attentionCount}
              </AppText>
            </View>
          ) : null}
          <MaterialCommunityIcons
            name="chevron-right"
            size={22}
            color={colors.onSurfaceVariant}
          />
        </View>
      )}
    </View>
  );

  const wrapperStyle = {
    marginBottom: 22,
    borderRadius: isTV ? 24 : 28,
    backgroundColor: colors.surfaceContainerLow,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    overflow: 'hidden' as const,
  };

  if (isTV) {
    return (
      <View style={wrapperStyle}>
        <TVFocusable
          accessibilityRole="button"
          accessibilityLabel={title}
          borderRadius={24}
          focusScale={1}
          onPress={onPress}
          style={{width: '100%'}}>
          {({focused}) => body(focused)}
        </TVFocusable>
      </View>
    );
  }

  return (
    <View style={wrapperStyle}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        android_ripple={{color: rippleColor(colors.onSurface)}}
        onPress={onPress}
        style={({pressed}) => ({
          backgroundColor:
            pressed && Platform.OS !== 'android' ? colors.surfaceContainerHigh : 'transparent',
        })}>
        {body(false)}
      </Pressable>
    </View>
  );
});

export default AccountSettingsCard;
