import { useEffect } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { bad, C, good, Pill, t, Txt, won } from '@manorg/app-native';
import { seoulTime } from '../lib/days';
import { mark } from '../shared';

/** A client's purchase pass starts with this; it is checked, not looked up. */
export const isPass = (code: string) => code.trim().startsWith('HP1.');

export interface PassCheck {
  valid: boolean;
  reason: 'unknown' | 'used' | 'expired' | 'not_paid' | 'refunded' | 'replaced' | null;
  usedAt: string | null;
  /** The person checking bought it themselves. */
  ownPass?: boolean;
  /** Valid, but the store still checks the bank transfer by hand. */
  waiting?: boolean;
  purchase: {
    itemCount: number;
    total: number;
    client: string | null;
    transferAmount?: number;
    senderName?: string | null;
    staff?: boolean;
    lines: { name: string; quantity: number }[];
  } | null;
}
const REASONS: Record<NonNullable<PassCheck['reason']>, string> = {
  unknown: mark('Not a pass of this store.'),
  used: mark('Already used.'),
  expired: mark('This pass has expired. Ask the client to open it again.'),
  not_paid: mark('Not paid.'),
  refunded: mark('This purchase was refunded.'),
  replaced: mark('An older pass. Ask the client to open the purchase again.'),
};

/** The whole screen green or red, so the answer is seen from arm's length. A tap goes on. */
export function PassResult({ result, onClose }: { result: PassCheck; onClose: () => void }) {
  useEffect(() => {
    if (result.valid) good();
    else bad();
  }, [result]);
  const p = result.purchase;
  const waiting = result.valid && !!result.waiting;
  const white = C.white;
  const why =
    result.reason === 'used' && result.usedAt
      ? t('Already used at {time}.', { time: seoulTime(result.usedAt) })
      : t(REASONS[result.reason ?? 'unknown']);
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <Pressable
        testID="pass-result"
        accessibilityRole="button"
        accessibilityLiveRegion="assertive"
        onPress={onClose}
        style={{
          flex: 1,
          backgroundColor: waiting ? '#8a5a00' : result.valid ? '#12683f' : '#a51d2a',
        }}
      >
        <ScrollView
          contentContainerStyle={{
            flexGrow: 1,
            alignItems: 'center',
            justifyContent: 'center',
            padding: 28,
            gap: 12,
          }}
        >
          <Txt size={72} w={800} color={white}>
            {waiting ? '🕓' : result.valid ? '✓' : '✕'}
          </Txt>
          <Txt size={30} w={800} color={white} center>
            {waiting ? t('Payment under manual check') : result.valid ? t('Paid') : t('Not valid')}
          </Txt>
          {waiting && p ? (
            <Txt color={white} center>
              {t(
                'The bank SMS did not confirm {amount} from {sender}. They may leave; check the transfer later in Handheld checkout.',
                { amount: won(p.transferAmount ?? p.total), sender: p.senderName || '—' },
              )}
            </Txt>
          ) : null}
          <Txt size={18} w={700} color={white} center>
            {result.valid && p
              ? `${t('{n} items · {total}', { n: p.itemCount, total: won(p.total) })}${p.client ? ` · ${p.client}` : ''}`
              : why}
          </Txt>
          {p?.staff ? <Pill kind="warn" label={t('Staff of this store')} /> : null}
          {result.ownPass ? (
            <Txt w={700} color={white} center>
              {t('This is your own purchase. Ask a colleague to check it.')}
            </Txt>
          ) : null}
          {result.valid && p ? (
            <View style={{ alignSelf: 'stretch', gap: 4 }}>
              {p.lines.map((l, i) => (
                <Txt key={i} color={white} center>
                  {l.quantity} × {l.name}
                </Txt>
              ))}
            </View>
          ) : null}
          <Txt color={white} center style={{ opacity: 0.85, marginTop: 8 }}>
            {t('Tap to scan the next one')}
          </Txt>
        </ScrollView>
      </Pressable>
    </Modal>
  );
}
