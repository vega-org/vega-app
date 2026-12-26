import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React from 'react';
import {View} from 'react-native';
import {isTV} from '../../lib/tv';
import {useM3Colors} from '../../theme/M3PaletteContext';
import SettingsRow from '../ui/SettingsRow';
import SettingsSection from '../ui/SettingsSection';
import Surface from '../ui/Surface';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

interface AccountSignedOutHeroProps {
  apiUrl: string;
  defaultApiUrl: string;
  verifiedServerId: string | null;
  authBusy: boolean;
  onInAppSignIn: () => void;
  onInAppSignUp: () => void;
  onBrowserSignIn: () => void;
  onQrSignIn: () => void;
  onOpenServerModal: () => void;
}

const SYNC_HIGHLIGHTS: ReadonlyArray<{
  icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  label: string;
}> = [
  {icon: 'history', label: 'Watch history'},
  {icon: 'play-circle-outline', label: 'Continue Watching'},
  {icon: 'bookmark-outline', label: 'Library & Feed'},
  {icon: 'cog-outline', label: 'Settings & follows'},
];

function formatHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export default function AccountSignedOutHero({
  apiUrl,
  defaultApiUrl,
  verifiedServerId,
  authBusy,
  onInAppSignIn,
  onInAppSignUp,
  onBrowserSignIn,
  onQrSignIn,
  onOpenServerModal,
}: AccountSignedOutHeroProps) {
  const colors = useM3Colors();
  const isCustomServer = Boolean(defaultApiUrl && apiUrl && apiUrl !== defaultApiUrl);
  const hostLabel = formatHost(apiUrl || defaultApiUrl);
  const serverDescription = verifiedServerId
    ? `${hostLabel} • Connected (${verifiedServerId})`
    : isCustomServer
      ? `Custom • ${hostLabel}`
      : `${hostLabel} • Default server`;

  return (
    <>
      <Surface
        level="low"
        style={{
          padding: 22,
          marginBottom: 24,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
        }}>
        <View style={{alignItems: 'center', marginBottom: 18}}>
          <View
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.primaryContainer,
              marginBottom: 14,
            }}>
            <MaterialCommunityIcons
              name="cloud-sync-outline"
              size={32}
              color={colors.onPrimaryContainer}
            />
          </View>
          <AppText
            role="titleLargeEmphasized"
            style={{color: colors.onSurface, textAlign: 'center'}}>
            Sync across your devices
          </AppText>
          <AppText
            role="bodyMedium"
            style={{
              color: colors.onSurfaceVariant,
              textAlign: 'center',
              marginTop: 6,
              paddingHorizontal: 6,
            }}>
            Back up your Vega data and pick up right where you left off. Optional — Vega works fully
            offline without an account.
          </AppText>
        </View>

        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: 8,
            marginBottom: 20,
          }}>
          {SYNC_HIGHLIGHTS.map(item => (
            <View
              key={item.label}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                paddingHorizontal: 11,
                paddingVertical: 6,
                borderRadius: 999,
                backgroundColor: colors.surfaceContainerHigh,
              }}>
              <MaterialCommunityIcons name={item.icon} size={15} color={colors.primary} />
              <AppText role="labelMedium" style={{color: colors.onSurface}}>
                {item.label}
              </AppText>
            </View>
          ))}
        </View>

        <View style={{gap: 10}}>
          <AccountActionButton
            label="Sign in"
            icon="login"
            disabled={authBusy}
            onPress={onInAppSignIn}
          />
          <AccountActionButton
            label="Create account"
            icon="account-plus-outline"
            variant="outlined"
            disabled={authBusy}
            onPress={onInAppSignUp}
          />
        </View>
      </Surface>

      <SettingsSection title="More options">
        {!isTV ? (
          <SettingsRow
            title="Sign in with browser"
            description={authBusy ? 'Opening browser…' : 'Use browser password manager or OAuth'}
            icon="open-in-new"
            divider
            onPress={onBrowserSignIn}
          />
        ) : null}
        <SettingsRow
          title="Sign in with QR code"
          description="Approve sign-in from another signed-in device"
          icon="qrcode"
          divider
          onPress={onQrSignIn}
        />
        <SettingsRow
          title="Sync server"
          description={serverDescription}
          icon="server-network"
          divider={false}
          onPress={onOpenServerModal}
        />
      </SettingsSection>
    </>
  );
}
