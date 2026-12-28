import React from 'react';
import {Modal, ScrollView, Text, View} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {TVFocusable, TVFocusGuide} from './tv';
import {isTV} from '../lib/tv/constants';
import {PlayerControl, PlayerControlIcon} from './PlayerControlBar';
import {PlayerControlStyle} from '../lib/player/controlStyle';

export default function PlayerMoreMenu({
  children,
  controls,
  appearance,
  color,
  onClose,
}: {
  children?: React.ReactNode;
  controls: PlayerControl[];
  appearance: PlayerControlStyle;
  color: string;
  onClose: () => void;
}) {
  const triggerControlAfterClose = (action: () => void) => {
    onClose();
    if (isTV) {
      setTimeout(action, 45);
    } else {
      action();
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      navigationBarTranslucent>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.62)',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}>
        <TVFocusGuide
          trapFocusLeft
          trapFocusRight
          trapFocusUp
          trapFocusDown
          style={{
            width: '86%',
            maxWidth: 440,
            maxHeight: '90%',
            padding: 16,
            backgroundColor: 'rgba(18, 18, 22, 0.96)',
            borderColor: 'rgba(255, 255, 255, 0.12)',
            borderWidth: 1,
            borderRadius: 24,
          }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              marginBottom: 14,
            }}>
            <Text
              numberOfLines={1}
              style={{
                color: 'white',
                fontSize: 16 * appearance.scale,
                fontWeight: '700',
                flex: 1,
              }}>
              Player options
            </Text>
            <TVFocusable
              registerScreenFocus={false}
              accessibilityRole="button"
              accessibilityLabel="Close settings"
              onPress={onClose}
              focusBorderColor={color}
              borderRadius={22}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                borderColor: 'rgba(255, 255, 255, 0.12)',
                borderWidth: 1,
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <MaterialCommunityIcons name="close" size={20} color="#fff" />
            </TVFocusable>
          </View>
          <ScrollView
            style={{flexShrink: 1}}
            showsVerticalScrollIndicator={false}>
            {controls.map((control, i) => (
              <TVFocusable
                key={control.id}
                registerScreenFocus={false}
                hasTVPreferredFocus={i === 0}
                accessibilityRole="button"
                accessibilityLabel={`${control.title}, ${control.label}`}
                focusBorderColor={color}
                borderRadius={16}
                onPress={() => triggerControlAfterClose(control.onPress)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  padding: 12,
                  minHeight: 44,
                  marginBottom: i < controls.length - 1 ? 8 : 0,
                  borderRadius: 16,
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  borderWidth: 1,
                  borderColor: 'rgba(255, 255, 255, 0.09)',
                }}>
                <View
                  style={{
                    width: 40 * appearance.scale,
                    height: 40 * appearance.scale,
                    borderRadius: 12,
                    backgroundColor: 'rgba(255, 255, 255, 0.08)',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}>
                  <PlayerControlIcon
                    control={control}
                    size={24 * appearance.scale}
                  />
                </View>
                <View style={{flex: 1}}>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: '#fff',
                      fontSize: 14 * appearance.scale,
                      fontWeight: '600',
                    }}>
                    {control.title}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{
                      color: 'rgba(255,255,255,0.62)',
                      fontSize: 12 * appearance.scale,
                      marginTop: 1,
                    }}>
                    {appearance.labels === 'short'
                      ? control.shortLabel || control.label
                      : control.label}
                  </Text>
                </View>
              </TVFocusable>
            ))}
            {children}
          </ScrollView>
        </TVFocusGuide>
      </View>
    </Modal>
  );
}
