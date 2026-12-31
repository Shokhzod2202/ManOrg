import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { api, bad, Btn, C, messageOf, Notice, Spinner, t, Txt } from '@manorg/app-native';
import { afterSignIn, officeUrl, onPage, OPEN_OUTSIDE, stays, webLook } from '../lib/office';
import { shareFile } from '../lib/save-file';
import { useSession } from '../lib/session';

/**
 * A page the app does not draw itself yet, from our own website and already signed in. Each
 * opening uses a one-time code that lasts a minute. The page may go nowhere but our own website;
 * other addresses open in the phone's browser.
 */
export function OfficeView({
  path,
  onCanGoBack,
  bottom = 0,
}: {
  path: string;
  /** Tells the header whether Back goes back inside the page. */
  onCanGoBack?: (back: (() => void) | null) => void;
  /** Room for the app's tab bar. */
  bottom?: number;
}) {
  const { me, org } = useSession();
  const [uri, setUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const view = useRef<WebView<object>>(null);
  const canBack = useRef(false);
  const reopened = useRef(0);
  const [shown, setShown] = useState(false);

  const open = useCallback(async () => {
    if (!me || !org) return;
    setError(null);
    setUri(null);
    setShown(false);
    try {
      const { code } = await api.post<{ code: string }>('/me/session-handoff', undefined, {
        org: null,
      });
      setUri(officeUrl(org, path, { userId: me.id, code }));
    } catch (e) {
      setError(messageOf(e));
    }
  }, [me, org, path]);
  useEffect(() => void open(), [open]);

  const back = useCallback(() => view.current?.goBack(), []);
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (!canBack.current) return false;
        back();
        return true;
      });
      return () => sub.remove();
    }, [back]),
  );

  const heard = (e: WebViewMessageEvent) => {
    try {
      const m = JSON.parse(e.nativeEvent.data) as Record<string, unknown>;
      if (m.type === 'file' && typeof m.name === 'string' && typeof m.base64 === 'string')
        void shareFile(m.name, String(m.mime ?? ''), m.base64).catch(() => bad());
    } catch {
      // Not for us.
    }
  };

  if (error)
    return (
      <View style={{ padding: 14 }}>
        <Notice kind="error">
          <Txt size={14} w={600} color={C.red}>
            {error}
          </Txt>
          <Btn kind="ghost" small label={t('Try again')} onPress={() => void open()} />
        </Notice>
      </View>
    );
  return (
    <View style={{ flex: 1, backgroundColor: C.paper, paddingBottom: bottom }} testID="office-view">
      {uri ? (
        <WebView<object>
          ref={view}
          source={{ uri }}
          // Nothing of the page stays on the phone. Android has one cookie jar for every page, so
          // there a private one would sign out the other tabs; it is emptied after signing out.
          incognito={Platform.OS === 'ios'}
          style={{ flex: 1, backgroundColor: C.paper, opacity: shown ? 1 : 0 }}
          injectedJavaScriptBeforeContentLoaded={webLook()}
          originWhitelist={['https://*', 'http://*', 'about:*', 'blob:*']}
          onShouldStartLoadWithRequest={(r) => {
            if (r.isTopFrame === false || stays(r.url)) return true;
            if (OPEN_OUTSIDE.test(r.url)) void Linking.openURL(r.url).catch(() => undefined);
            return false;
          }}
          onOpenWindow={(e) => {
            const to = e.nativeEvent.targetUrl;
            if (OPEN_OUTSIDE.test(to)) void Linking.openURL(to).catch(() => undefined);
          }}
          onNavigationStateChange={(s) => {
            // Its session ended: signed in again with a fresh code, not more than twice a minute.
            if (onPage(s.url, '/signin') && Date.now() - reopened.current > 30_000) {
              reopened.current = Date.now();
              return void open();
            }
            canBack.current = s.canGoBack;
            onCanGoBack?.(s.canGoBack ? back : null);
          }}
          onLoadEnd={() => {
            setShown(true);
            const spot = afterSignIn(path);
            if (spot) view.current?.injectJavaScript(spot);
          }}
          onMessage={heard}
          onError={() => setError(t('The page could not be opened. Check your connection.'))}
          onContentProcessDidTerminate={() => void open()}
          mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
          allowsInlineMediaPlayback
          allowsBackForwardNavigationGestures
          pullToRefreshEnabled
          setSupportMultipleWindows
          webviewDebuggingEnabled={__DEV__}
        />
      ) : null}
      {shown ? null : (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>
          <Spinner />
        </View>
      )}
    </View>
  );
}

/** On the sign-in screen: Android's website cookies of whoever signed out are thrown away. */
export function ForgetWebsite() {
  if (Platform.OS !== 'android') return null;
  return (
    <View style={{ width: 1, height: 1, opacity: 0, position: 'absolute' }} pointerEvents="none">
      <WebView<object> incognito source={{ html: '' }} />
    </View>
  );
}
