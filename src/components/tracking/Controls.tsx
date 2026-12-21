import React, {createContext, useContext, useState} from 'react';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {Image, StyleSheet, useWindowDimensions, KeyboardAvoidingView, Modal, Platform, ScrollView, TextInput, View} from 'react-native';
import {isTV} from '../../lib/tv';
import type {Content, ListStatus, Match} from '../../lib/tracking/types';
import {useM3Colors} from '../../theme/M3PaletteContext';
import {TVFocusGuide, TVFocusable} from '../tv';
import LoadingIndicator from '../ui/LoadingIndicator';
import AppText from '../ui/Text';

// Short screens (phone landscape) get tighter tracking dialogs.
const useShort = () => useWindowDimensions().height < 440;

export function Button({leading, label, accessibilityLabel = label, onPress, primary, disabled, preferredFocus, loading}: {
  leading?: React.ReactNode; label: string; onPress: () => void; primary?: boolean; disabled?: boolean; preferredFocus?: boolean;
  loading?: boolean; accessibilityLabel?: string;
}) {
  const colors = useM3Colors();
  const short = useShort();
  return <TVFocusable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress}
    disabled={loading ? true : disabled} hasTVPreferredFocus={isTV && preferredFocus} borderRadius={24}
    style={{backgroundColor: primary ? colors.primary : colors.surfaceContainerHighest,
      borderRadius: 24, opacity: disabled && !loading ? 0.5 : 1, paddingHorizontal: 16,
      minHeight: short ? 38 : 44, flexDirection: "row", gap: 10, alignItems: 'center', justifyContent: 'center'}}>
    {loading ? <LoadingIndicator size={20} color={primary ? colors.onPrimary : colors.onSurface}/> : leading}
    <AppText role="labelLarge" style={{color: primary ? colors.onPrimary : colors.onSurface}}>{label}</AppText>
  </TVFocusable>;
}

export function Label({children, bold, error, lines}: {children: React.ReactNode; bold?: boolean; error?: boolean; lines?: number}) {
  const colors = useM3Colors();
  return <AppText numberOfLines={lines} role={bold ? 'titleMedium' : 'bodyMedium'}
    style={{color: error ? colors.error : bold ? colors.onSurface : colors.onSurfaceVariant}}>{children}</AppText>;
}

export function Loading({label, compact}: {label?: string; compact?: boolean}) {
  return (
    <View
      style={
        compact
          ? {flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 8}
          : {alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16}
      }>
      <LoadingIndicator size={compact ? 32 : 40} />
      {!!label && <Label>{label}</Label>}
    </View>
  );
}

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

export function IconAction({icon, label, onPress, danger, disabled}: {
  icon: IconName; label: string; onPress: () => void; danger?: boolean; disabled?: boolean;
}) {
  const colors = useM3Colors();
  return <TVFocusable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
    disabled={disabled} borderRadius={20}
    style={{width: 40, height: 40, justifyContent: 'center', alignItems: 'center', opacity: disabled ? 0.4 : 1}}>
    <MaterialCommunityIcons name={icon} size={22} color={danger ? colors.error : colors.onSurfaceVariant}/>
  </TVFocusable>;
}

const PanelPreview = createContext<(preview: React.ReactNode) => void>(() => {});
export const usePanelPreview = () => useContext(PanelPreview);

export function Panel({title, leading, onTitlePress, onClose, children, closeLabel = 'Close', height, footer, actions}: {
  title: string; leading?: React.ReactNode; onTitlePress?: () => void; onClose: () => void; children: React.ReactNode; closeLabel?: string;
  height?: number; footer?: React.ReactNode; actions?: React.ReactNode;
}) {
  const colors = useM3Colors();
  const [preview, setPreview] = useState<React.ReactNode>(null);
  const window = useWindowDimensions();
  const compact = window.height < 440;
  return <Modal transparent visible animationType="fade" onRequestClose={onClose}
    supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}>
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={{flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12,
        paddingVertical: compact ? 8 : 24, backgroundColor: '#000a'}}>
      <TVFocusGuide autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight
        style={{width: '100%', maxWidth: 488, maxHeight: '100%', height,
          paddingHorizontal: window.width < 375 ? 14 : 20, paddingVertical: compact ? 8 : 16,
          backgroundColor: colors.surfaceContainerHigh, borderRadius: 28}}>
        <View style={{flexDirection: 'row', alignItems: 'center', marginBottom: compact ? 4 : 10}}>
          <View style={{flex: 1, flexDirection: 'row', alignItems: 'center', minWidth: 0, marginRight: 4}}>
            {onTitlePress ? (
              <TVFocusable
                accessibilityRole="button"
                accessibilityLabel={'Switch tracker, ' + title}
                onPress={onTitlePress}
                borderRadius={14}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 6,
                  paddingVertical: 4,
                  marginLeft: -6,
                  flexShrink: 1,
                }}>
                {leading}
                <AppText role={compact ? 'titleMediumEmphasized' : 'titleLargeEmphasized'} numberOfLines={1} style={{color: colors.onSurface, flexShrink: 1}}>{title}</AppText>
                <MaterialCommunityIcons name="chevron-down" size={20} color={colors.onSurfaceVariant}/>
              </TVFocusable>
            ) : (
              <View style={{flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8}}>
                {leading}
                <AppText role={compact ? 'titleMediumEmphasized' : 'titleLargeEmphasized'} numberOfLines={1} style={{color: colors.onSurface, flex: 1}}>{title}</AppText>
              </View>
            )}
          </View>
          {actions}
          <IconAction icon="close" label={closeLabel} onPress={onClose}/>
        </View>
        <ScrollView scrollEnabled={!preview} keyboardShouldPersistTaps="handled" style={height ? {flex: 1} : {flexGrow: 0, flexShrink: 1}}
          showsVerticalScrollIndicator={false} contentContainerStyle={{paddingHorizontal: 2, gap: compact ? 8 : 14}}>
          <PanelPreview.Provider value={setPreview}>{children}</PanelPreview.Provider>
        </ScrollView>
        {footer && <View testID="tracking-footer" style={{paddingTop: compact ? 10 : 12}}>{footer}</View>}
      </TVFocusGuide>
      {preview}
    </KeyboardAvoidingView>
  </Modal>;
}

export const LIST_STATUSES: ListStatus[] = ['Watching', 'Completed', 'On hold', 'Dropped', 'Plan to watch', 'Rewatching'];

export function TrackToggle({label, checked, disabled, onPress}: {
  label: string; checked: boolean; disabled?: boolean; onPress: () => void;
}) {
  const colors = useM3Colors();
  return <TVFocusable accessibilityLabel={label} accessibilityRole="switch"
    accessibilityState={{checked}} disabled={disabled} borderRadius={16} onPress={onPress}
    style={{flexDirection: 'row', alignItems: 'center', borderRadius: 16, height: 52, paddingHorizontal: 14,
      opacity: disabled ? 0.5 : 1,
      backgroundColor: checked ? colors.primaryContainer : colors.surfaceContainerHighest}}>
    <AppText role="titleSmallEmphasized" style={{flex: 1, color: checked ? colors.onPrimaryContainer : colors.onSurface}}>
      {label}
    </AppText>
    <MaterialCommunityIcons name={checked ? 'toggle-switch' : 'toggle-switch-off-outline'}
      color={checked ? colors.onPrimaryContainer : colors.onSurfaceVariant} size={36}/>
  </TVFocusable>;
}

export function StatusPanel({leading, title, statusNote, note, currentStatus, pending, error, extra, onSelect, onClose}: {
  leading?: React.ReactNode; title: string; statusNote?: string; note: string;
  currentStatus?: ListStatus; pending?: boolean; error?: string; extra?: React.ReactNode;
  onSelect: (status: ListStatus) => void; onClose: () => void;
}) {
  return <Panel title="List status" leading={leading} closeLabel="Back" onClose={onClose}>
    <Label bold>{title}</Label>
    {!!statusNote && <Label>{statusNote}</Label>}
    <Label>{note}</Label>
    {LIST_STATUSES.map(value => <Button key={value} primary={value === currentStatus}
      label={value} disabled={pending} onPress={() => onSelect(value)}/>)}
    {pending && <Loading compact label="Updating status…"/>}
    {!!error && <Label error>{error}</Label>}
    {extra}
  </Panel>;
}

export function Field({label, value, onChange, numeric, clearable}: {
  label: string; value: string; onChange: (value: string) => void; numeric?: boolean; clearable?: boolean;
}) {
  const colors = useM3Colors();
  const [focused, setFocused] = useState(false);
  const input = <TextInput accessibilityLabel={label} placeholder={label} value={value}
    onChangeText={onChange} keyboardType={numeric ? 'number-pad' : 'default'}
    autoCapitalize={numeric ? 'none' : clearable ? 'sentences' : 'none'}
    autoCorrect={clearable}
    maxLength={numeric ? 5 : 160} placeholderTextColor={colors.onSurfaceVariant}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={{
      flex: clearable ? 1 : undefined,
      backgroundColor: colors.surfaceContainerHighest, color: colors.onSurface,
      borderRadius: 14, padding: 12, fontSize: 16, minWidth: 68,
      textAlign: numeric ? 'center' : 'left',
      borderWidth: isTV ? 2 : 0,
      borderColor: isTV && focused ? colors.primary : 'transparent',
    }}/>;
  if (!clearable) return input;
  return <View style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
    {input}
    {!!value && <Button label="×" onPress={() => onChange('')}/>}
  </View>;
}

export function Stepper({label, value, onChange, minimum, options}: {
  label: string; value?: number; onChange: (value?: number) => void; minimum: number;
  options?: number[];
}) {
  const colors = useM3Colors();
  const short = useShort();
  const previous = options && options.length > 1 && value === options[0]
    ? options.at(-1)
    : options?.filter(n => n < (value ?? minimum)).at(-1);
  const next = options?.find(n => value === undefined || n > value);
  return <View style={{flex: 1, gap: short ? 2 : 4}}>
    <AppText role={short ? 'labelSmall' : 'labelMediumEmphasized'} numberOfLines={1} style={{color: colors.onSurfaceVariant, paddingLeft: 6}}>
      {label}{options?.length ? '  ·  ' + options.length + ' total' : ''}
    </AppText>
    <View style={{flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceContainerHighest, borderRadius: 15}}>
      <IconAction icon="minus" label={'Previous ' + label.toLowerCase()}
        disabled={options ? previous === undefined : value === undefined || value <= minimum}
        onPress={() => onChange(previous ?? (value ?? minimum) - 1)}/>
      <TextInput accessibilityLabel={label} keyboardType="number-pad" maxLength={5}
        value={value?.toString() ?? ''} placeholder="–" placeholderTextColor={colors.onSurfaceVariant}
        selectTextOnFocus onChangeText={text => onChange(/^\d+$/.test(text) ? Number(text) : undefined)}
        style={{flex: 1, minWidth: 0, padding: 0, textAlign: 'center', color: colors.onSurface, height: short ? 34 : 42,
          fontSize: short ? 15 : 17, fontWeight: '600', fontVariant: ['tabular-nums']}}/>
      <IconAction icon="plus" label={'Next ' + label.toLowerCase()}
        disabled={!!options && next === undefined}
        onPress={() => onChange(next ?? (value === undefined ? minimum : value + 1))}/>
    </View>
  </View>;
}

export function Title({
  match,
  content,
  compact,
  backdrop,
}: {
  match: Match;
  content: Content;
  compact: boolean;
  backdrop?: string;
}) {
  const colors = useM3Colors();
  const width = compact ? 36 : 60;
  const poster = content.poster || match.poster;
  const row = (
    <View style={{flexDirection: 'row', alignItems: 'center', gap: compact ? 10 : 14, height: width * 1.5}}>
      <View
        style={{
          width,
          height: width * 1.5,
          backgroundColor: colors.surfaceContainerHighest,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: 10,
          overflow: 'hidden',
        }}>
        {poster ? (
          <Image style={{height: '100%', width: '100%'}} source={{uri: poster}} />
        ) : (
          <MaterialCommunityIcons name="movie-open-outline" size={compact ? 20 : 26} color={colors.primary} />
        )}
      </View>
      <View style={{flex: 1, gap: 3}}>
        <AppText
          role={compact ? 'titleMediumEmphasized' : 'titleLargeEmphasized'}
          numberOfLines={compact ? 1 : 2}
          style={{color: colors.onSurface}}>
          {match.title}
        </AppText>
        <AppText role="bodySmall" numberOfLines={1} style={{color: colors.onSurfaceVariant}}>
          {[
            content.kind === 'movie' ? 'Movie' : 'TV series',
            match.year,
            match.status,
            match.rating ? '★ ' + match.rating.toFixed(1) + '/10' : undefined,
          ]
            .filter(Boolean)
            .join('  ·  ')}
        </AppText>
      </View>
    </View>
  );
  if (!backdrop) return row;
  return (
    <View
      testID="tracking-backdrop-header"
      style={{
        borderRadius: 16,
        overflow: 'hidden',
        padding: compact ? 8 : 10,
        backgroundColor: colors.surfaceContainerHighest,
      }}>
      <Image
        testID="tracking-backdrop-image"
        source={{uri: backdrop}}
        resizeMode="cover"
        style={StyleSheet.absoluteFill}
      />
      <View
        testID="tracking-backdrop-overlay"
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {backgroundColor: colors.surfaceContainerHigh, opacity: 0.76},
        ]}
      />
      {row}
    </View>
  );
}
