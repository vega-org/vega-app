import Ionicons from '@expo/vector-icons/Ionicons';
import React, {useEffect, useState} from 'react';
import {Image, StyleSheet, View} from 'react-native';
import {useM3Colors} from '../theme/M3PaletteContext';

const THUMB_WIDTH = 88;
const THUMB_HEIGHT = 56;
const THUMB_RADIUS = 8;
const COMPACT_SIZE = 38;

const PlayPill = () => (
  <View
    style={{
      alignItems: 'center',
      backgroundColor: 'rgba(0, 0, 0, 0.52)',
      borderColor: 'rgba(255, 255, 255, 0.22)',
      borderRadius: 11,
      borderWidth: 1,
      height: 22,
      justifyContent: 'center',
      width: 22,
    }}>
    <Ionicons
      name="play"
      size={11}
      color="#FFFFFF"
      style={{marginLeft: 1}}
    />
  </View>
);

export default function EpisodeThumbnail({
  uri,
  fallbackUri,
  compact = false,
  accentColor,
  onError,
}: {
  uri?: string;
  fallbackUri?: string;
  compact?: boolean;
  accentColor: string;
  onError?: () => void;
}) {
  const colors = useM3Colors();
  const [failed, setFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  useEffect(() => setFailed(false), [uri]);
  useEffect(() => setFallbackFailed(false), [fallbackUri]);

  if (uri && !failed) {
    return (
      <View
        key="still"
        style={{
          backgroundColor: colors.surfaceContainerHigh,
          borderRadius: THUMB_RADIUS,
          height: THUMB_HEIGHT,
          overflow: 'hidden',
          width: THUMB_WIDTH,
        }}>
        <Image
          source={{uri}}
          resizeMode="cover"
          resizeMethod="resize"
          onError={() => {
            setFailed(true);
            onError?.();
          }}
          style={{height: THUMB_HEIGHT, width: THUMB_WIDTH}}
        />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {alignItems: 'center', justifyContent: 'center'},
          ]}>
          <PlayPill />
        </View>
      </View>
    );
  }

  if (compact) {
    return (
      <View
        key="compact"
        style={{
          alignItems: 'center',
          backgroundColor: colors.surfaceContainerHigh,
          borderColor: colors.outlineVariant,
          borderRadius: 10,
          borderWidth: 1,
          height: COMPACT_SIZE,
          justifyContent: 'center',
          width: COMPACT_SIZE,
        }}>
        <Ionicons
          name="play"
          size={16}
          color={accentColor || colors.onSurfaceVariant}
          style={{marginLeft: 1}}
        />
      </View>
    );
  }

  if (fallbackUri && !fallbackFailed) {
    return (
      <View
        key="backdrop"
        style={{
          backgroundColor: colors.surfaceContainerHigh,
          borderRadius: THUMB_RADIUS,
          height: THUMB_HEIGHT,
          overflow: 'hidden',
          width: THUMB_WIDTH,
        }}>
        <Image
          source={{uri: fallbackUri}}
          blurRadius={8}
          resizeMode="cover"
          resizeMethod="resize"
          onError={() => setFallbackFailed(true)}
          style={{height: THUMB_HEIGHT, width: THUMB_WIDTH}}
        />
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              alignItems: 'center',
              backgroundColor: 'rgba(0, 0, 0, 0.42)',
              justifyContent: 'center',
            },
          ]}>
          <PlayPill />
        </View>
      </View>
    );
  }

  return (
    <View
      key="empty"
      style={{
        alignItems: 'center',
        backgroundColor: colors.surfaceContainerHigh,
        borderColor: colors.outlineVariant,
        borderRadius: THUMB_RADIUS,
        borderWidth: 1,
        height: THUMB_HEIGHT,
        justifyContent: 'center',
        width: THUMB_WIDTH,
      }}>
      <View
        style={{
          alignItems: 'center',
          backgroundColor: colors.surfaceContainerHighest,
          borderRadius: 12,
          height: 24,
          justifyContent: 'center',
          width: 24,
        }}>
        <Ionicons
          name="play"
          size={12}
          color={colors.onSurfaceVariant}
          style={{marginLeft: 1}}
        />
      </View>
    </View>
  );
}
