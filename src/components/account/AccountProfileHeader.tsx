import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {Pressable, View} from 'react-native';
import type {ProfileSummary} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import Surface from '../ui/Surface';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';
import ProfileAvatar from './ProfileAvatar';

interface AccountProfileHeaderProps {
  profile: ProfileSummary | null;
  username: string | null;
  verifiedEmail: string | null;
  onboardingComplete: boolean;
  isSyncing: boolean;
  paused: boolean;
  liveConnected: boolean;
  incognitoMode: boolean;
  outboxCount: number;
  lastSyncLabel: string;
  lastSyncError: string | null;
  onEditProfile: () => void;
  onSyncNow: () => void;
  onFinishOnboarding: () => void;
  animateAvatar?: boolean;
}

const AccountProfileHeader = React.memo(function AccountProfileHeader({
  profile,
  username,
  verifiedEmail,
  onboardingComplete,
  isSyncing,
  paused,
  liveConnected,
  incognitoMode,
  outboxCount,
  lastSyncLabel,
  lastSyncError,
  onEditProfile,
  onSyncNow,
  onFinishOnboarding,
  animateAvatar = true,
}: AccountProfileHeaderProps) {
  const colors = useM3Colors();

  const statusPill = (() => {
    if (incognitoMode) {
      return {icon: 'incognito' as const, label: 'Incognito on', tone: 'neutral' as const};
    }
    if (isSyncing) {
      return {icon: 'sync' as const, label: 'Syncing…', tone: 'primary' as const};
    }
    if (paused) {
      return {icon: 'pause-circle-outline' as const, label: 'Sync paused', tone: 'neutral' as const};
    }
    if (liveConnected) {
      return {
        icon: 'check-circle-outline' as const,
        label: `Live • ${lastSyncLabel}`,
        tone: 'primary' as const,
      };
    }
    return {
      icon: 'cloud-check-outline' as const,
      label: `Last sync: ${lastSyncLabel}`,
      tone: 'neutral' as const,
    };
  })();

  return (
    <View style={{gap: 14, marginBottom: 24}}>
      <Surface
        level="low"
        style={{
          padding: 18,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
          gap: 16,
        }}>
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 14}}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile icon"
            onPress={onEditProfile}
            style={{position: 'relative'}}>
            {profile ? (
              <ProfileAvatar icon={profile.icon} size={62} animate={animateAvatar} />
            ) : (
              <View
                style={{
                  width: 62,
                  height: 62,
                  borderRadius: 31,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.surfaceContainerHigh,
                }}>
                <MaterialCommunityIcons
                  name="account-outline"
                  size={30}
                  color={colors.onSurfaceVariant}
                />
              </View>
            )}
            <View
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                width: 24,
                height: 24,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: colors.surfaceContainerHighest,
                borderWidth: 2,
                borderColor: colors.surfaceContainerLow,
              }}>
              <MaterialCommunityIcons name="pencil" size={12} color={colors.onSurface} />
            </View>
          </Pressable>

          <View style={{flex: 1, minWidth: 0}}>
            <AppText role="titleLargeEmphasized" numberOfLines={1} style={{color: colors.onSurface}}>
              {profile?.displayName || username || 'Vega User'}
            </AppText>
            <AppText role="bodySmall" numberOfLines={1} style={{color: colors.onSurfaceVariant, marginTop: 2}}>
              {`@${username || 'user'}${verifiedEmail ? ` • ${verifiedEmail}` : ''}`}
            </AppText>
            <View style={{flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8}}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  borderRadius: 999,
                  backgroundColor:
                    statusPill.tone === 'primary'
                      ? colors.primaryContainer
                      : colors.surfaceContainerHigh,
                }}>
                <MaterialCommunityIcons
                  name={statusPill.icon}
                  size={13}
                  color={
                    statusPill.tone === 'primary'
                      ? colors.onPrimaryContainer
                      : colors.onSurfaceVariant
                  }
                />
                <AppText
                  role="labelSmallEmphasized"
                  style={{
                    color:
                      statusPill.tone === 'primary'
                        ? colors.onPrimaryContainer
                        : colors.onSurfaceVariant,
                  }}>
                  {statusPill.label}
                </AppText>
              </View>
              {outboxCount > 0 ? (
                <View
                  style={{
                    paddingHorizontal: 9,
                    paddingVertical: 4,
                    borderRadius: 999,
                    backgroundColor: colors.surfaceContainerHigh,
                  }}>
                  <AppText role="labelSmall" style={{color: colors.onSurfaceVariant}}>
                    {`${outboxCount} pending`}
                  </AppText>
                </View>
              ) : null}
            </View>
          </View>
        </View>

        {lastSyncError ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              paddingHorizontal: 12,
              paddingVertical: 10,
              borderRadius: 14,
              backgroundColor: colors.errorContainer,
            }}>
            <MaterialCommunityIcons
              name="alert-circle-outline"
              size={18}
              color={colors.onErrorContainer}
            />
            <AppText role="bodySmall" style={{flex: 1, color: colors.onErrorContainer}}>
              {lastSyncError}
            </AppText>
          </View>
        ) : null}

        <View style={{flexDirection: 'row', gap: 10}}>
          <View style={{flex: 1}}>
            <AccountActionButton
              label={isSyncing ? 'Syncing…' : 'Sync now'}
              icon="sync"
              variant="tonal"
              compact
              loading={isSyncing}
              disabled={paused}
              onPress={onSyncNow}
            />
          </View>
          <View style={{flex: 1}}>
            <AccountActionButton
              label="Edit profile"
              icon="account-edit-outline"
              variant="outlined"
              compact
              onPress={onEditProfile}
            />
          </View>
        </View>
      </Surface>

      {!onboardingComplete ? (
        <View
          style={{
            padding: 16,
            borderRadius: 24,
            backgroundColor: colors.primaryContainer,
            gap: 12,
          }}>
          <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
            <MaterialCommunityIcons
              name="tune-variant"
              size={22}
              color={colors.onPrimaryContainer}
            />
            <View style={{flex: 1}}>
              <AppText role="titleSmallEmphasized" style={{color: colors.onPrimaryContainer}}>
                Finish sync setup
              </AppText>
              <AppText role="bodySmall" style={{color: colors.onPrimaryContainer, opacity: 0.88}}>
                Choose which categories to sync on this device.
              </AppText>
            </View>
          </View>
          <AccountActionButton
            label="Choose sync options"
            icon="arrow-right"
            compact
            onPress={onFinishOnboarding}
          />
        </View>
      ) : null}
    </View>
  );
});

export default AccountProfileHeader;
