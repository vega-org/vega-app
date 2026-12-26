import React, {useEffect, useMemo, useState} from 'react';
import {AccessibilityInfo, Image, StyleSheet, View} from 'react-native';
import {SvgAst, SvgXml, parse as parseSvgXml, type JsxAST} from 'react-native-svg';
import {WebView} from 'react-native-webview';
import {
  buildAnimatedAvatarHtml,
  getDiceBearSvg,
  isAnimatedDiceBearStyle,
  parseDiceBearPresetId,
} from '../../lib/account/iconPresets';
import {DEFAULT_PRESET_ICON_ID, type ProfileIconDisplay} from '../../lib/account/types';
import {scheduleDeferredRender} from '../../lib/performance/idleWork';

const SVG_AST_CACHE_LIMIT = 64;
const svgAstCache = new Map<string, JsxAST | null>();

function sameProfileIcon(
  a?: ProfileIconDisplay | null,
  b?: ProfileIconDisplay | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.iconType === b.iconType &&
    a.presetId === b.presetId &&
    a.url === b.url &&
    a.gravatarUrl === b.gravatarUrl &&
    a.fallbackPresetId === b.fallbackPresetId
  );
}

function getDiceBearAst(presetId: string): JsxAST | null {
  if (typeof parseSvgXml !== 'function') {
    return null;
  }
  const cached = svgAstCache.get(presetId);
  if (cached !== undefined) {
    return cached;
  }
  let ast: JsxAST | null = null;
  try {
    ast = parseSvgXml(getDiceBearSvg(presetId, {animated: false}));
  } catch {
    ast = null;
  }
  if (svgAstCache.size >= SVG_AST_CACHE_LIMIT) {
    const oldestKey = svgAstCache.keys().next().value;
    if (oldestKey !== undefined) {
      svgAstCache.delete(oldestKey);
    }
  }
  svgAstCache.set(presetId, ast);
  return ast;
}

let cachedReduceMotion = false;
const reduceMotionListeners = new Set<(enabled: boolean) => void>();
let reduceMotionSubscribed = false;

function ensureReduceMotionSubscription(): void {
  if (reduceMotionSubscribed) return;
  reduceMotionSubscribed = true;
  AccessibilityInfo.isReduceMotionEnabled?.()
    .then(enabled => {
      cachedReduceMotion = Boolean(enabled);
      reduceMotionListeners.forEach(listener => listener(cachedReduceMotion));
    })
    .catch(() => {});
  AccessibilityInfo.addEventListener?.('reduceMotionChanged', enabled => {
    cachedReduceMotion = Boolean(enabled);
    reduceMotionListeners.forEach(listener => listener(cachedReduceMotion));
  });
}

function useReduceMotion(): boolean {
  const [reduceMotion, setReduceMotion] = useState(cachedReduceMotion);

  useEffect(() => {
    ensureReduceMotionSubscription();
    setReduceMotion(cachedReduceMotion);
    reduceMotionListeners.add(setReduceMotion);
    return () => {
      reduceMotionListeners.delete(setReduceMotion);
    };
  }, []);

  return reduceMotion;
}

const StaticDiceBearSvg = React.memo(function StaticDiceBearSvg({
  presetId,
  size,
}: {
  presetId: string;
  size: number;
}) {
  const canUseAst = typeof parseSvgXml === 'function' && Boolean(SvgAst);
  const ast = useMemo(
    () => (canUseAst ? getDiceBearAst(presetId) : null),
    [canUseAst, presetId],
  );
  const fallbackXml = useMemo(
    () => (ast ? null : getDiceBearSvg(presetId, {animated: false})),
    [ast, presetId],
  );
  const override = useMemo(() => ({width: size, height: size}), [size]);

  if (ast && SvgAst) {
    return <SvgAst ast={ast} override={override} />;
  }
  return <SvgXml xml={fallbackXml} width={size} height={size} />;
});

const DiceBearAvatar = React.memo(function DiceBearAvatar({
  presetId,
  size,
  animate,
}: {
  presetId: string;
  size: number;
  animate: boolean;
}) {
  const reduceMotion = useReduceMotion();
  const [webReady, setWebReady] = useState(false);
  const [webLoaded, setWebLoaded] = useState(false);
  const [webError, setWebError] = useState(false);

  const parsed = useMemo(() => parseDiceBearPresetId(presetId), [presetId]);
  const shouldAnimate = animate && isAnimatedDiceBearStyle(parsed.style) && !reduceMotion && !webError;
  const animatedHtml = useMemo(
    () =>
      shouldAnimate
        ? buildAnimatedAvatarHtml(
            getDiceBearSvg(presetId, {animated: true, respectReducedMotion: false}),
          )
        : null,
    [presetId, shouldAnimate],
  );
  const webViewSource = useMemo(
    () => (animatedHtml ? {html: animatedHtml} : null),
    [animatedHtml],
  );

  useEffect(() => {
    setWebLoaded(false);
    setWebError(false);
    setWebReady(false);
    if (!shouldAnimate) {
      return;
    }
    return scheduleDeferredRender(() => setWebReady(true));
  }, [presetId, shouldAnimate]);

  return (
    <>
      <StaticDiceBearSvg presetId={presetId} size={size} />
      {shouldAnimate && webReady && webViewSource ? (
        <View
          pointerEvents="none"
          importantForAccessibility="no-hide-descendants"
          style={[StyleSheet.absoluteFill, {opacity: webLoaded ? 1 : 0}]}>
          <WebView
            source={webViewSource}
            originWhitelist={['*']}
            javaScriptEnabled={false}
            domStorageEnabled={false}
            scrollEnabled={false}
            bounces={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            focusable={false}
            accessible={false}
            setSupportMultipleWindows={false}
            androidLayerType="hardware"
            style={{width: size, height: size, backgroundColor: 'transparent'}}
            containerStyle={{backgroundColor: 'transparent'}}
            onLoadEnd={() => setWebLoaded(true)}
            onError={() => setWebError(true)}
          />
        </View>
      ) : null}
    </>
  );
});

interface ProfileAvatarProps {
  icon?: ProfileIconDisplay | null;
  presetId?: string | null;
  size?: number;
  animate?: boolean;
}

function ProfileAvatarImpl({
  icon,
  presetId,
  size = 48,
  animate = true,
}: ProfileAvatarProps) {
  const [imageFailed, setImageFailed] = useState(false);

  const remoteUrl =
    icon?.iconType === 'url'
      ? icon.url
      : icon?.iconType === 'gravatar'
        ? icon.gravatarUrl
        : null;

  useEffect(() => {
    setImageFailed(false);
  }, [remoteUrl]);

  const fallbackId = presetId || icon?.presetId || icon?.fallbackPresetId || DEFAULT_PRESET_ICON_ID;

  return (
    <View
      renderToHardwareTextureAndroid={!animate}
      shouldRasterizeIOS={!animate}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
      }}>
      {remoteUrl && !imageFailed ? (
        <Image
          source={{uri: remoteUrl}}
          style={{width: size, height: size}}
          resizeMode="cover"
          onError={() => setImageFailed(true)}
        />
      ) : (
        <DiceBearAvatar presetId={fallbackId} size={size} animate={animate} />
      )}
    </View>
  );
}

const ProfileAvatar = React.memo(
  ProfileAvatarImpl,
  (prev, next) =>
    prev.presetId === next.presetId &&
    prev.size === next.size &&
    prev.animate === next.animate &&
    sameProfileIcon(prev.icon, next.icon),
);

export default ProfileAvatar;
