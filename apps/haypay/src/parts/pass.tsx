import * as Brightness from 'expo-brightness';
import { useKeepAwake } from 'expo-keep-awake';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useEffect, useState } from 'react';
import { Modal, Platform, ScrollView, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Purchase } from '../shared';
import { minutes, seoulClock, won } from '../lib/format';
import { t } from '../lib/i18n';
import { Btn, Muted, Notice, Txt } from '../ui/kit';
import { C } from '../ui/theme';

/**
 * The pass at the door: a large QR code, the store, the total and a running clock. The screen
 * turns bright by itself and stays on, and goes back to how it was after. It works without a signal.
 */
export function PassScreen(p: {
  open: boolean;
  code: string;
  expiresAt: string;
  purchase: Purchase;
  onClose: () => void;
  /** The store checks the transfer by hand; the client may leave with it. */
  waiting: boolean;
}) {
  return (
    <Modal visible={p.open} animationType="fade" onRequestClose={p.onClose}>
      {p.open ? <Pass {...p} /> : null}
    </Modal>
  );
}

function useBrightScreen() {
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let before: number | null = null;
    let gone = false;
    void (async () => {
      const b = await Brightness.getBrightnessAsync().catch(() => null);
      if (gone) return;
      before = b;
      await Brightness.setBrightnessAsync(1).catch(() => undefined);
    })();
    return () => {
      gone = true;
      if (Platform.OS === 'android')
        void Brightness.restoreSystemBrightnessAsync().catch(() => undefined);
      else if (before !== null) void Brightness.setBrightnessAsync(before).catch(() => undefined);
    };
  }, []);
}

function Pass({ code, expiresAt, purchase, onClose, waiting }: Parameters<typeof PassScreen>[0]) {
  const inset = useSafeAreaInsets();
  const [now, setNow] = useState(() => Date.now());
  useKeepAwake();
  usePreventScreenCapture('pass');
  useBrightScreen();
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.round((Date.parse(expiresAt) - now) / 1000);
  const back = waiting ? C.gold : C.green;
  const ink = waiting ? C.ink : C.white;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: C.card }}
      contentContainerStyle={{
        flexGrow: 1,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: 20,
        paddingTop: inset.top + 20,
        paddingBottom: inset.bottom + 20,
      }}
    >
      <View
        testID={waiting ? 'pass-waiting' : 'pass-paid'}
        style={{
          backgroundColor: back,
          borderRadius: 999,
          paddingHorizontal: 26,
          paddingVertical: 10,
        }}
      >
        <Txt size={24} w={800} color={ink}>
          {waiting ? `🕓 ${t('Payment being checked')}` : `✓ ${t('Paid')}`}
        </Txt>
      </View>
      <Txt size={20} w={800} center>
        {purchase.store.name}
      </Txt>
      <Txt center>
        {won(purchase.total)} · {t('Receipt {no}', { no: purchase.receiptNo })}
      </Txt>
      {left > 0 ? (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={t('Your pass')}
          style={{ padding: 14, borderRadius: 22, borderWidth: 4, borderColor: back }}
          testID="pass-qr"
        >
          <QRCode value={code} size={264} ecl="M" color="#000000" backgroundColor="#ffffff" />
        </View>
      ) : (
        <Notice kind="error">{t('This pass ran out. Close it and show a new one.')}</Notice>
      )}
      <Txt size={30} w={800} style={{ fontVariant: ['tabular-nums'] }}>
        {seoulClock(now)}
      </Txt>
      {left > 0 ? (
        <Muted center>
          {t('Show this to the store at the door. Works once, for {m}:{s} more.', minutes(left))}
        </Muted>
      ) : null}
      <Btn kind="ghost" label={t('Close')} onPress={onClose} testID="pass-close" />
    </ScrollView>
  );
}
