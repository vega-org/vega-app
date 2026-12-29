import React, {useEffect, useRef, useState} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Keyboard,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import {BlurView} from 'expo-blur';
import LinearGradient from 'react-native-linear-gradient';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useM3Colors} from '../theme/M3PaletteContext';
import {isLightHex} from '../theme/seeds';
import {isTV} from '../lib/tv/constants';
import {attachToastHost, ToastNotice} from '../platform/toastChannel';

const DARK_GLASS_COLORS = [
  'rgba(40, 42, 52, 0.54)',
  'rgba(18, 20, 26, 0.68)',
] as const;
const LIGHT_GLASS_COLORS = [
  'rgba(255, 255, 255, 0.72)',
  'rgba(240, 242, 248, 0.80)',
] as const;

function ToastBubble({notice}: {notice: ToastNotice}) {
  const colors = useM3Colors();
  const isLight = isLightHex(colors.background);
  const insets = useSafeAreaInsets();
  const {height, width} = useWindowDimensions();
  const [typing, setTyping] = useState(() => Keyboard.isVisible());
  const [reduceMotion, setReduceMotion] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  const lastId = useRef<number | undefined>(undefined);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (mounted) setReduceMotion(enabled);
    });
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setTyping(false),
    );
    return () => {
      mounted = false;
      show.remove();
      hide.remove();
    };
  }, []);
  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return;
    }
    const remaining = notice.expiresAt - Date.now();
    const enter = Animated.timing(progress, {
      toValue: 1,
      duration: 160,
      useNativeDriver: true,
    });
    const exit = Animated.timing(progress, {
      toValue: 0,
      duration: 160,
      useNativeDriver: true,
    });
    if (lastId.current === notice.id) {
      // Updating a countdown resets only the timeout, never the entrance.
      progress.setValue(1);
    } else {
      lastId.current = notice.id;
      enter.start();
    }
    const timer = setTimeout(() => exit.start(), Math.max(0, remaining - 160));
    return () => {
      clearTimeout(timer);
      enter.stop();
      exit.stop();
    };
  }, [notice, progress, reduceMotion]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.host,
        {
          left: insets.left + 16,
          right: insets.right + 16,
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({
                inputRange: [0, 1],
                outputRange: [8, 0],
              }),
            },
          ],
        },
        typing
          ? {top: insets.top + 16}
          : {bottom: insets.bottom + (height > width ? 96 : 36)},
      ]}>
      <View style={[styles.shadowShell, isLight && styles.lightShadowShell]}>
        <View
          style={[
            styles.pill,
            isLight ? styles.lightPill : styles.darkPill,
          ]}
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={notice.message}>
          {!isTV && (
            <BlurView
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
              tint={isLight ? 'systemChromeMaterialLight' : 'systemChromeMaterialDark'}
              intensity={isLight ? 42 : 48}
              blurMethod="dimezisBlurViewSdk31Plus"
            />
          )}
          <LinearGradient
            pointerEvents="none"
            colors={[...(isLight ? LIGHT_GLASS_COLORS : DARK_GLASS_COLORS)]}
            style={StyleSheet.absoluteFill}
          />
          <View
            pointerEvents="none"
            style={[
              styles.topSheen,
              isLight && styles.lightTopSheen,
            ]}
          />
          <View style={[styles.badge, isLight && styles.lightBadge]}>
            <MaterialCommunityIcons
              name="information-outline"
              size={20}
              color={isLight ? colors.primary : colors.primaryFixedDim}
            />
          </View>
          <Text
            style={[styles.message, isLight && styles.lightMessage]}
            numberOfLines={5}>
            {notice.message}
          </Text>
        </View>
      </View>
    </Animated.View>
  );
}

export default function AppToastHost({modal = false}: {modal?: boolean}) {
  const [notice, setNotice] = useState<ToastNotice | null>(null);
  useEffect(() => {
    return attachToastHost(setNotice, modal);
  }, [modal]);
  return notice ? <ToastBubble notice={notice} /> : null;
}

const styles = StyleSheet.create({
  host: {position: 'absolute', zIndex: 10000, alignItems: 'center'},
  shadowShell: {
    maxWidth: 480,
    borderRadius: 26,
    shadowColor: '#000',
    shadowOffset: {width: 0, height: 8},
    shadowOpacity: 0.42,
    shadowRadius: 18,
    elevation: 12,
  },
  lightShadowShell: {
    shadowOpacity: 0.16,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 10,
    paddingRight: 18,
    paddingVertical: 10,
    borderRadius: 26,
    borderWidth: 1,
    overflow: 'hidden',
  },
  darkPill: {
    backgroundColor: 'rgba(20, 22, 28, 0.45)',
    borderColor: 'rgba(255, 255, 255, 0.24)',
  },
  lightPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.55)',
    borderColor: 'rgba(20, 20, 24, 0.14)',
  },
  topSheen: {
    position: 'absolute',
    top: 0,
    left: 16,
    right: 16,
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  lightTopSheen: {
    backgroundColor: 'rgba(255, 255, 255, 0.85)',
  },
  badge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.22)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lightBadge: {
    backgroundColor: 'rgba(20, 20, 24, 0.06)',
    borderColor: 'rgba(20, 20, 24, 0.1)',
  },
  message: {
    flexShrink: 1,
    color: '#FAF9FC',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
  },
  lightMessage: {
    color: '#141418',
  },
});
