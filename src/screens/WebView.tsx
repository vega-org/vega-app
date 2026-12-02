import {
  BackHandler,
  View,
  Linking,
  ToastAndroid,
} from 'react-native';
import ScreenSafeArea from '../components/ui/ScreenSafeArea';
import React, {useEffect, useRef, useState} from 'react';
import {WebView} from 'react-native-webview';
import {NativeStackScreenProps} from '@react-navigation/native-stack';
import {HomeStackParamList} from '../App';
import {isSafeExternalUrl} from '../lib/sandbox/urlGuard';
import {settingsStorage} from '../lib/storage';
import IconButton from '../components/ui/IconButton';
import AppText from '../components/ui/Text';
import {TVFocusGuide} from '../components/tv';
import WebViewCursorOverlay from '../components/tv/WebViewCursorOverlay';
import {isTV} from '../lib/tv';
import {useTVFocusBorderColor} from '../lib/tv/useTVFocusBorderColor';
import {
  buildWebViewFocusStyleJs,
  buildWebViewScrollJs,
  buildWebViewStepLinkJs,
  WEBVIEW_ACTIVATE_FOCUSED_JS,
} from '../lib/tv/webViewDpad';

type Props = NativeStackScreenProps<HomeStackParamList, 'Webview'>;

const Webview = ({route, navigation}: Props) => {
  const link = isSafeExternalUrl(route.params.link) ? route.params.link : '';
  const webViewRef = useRef<WebView>(null);
  const cursorButtonRef = useRef<View | null>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [currentUrl, setCurrentUrl] = useState(link);
  const focusBorderColor = useTVFocusBorderColor();
  const [cursorMode, setCursorMode] = useState(false);

  useEffect(() => {
    if (settingsStorage.isSkipInAppWebview()) {
      if (link) {
        Linking.openURL(link).catch(() => {
          ToastAndroid.show('Failed to open browser', ToastAndroid.SHORT);
        });
      } else {
        ToastAndroid.show('Unsupported link', ToastAndroid.SHORT);
      }
      navigation.goBack();
    }
  }, [link, navigation]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!canGoBack) {
          return false;
        }
        webViewRef.current?.goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [canGoBack]);

  const openExternally = () => {
    if (!isSafeExternalUrl(currentUrl)) {
      ToastAndroid.show('Unsupported link', ToastAndroid.SHORT);
      return;
    }
    Linking.openURL(currentUrl).catch(() => {
      ToastAndroid.show('Failed to open browser', ToastAndroid.SHORT);
    });
  };

  if (settingsStorage.isSkipInAppWebview()) {
    return null;
  }

  return (
    <ScreenSafeArea className="h-full w-full bg-m3-background">
      <View className="mt-6 h-16 w-full flex-row items-center justify-between bg-m3-surface-container px-4">
        <AppText role="titleLargeEmphasized" className="text-m3-on-surface">
          Web
        </AppText>
        <TVFocusGuide trapFocusUp={isTV} trapFocusRight={isTV} style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
          {isTV && (
            <>
              <IconButton
                ref={cursorButtonRef}
                icon="cursor-default"
                label={cursorMode ? 'Exit cursor mode' : 'Enable cursor mode'}
                selected={cursorMode}
                onPress={() => setCursorMode(v => !v)}
              />
              <IconButton
                icon="chevron-left"
                label="Previous link"
                onPress={() => webViewRef.current?.injectJavaScript(buildWebViewStepLinkJs(-1))}
              />
              <IconButton
                icon="chevron-right"
                label="Next link"
                onPress={() => webViewRef.current?.injectJavaScript(buildWebViewStepLinkJs(1))}
              />
              <IconButton
                icon="gesture-tap"
                label="Open focused link"
                onPress={() => webViewRef.current?.injectJavaScript(WEBVIEW_ACTIVATE_FOCUSED_JS)}
              />
              <IconButton
                icon="chevron-up"
                label="Scroll page up"
                onPress={() => webViewRef.current?.injectJavaScript(buildWebViewScrollJs(-280))}
              />
              <IconButton
                icon="chevron-down"
                label="Scroll page down"
                onPress={() => webViewRef.current?.injectJavaScript(buildWebViewScrollJs(280))}
              />
              <IconButton
                icon="refresh"
                label="Reload page"
                onPress={() => webViewRef.current?.reload()}
              />
            </>
          )}
          <IconButton
            disabled={!canGoBack}
            icon="arrow-left"
            label="Go back"
            onPress={() => webViewRef.current?.goBack()}
          />
          <IconButton
            disabled={!canGoForward}
            icon="arrow-right"
            label="Go forward"
            onPress={() => webViewRef.current?.goForward()}
          />
          <IconButton
            icon="open-in-new"
            label="Open in browser"
            onPress={openExternally}
          />
          <IconButton
            icon="close"
            label="Close web view"
            onPress={() => {
              navigation.goBack();
            }}
          />
        </TVFocusGuide>
      </View>
      {link ? (
        <WebViewCursorOverlay
          active={cursorMode}
          onExit={() => setCursorMode(false)}
          returnFocusRef={cursorButtonRef}
          onScrollFallback={deltaY =>
            webViewRef.current?.injectJavaScript(buildWebViewScrollJs(deltaY))
          }>
          <WebView
            ref={webViewRef}
            domStorageEnabled
            javaScriptEnabled
            nestedScrollEnabled
            onLoadEnd={() => {
              if (isTV) {
                webViewRef.current?.injectJavaScript(
                  buildWebViewFocusStyleJs(focusBorderColor),
                );
              }
            }}
            onNavigationStateChange={state => {
              setCanGoBack(state.canGoBack);
              setCanGoForward(state.canGoForward);
              if (isSafeExternalUrl(state.url)) {
                setCurrentUrl(state.url);
              }
            }}
            onShouldStartLoadWithRequest={request =>
              request.url === 'about:blank' || isSafeExternalUrl(request.url)
            }
            setSupportMultipleWindows={false}
            source={{uri: link}}
          />
        </WebViewCursorOverlay>
      ) : (
        <View className="flex-1 items-center justify-center">
          <AppText role="bodyLarge" className="text-m3-on-surface-variant">
            Unsupported link
          </AppText>
        </View>
      )}
    </ScreenSafeArea>
  );
};

export default Webview;
