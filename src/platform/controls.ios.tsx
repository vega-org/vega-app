import React, {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {ActivityIndicator, Switch as NativeSwitch, View, type ViewProps, type ViewStyle, type StyleProp} from 'react-native';
import {Gesture, GestureDetector} from 'react-native-gesture-handler';
import {NavigationContext} from '@react-navigation/native';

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
  const navigation = useContext(NavigationContext) as {setOptions?: (options: Record<string, unknown>) => void} | undefined;
  const [width, setWidth] = useState(1);
  const track = useRef<View>(null);
  const latest = useRef(props);
  latest.current = props;
  const geometry = useRef({left: 0, width: 1});
  const current = useRef(props.value);
  const navLockedRef = useRef(false);

  const lockNavigationGesture = useCallback((locked: boolean) => {
    if (navLockedRef.current === locked) return;
    navLockedRef.current = locked;
    navigation?.setOptions?.({gestureEnabled: !locked});
  }, [navigation]);

  useEffect(() => () => {
    if (navLockedRef.current) {
      navLockedRef.current = false;
      navigation?.setOptions?.({gestureEnabled: true});
    }
  }, [navigation]);

  const apply = useCallback((pageX: number) => {
    const {min = 0, max = 1, steps = 0, onValueChange} = latest.current;
    const travelWidth = Math.max(1, geometry.current.width - THUMB_SIZE);
    const rawFraction = geometry.current.width > THUMB_SIZE
      ? (pageX - (geometry.current.left + THUMB_RADIUS)) / travelWidth
      : (pageX - geometry.current.left) / Math.max(1, geometry.current.width);
    const fraction = Math.max(0, Math.min(1, rawFraction));
    const next = steps > 0 ? min + Math.round(fraction * (steps + 1)) * (max - min) / (steps + 1) : min + fraction * (max - min);
    current.current = next;
    onValueChange(next);
  }, []);

  const {value, min = 0, max = 1, steps = 0, colors = {}, enabled = true} = props;

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .runOnJS(true)
        .minDistance(0)
        .activeOffsetX([-2, 2])
        .failOffsetY([-14, 14])
        .shouldCancelWhenOutside(false)
        .onBegin(e => {
          lockNavigationGesture(true);
          track.current?.measureInWindow?.(x => {
            geometry.current.left = x;
            current.current = latest.current.value;
            apply(e.absoluteX);
          });
        })
        .onUpdate(e => {
          apply(e.absoluteX);
        })
        .onEnd(() => {
          latest.current.onValueChangeFinished?.(current.current);
        })
        .onFinalize(() => {
          lockNavigationGesture(false);
        }),
    [apply, enabled, lockNavigationGesture],
  );

  const fraction = Math.max(0, Math.min(1, (value - min) / Math.max(0.000001, max - min)));
  const travel = Math.max(0, width - THUMB_SIZE);
  const thumbLeft = Math.max(0, Math.min(travel, fraction * travel));

  return (
    <GestureDetector gesture={pan}>
      <View
        ref={track}
        onLayout={e => {
          const next = Math.max(1, e.nativeEvent.layout.width);
          geometry.current.width = next;
          setWidth(next);
          track.current?.measureInWindow?.(x => { geometry.current.left = x; });
        }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={props.accessibilityLabel ?? hostLabel ?? 'Adjust value'}
        accessibilityValue={{min, max, now: value}}
        accessibilityState={{disabled: !enabled}}
        accessibilityActions={[{name: 'increment'}, {name: 'decrement'}]}
        onAccessibilityAction={e => {
          if (!enabled) return;
          const step = (max - min) / (steps > 0 ? steps + 1 : 100);
          const next = Math.max(min, Math.min(max, value + (e.nativeEvent.actionName === 'increment' ? step : -step)));
          props.onValueChange(next);
          props.onValueChangeFinished?.(next);
        }}
        style={[{height: 44, justifyContent: 'center', opacity: enabled ? 1 : 0.4}, props.modifiers]}>
        <View pointerEvents="none" style={{height: 5, borderRadius: 3, marginHorizontal: THUMB_RADIUS, backgroundColor: colors.inactiveTrackColor || '#444', overflow: 'hidden'}}>
          <View style={{height: 5, width: `${fraction * 100}%`, backgroundColor: colors.activeTrackColor || '#fff'}} />
        </View>
        <View pointerEvents="none" style={{position: 'absolute', left: thumbLeft, width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_RADIUS, backgroundColor: colors.thumbColor || '#fff'}} />
      </View>
    </GestureDetector>
  );
}
