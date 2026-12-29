import {
  type BarcodeScanningResult,
  type BarcodeType,
  CameraView,
  useCameraPermissions,
} from 'expo-camera';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, View } from 'react-native';
import {
  confirmed,
  COOLDOWN_MS,
  type Doubt,
  isRepeat,
  settle,
  stale,
  UNSURE_GONE_MS,
  weigh,
} from '../shared';
import { scanned, setSoundOn, soundOn } from '../lib/feedback';
import { t } from '../lib/i18n';
import { type ScanMeta, TYPED } from '../lib/report';
import { Icon } from '../ui/icon';
import { Btn, Field, H2, IconBtn, Muted, Row, Txt } from '../ui/kit';
import { Sheet } from '../ui/sheet';
import { C } from '../ui/theme';

/** Every kind a shop scanner reads; weak kinds that misread easily stay off, as on the website. */
const KINDS: BarcodeType[] = [
  'ean13',
  'ean8',
  'upc_a',
  'upc_e',
  'code128',
  'itf14',
  'datamatrix',
  'qr',
];
const QR_ONLY: BarcodeType[] = ['qr'];

/** iPhone and Android name the kinds differently ("org.gs1.EAN-13", "ean13"). */
export function kindOf(type: string): string {
  const k = type.toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const name of ['ean13', 'ean8', 'upca', 'upce', 'itf14', 'code128', 'datamatrix', 'qr'])
    if (k.includes(name)) return name;
  return k;
}

type Now = { text: string; tone: 'read' | 'hold' } | null;

/**
 * The phone's own camera reading item after item, with no tap between. The rules are the
 * website's: two matching reads, a short rest after each, the same item only again once it left the
 * picture, and a code the store does not have is held a moment, in case it was a misread.
 */
export function Scanner({
  onCode,
  known,
  height = 250,
  qrOnly = false,
}: {
  onCode: (code: string, meta: ScanMeta) => void;
  known?: (code: string) => boolean | undefined;
  height?: number;
  /** A store's poster: only QR codes, and no typing. */
  qrOnly?: boolean;
}) {
  const [permission, ask] = useCameraPermissions();
  const focused = useIsFocused();
  const [front, setFront] = useState(AppState.currentState !== 'background');
  const [torch, setTorch] = useState(false);
  const [sound, setSound] = useState(soundOn);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [now, setNow] = useState<Now>(null);
  const seen = useRef<{ code: string; at: number } | null>(null);
  const last = useRef<{ code: string; at: number } | null>(null);
  const doubt = useRef<Doubt | null>(null);
  const rest = useRef(0);
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setFront(s === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => () => void (clear.current && clearTimeout(clear.current)), []);
  useEffect(() => {
    if (!focused) setTorch(false);
  }, [focused]);

  const show = (n: Now, ms: number) => {
    setNow(n);
    if (clear.current) clearTimeout(clear.current);
    clear.current = setTimeout(() => setNow(null), ms);
  };

  const onRead = (r: BarcodeScanningResult) => {
    const at = Date.now();
    if (at < rest.current) return;
    const kind = kindOf(r.type);
    const code = settle(r.data, kind);
    if (!code) return;
    if (isRepeat(last.current, code, at)) {
      last.current = { code, at };
      return;
    }
    if (stale(doubt.current, at)) doubt.current = null;
    const twice = confirmed(seen.current, code, at);
    seen.current = { code, at };
    if (!twice) return;
    const w = weigh(doubt.current, code, known?.(code), at);
    doubt.current = w.doubt;
    if (!w.take) {
      if (now?.tone !== 'hold')
        show({ text: t('Hold still, reading again…'), tone: 'hold' }, UNSURE_GONE_MS);
      return;
    }
    last.current = { code, at };
    rest.current = at + COOLDOWN_MS;
    scanned();
    show({ text: code, tone: 'read' }, COOLDOWN_MS);
    onCode(code, { source: 'camera', format: kind });
  };

  const type = () => {
    const code = typed.trim();
    if (!code) return;
    setTyping(false);
    setTyped('');
    onCode(code, TYPED);
  };

  const typeSheet = (
    <Sheet open={typing} onClose={() => setTyping(false)}>
      <H2>{t('Type a barcode instead')}</H2>
      <Field
        label={t('Barcode')}
        value={typed}
        onChangeText={setTyped}
        keyboardType="number-pad"
        autoFocus
        returnKeyType="search"
        onSubmitEditing={type}
        testID="typed-code"
      />
      <Btn label={t('Find')} onPress={type} disabled={!typed.trim()} testID="typed-go" />
    </Sheet>
  );

  if (!permission) return <View style={{ height, borderRadius: 22, backgroundColor: C.ink }} />;
  if (!permission.granted)
    return (
      <View
        testID="camera-ask"
        style={{
          borderRadius: 22,
          backgroundColor: C.card,
          borderWidth: 1,
          borderColor: C.line,
          padding: 18,
          gap: 12,
        }}
      >
        <Row>
          <Icon name="camera" size={26} color={C.green} />
          <H2 style={{ flex: 1 }}>
            {qrOnly ? t('Scan the store’s QR poster') : t('Scan with the camera')}
          </H2>
        </Row>
        <Txt>
          {permission.canAskAgain
            ? t(
                'HayPay reads the barcode of what you pick up. It takes no pictures while scanning.',
              )
            : t('The camera is blocked for this app.')}
        </Txt>
        <Btn
          icon="camera"
          label={permission.canAskAgain ? t('Allow the camera') : t('Open phone settings')}
          onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())}
          testID="camera-allow"
        />
        {qrOnly ? null : (
          <Btn
            kind="ghost"
            icon="keyboard"
            label={t('Type a barcode instead')}
            onPress={() => setTyping(true)}
          />
        )}
        {typeSheet}
      </View>
    );

  const tone = now?.tone === 'read' ? '#35c275' : now ? C.gold : 'rgba(255,255,255,.9)';
  return (
    <View
      style={{ height, borderRadius: 22, overflow: 'hidden', backgroundColor: C.ink }}
      testID="scanner"
    >
      {focused && front ? (
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          autofocus="on"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: qrOnly ? QR_ONLY : KINDS }}
          onBarcodeScanned={onRead}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: '9%',
          right: '9%',
          top: 62,
          bottom: 54,
          borderRadius: 18,
          borderWidth: 3,
          borderColor: tone,
        }}
      />
      <View
        pointerEvents="none"
        style={{ position: 'absolute', left: 12, right: 12, bottom: 12, alignItems: 'center' }}
      >
        <View
          style={{
            backgroundColor: 'rgba(16,24,40,.72)',
            borderRadius: 999,
            paddingHorizontal: 14,
            paddingVertical: 6,
          }}
        >
          <Txt size={13} w={600} color={C.white} accessibilityLiveRegion="polite">
            {now?.text ?? (qrOnly ? t('Scan the store’s QR poster') : t('Point at a barcode'))}
          </Txt>
        </View>
      </View>
      <Row style={{ position: 'absolute', top: 10, right: 10 }}>
        {qrOnly ? null : (
          <>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: sound }}
              accessibilityLabel={sound ? t('Turn the beep off') : t('Turn the beep on')}
              onPress={() => {
                setSoundOn(!sound);
                setSound(!sound);
              }}
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: 'rgba(16,24,40,.6)',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Txt size={18}>{sound ? '🔔' : '🔕'}</Txt>
            </Pressable>
            <IconBtn
              name="keyboard"
              label={t('Type a barcode instead')}
              color={C.white}
              back="rgba(16,24,40,.6)"
              onPress={() => setTyping(true)}
              testID="type-code"
            />
          </>
        )}
        <IconBtn
          name="torch"
          label={torch ? t('Light off') : t('Light')}
          color={torch ? C.ink : C.white}
          back={torch ? C.gold : 'rgba(16,24,40,.6)'}
          onPress={() => setTorch((v) => !v)}
        />
      </Row>
      {typeSheet}
    </View>
  );
}

export function PosterScanner({ onCode }: { onCode: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <Btn icon="scan" label={t('Scan the store’s QR poster')} onPress={() => setOpen(true)} />
    );
  return (
    <>
      <Scanner qrOnly onCode={(c) => onCode(c)} />
      <Muted center>
        {t('Stores that use Haydar have a QR poster at the door, or send you a link.')}
      </Muted>
    </>
  );
}
