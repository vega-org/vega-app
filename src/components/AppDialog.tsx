import {fillMaxWidth, padding} from '@expo/ui/jetpack-compose/modifiers';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {
  AlertDialog,
  Column,
  Row,
  LinearProgressIndicator,
  Host,
  RNHostView,
  Text,
  TextButton,
} from '@expo/ui/jetpack-compose';
import React from 'react';
import {ScrollView, Text as ReactNativeText, View} from 'react-native';
import Markdown from 'react-native-markdown-display';
import {useM3Colors, useM3HostTheme} from '../theme/M3PaletteContext';
import {isTV} from '../lib/tv';
import {TVFocusable} from './tv/TVFocusable';
import AppDialogModal, {
  dialogMarkdown,
  variantStyles,
  type AppDialogAction,
  type AppDialogDismissOption,
  type AppDialogProps,
  type AppDialogVariant,
} from './AppDialogModal';

export type {
  AppDialogVariant,
  AppDialogAction,
  AppDialogDismissOption,
  AppDialogProps,
};

const AppDialogCompose = ({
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
  const hostTheme = useM3HostTheme();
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

  const renderNativeAction = (action: AppDialogAction, isConfirm: boolean, index?: number) => {
    const color = !isConfirm
      ? colors.onSurfaceVariant
      : action.variant === 'destructive' ? colors.error : colors.primary;
    return (
      <TextButton
        key={index}
        {...({
          testID: action.testID,
          onPress: () => handleAction(action),
        } as any)}
        enabled={!action.disabled}
        onClick={() => handleAction(action)}
        colors={{contentColor: color}}>
        <Text
          color={String(color)}
          style={{typography: 'labelLarge', fontWeight: '700'}}>
          {action.label}
        </Text>
      </TextButton>
    );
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

  return (
    <View
      pointerEvents="box-none"
      style={{left: 0, position: 'absolute', top: 0, zIndex: 1000}}>
      <Host matchContents {...hostTheme}>
        <AlertDialog
          colors={{
            containerColor: colors.surfaceContainerHigh,
            iconContentColor: iconColor,
            titleContentColor: colors.onSurface,
            textContentColor: colors.onSurfaceVariant,
          }}
          properties={{
            dismissOnBackPress: dismissible,
            dismissOnClickOutside: dismissible,
          }}
          onDismissRequest={dismissible ? handleDismiss : () => {}}>
          <AlertDialog.Title>
            <RNHostView matchContents>
              <View
                style={{
                  alignItems: 'center',
                  flexDirection: 'row',
                  justifyContent: 'flex-start',
                  width: 280,
                }}>
                <MaterialCommunityIcons
                  name={appearance.icon}
                  size={22}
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
                    textAlign: 'left',
                  }}>
                  {title}
                </ReactNativeText>
              </View>
            </RNHostView>
          </AlertDialog.Title>
          <AlertDialog.Text>
            {messageFormat === 'markdown' ? (
              <RNHostView matchContents>
                <ScrollView
                  nestedScrollEnabled
                  style={{maxHeight: 360, width: 280}}
                  contentContainerStyle={{paddingRight: 8}}>
                  <View testID="app-dialog-message">
                    <Markdown
                      markdownit={dialogMarkdown}
                      style={{
                        body: {color: colors.onSurfaceVariant, fontSize: 14},
                        bullet_list: {marginVertical: 4},
                        code_inline: {
                          backgroundColor: colors.surfaceContainerHighest,
                          color: colors.onSurface,
                        },
                        fence: {
                          backgroundColor: colors.surfaceContainerHighest,
                          borderColor: colors.outlineVariant,
                          color: colors.onSurface,
                        },
                        heading1: {
                          color: colors.onSurface,
                          fontSize: 20,
                          marginVertical: 8,
                        },
                        heading2: {
                          color: colors.onSurface,
                          fontSize: 18,
                          marginVertical: 7,
                        },
                        heading3: {
                          color: colors.onSurface,
                          fontSize: 16,
                          marginVertical: 6,
                        },
                        link: {color: colors.primary, textDecorationLine: 'underline'},
                        ordered_list: {marginVertical: 4},
                        paragraph: {marginBottom: 8, marginTop: 0},
                      }}>
                      {message}
                    </Markdown>
                  </View>
                </ScrollView>
              </RNHostView>
            ) : (
              <Column modifiers={[fillMaxWidth()]}>
                <RNHostView matchContents>
                  <ScrollView nestedScrollEnabled style={{maxHeight: 300, width: 280}}>
                    <ReactNativeText
                      testID="app-dialog-message"
                      style={{color: colors.onSurfaceVariant, fontSize: 14}}>
                      {message}
                    </ReactNativeText>
                  </ScrollView>
                </RNHostView>
                {progress !== undefined && (
                  <LinearProgressIndicator
                    progress={progress}
                    color={colors.primary}
                    trackColor={colors.surfaceContainerHighest}
                    modifiers={[fillMaxWidth(), padding(0, 12, 0, 0)]}
                  />
                )}
              </Column>
            )}
          </AlertDialog.Text>
          {!dismissCheckbox && secondaryActions.length >= 1 ? (
            <AlertDialog.DismissButton>
              {renderNativeAction(secondaryActions[0], false)}
            </AlertDialog.DismissButton>
          ) : null}
          {dismissCheckbox ? (
            <AlertDialog.ConfirmButton>
              <Column modifiers={[fillMaxWidth()]}>
                <RNHostView matchContents>{dismissCheckbox}</RNHostView>
                {actions.length > 0 && (
                  <Column horizontalAlignment="end" modifiers={[fillMaxWidth()]}>
                    {actions.map((action, index) => renderNativeAction(action, true, index))}
                  </Column>
                )}
              </Column>
            </AlertDialog.ConfirmButton>
          ) : confirmAction ? (
            <AlertDialog.ConfirmButton>
              {secondaryActions.length > 1 ? (
                <Row>
                  {secondaryActions
                    .slice(1)
                    .map((action, index) => renderNativeAction(action, false, index))}
                  {renderNativeAction(confirmAction, true)}
                </Row>
              ) : renderNativeAction(confirmAction, true)}
            </AlertDialog.ConfirmButton>
          ) : null}
        </AlertDialog>
      </Host>
    </View>
  );
};

const AppDialog = (props: AppDialogProps) =>
  isTV ? <AppDialogModal {...props} /> : <AppDialogCompose {...props} />;

export default AppDialog;
