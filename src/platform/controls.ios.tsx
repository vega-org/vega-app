import React, {useRef, useState} from 'react';
import {ActivityIndicator, PanResponder, Switch as NativeSwitch, View, type ViewProps, type ViewStyle, type StyleProp} from 'react-native';
type HostProps = ViewProps & {matchContents?: boolean | {vertical?: boolean}; colorScheme?: string; seedColor?: string};
export const Host = ({children, style, pointerEvents}: HostProps) => <View pointerEvents={pointerEvents} style={style}>{children}</View>;
type SwitchProps = {value: boolean; enabled?: boolean; onCheckedChange?: (value: boolean) => void; colors?: Record<string, string>};
export const Switch = ({value, enabled = true, onCheckedChange, colors = {}}: SwitchProps) =>
  <NativeSwitch value={value} disabled={!enabled} onValueChange={onCheckedChange} trackColor={{true: colors.checkedTrackColor, false: colors.uncheckedTrackColor}} thumbColor={value ? colors.checkedThumbColor : colors.uncheckedThumbColor} />;
export const LoadingIndicator = ({color, modifiers}: {color?: string; modifiers?: ViewStyle[]}) => <ActivityIndicator color={color} style={modifiers} />;
type SliderProps = {value: number; min?: number; max?: number; steps?: number; enabled?: boolean; colors?: Record<string, string>; modifiers?: StyleProp<ViewStyle>[]; onValueChange: (value: number) => void; onValueChangeFinished?: (value: number) => void};
/** Same value/commit contract as the Android sliders, including VoiceOver adjustment. */
export function Slider(props: SliderProps) {
  const [width, setWidth] = useState(1);
  const track = useRef<View>(null);
  const latest = useRef(props); latest.current = props;
  const geometry = useRef({left: 0, width: 1});
  const current = useRef(props.value);
  const apply = (pageX: number) => {
    const {min = 0, max = 1, steps = 0, onValueChange} = latest.current;
    const fraction = Math.max(0, Math.min(1, (pageX - geometry.current.left) / geometry.current.width));
    const next = steps > 0 ? min + Math.round(fraction * (steps + 1)) * (max - min) / (steps + 1) : min + fraction * (max - min);
    current.current = next; onValueChange(next);
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => latest.current.enabled !== false,
    onMoveShouldSetPanResponder: () => latest.current.enabled !== false,
    onPanResponderGrant: event => {
      const {pageX, locationX} = event.nativeEvent;
      geometry.current.left = pageX - locationX;
      current.current = latest.current.value;
      apply(pageX);
    },
    onPanResponderMove: event => apply(event.nativeEvent.pageX),
    onPanResponderRelease: () => latest.current.onValueChangeFinished?.(current.current),
    onPanResponderTerminate: () => latest.current.onValueChangeFinished?.(current.current),
  })).current;
  const {value, min = 0, max = 1, steps = 0, colors = {}, enabled = true} = props;
  const fraction = Math.max(0, Math.min(1, (value - min) / Math.max(0.000001, max - min)));
  return <View ref={track} {...responder.panHandlers} onLayout={e => {const next = Math.max(1, e.nativeEvent.layout.width); geometry.current.width = next; setWidth(next);}}
    accessible accessibilityRole="adjustable" accessibilityLabel="Adjust value" accessibilityValue={{min, max, now: value}}
    accessibilityState={{disabled: !enabled}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
    onAccessibilityAction={e => {
      if (!enabled) return;
      const step = (max - min) / (steps > 0 ? steps + 1 : 100);
      const next = Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? step : -step)));
      props.onValueChange(next); props.onValueChangeFinished?.(next);
    }} style={[{height: 44, justifyContent: 'center', opacity: enabled ? 1 : 0.4}, props.modifiers]}>
    <View pointerEvents="none" style={{height: 5, borderRadius: 3, backgroundColor: colors.inactiveTrackColor || '#444'}}>
      <View style={{height: 5, width: `${fraction * 100}%`, backgroundColor: colors.activeTrackColor || '#fff'}} />
    </View>
    <View pointerEvents="none" style={{position: 'absolute', left: Math.max(0, fraction * (width - 24)), width: 24, height: 24, borderRadius: 12, backgroundColor: colors.thumbColor || '#fff'}} />
  </View>;
}
