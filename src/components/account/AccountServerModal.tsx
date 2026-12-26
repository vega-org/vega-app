import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useState} from 'react';
import {KeyboardAvoidingView, Modal, Platform, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {verifyAccountServer} from '../../lib/account/apiClient';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

interface AccountServerModalProps {
  visible: boolean;
  currentUrl: string;
  defaultUrl: string;
  onSave: (verifiedUrl: string, serverId: string | null) => void;
  onClose: () => void;
}

export default function AccountServerModal({
  visible,
  currentUrl,
  defaultUrl,
  onSave,
  onClose,
}: AccountServerModalProps) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(currentUrl);
  const [checking, setChecking] = useState(false);
  const [status, setStatus] = useState<{ok: boolean; text: string} | null>(null);

  useEffect(() => {
    if (!visible) return;
    setDraft(currentUrl);
    setStatus(null);
    setChecking(false);
  }, [visible, currentUrl]);

  const trimmed = draft.trim().replace(/\/+$/, '');
  const isCustom = Boolean(defaultUrl && trimmed && trimmed !== defaultUrl);

  const handleVerifyAndSave = async () => {
    if (!trimmed) {
      setStatus({ok: false, text: 'Enter a server URL (https://...)'});
      return;
    }
    setChecking(true);
    setStatus(null);
    const res = await verifyAccountServer(trimmed).catch(err => ({
      compatible: false,
      reason: err instanceof Error ? err.message : 'Unable to reach server',
      url: trimmed,
      meta: null,
    }));
    setChecking(false);
    if (res.compatible && res.meta) {
      setStatus({ok: true, text: `Connected • ${res.meta.serverId}`});
      onSave(res.url, res.meta.serverId);
      onClose();
      return;
    }
    setStatus({ok: false, text: res.reason || 'Server is incompatible'});
  };

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.68)',
          justifyContent: 'flex-end',
        }}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            paddingTop: 20,
            paddingHorizontal: 20,
            paddingBottom: Math.max(22, insets.bottom + 14),
            gap: 14,
          }}>
          <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
            <View style={{flexDirection: 'row', alignItems: 'center', gap: 10}}>
              <MaterialCommunityIcons name="server-network" size={22} color={colors.primary} />
              <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
                Sync server
              </AppText>
            </View>
            <TVFocusable
              accessibilityRole="button"
              accessibilityLabel="Close"
              borderRadius={20}
              onPress={onClose}
              style={{width: 40, height: 40, alignItems: 'center', justifyContent: 'center'}}>
              <MaterialCommunityIcons name="close" size={22} color={colors.onSurfaceVariant} />
            </TVFocusable>
          </View>

          <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
            Use the official Vega sync server or enter your own self-hosted server URL.
          </AppText>

          <TextInput
            value={draft}
            onChangeText={val => {
              setDraft(val);
              setStatus(null);
            }}
            placeholder={defaultUrl || 'https://api.vega-app.in'}
            placeholderTextColor={colors.onSurfaceVariant}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            returnKeyType="done"
            onSubmitEditing={() => void handleVerifyAndSave()}
            style={{
              borderRadius: 16,
              borderWidth: 1,
              borderColor: status && !status.ok ? colors.error : colors.outlineVariant,
              backgroundColor: colors.surfaceContainerHighest,
              color: colors.onSurface,
              paddingHorizontal: 16,
              paddingVertical: 13,
              fontSize: 15,
            }}
          />

          {status ? (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 12,
                backgroundColor: status.ok ? colors.primaryContainer : colors.errorContainer,
              }}>
              <MaterialCommunityIcons
                name={status.ok ? 'check-circle-outline' : 'alert-circle-outline'}
                size={18}
                color={status.ok ? colors.onPrimaryContainer : colors.onErrorContainer}
              />
              <AppText
                role="bodySmall"
                style={{
                  flex: 1,
                  color: status.ok ? colors.onPrimaryContainer : colors.onErrorContainer,
                }}>
                {status.text}
              </AppText>
            </View>
          ) : null}

          <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
            {isCustom ? (
              <AccountActionButton
                label="Reset"
                variant="outlined"
                fullWidth={false}
                disabled={checking}
                onPress={() => {
                  setDraft(defaultUrl);
                  setStatus(null);
                }}
              />
            ) : null}
            <View style={{flex: 1}}>
              <AccountActionButton
                label={checking ? 'Verifying…' : 'Verify & use server'}
                icon="check"
                loading={checking}
                onPress={() => void handleVerifyAndSave()}
              />
            </View>
          </View>
        </TVFocusGuide>
      </KeyboardAvoidingView>
    </Modal>
  );
}
