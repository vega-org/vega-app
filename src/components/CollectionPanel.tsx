import React from 'react';
import {Modal, Text, View} from 'react-native';
import {TVFocusable} from './tv';
import {useM3Colors} from '../theme/M3PaletteContext';

export function PanelButton({
  title,
  onPress,
  active = false,
}: {
  title: string;
  onPress: () => void;
  active?: boolean;
}) {
  const c = useM3Colors();
  return (
    <TVFocusable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      borderRadius={20}
      focusBorderColor={c.primary}
      style={{
        paddingHorizontal: 14,
        paddingVertical: 12,
        borderRadius: 20,
        backgroundColor: active ? c.primary : c.surfaceContainerHigh,
      }}>
      <Text
        style={{fontWeight: '600', color: active ? c.onPrimary : c.primary}}>
        {title}
      </Text>
    </TVFocusable>
  );
}

export function CollectionPanel({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const c = useM3Colors();
  return (
    <Modal transparent visible onRequestClose={close} animationType="fade">
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: 18,
          backgroundColor: '#0009',
        }}>
        <View
          style={{
            maxWidth: 620,
            width: '100%',
            height: '94%',
            borderRadius: 26,
            padding: 18,
            gap: 12,
            backgroundColor: c.background,
          }}>
          <View style={{flexDirection: 'row', alignItems: 'center'}}>
            <Text
              style={{
                flex: 1,
                fontSize: 21,
                fontWeight: '600',
                color: c.onSurface,
              }}>
              {title}
            </Text>
            <PanelButton title="Close" onPress={close} />
          </View>
          {children}
        </View>
      </View>
    </Modal>
  );
}
