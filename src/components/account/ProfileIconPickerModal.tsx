import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useEffect, useState} from 'react';
import {Modal, ScrollView, TextInput, View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {
  ANIMATED_DICEBEAR_STYLE_OPTIONS,
  computeGravatarUrl,
  DICEBEAR_SEED_MAX_LENGTH,
  generateRandomDiceBearSeed,
  isAnimatedDiceBearStyle,
  makeDiceBearPresetId,
  parseDiceBearPresetId,
  sanitizeDiceBearSeed,
  STATIC_DICEBEAR_STYLE_OPTIONS,
  validatePublicAvatarUrl,
} from '../../lib/account/iconPresets';
import {
  DEFAULT_DICEBEAR_STYLE,
  DEFAULT_PRESET_ICON_ID,
  type DiceBearStyleId,
  type ProfileIconDisplay,
  type ProfileIconSelection,
  type ProfileIconType,
} from '../../lib/account/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from '../tv';
import Button from '../ui/Button';
import AppText from '../ui/Text';
import ProfileAvatar from './ProfileAvatar';

interface Props {
  visible: boolean;
  initialDisplayName: string;
  initialIcon?: ProfileIconDisplay | null;
  verifiedEmail: string | null;
  saving?: boolean;
  onCancel: () => void;
  onSave: (payload: {displayName: string; icon: ProfileIconSelection}) => void;
}

export default function ProfileIconPickerModal({
  visible,
  initialDisplayName,
  initialIcon,
  verifiedEmail,
  saving = false,
  onCancel,
  onSave,
}: Props) {
  const colors = useM3Colors();
  const insets = useSafeAreaInsets();
  const initialParsed = parseDiceBearPresetId(initialIcon?.presetId);
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [mode, setMode] = useState<ProfileIconType>(initialIcon?.iconType ?? 'preset');
  const [selectedStyle, setSelectedStyle] = useState<DiceBearStyleId>(initialParsed.style);
  const [seedInput, setSeedInput] = useState(initialParsed.seed);
  const [urlInput, setUrlInput] = useState(initialIcon?.url ?? '');
  const [gravatarPreview, setGravatarPreview] = useState<string | null>(initialIcon?.gravatarUrl ?? null);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    const parsed = parseDiceBearPresetId(initialIcon?.presetId);
    setDisplayName(initialDisplayName);
    setMode(initialIcon?.iconType ?? 'preset');
    setSelectedStyle(parsed.style);
    setSeedInput(parsed.seed);
    setUrlInput(initialIcon?.url ?? '');
    setGravatarPreview(initialIcon?.gravatarUrl ?? null);
    setErrorText(null);
  }, [visible, initialDisplayName, initialIcon]);

  useEffect(() => {
    if (!visible || mode !== 'gravatar' || !verifiedEmail) {
      setGravatarPreview(null);
      return;
    }
    let cancelled = false;
    computeGravatarUrl(verifiedEmail)
      .then(url => {
        if (!cancelled) setGravatarPreview(url);
      })
      .catch(() => {
        if (!cancelled) setGravatarPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, mode, verifiedEmail]);

  const effectiveSeed = sanitizeDiceBearSeed(seedInput || displayName || 'orbit');
  const effectivePresetId = makeDiceBearPresetId(selectedStyle, effectiveSeed);

  const previewIcon: ProfileIconDisplay =
    mode === 'preset'
      ? {
          iconType: 'preset',
          presetId: effectivePresetId,
          url: null,
          gravatarUrl: null,
          fallbackPresetId: DEFAULT_PRESET_ICON_ID,
        }
      : mode === 'url'
        ? {
            iconType: 'url',
            presetId: null,
            url: validatePublicAvatarUrl(urlInput).ok ? urlInput.trim() : null,
            gravatarUrl: null,
            fallbackPresetId: DEFAULT_PRESET_ICON_ID,
          }
        : {
            iconType: 'gravatar',
            presetId: null,
            url: null,
            gravatarUrl: gravatarPreview,
            fallbackPresetId: DEFAULT_PRESET_ICON_ID,
          };

  const handleSave = () => {
    const cleanName = displayName.trim();
    if (!cleanName) {
      setErrorText('Display name is required.');
      return;
    }
    if (mode === 'url') {
      const check = validatePublicAvatarUrl(urlInput);
      if (!check.ok) {
        setErrorText(check.reason);
        return;
      }
      setErrorText(null);
      onSave({displayName: cleanName, icon: {iconType: 'url', iconValue: check.url}});
      return;
    }
    if (mode === 'gravatar') {
      if (!verifiedEmail) {
        setErrorText('Verify your account email before selecting Gravatar.');
        return;
      }
      setErrorText(null);
      onSave({displayName: cleanName, icon: {iconType: 'gravatar', iconValue: null}});
      return;
    }
    setErrorText(null);
    onSave({displayName: cleanName, icon: {iconType: 'preset', iconValue: effectivePresetId}});
  };

  if (!visible) {
    return null;
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onCancel}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.6)',
          justifyContent: 'flex-end',
        }}>
        <TVFocusGuide
          autoFocus
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            paddingTop: 20,
            paddingHorizontal: 20,
            paddingBottom: Math.max(20, insets.bottom + 12),
            maxHeight: '88%',
          }}>
          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <AppText role="titleLarge" style={{color: colors.onSurface, marginBottom: 14}}>
              Profile & icon
            </AppText>

            <View style={{alignItems: 'center', marginBottom: 16, gap: 8}}>
              <ProfileAvatar icon={previewIcon} size={84} animate />
              {mode === 'preset' && isAnimatedDiceBearStyle(selectedStyle) ? (
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 3,
                    borderRadius: 999,
                    backgroundColor: colors.secondaryContainer,
                  }}>
                  <View
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: colors.primary,
                    }}
                  />
                  <AppText role="labelSmall" style={{color: colors.onSecondaryContainer}}>
                    Animated
                  </AppText>
                </View>
              ) : null}
            </View>

            <AppText role="labelLarge" style={{color: colors.onSurfaceVariant, marginBottom: 6}}>
              Display name
            </AppText>
            <TextInput
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your name"
              placeholderTextColor={colors.onSurfaceVariant}
              maxLength={100}
              style={{
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.outlineVariant,
                backgroundColor: colors.surfaceContainer,
                color: colors.onSurface,
                paddingHorizontal: 14,
                paddingVertical: 10,
                marginBottom: 16,
              }}
            />

            <View style={{flexDirection: 'row', gap: 8, marginBottom: 14}}>
              {(
                [
                  {id: 'preset', label: 'DiceBear'},
                  {id: 'url', label: 'Image URL'},
                  {id: 'gravatar', label: 'Gravatar'},
                ] as const
              ).map(tab => {
                const selected = mode === tab.id;
                return (
                  <TVFocusable
                    key={tab.id}
                    borderRadius={12}
                    onPress={() => {
                      setMode(tab.id);
                      setErrorText(null);
                    }}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      alignItems: 'center',
                      borderRadius: 12,
                      backgroundColor: selected
                        ? colors.secondaryContainer
                        : colors.surfaceContainer,
                      borderWidth: 1,
                      borderColor: selected ? colors.primary : colors.outlineVariant,
                    }}>
                    <AppText
                      role="labelLarge"
                      style={{
                        color: selected ? colors.onSecondaryContainer : colors.onSurface,
                      }}>
                      {tab.label}
                    </AppText>
                  </TVFocusable>
                );
              })}
            </View>

            {mode === 'preset' ? (
              <View style={{gap: 12, marginBottom: 12}}>
                <View>
                  <AppText role="labelLarge" style={{color: colors.onSurfaceVariant, marginBottom: 6}}>
                    Avatar seed
                  </AppText>
                  <View style={{flexDirection: 'row', gap: 8, alignItems: 'center'}}>
                    <TextInput
                      value={seedInput}
                      onChangeText={setSeedInput}
                      placeholder="Type any word or name"
                      placeholderTextColor={colors.onSurfaceVariant}
                      maxLength={DICEBEAR_SEED_MAX_LENGTH}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={{
                        flex: 1,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: colors.outlineVariant,
                        backgroundColor: colors.surfaceContainer,
                        color: colors.onSurface,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                      }}
                    />
                    <TVFocusable
                      accessibilityRole="button"
                      accessibilityLabel="Shuffle avatar seed"
                      borderRadius={12}
                      onPress={() => setSeedInput(generateRandomDiceBearSeed())}
                      style={{
                        height: 44,
                        width: 44,
                        borderRadius: 12,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: colors.surfaceContainer,
                        borderWidth: 1,
                        borderColor: colors.outlineVariant,
                      }}>
                      <MaterialCommunityIcons
                        name="dice-multiple-outline"
                        size={20}
                        color={colors.onSurface}
                      />
                    </TVFocusable>
                  </View>
                </View>

                <View style={{gap: 10}}>
                  <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor: colors.primary,
                      }}
                    />
                    <AppText role="labelMedium" style={{color: colors.onSurfaceVariant}}>
                      Animated
                    </AppText>
                  </View>
                  <View style={{flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4}}>
                    {ANIMATED_DICEBEAR_STYLE_OPTIONS.map(item => {
                      const selected = selectedStyle === item.id;
                      return (
                        <View key={item.id} style={{width: '25%', padding: 4}}>
                          <TVFocusable
                            borderRadius={14}
                            accessibilityRole="button"
                            accessibilityLabel={`${item.label} animated`}
                            onPress={() => setSelectedStyle(item.id)}
                            style={{
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              paddingVertical: 8,
                              paddingHorizontal: 4,
                              borderRadius: 14,
                              backgroundColor: selected
                                ? colors.secondaryContainer
                                : colors.surfaceContainer,
                              borderWidth: selected ? 2 : 1,
                              borderColor: selected ? colors.primary : colors.outlineVariant,
                            }}>
                            <ProfileAvatar
                              presetId={makeDiceBearPresetId(item.id, effectiveSeed)}
                              size={48}
                              animate={false}
                            />
                            <AppText
                              role="labelSmall"
                              numberOfLines={1}
                              style={{
                                color: selected ? colors.onSecondaryContainer : colors.onSurfaceVariant,
                              }}>
                              {item.label}
                            </AppText>
                          </TVFocusable>
                        </View>
                      );
                    })}
                  </View>

                  <AppText role="labelMedium" style={{color: colors.onSurfaceVariant, marginTop: 4}}>
                    Classic
                  </AppText>
                  <View style={{flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4}}>
                    {STATIC_DICEBEAR_STYLE_OPTIONS.map(item => {
                      const selected = selectedStyle === item.id;
                      return (
                        <View key={item.id} style={{width: '25%', padding: 4}}>
                          <TVFocusable
                            borderRadius={14}
                            accessibilityRole="button"
                            accessibilityLabel={item.label}
                            onPress={() => setSelectedStyle(item.id)}
                            style={{
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: 6,
                              paddingVertical: 8,
                              paddingHorizontal: 4,
                              borderRadius: 14,
                              backgroundColor: selected
                                ? colors.secondaryContainer
                                : colors.surfaceContainer,
                              borderWidth: selected ? 2 : 1,
                              borderColor: selected ? colors.primary : colors.outlineVariant,
                            }}>
                            <ProfileAvatar
                              presetId={makeDiceBearPresetId(item.id, effectiveSeed)}
                              size={48}
                              animate={false}
                            />
                            <AppText
                              role="labelSmall"
                              numberOfLines={1}
                              style={{
                                color: selected ? colors.onSecondaryContainer : colors.onSurfaceVariant,
                              }}>
                              {item.label}
                            </AppText>
                          </TVFocusable>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>
            ) : mode === 'url' ? (
              <View style={{gap: 8, marginBottom: 12}}>
                <TextInput
                  value={urlInput}
                  onChangeText={setUrlInput}
                  placeholder="https://example.com/avatar.png"
                  placeholderTextColor={colors.onSurfaceVariant}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.outlineVariant,
                    backgroundColor: colors.surfaceContainer,
                    color: colors.onSurface,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                  }}
                />
                <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                  Only the URL is saved. Vega never stores or uploads avatar images. Your device
                  requests the URL directly from the external host.
                </AppText>
              </View>
            ) : (
              <View style={{gap: 8, marginBottom: 12}}>
                {verifiedEmail ? (
                  <AppText role="bodyMedium" style={{color: colors.onSurface}}>
                    Uses your verified email ({verifiedEmail}).
                  </AppText>
                ) : (
                  <AppText role="bodyMedium" style={{color: colors.error}}>
                    Verify your email address first to enable Gravatar.
                  </AppText>
                )}
                <AppText role="bodySmall" style={{color: colors.onSurfaceVariant}}>
                  When selected, your device requests Gravatar directly using the SHA-256 hash of
                  your lowercased email. No email hash or image is stored by Vega.
                </AppText>
              </View>
            )}

            {errorText ? (
              <AppText role="bodySmall" style={{color: colors.error, marginBottom: 10}}>
                {errorText}
              </AppText>
            ) : null}

            <View style={{flexDirection: 'row', gap: 10, marginTop: 8}}>
              <Button
                variant="text"
                onPress={() => {
                  setMode('preset');
                  setSelectedStyle(DEFAULT_DICEBEAR_STYLE);
                  setSeedInput(sanitizeDiceBearSeed(displayName || 'orbit'));
                  setUrlInput('');
                  setErrorText(null);
                }}>
                Reset
              </Button>
              <View style={{flex: 1}} />
              <Button variant="tonal" onPress={onCancel} disabled={saving}>
                Cancel
              </Button>
              <Button onPress={handleSave} disabled={saving}>
                {saving ? 'Saving...' : 'Save'}
              </Button>
            </View>
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
