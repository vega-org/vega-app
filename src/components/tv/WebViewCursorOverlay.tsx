import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  Animated,
  BackHandler,
  DeviceEventEmitter,
  Easing,
  NativeModules,
  StyleSheet,
  Text,
  UIManager,
  View,
  findNodeHandle,
} from 'react-native';
import {isTV} from '../../lib/tv/constants';
import {useTVFocusBorderColor} from '../../lib/tv/useTVFocusBorderColor';
import {useTVRemote} from '../../lib/tv/useTVRemote';
import TVFocusable from './TVFocusable';

const {TvCursorModule} = NativeModules as {
  TvCursorModule?: {
    tapAt: (viewTag: number, xDp: number, yDp: number) => Promise<boolean>;
    dragScroll: (
      viewTag: number,
      xDp: number,
      yDp: number,
      deltaYDp: number,
    ) => Promise<boolean>;
    attachPadKeyListener?: (viewTag: number) => Promise<boolean>;
    detachPadKeyListener?: (viewTag: number) => void;
  };
};

const CURSOR_STEP_DP = 24;
const EDGE_SCROLL_MARGIN_DP = 36;
const SCROLL_STEP_DP = 220;
const CURSOR_GLIDE_MS = 85;
const TV_NATIVE_EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

interface WebViewCursorOverlayProps {
  active: boolean;
  onExit: () => void;
  onScrollFallback?: (deltaY: number) => void;
  returnFocusRef?: React.RefObject<View | null>;
  children: React.ReactNode;
}

const MobileCursorOverlay = ({
  children,
}: {
  children: React.ReactNode;
}) => <View style={styles.container}>{children}</View>;

const TVCursorOverlay = ({
  active,
  onExit,
  onScrollFallback,
  returnFocusRef,
  children,
}: WebViewCursorOverlayProps) => {
  const focusBorderColor = useTVFocusBorderColor();
  const targetRef = useRef<View>(null);
  const padRef = useRef<View>(null);
  const [padHandle, setPadHandle] = useState<number | null>(null);
  const [bounds, setBounds] = useState({width: 0, height: 0});
  const [cursorVisible, setCursorVisible] = useState(false);

  const cursorX = useRef(new Animated.Value(0)).current;
  const cursorY = useRef(new Animated.Value(0)).current;
  const clickScale = useRef(new Animated.Value(1)).current;
  const clickOpacity = useRef(new Animated.Value(0)).current;

  const cursorRef = useRef({x: 0, y: 0});
  const initializedRef = useRef(false);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const scrollCooldownRef = useRef(0);
  const wasActiveRef = useRef(false);
  const padListenerAttachedRef = useRef(false);
  const onScrollFallbackRef = useRef(onScrollFallback);
  onScrollFallbackRef.current = onScrollFallback;

  // Initialize cursor at center when activated or when bounds become known.
  useEffect(() => {
    if (!active) return;
    if (bounds.width > 0 && bounds.height > 0 && !initializedRef.current) {
      const init = {
        x: Math.round(bounds.width / 2),
        y: Math.round(bounds.height / 2),
      };
      initializedRef.current = true;
      cursorRef.current = init;
      cursorX.setValue(init.x - 4);
      cursorY.setValue(init.y - 4);
      setCursorVisible(true);
    }
  }, [active, bounds.width, bounds.height, cursorX, cursorY]);

  // Grab TV focus onto the invisible cursor pad when cursor mode turns on,
  // attach the native D-pad key listener so Modal/WebView cannot swallow D-pad
  // presses, and restore focus to returnFocusRef when exiting cursor mode.
  useEffect(() => {
    if (!isTV) return;
    if (active) {
      wasActiveRef.current = true;
      let attachedHandle: number | null = null;
      let cancelled = false;
      const timer = setTimeout(() => {
        const handle = findNodeHandle(padRef.current);
        if (handle) {
          attachedHandle = handle;
          setPadHandle(handle);
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
          TvCursorModule?.attachPadKeyListener?.(handle)
            .then(ok => {
              if (!cancelled && ok) {
                padListenerAttachedRef.current = true;
              }
            })
            .catch(() => {});
        }
      }, 60);
      return () => {
        cancelled = true;
        clearTimeout(timer);
        padListenerAttachedRef.current = false;
        if (attachedHandle) {
          TvCursorModule?.detachPadKeyListener?.(attachedHandle);
        }
      };
    }
    if (wasActiveRef.current) {
      wasActiveRef.current = false;
      const timer = setTimeout(() => {
        const handle = returnFocusRef?.current
          ? findNodeHandle(returnFocusRef.current)
          : null;
        if (handle) {
          UIManager.dispatchViewManagerCommand(handle, 'requestTVFocus', []);
        }
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [active, returnFocusRef]);

  // Back exits cursor mode without closing the parent screen/dialog.
  useEffect(() => {
    if (!isTV || !active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onExit();
      return true;
    });
    return () => sub.remove();
  }, [active, onExit]);

  const triggerScroll = useCallback(
    (deltaY: number) => {
      const now = Date.now();
      if (now - scrollCooldownRef.current < 140) return;
      scrollCooldownRef.current = now;

      const viewTag = findNodeHandle(targetRef.current);
      const {x, y} = cursorRef.current;
      const {width, height} = boundsRef.current;
      const anchorX = width > 0 ? Math.min(Math.max(x, 24), width - 24) : 100;
      const anchorY = height > 0 ? Math.round(height / 2) : Math.max(y, 100);

      if (viewTag && TvCursorModule?.dragScroll) {
        TvCursorModule.dragScroll(viewTag, anchorX, anchorY, deltaY).catch(
          () => onScrollFallbackRef.current?.(deltaY),
        );
      } else {
        onScrollFallbackRef.current?.(deltaY);
      }
    },
    [],
  );

  const handleClick = useCallback(() => {
    const viewTag = findNodeHandle(targetRef.current);
    const {x, y} = cursorRef.current;
    clickScale.setValue(0.8);
    clickOpacity.setValue(1);
    Animated.parallel([
      Animated.timing(clickScale, {
        toValue: 1.45,
        duration: 180,
        easing: TV_NATIVE_EASE_OUT,
        useNativeDriver: true,
      }),
      Animated.timing(clickOpacity, {
        toValue: 0,
        duration: 180,
        easing: TV_NATIVE_EASE_OUT,
        useNativeDriver: true,
      }),
    ]).start();
    if (viewTag && TvCursorModule?.tapAt) {
      TvCursorModule.tapAt(viewTag, x, y).catch(() => {});
    }
  }, [clickOpacity, clickScale]);

  const moveCursor = useCallback(
    (direction: 'left' | 'right' | 'up' | 'down') => {
      const {width, height} = boundsRef.current;
      if (width <= 0 || height <= 0) return;

      const cur = cursorRef.current;
      let nextX = cur.x;
      let nextY = cur.y;

      switch (direction) {
        case 'left':
          nextX = Math.max(8, cur.x - CURSOR_STEP_DP);
          break;
        case 'right':
          nextX = Math.min(width - 8, cur.x + CURSOR_STEP_DP);
          break;
        case 'up':
          if (cur.y <= EDGE_SCROLL_MARGIN_DP) {
            triggerScroll(-SCROLL_STEP_DP);
          }
          nextY = Math.max(8, cur.y - CURSOR_STEP_DP);
          break;
        case 'down':
          if (cur.y >= height - EDGE_SCROLL_MARGIN_DP) {
            triggerScroll(SCROLL_STEP_DP);
          }
          nextY = Math.min(height - 8, cur.y + CURSOR_STEP_DP);
          break;
      }

      if (nextX !== cur.x || nextY !== cur.y) {
        cursorRef.current = {x: nextX, y: nextY};
        Animated.parallel([
          Animated.timing(cursorX, {
            toValue: nextX - 4,
            duration: CURSOR_GLIDE_MS,
            easing: TV_NATIVE_EASE_OUT,
            useNativeDriver: true,
          }),
          Animated.timing(cursorY, {
            toValue: nextY - 4,
            duration: CURSOR_GLIDE_MS,
            easing: TV_NATIVE_EASE_OUT,
            useNativeDriver: true,
          }),
        ]).start();
      }
    },
    [cursorX, cursorY, triggerScroll],
  );

  useEffect(() => {
    if (!isTV || !active) return;
    const sub = DeviceEventEmitter.addListener(
      'tvCursorKey',
      (evt?: {direction?: string}) => {
        const dir = evt?.direction;
        if (
          dir === 'left' ||
          dir === 'right' ||
          dir === 'up' ||
          dir === 'down'
        ) {
          padListenerAttachedRef.current = true;
          moveCursor(dir);
        }
      },
    );
    return () => sub.remove();
  }, [active, moveCursor]);

  useTVRemote(
    evt => {
      if (!active) return;
      if (evt.eventKeyAction === 1) return;

      switch (evt.eventType) {
        case 'left':
        case 'right':
        case 'up':
        case 'down':
          if (padListenerAttachedRef.current) {
            return;
          }
          moveCursor(evt.eventType);
          return;
        case 'playPause':
          handleClick();
          return;
        default:
          return;
      }
    },
    isTV && active,
  );

  return (
    <View
      style={styles.container}
      onLayout={e => {
        const {width, height} = e.nativeEvent.layout;
        if (width > 0 && height > 0) {
          setBounds({width, height});
          if (initializedRef.current) {
            const clampedX = Math.min(Math.max(cursorRef.current.x, 8), width - 8);
            const clampedY = Math.min(Math.max(cursorRef.current.y, 8), height - 8);
            if (clampedX !== cursorRef.current.x || clampedY !== cursorRef.current.y) {
              cursorRef.current = {x: clampedX, y: clampedY};
              cursorX.setValue(clampedX - 4);
              cursorY.setValue(clampedY - 4);
            }
          }
        }
      }}>
      <View ref={targetRef} collapsable={false} style={styles.container}>
        {children}
      </View>

      {active && (
        <TVFocusable
          ref={padRef}
          registerScreenFocus={false}
          hasTVPreferredFocus={true}
          showFocusBorder={false}
          nextFocusUp={padHandle}
          nextFocusDown={padHandle}
          nextFocusLeft={padHandle}
          nextFocusRight={padHandle}
          onLayout={() => {
            const handle = findNodeHandle(padRef.current);
            if (handle) setPadHandle(handle);
          }}
          onPress={handleClick}
          accessibilityRole="button"
          accessibilityLabel="Web cursor active. Use D-pad to move and scroll, OK to click, Back to exit."
          style={styles.padTrap}>
          <View />
        </TVFocusable>
      )}

      {active && cursorVisible && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Animated.View
            style={[
              styles.cursorWrap,
              {
                transform: [{translateX: cursorX}, {translateY: cursorY}],
              },
            ]}>
            <Animated.View
              style={[
                styles.cursorRing,
                {
                  borderColor: focusBorderColor,
                  opacity: clickOpacity,
                  transform: [{scale: clickScale}],
                },
              ]}
            />
            <MaterialCommunityIcons
              name="cursor-default"
              size={28}
              color="#FFFFFF"
              style={styles.cursorShadow}
            />
          </Animated.View>

          <View style={styles.hintPill}>
            <Text style={styles.hintText}>
              D-pad: Move / Edge Scroll • OK: Click • Back: Exit Cursor
            </Text>
          </View>
        </View>
      )}
    </View>
  );
};

const WebViewCursorOverlay: React.FC<WebViewCursorOverlayProps> = props =>
  isTV ? <TVCursorOverlay {...props} /> : <MobileCursorOverlay>{props.children}</MobileCursorOverlay>;

const styles = StyleSheet.create({
  container: {
    flex: 1,
    position: 'relative',
  },
  padTrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 2,
    height: 2,
    opacity: 0,
  },
  cursorWrap: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cursorRing: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2.5,
  },
  cursorShadow: {
    textShadowColor: 'rgba(0,0,0,0.9)',
    textShadowOffset: {width: 0, height: 1},
    textShadowRadius: 4,
  },
  hintPill: {
    position: 'absolute',
    bottom: 10,
    right: 10,
    backgroundColor: 'rgba(15, 15, 18, 0.85)',
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  hintText: {
    color: 'rgba(255, 255, 255, 0.9)',
    fontSize: 11,
    fontWeight: '600',
  },
});

export default WebViewCursorOverlay;
