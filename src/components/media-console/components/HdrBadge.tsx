import {topControlPillStyle} from '../../../lib/player/topControlPillStyle';
import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import React, {useEffect, useState} from 'react';
import HdrFormatIcon, {hdrIconWidth} from './HdrFormatIcon';
import {
  AppState,
  DeviceEventEmitter,
  findNodeHandle,
  Modal,
  NativeModules,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {TVFocusable, TVFocusGuide} from '../../tv';

type HdrStatus = {
  type: string; codec: string; resolution: string; transfer: string;
  colorSpace: string; headroom?: number; displayTypes: string;
  maxCllNits?: number; sourceProfile?: number; conversion?: string;
};

export default function HdrBadge({videoView, source, suspended, scale, backgroundOpacity = 0, onInteract, onWidthChange, onOpenDetails}: {
  videoView: React.RefObject<View | null>; source: string; suspended: boolean;
  scale: number; onInteract: () => void; onWidthChange?: (width: number) => void;
  backgroundOpacity?: number;
  onOpenDetails?: () => void;
}) {
  const [status, setStatus] = useState<HdrStatus | null>(null);
  const [details, setDetails] = useState<HdrStatus | null>(null);
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);
  useEffect(() => {setStatus(null);}, [source]);
  useEffect(() => {
    if (Platform.OS !== 'ios') return;
    const subscription = DeviceEventEmitter.addListener('VegaIOSPlaybackInfo', info => {
      if (info.uri !== source) return;
      const types: Record<string, string> = {dolbyVision: 'Dolby Vision', hdr10: 'HDR10', hdr10Plus: 'HDR10+', hlg: 'HLG'};
      if (info.cleared || !info.hdrEligible || !types[info.format] || !['loopback', 'remoteBypass'].includes(info.route)) {
        setStatus(null); return;
      }
      setStatus({type: types[info.format], codec: info.codec, resolution: `${info.width}×${info.height}`,
        transfer: 'Managed by AVFoundation', colorSpace: 'Managed by AVFoundation',
        displayTypes: 'HDR eligible (reported by iOS)', sourceProfile: info.dvProfile,
        conversion: info.conversion});
    });
    return () => subscription.remove();
  }, [source]);

  useEffect(() => {
    if (!active || suspended || Platform.OS !== 'android' || !NativeModules.AmbientVideo?.hdrStatus) return;
    let cancelled = false;
    let missingChecks = 0;
    const update = (next: HdrStatus | null) => {
      if (cancelled) return;
      if (next) {
        missingChecks = 0;
        setStatus(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      } else if (++missingChecks >= 2) {
        // A single sample can land during a seek, buffering or a surface transition.
        // Sustained loss still clears the badge rather than latching HDR indefinitely.
        setStatus(null);
      }
    };
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const tag = findNodeHandle(videoView.current);
        const next = tag ? await NativeModules.AmbientVideo.hdrStatus(tag) : null;
        update(next);
      } catch { update(null); }
      if (!cancelled) timer = setTimeout(check, 2500);
    };
    check();
    return () => {cancelled = true; clearTimeout(timer);};
  }, [active, suspended, source, videoView]);
  useEffect(() => {setDetails(null);}, [source]);
  // Dolby's symbol and lettering need comparable height, not the same width.
  const iconHeight = status ? status.type === 'Dolby Vision'
    ? 16 * scale : (32 * scale) / hdrIconWidth(status.type, 1) : 0;
  const buttonWidth = status ? Math.max(56 * scale, hdrIconWidth(status.type, iconHeight) + 32) : 0;
  const width = status ? buttonWidth + 20 * scale : 0;
  useEffect(() => {
    onWidthChange?.(width);
    return () => onWidthChange?.(0);
  }, [width, onWidthChange]);
  const closeDetails = () => {
    setDetails(null);
    onInteract();
  };
  const hdrRows = details
    ? [
        ['Format', details.type],
        ...(details.sourceProfile ? [['Source DV profile', String(details.sourceProfile)]] : []),
        ...(details.conversion && details.conversion !== 'none' ? [['Profile conversion', details.conversion]] : []),
        ['Resolution', details.resolution],
        ['Codec', details.codec],
        ['Transfer', details.transfer],
        ['Color space', details.colorSpace],
        ...(typeof details.headroom === 'number'
          ? [['HDR/SDR ratio', `${details.headroom.toFixed(2)}×`]]
          : []),
        ['Display support', details.displayTypes],
        ...(typeof details.maxCllNits === 'number' &&
        Number.isFinite(details.maxCllNits) &&
        details.maxCllNits > 0 &&
        details.maxCllNits <= 10000
          ? [['Peak brightness', `${details.maxCllNits} nits`]]
          : []),
      ]
    : [];

  return <>
    {status && <View style={{justifyContent: 'center', marginRight: 20 * scale,
      backgroundColor: `rgba(0,0,0,${backgroundOpacity})`, borderRadius: 20 * scale}}>
      <TVFocusable registerScreenFocus={false} accessibilityRole="button" accessibilityLabel="HDR playback details"
        onPress={() => {onInteract(); if (onOpenDetails) onOpenDetails(); else setDetails(status);}}
        borderRadius={20 * scale} style={{...topControlPillStyle(scale), width: buttonWidth,
          alignItems: 'center', justifyContent: 'center', borderRadius: 20 * scale}}>
        <HdrFormatIcon type={status.type} height={status.type === 'Dolby Vision' ? 14 * scale : iconHeight} />
      </TVFocusable>
    </View>}
    {details && <Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent
      onRequestClose={closeDetails}>
      <View style={{flex: 1, backgroundColor: 'rgba(0, 0, 0, 0.64)', justifyContent: 'center', alignItems: 'center', padding: 20}}>
        <Pressable
          accessible={false}
          focusable={false}
          style={StyleSheet.absoluteFill}
          onPress={closeDetails}
        />
        <TVFocusGuide trapFocusUp trapFocusDown trapFocusLeft trapFocusRight
          style={{
            width: '100%',
            maxWidth: 400,
            maxHeight: '84%',
            padding: 18,
            borderRadius: 24,
            backgroundColor: 'rgba(18, 18, 22, 0.97)',
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.12)',
          }}>
          <View style={{flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14}}>
            <Text style={{color: '#FFFFFF', fontSize: 17, fontWeight: '700'}}>HDR playback</Text>
            <TVFocusable
              registerScreenFocus={false}
              accessibilityRole="button"
              accessibilityLabel="Close HDR details"
              onPress={closeDetails}
              borderRadius={18}
              style={{
                width: 36,
                height: 36,
                borderRadius: 18,
                backgroundColor: 'rgba(255, 255, 255, 0.08)',
                borderWidth: 1,
                borderColor: 'rgba(255, 255, 255, 0.12)',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <MaterialIcons name="close" size={18} color="#FFFFFF" />
            </TVFocusable>
          </View>
          <ScrollView style={{flexShrink: 1}} showsVerticalScrollIndicator={false}>
            <View style={{
              backgroundColor: 'rgba(255, 255, 255, 0.05)',
              borderRadius: 16,
              borderWidth: 1,
              borderColor: 'rgba(255, 255, 255, 0.08)',
              paddingHorizontal: 14,
            }}>
              {hdrRows.map(([label, value], index) => (
                <View
                  key={label}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 16,
                    paddingVertical: 11,
                    borderBottomWidth: index < hdrRows.length - 1 ? StyleSheet.hairlineWidth : 0,
                    borderBottomColor: 'rgba(255, 255, 255, 0.09)',
                  }}>
                  <Text style={{color: 'rgba(255, 255, 255, 0.62)', fontSize: 13, fontWeight: '500'}}>{label}</Text>
                  <Text style={{color: '#FFFFFF', fontSize: 13, fontWeight: '600', textAlign: 'right', flexShrink: 1}}>{value}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
          <View style={{flexDirection: 'row', justifyContent: 'flex-end', marginTop: 14}}>
            <TVFocusable
              registerScreenFocus={false}
              hasTVPreferredFocus
              accessibilityLabel="Close HDR details"
              onPress={closeDetails}
              borderRadius={12}
              style={{
                height: 38,
                paddingHorizontal: 16,
                borderRadius: 12,
                backgroundColor: 'rgba(255, 255, 255, 0.16)',
                alignItems: 'center',
                justifyContent: 'center',
              }}>
              <Text style={{color: '#FFFFFF', fontSize: 13, fontWeight: '700'}}>Close</Text>
            </TVFocusable>
          </View>
        </TVFocusGuide>
      </View>
    </Modal>}
  </>;
}
