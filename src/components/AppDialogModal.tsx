import {MaterialCommunityIcons} from '@expo/vector-icons';
import React from 'react';
import {ActivityIndicator, Modal, ScrollView, Text as ReactNativeText, View} from 'react-native';
import Markdown, {MarkdownIt} from 'react-native-markdown-display';
import {useM3Colors} from '../theme/M3PaletteContext';
import {TVFocusable, TVFocusGuide} from './tv/TVFocusable';

const FocusTrapContainer = TVFocusGuide ?? View;

export const dialogMarkdown = MarkdownIt({typographer: true, linkify: true});

export type AppDialogVariant = 'info' | 'success' | 'warning' | 'error';

export interface AppDialogAction {
  label: string;
  onPress?: () => void;
  variant?: 'default' | 'primary' | 'destructive';
  testID?: string;
  disabled?: boolean;
  dismissOnPress?: boolean;
}

export interface AppDialogDismissOption {
  label: string;
  onCheckedDismiss: () => void;
}

export interface AppDialogProps {
  visible: boolean;
  title: string;
  message: string;
  progress?: number | null;
  messageFormat?: 'plain' | 'markdown';
  primary: string;
  variant?: AppDialogVariant;
  actions?: AppDialogAction[];
  dismissOption?: AppDialogDismissOption;
  dismissible?: boolean;
  onDismiss: () => void;
}

export const variantStyles: Record<
  AppDialogVariant,
  {
    icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
    colorRole: 'primary' | 'tertiary' | 'secondary' | 'error';
  }
> = {
  info: {icon: 'information-outline', colorRole: 'primary'},
  success: {icon: 'check-circle-outline', colorRole: 'tertiary'},
  warning: {icon: 'alert-outline', colorRole: 'secondary'},
  error: {icon: 'alert-circle-outline', colorRole: 'error'},
};

const AppDialogModal = ({
  visible,
  title,
  message,
  progress,
  messageFormat = 'plain',
  variant = 'info',
  actions = [{label: 'OK', variant: 'primary'}],
  dismissOption,
  dismissible = true,
  onDismiss,
}: AppDialogProps) => {
  const appearance = variantStyles[variant];
  const colors = useM3Colors();
  const iconColor = colors[appearance.colorRole];
  const confirmAction = actions[actions.length - 1];
  const secondaryActions = actions.slice(0, -1);
  const [checkedOption, setCheckedOption] = React.useState<AppDialogDismissOption>();
  const checked = dismissOption !== undefined && checkedOption === dismissOption;

  const handleDismiss = () => {
    if (!dismissible) {
      return;
    }
    if (checked) {
      dismissOption.onCheckedDismiss();
      setCheckedOption(undefined);
    }
    onDismiss();
  };

  const handleAction = (action: AppDialogAction) => {
    if (dismissible && action.dismissOnPress !== false) {
      handleDismiss();
    }
    action.onPress?.();
  };

  if (!visible) {
    return null;
  }

  const dismissCheckbox = dismissOption ? (
    <TVFocusable
      onPress={() => setCheckedOption(checked ? undefined : dismissOption)}
      accessibilityLabel={dismissOption.label}
      accessibilityRole="checkbox"
      accessibilityState={{checked}}
      registerScreenFocus={false}
      style={{alignItems: 'center', flexDirection: 'row', gap: 8, minHeight: 48}}>
      <MaterialCommunityIcons
        name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
        size={24}
        color={checked ? colors.primary : colors.onSurfaceVariant}
      />
      <ReactNativeText style={{color: colors.onSurface, flexShrink: 1}}>
        {dismissOption.label}
      </ReactNativeText>
    </TVFocusable>
  ) : null;

  const progressBar = progress === null ? (
    <ActivityIndicator color={colors.primary} />
  ) : progress === undefined ? null : (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{min: 0, max: 100, now: Math.floor(progress * 100)}}
      style={{
        backgroundColor: colors.surfaceContainerHighest,
        borderRadius: 4,
        height: 6,
        marginTop: 12,
        overflow: 'hidden',
      }}>
      <View
        style={{
          backgroundColor: colors.primary,
          height: '100%',
          width: `${progress * 100}%`,
        }}
      />
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={dismissible ? handleDismiss : () => {}}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: 'rgba(0, 0, 0, 0.75)',
          flex: 1,
          justifyContent: 'center',
          padding: 32,
        }}>
        <FocusTrapContainer
          autoFocus
          trapFocusUp
          trapFocusDown
          trapFocusLeft
          trapFocusRight
          style={{
            backgroundColor: colors.surfaceContainerHigh,
            borderColor: colors.outlineVariant,
            borderRadius: 24,
            borderWidth: 1,
            maxWidth: 540,
            padding: 24,
            width: '100%',
          }}>
          <View
            style={{
              alignItems: 'center',
              flexDirection: 'row',
              marginBottom: 16,
            }}>
            <MaterialCommunityIcons
              name={appearance.icon}
              size={24}
              color={iconColor}
            />
            <ReactNativeText
              testID="app-dialog-title"
              style={{
                color: colors.onSurface,
                flex: 1,
                fontSize: 20,
                fontWeight: '700',
                marginLeft: 10,
              }}>
              {title}
            </ReactNativeText>
          </View>

          <ScrollView style={{marginBottom: 20, maxHeight: 240}}>
            {messageFormat === 'markdown' ? (
              <View testID="app-dialog-message">
                <Markdown
                  markdownit={dialogMarkdown}
                  style={{
                    body: {color: colors.onSurfaceVariant, fontSize: 15},
                    paragraph: {marginBottom: 8},
                    link: {color: colors.primary, textDecorationLine: 'underline'},
                  }}>
                  {message}
                </Markdown>
              </View>
            ) : (
              <ReactNativeText
                testID="app-dialog-message"
                style={{
                  color: colors.onSurfaceVariant,
                  fontSize: 15,
                  lineHeight: 22,
                }}>
                {message}
              </ReactNativeText>
            )}
            {progressBar}
          </ScrollView>
          {dismissCheckbox}

          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              gap: 12,
              justifyContent: 'flex-end',
            }}>
            {secondaryActions.map((dismissAction, index) => (
              <TVFocusable
                key={index}
                testID={dismissAction.testID}
                hasTVPreferredFocus={index === 0 && confirmAction?.variant === 'destructive'}
                onPress={() => handleAction(dismissAction)}
                disabled={dismissAction.disabled}
                borderRadius={12}
                accessibilityRole="button"
                accessibilityLabel={dismissAction.label}
                style={{
                  backgroundColor: colors.surfaceContainerHighest,
                  borderRadius: 12,
                  paddingHorizontal: 20,
                  paddingVertical: 10,
                }}>
                <ReactNativeText
                  style={{
                    color: colors.onSurfaceVariant,
                    fontSize: 15,
                    fontWeight: '700',
                  }}>
                  {dismissAction.label}
                </ReactNativeText>
              </TVFocusable>
            ))}

            {confirmAction ? (
              <TVFocusable
                testID={confirmAction.testID}
                hasTVPreferredFocus={confirmAction.variant !== 'destructive'}
                onPress={() => handleAction(confirmAction)}
                disabled={confirmAction.disabled}
                borderRadius={12}
                accessibilityRole="button"
                accessibilityLabel={confirmAction.label}
                style={{
                  backgroundColor:
                    confirmAction.variant === 'destructive'
                      ? colors.error
                      : colors.primary,
                  borderRadius: 12,
                  paddingHorizontal: 24,
                  paddingVertical: 10,
                }}>
                <ReactNativeText
                  style={{
                    color:
                      confirmAction.variant === 'destructive'
                        ? colors.onError
                        : colors.onPrimary,
                    fontSize: 15,
                    fontWeight: '700',
                  }}>
                  {confirmAction.label}
                </ReactNativeText>
              </TVFocusable>
            ) : null}
          </View>
        </FocusTrapContainer>
      </View>
    </Modal>
  );
};

export default AppDialogModal;
