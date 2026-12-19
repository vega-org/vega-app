import React, {useEffect, useRef, useState} from 'react';
import {Platform, Switch, Text, View} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {Host, Slider} from '../platform/controls';
import {fillMaxWidth} from '../platform/controlModifiers';
import {useM3Colors, useM3HostTheme} from '../theme/M3PaletteContext';
import {normalizeHex, readableOnColor} from '../theme/seeds';
import {getSwitchColors} from './ui/switchColors';
import {isTV} from '../lib/tv/constants';
import {TVFocusable} from './tv';
import {
  CONTROL_OPACITY_MAX,
  CONTROL_OPACITY_MIN,
  controlForegroundColor,
  PlayerControlStyle,
} from '../lib/player/controlStyle';
import {PlayerBottomControlBar, PlayerControl} from './PlayerControlBar';

export function StyleSlider({
  label,
  value,
  min,
  max,
  step,
  format,
  color,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  color: string;
  onChange: (value: number) => void;
}) {
  const theme = useM3HostTheme();
  const colors = useM3Colors();
  const [preview, setPreview] = useState(value);
  const draft = useRef(value);
  useEffect(() => {
    draft.current = value;
    setPreview(value);
  }, [value]);
  const change = (next: number) => {
    draft.current = Math.max(
      min,
      Math.min(max, Math.round(next / step) * step),
    );
    setPreview(draft.current);
  };
  const adjust = (delta: number) => {
    change(draft.current + delta);
    onChange(draft.current);
  };
  const activeTickColor = readableOnColor(color);
  const stepButton = (delta: number) => (
    <TVFocusable registerScreenFocus={false} accessibilityRole="button"
      accessibilityLabel={`${delta < 0 ? 'Decrease' : 'Increase'} ${label}`}
      onPress={() => adjust(delta)} borderRadius={18} focusBorderColor={color}
      style={{width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center'}}>
      <MaterialCommunityIcons name={delta < 0 ? 'minus' : 'plus'} size={22}
        color={(delta < 0 ? preview <= min : preview >= max) ? colors.onSurfaceVariant : colors.onSurface} />
    </TVFocusable>
  );
  return (
    <View style={{marginTop: 12}}>
      <Text style={{color: colors.onSurfaceVariant, fontSize: 12}}>
        {label} · {format(preview)}
      </Text>
      {isTV ? (
        <View style={{flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4}}>
          {stepButton(-step)}
          <View accessibilityRole="progressbar" accessibilityLabel={label}
            accessibilityValue={{min, max, now: preview, text: format(preview)}}
            style={{flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.surfaceContainerHighest, overflow: 'hidden'}}>
            <View style={{height: '100%', width: `${((preview - min) / (max - min)) * 100}%`, backgroundColor: color}} />
          </View>
          {stepButton(step)}
        </View>
      ) : (
        <Host
          matchContents={{vertical: true}}
          style={{width: '100%'}}
          {...theme}>
          <Slider
            value={preview}
            min={min}
            max={max}
            steps={Math.round((max - min) / step) - 1}
            onValueChange={change}
            onValueChangeFinished={() => onChange(draft.current)}
            colors={{
              thumbColor: color,
              activeTrackColor: color,
              inactiveTrackColor: colors.surfaceContainerHighest,
              activeTickColor,
              inactiveTickColor: colors.outlineVariant,
            }}
            modifiers={[fillMaxWidth()]}
          />
        </Host>
      )}
    </View>
  );
}

const PREVIEW: PlayerControl[] = [
  {
    id: 'audio',
    title: 'Audio',
    label: 'Japanese',
    shortLabel: 'Ja',
    icon: 'waveform',
    visible: true,
    onPress: () => {},
  },
  {
    id: 'subtitle',
    title: 'Subtitles',
    label: 'English',
    shortLabel: 'En',
    icon: 'subtitles-outline',
    visible: true,
    onPress: () => {},
  },
  {
    id: 'speed',
    title: 'Speed',
    label: '1.0x',
    icon: 'speedometer',
    visible: true,
    onPress: () => {},
  },
];
const percent = (n: number) => `${Math.round(n * 100)}%`;

export function getPlayerControlStyleRows({
  value,
  color,
  onChange,
  ambient,
  onAmbientChange,
}: {
  ambient?: {enabled: boolean; intensity: number; spread: number; responseMs: number};
  onAmbientChange?: (value: {enabled: boolean; intensity: number; spread: number; responseMs: number}) => void;
  value: PlayerControlStyle;
  color: string;
  onChange: (style: PlayerControlStyle) => void;
}) {
  const colors = useM3Colors();
  const resolvedPrimary = normalizeHex(color) ?? colors.primary;
  const selectedTextColor = readableOnColor(resolvedPrimary);
  const choices = <K extends 'labels' | 'rightLabels' | 'alignment'>(
    key: K,
    title: string,
    options: [PlayerControlStyle[K], string][],
  ) => (
    <View style={{marginTop: 12}}>
      <Text style={{color: colors.onSurfaceVariant, fontSize: 12, marginBottom: 8}}>
        {title}
      </Text>
      <View style={{flexDirection: 'row', flexWrap: 'wrap', gap: 8}}>
        {options.map(([option, label]) => {
          const isSelected = value[key] === option;
          return (
            <TVFocusable
              key={option}
              registerScreenFocus={false}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{selected: isSelected}}
              onPress={() => onChange({...value, [key]: option})}
              borderRadius={18}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 8,
                borderRadius: 18,
                borderWidth: 1,
                borderColor: isSelected ? color : colors.outlineVariant,
                backgroundColor: isSelected ? color : colors.surfaceContainerHigh,
              }}>
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: isSelected ? '700' : '500',
                  color: isSelected ? selectedTextColor : colors.onSurface,
                }}>
                {label}
              </Text>
            </TVFocusable>
          );
        })}
      </View>
    </View>
  );
  const content = (
    <View>
      <View
        pointerEvents="none"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden={true}
        style={{padding: 10, backgroundColor: '#343a40', borderRadius: 12}}>
        <Text
          numberOfLines={1}
          style={{
            color: controlForegroundColor(value.controlOpacity),
            fontSize: 18 * value.scale,
            marginBottom: 10,
          }}>
          Title preview
        </Text>
        {/* Split like the player so both label styles show. */}
        <PlayerBottomControlBar
          left={['audio', 'subtitle']}
          right={['speed']}
          controls={PREVIEW}
          appearance={value}
          interactive={false}
          onEdit={() => {}}
          getTVFocusProps={() => ({})}
        />
      </View>
      {Platform.OS === 'android' && ambient && onAmbientChange && (
        <View style={{marginTop: 12}}>
          <TVFocusable
            registerScreenFocus={false}
            accessibilityRole="switch"
            accessibilityLabel="Ambient lighting"
            accessibilityState={{checked: ambient.enabled}}
            onPress={() => onAmbientChange({...ambient, enabled: !ambient.enabled})}
            borderRadius={18}
            style={{
              padding: 12,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: colors.outlineVariant,
              backgroundColor: colors.surfaceContainerHigh,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 12,
            }}>
            <View style={{flex: 1}}>
              <Text style={{color: colors.onSurface, fontSize: 12, fontWeight: '600'}}>Ambient lighting</Text>
              <Text style={{color: colors.onSurfaceVariant, fontSize: 11, marginTop: 4}}>
                Soft video colors in the black bars around the picture
              </Text>
            </View>
            <Switch
              value={ambient.enabled}
              focusable={false}
              pointerEvents={isTV ? 'none' : 'auto'}
              importantForAccessibility={isTV ? 'no' : 'auto'}
              accessibilityElementsHidden={isTV}
              accessibilityLabel="Ambient lighting"
              onValueChange={isTV ? undefined : enabled => onAmbientChange({...ambient, enabled})}
              {...getSwitchColors(
                {...colors, primary: resolvedPrimary, onPrimary: selectedTextColor},
                ambient.enabled,
              )}
            />
          </TVFocusable>
          {ambient.enabled && <>
            <StyleSlider
              label="Ambient intensity" value={ambient.intensity}
              min={0} max={1} step={0.05} format={percent} color={color}
              onChange={intensity => onAmbientChange({...ambient, intensity})}
            />
            <StyleSlider
              label="Ambient spread" value={ambient.spread}
              min={0.1} max={3} step={0.05} format={percent} color={color}
              onChange={spread => onAmbientChange({...ambient, spread})}
            />
            <StyleSlider
              label="Ambient responsiveness" value={ambient.responseMs}
              min={16} max={1000} step={2} format={value => `${Math.round(value)} ms`} color={color}
              onChange={responseMs => onAmbientChange({...ambient, responseMs})}
            />
            <Text style={{color: colors.onSurfaceVariant, fontSize: 11, marginTop: 4}}>
              Lower values sample more often and blend faster, using more power. Higher values are smoother and lighter.
            </Text>
          </>}
        </View>
      )}
      {choices('labels', 'Bottom left labels', [
        ['full', 'Full'],
        ['short', 'Short'],
        ['hidden', 'Hidden'],
      ])}
      {choices('rightLabels', 'Bottom right labels', [
        ['full', 'Full'],
        ['short', 'Short'],
        ['hidden', 'Hidden'],
      ])}
      {choices('alignment', 'Bottom alignment', [
        ['distributed', 'Even spacing'],
        ['center', 'Centered'],
        ['left', 'Left'],
        ['right', 'Right'],
      ])}
      <StyleSlider
        label="Row background opacity"
        value={value.backgroundOpacity}
        min={0}
        max={1}
        step={0.05}
        format={percent}
        color={color}
        onChange={backgroundOpacity => onChange({...value, backgroundOpacity})}
      />
      <StyleSlider
        label="Controls opacity"
        value={value.controlOpacity}
        min={CONTROL_OPACITY_MIN}
        max={CONTROL_OPACITY_MAX}
        step={0.05}
        format={percent}
        color={color}
        onChange={controlOpacity => onChange({...value, controlOpacity})}
      />
      <TVFocusable registerScreenFocus={false} accessibilityRole="switch"
        accessibilityLabel="Title background"
        accessibilityState={{checked: value.titleBackground}}
        onPress={() => onChange({...value, titleBackground: !value.titleBackground})}
        borderRadius={18}
        style={{
          marginTop: 12,
          padding: 12,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: colors.outlineVariant,
          backgroundColor: colors.surfaceContainerHigh,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 12,
        }}>
        <View style={{flex: 1}}>
          <Text style={{color: colors.onSurface, fontSize: 12, fontWeight: '600'}}>Title background</Text>
          <Text style={{color: colors.onSurfaceVariant, fontSize: 11, marginTop: 4}}>
            Use the same rounded background as the control rows
          </Text>
        </View>
        <Switch value={value.titleBackground} focusable={false}
          pointerEvents={isTV ? 'none' : 'auto'}
          importantForAccessibility={isTV ? 'no' : 'auto'} accessibilityElementsHidden={isTV}
          accessibilityLabel="Title background"
          onValueChange={isTV ? undefined : titleBackground => onChange({...value, titleBackground})}
          {...getSwitchColors(
            {...colors, primary: resolvedPrimary, onPrimary: selectedTextColor},
            value.titleBackground,
          )} />
      </TVFocusable>
      <StyleSlider
        label="Seekbar height · track, knob and markers"
        value={value.seekbarScale}
        min={0.75}
        max={2}
        step={0.25}
        format={percent}
        color={color}
        onChange={seekbarScale => onChange({...value, seekbarScale})}
      />
      <StyleSlider
        label="Player scale · icons, labels and title"
        value={value.scale}
        min={0.75}
        max={1.4}
        step={0.05}
        format={percent}
        color={color}
        onChange={scale => onChange({...value, scale})}
      />
    </View>
  );
  return React.Children.toArray(content.props.children);
}

export default function PlayerControlStyleEditor(props: Parameters<typeof getPlayerControlStyleRows>[0]) {
  return <View>{getPlayerControlStyleRows(props)}</View>;
}
