import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useRef, useState} from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from 'react-native';
import {
  signInWithCredentials,
  signUpWithCredentials,
  verifyTwoFactorSignIn,
} from '../../lib/account/authFlow';
import type {ServerMeta} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import AppText from '../ui/Text';
import AccountActionButton from './AccountActionButton';

export type AccountAuthMode = 'signin' | 'signup';

interface AccountAuthModalProps {
  visible: boolean;
  initialMode?: AccountAuthMode;
  apiUrl: string;
  webOrigin: string;
  onSuccess: () => void;
  onClose: () => void;
}

interface PendingTwoFactor {
  apiUrl: string;
  webOrigin: string;
  serverMeta: ServerMeta;
  twoFactorToken: string;
}

export default function AccountAuthModal({
  visible,
  initialMode = 'signin',
  apiUrl,
  webOrigin,
  onSuccess,
  onClose,
}: AccountAuthModalProps) {
  const colors = useM3Colors();
  const [mode, setMode] = useState<AccountAuthMode>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [twoFactor, setTwoFactor] = useState<PendingTwoFactor | null>(null);
  const [twoFaCode, setTwoFaCode] = useState('');
  const [useBackupCode, setUseBackupCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!visible) {
      abortRef.current?.abort();
      abortRef.current = null;
      return;
    }
    setMode(initialMode);
    setName('');
    setEmail('');
    setPassword('');
    setShowPassword(false);
    setTwoFactor(null);
    setTwoFaCode('');
    setUseBackupCode(false);
    setBusy(false);
    setError(null);
  }, [visible, initialMode]);

  const inputStyle = {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.outlineVariant,
    backgroundColor: colors.surfaceContainerHighest,
    color: colors.onSurface,
    paddingHorizontal: 15,
    paddingVertical: 12,
    fontSize: 15,
  };

  const handleSignIn = async () => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      const result = await signInWithCredentials({
        apiUrl,
        webOrigin,
        email: trimmedEmail,
        password,
        signal: controller.signal,
      });
      if (result.status === 'two_factor_required') {
        setTwoFactor({
          apiUrl: result.apiUrl,
          webOrigin: result.webOrigin,
          serverMeta: result.serverMeta,
          twoFactorToken: result.twoFactorToken,
        });
        setTwoFaCode('');
        setUseBackupCode(false);
        return;
      }
      onSuccess();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Sign-in failed');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignUp = async () => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName) {
      setError('Enter a display name.');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      await signUpWithCredentials({
        apiUrl,
        webOrigin,
        name: trimmedName,
        email: trimmedEmail,
        password,
        signal: controller.signal,
      });
      onSuccess();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Could not create account');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyTwoFactor = async () => {
    if (!twoFactor) return;
    if (!twoFaCode.trim()) {
      setError('Enter your verification code.');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setError(null);
    try {
      await verifyTwoFactorSignIn({
        ...twoFactor,
        code: twoFaCode,
        useBackup: useBackupCode,
        signal: controller.signal,
      });
      onSuccess();
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : 'Invalid verification code');
      }
    } finally {
      setBusy(false);
    }
  };

  const title = twoFactor
    ? 'Two-factor verification'
    : mode === 'signup'
      ? 'Create account'
      : 'Sign in';

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.72)',
          justifyContent: 'center',
          paddingHorizontal: 20,
          paddingVertical: 24,
        }}>
        <ScrollView
          bounces={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{flexGrow: 1, justifyContent: 'center'}}>
          <TVFocusGuide
            autoFocus
            style={{
              width: '100%',
              maxWidth: 420,
              alignSelf: 'center',
              backgroundColor: colors.surfaceContainerHigh,
              borderRadius: 28,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
              padding: 22,
              gap: 16,
            }}>
            <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}}>
              <View style={{flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1}}>
                <View
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.primaryContainer,
                  }}>
                  <MaterialCommunityIcons
                    name={twoFactor ? 'shield-key-outline' : 'account-circle-outline'}
                    size={22}
                    color={colors.onPrimaryContainer}
                  />
                </View>
                <View style={{flex: 1}}>
                  <AppText role="titleLargeEmphasized" style={{color: colors.onSurface}}>
                    {title}
                  </AppText>
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    Vega Account
                  </AppText>
                </View>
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

            {!twoFactor ? (
              <View
                style={{
                  flexDirection: 'row',
                  padding: 4,
                  borderRadius: 16,
                  backgroundColor: colors.surfaceContainerHighest,
                  gap: 4,
                }}>
                {(['signin', 'signup'] as const).map(tab => {
                  const active = mode === tab;
                  return (
                    <Pressable
                      key={tab}
                      accessibilityRole="tab"
                      accessibilityState={{selected: active}}
                      disabled={busy}
                      onPress={() => {
                        setMode(tab);
                        setError(null);
                      }}
                      style={{
                        flex: 1,
                        paddingVertical: 9,
                        borderRadius: 12,
                        alignItems: 'center',
                        backgroundColor: active ? colors.primary : 'transparent',
                      }}>
                      <AppText
                        role="labelLargeEmphasized"
                        style={{color: active ? colors.onPrimary : colors.onSurfaceVariant}}>
                        {tab === 'signin' ? 'Sign in' : 'Create account'}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {error ? (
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
                  {error}
                </AppText>
              </View>
            ) : null}

            {twoFactor ? (
              <View style={{gap: 12}}>
                <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                  Enter the 6-digit code from your authenticator app or use a backup code.
                </AppText>
                <TextInput
                  value={twoFaCode}
                  onChangeText={val => {
                    setTwoFaCode(val);
                    setError(null);
                  }}
                  placeholder={useBackupCode ? 'Backup code' : '123456'}
                  placeholderTextColor={colors.onSurfaceVariant}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType={useBackupCode ? 'default' : 'number-pad'}
                  returnKeyType="done"
                  onSubmitEditing={() => void handleVerifyTwoFactor()}
                  style={{...inputStyle, textAlign: 'center', letterSpacing: 4, fontWeight: '700'}}
                />
                <Pressable
                  onPress={() => setUseBackupCode(prev => !prev)}
                  style={{flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4}}>
                  <MaterialCommunityIcons
                    name={useBackupCode ? 'checkbox-marked' : 'checkbox-blank-outline'}
                    size={20}
                    color={useBackupCode ? colors.primary : colors.onSurfaceVariant}
                  />
                  <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                    Use a one-time backup code
                  </AppText>
                </Pressable>
                <View style={{flexDirection: 'row', gap: 10, marginTop: 4}}>
                  <AccountActionButton
                    label="Back"
                    variant="outlined"
                    fullWidth={false}
                    disabled={busy}
                    onPress={() => {
                      setTwoFactor(null);
                      setError(null);
                    }}
                  />
                  <View style={{flex: 1}}>
                    <AccountActionButton
                      label={busy ? 'Verifying…' : 'Verify & continue'}
                      icon="check"
                      loading={busy}
                      onPress={() => void handleVerifyTwoFactor()}
                    />
                  </View>
                </View>
              </View>
            ) : (
              <View style={{gap: 12}}>
                {mode === 'signup' ? (
                  <View style={{gap: 6}}>
                    <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>
                      Display name
                    </AppText>
                    <TextInput
                      value={name}
                      onChangeText={val => {
                        setName(val);
                        setError(null);
                      }}
                      placeholder="Your name"
                      placeholderTextColor={colors.onSurfaceVariant}
                      autoCapitalize="words"
                      maxLength={100}
                      returnKeyType="next"
                      style={inputStyle}
                    />
                  </View>
                ) : null}

                <View style={{gap: 6}}>
                  <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>
                    Email
                  </AppText>
                  <TextInput
                    value={email}
                    onChangeText={val => {
                      setEmail(val);
                      setError(null);
                    }}
                    placeholder="you@example.com"
                    placeholderTextColor={colors.onSurfaceVariant}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    returnKeyType="next"
                    style={inputStyle}
                  />
                </View>

                <View style={{gap: 6}}>
                  <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>
                    Password
                  </AppText>
                  <View style={{position: 'relative', justifyContent: 'center'}}>
                    <TextInput
                      value={password}
                      onChangeText={val => {
                        setPassword(val);
                        setError(null);
                      }}
                      placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                      placeholderTextColor={colors.onSurfaceVariant}
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="done"
                      onSubmitEditing={() =>
                        void (mode === 'signup' ? handleSignUp() : handleSignIn())
                      }
                      style={{...inputStyle, paddingRight: 46}}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      onPress={() => setShowPassword(prev => !prev)}
                      style={{
                        position: 'absolute',
                        right: 6,
                        width: 36,
                        height: 36,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}>
                      <MaterialCommunityIcons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={20}
                        color={colors.onSurfaceVariant}
                      />
                    </Pressable>
                  </View>
                </View>

                <View style={{marginTop: 6}}>
                  <AccountActionButton
                    label={
                      busy
                        ? mode === 'signup'
                          ? 'Creating account…'
                          : 'Signing in…'
                        : mode === 'signup'
                          ? 'Create account'
                          : 'Sign in'
                    }
                    icon={mode === 'signup' ? 'account-plus-outline' : 'login'}
                    loading={busy}
                    onPress={() => void (mode === 'signup' ? handleSignUp() : handleSignIn())}
                  />
                </View>
              </View>
            )}
          </TVFocusGuide>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
