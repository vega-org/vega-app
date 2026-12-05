import React, {createContext, useContext, useRef, useState} from 'react';
import {ActivityIndicator, PanResponder, Pressable, StyleSheet, Switch as NativeSwitch, View, type ViewProps, type ViewStyle, type StyleProp} from 'react-native';

const HostAccessibilityContext = createContext<string | undefined>(undefined);

type HostProps = ViewProps & {matchContents?: boolean | {vertical?: boolean}; colorScheme?: string; seedColor?: string};
export const Host = ({children, style, pointerEvents, accessibilityLabel}: HostProps) => (
  <HostAccessibilityContext.Provider value={accessibilityLabel}>
    <View pointerEvents={pointerEvents} style={style}>{children}</View>
  </HostAccessibilityContext.Provider>
);
type SwitchProps = {value: boolean; enabled?: boolean; onCheckedChange?: (value: boolean) => void; colors?: Record<string, string>};
export const Switch = ({value, enabled = true, onCheckedChange, colors = {}}: SwitchProps) =>
  <NativeSwitch value={value} disabled={!enabled} onValueChange={onCheckedChange} trackColor={{true: colors.checkedTrackColor, false: colors.uncheckedTrackColor}} thumbColor={value ? colors.checkedThumbColor : colors.uncheckedThumbColor} />;
export const LoadingIndicator = ({color, modifiers}: {color?: string; modifiers?: ViewStyle[]}) => <ActivityIndicator color={color} style={modifiers} />;

const THUMB_SIZE = 24;
const THUMB_RADIUS = THUMB_SIZE / 2;

type SliderProps = {value: number; min?: number; max?: number; steps?: number; enabled?: boolean; colors?: Record<string, string>; modifiers?: StyleProp<ViewStyle>[]; accessibilityLabel?: string; onValueChange: (value: number) => void; onValueChangeFinished?: (value: number) => void};
/** Same value/commit contract as the Android sliders, including VoiceOver adjustment. */
export function Slider(props: SliderProps) {
  const hostLabel = useContext(HostAccessibilityContext);
  const [width, setWidth] = useState(1);
  const track = useRef<View>(null);
  const latest = useRef(props); latest.current = props;
  const geometry = useRef({left: 0, width: 1});
  const current = useRef(props.value);
  const apply = (pageX: number) => {
    const {min = 0, max = 1, steps = 0, onValueChange} = latest.current;
    const travelWidth = Math.max(1, geometry.current.width - THUMB_SIZE);
    const rawFraction = geometry.current.width > THUMB_SIZE
      ? (pageX - (geometry.current.left + THUMB_RADIUS)) / travelWidth
      : (pageX - geometry.current.left) / Math.max(1, geometry.current.width);
    const fraction = Math.max(0, Math.min(1, rawFraction));
    const next = steps > 0 ? min + Math.round(fraction * (steps + 1)) * (max - min) / (steps + 1) : min + fraction * (max - min);
    current.current = next; onValueChange(next);
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onStartShouldSetPanResponderCapture: () => false,
    onMoveShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      latest.current.enabled !== false &&
      Math.abs(gesture.dx) > 4 &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: event => {
      const {pageX, locationX} = event.nativeEvent;
      if (typeof pageX === 'number' && typeof locationX === 'number') {
        geometry.current.left = pageX - locationX;
      }
      current.current = latest.current.value;
      apply(pageX);
    },
    onPanResponderMove: event => apply(event.nativeEvent.pageX),
    onPanResponderRelease: () => latest.current.onValueChangeFinished?.(current.current),
    onPanResponderTerminate: () => latest.current.onValueChangeFinished?.(current.current),
  })).current;
  const {value, min = 0, max = 1, steps = 0, colors = {}, enabled = true} = props;
  const fraction = Math.max(0, Math.min(1, (value - min) / Math.max(0.000001, max - min)));
  const travel = Math.max(0, width - THUMB_SIZE);
  const thumbLeft = Math.max(0, Math.min(travel, fraction * travel));
  return <View ref={track} {...responder.panHandlers} onLayout={e => {
      const next = Math.max(1, e.nativeEvent.layout.width);
      geometry.current.width = next;
      setWidth(next);
      track.current?.measureInWindow?.(x => { geometry.current.left = x; });
    }}
    accessible accessibilityRole="adjustable" accessibilityLabel={props.accessibilityLabel ?? hostLabel ?? 'Adjust value'} accessibilityValue={{min, max, now: value}}
    accessibilityState={{disabled: !enabled}} accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
    onAccessibilityAction={e => {
      if (!enabled) return;
      const step = (max - min) / (steps > 0 ? steps + 1 : 100);
      const next = Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? step : -step)));
      props.onValueChange(next); props.onValueChangeFinished?.(next);
    }} style={[{height: 44, justifyContent: 'center', opacity: enabled ? 1 : 0.4}, props.modifiers]}>
    <Pressable accessible={false} disabled={!enabled} onPress={e => {
      const {pageX, locationX} = e.nativeEvent;
      if (typeof pageX === 'number' && typeof locationX === 'number') {
        geometry.current.left = pageX - locationX;
      }
      current.current = latest.current.value;
      apply(pageX);
      latest.current.onValueChangeFinished?.(current.current);
    }} style={StyleSheet.absoluteFill} />
    <View pointerEvents="none" style={{height: 5, borderRadius: 3, marginHorizontal: THUMB_RADIUS, backgroundColor: colors.inactiveTrackColor || '#444', overflow: 'hidden'}}>
      <View style={{height: 5, width: `${fraction * 100}%`, backgroundColor: colors.activeTrackColor || '#fff'}} />
    </View>
    <View pointerEvents="none" style={{position: 'absolute', left: thumbLeft, width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_RADIUS, backgroundColor: colors.thumbColor || '#fff'}} />
  </View>;
}
