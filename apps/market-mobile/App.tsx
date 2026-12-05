import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import { StatusBar } from 'expo-status-bar';
import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { cleanCode, deliverScript, parseMessage } from './src/bridge';

/** store.haydar.store, which already works like a phone app on a phone. */
const WEB_URL: string =
  (Constants.expoConfig?.extra as { webUrl?: string } | undefined)?.webUrl ??
  'http://localhost:3100';

const GREEN = '#0f5132';

/**
 * Thin native wrapper for stores and distributors: the web app in a WebView, plus the phone
 * camera as a barcode scanner. The page asks for a scan; the code goes back to the page, which
 * looks it up through the API with the person's own permissions.
 */
export default function App() {
  const web = useRef<WebView<object> | null>(null);
  const [scanning, setScanning] = useState(false);
  const [failed, setFailed] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const handled = useRef(false);

  async function onMessage(event: WebViewMessageEvent) {
    const message = parseMessage(event.nativeEvent.data, event.nativeEvent.url, WEB_URL);
    if (message?.type !== 'scan') return;
    if (!permission?.granted) {
      const r = await requestPermission();
      if (!r.granted) return;
    }
    handled.current = false;
    setScanning(true);
  }

  function onCode(raw: string) {
    if (handled.current) return;
    const code = cleanCode(raw);
    if (!code) return;
    handled.current = true;
    setScanning(false);
    web.current?.injectJavaScript(deliverScript(code));
  }

  if (failed) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>No connection</Text>
        <Text style={styles.muted}>Check the internet and try again.</Text>
        <Pressable
          accessibilityRole="button"
          style={styles.button}
          onPress={() => setFailed(false)}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.fill}>
      <StatusBar style="dark" />
      <WebView
        ref={web}
        source={{ uri: `${WEB_URL}/app` }}
        style={styles.fill}
        onMessage={(e) => void onMessage(e)}
        onError={() => setFailed(true)}
        startInLoadingState
        renderLoading={() => (
          <View style={styles.center}>
            <ActivityIndicator color={GREEN} />
          </View>
        )}
        // Tells the page it can ask the phone for a scan (market-web Scanner).
        injectedJavaScriptBeforeContentLoaded="window.HaydarNative = { scanner: true }; true;"
        sharedCookiesEnabled
      />
      {scanning ? (
        <View style={StyleSheet.absoluteFill}>
          <CameraView
            style={styles.fill}
            facing="back"
            barcodeScannerSettings={{
              barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'qr'],
            }}
            onBarcodeScanned={(r) => onCode(r.data)}
          />
          <View style={styles.scanBar}>
            <Text style={styles.scanText}>Point the camera at a barcode</Text>
            <Pressable
              accessibilityRole="button"
              style={styles.button}
              onPress={() => setScanning(false)}
            >
              <Text style={styles.buttonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#faf7f0' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
  title: { fontSize: 20, fontWeight: '700', color: '#14231d' },
  muted: { color: '#5d6b64' },
  button: {
    backgroundColor: GREEN,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
    minHeight: 44,
  },
  buttonText: { color: '#fff', fontWeight: '600' },
  scanBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: 20,
    gap: 12,
    alignItems: 'center',
    backgroundColor: 'rgba(10,58,36,0.85)',
  },
  scanText: { color: '#fff', fontSize: 16 },
});
