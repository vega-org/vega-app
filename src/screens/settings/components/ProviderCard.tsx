import {MaterialCommunityIcons} from '@expo/vector-icons';
import React, {useState} from 'react';
import {
  ActivityIndicator,
  Image,
  Text,
  View,
} from 'react-native';
import {TVFocusable} from '../../../components/tv';
import ProviderAdultBadge from '../../../components/ProviderAdultBadge';
import ProviderCatalogBadge from '../../../components/ProviderCatalogBadge';
import {
  canBrowseProviderOnHome,
  isCatalogOnlyProvider,
} from '../../../lib/providers/capabilities';
import type {ProviderExtension} from '../../../lib/storage/extensionStorage';
import {useM3Colors} from '../../../theme/M3PaletteContext';
import {useTVFocusBorderColor} from '../../../lib/tv/useTVFocusBorderColor';
import {isTV} from '../../../lib/tv/constants';
import {
  DeprecatedProviderChip,
  MetadataChip,
  ProviderStatusBadge,
  ProviderTestStatus,
} from './ProviderStatusBadge';
import {ProviderCardActions} from './ProviderCardActions';

export type {ProviderTestStatus};

interface ProviderCardProps {
  provider: ProviderExtension;
  itemKey: string;
  sourceLabel?: string;
  installed: boolean;
  active: boolean;
  installing: boolean;
  updating: boolean;
  testStatus: ProviderTestStatus;
  hasUpdate: boolean;
  hasSettings?: boolean;
  deprecated?: boolean;
  onDeprecatedPress?: () => void;
  primary: string;
  onActivate: () => void;
  onInstall: () => void;
  onUpdate: () => void;
  onTest: () => void;
  onUninstall: () => void;
  onOpenSettings?: () => void;
}

const ProviderCard = ({
  provider,
  itemKey,
  sourceLabel,
  installed,
  active,
  installing,
  updating,
  testStatus,
  hasUpdate,
  hasSettings,
  deprecated,
  onDeprecatedPress,
  primary,
  onActivate,
  onInstall,
  onUpdate,
  onTest,
  onUninstall,
  onOpenSettings,
}: ProviderCardProps) => {
  const colors = useM3Colors();
  const focusBorderColor = useTVFocusBorderColor();
  const [isCardFocused, setIsCardFocused] = useState(false);
  const resolvedSourceLabel =
    sourceLabel?.trim() || provider.source?.author || provider.source?.url;

  return (
    <View
      style={{
        marginHorizontal: 16,
        marginBottom: 12,
        overflow: 'hidden',
        backgroundColor: colors.surfaceContainerHigh,
        borderColor: active ? colors.primary : colors.outlineVariant,
        borderRadius: 24,
        borderWidth: active ? 2 : 1,
      }}>
      {isTV && isCardFocused ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            borderRadius: 24,
            borderWidth: 3,
            borderColor: focusBorderColor,
            zIndex: 20,
          }}
        />
      ) : null}
      {/* Header section - Focusable on TV if installed to activate */}
      <TVFocusable
        disabled={!installed || !canBrowseProviderOnHome(provider)}
        onFocus={() => setIsCardFocused(true)}
        onBlur={() => setIsCardFocused(false)}
        onPress={onActivate}
        showFocusBorder={false}
        focusScale={1.01}
        borderRadius={24}
        style={{
          width: '100%',
          flexDirection: 'row',
          alignItems: 'center',
          padding: 16,
        }}>
        <View
          style={{
            height: 56,
            width: 56,
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
            backgroundColor: active
              ? colors.primary
              : colors.surfaceContainerHighest,
            borderRadius: 18,
          }}>
          {provider.icon ? (
            <Image
              source={{uri: provider.icon}}
              style={{height: '100%', width: '100%'}}
              resizeMode="cover"
              resizeMethod="resize"
            />
          ) : (
            <MaterialCommunityIcons
              name="web"
              size={32}
              color={active ? colors.onPrimary : colors.onSurface}
            />
          )}
        </View>

        <View style={{marginLeft: 12, flex: 1, minWidth: 0}}>
          <View style={{flexDirection: 'row', alignItems: 'center'}}>
            <View
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                alignItems: 'center',
              }}>
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: 'bold',
                  color: colors.onSurface,
                  flexShrink: 1,
                }}
                numberOfLines={1}>
                {provider.display_name || 'Unknown Provider'}
              </Text>
              <Text
                style={{
                  marginLeft: 8,
                  fontSize: 12,
                  fontWeight: '600',
                  color: colors.onSurfaceVariant,
                  flexShrink: 0,
                }}>
                v{provider.version || 'Unknown'}
              </Text>
              {isCatalogOnlyProvider(provider) && <ProviderCatalogBadge />}
              {provider.adult === true && <ProviderAdultBadge />}
            </View>
            {installed && hasUpdate && (
              <TVFocusable
                testID={`update-provider-${itemKey}`}
                accessibilityLabel={`Update ${provider.display_name}`}
                disabled={updating}
                onPress={onUpdate}
                borderRadius={14}
                focusScale={1.15}
                style={{
                  marginLeft: 8,
                  height: 36,
                  width: 36,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: colors.primary,
                  borderRadius: 14,
                }}>
                {updating ? (
                  <ActivityIndicator size="small" color={colors.onPrimary} />
                ) : (
                  <MaterialCommunityIcons
                    name="update"
                    size={20}
                    color={colors.onPrimary}
                  />
                )}
              </TVFocusable>
            )}
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'flex-start',
              marginTop: 4,
            }}>
            <View
              style={{
                flex: 1,
                minWidth: 0,
                flexDirection: 'row',
                flexWrap: 'wrap',
              }}>
              <MetadataChip icon="web" label={provider.type || 'Unknown'} />
              {resolvedSourceLabel && (
                <MetadataChip
                  icon="account"
                  label={resolvedSourceLabel}
                  capitalize={false}
                />
              )}
            </View>
            {installed && (
              <View style={{marginLeft: 8, marginTop: 8, flexShrink: 0}}>
                <ProviderStatusBadge status={testStatus} itemKey={itemKey} />
              </View>
            )}
          </View>
        </View>
      </TVFocusable>

      {installed && deprecated && onDeprecatedPress && (
        <DeprecatedProviderChip itemKey={itemKey} onPress={onDeprecatedPress} />
      )}

      <View
        style={{
          marginHorizontal: 16,
          height: 1,
          backgroundColor: colors.outlineVariant,
        }}
      />

      {/* Action Buttons: Test, Settings, Uninstall or Install */}
      <ProviderCardActions
        provider={provider}
        itemKey={itemKey}
        installed={installed}
        installing={installing}
        testStatus={testStatus}
        hasSettings={hasSettings}
        primary={primary}
        onInstall={onInstall}
        onTest={onTest}
        onUninstall={onUninstall}
        onOpenSettings={onOpenSettings}
      />
    </View>
  );
};

export default React.memo(ProviderCard);
