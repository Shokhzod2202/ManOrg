import { useState } from 'react';
import { View } from 'react-native';
import { api, Btn, C, ErrorNote, Field, H2, Muted, t, Txt, useAction } from '@manorg/app-native';
import { completeDelivery } from '../../lib/seller';
import type { SellerOrder } from '../../shared';
import { QtyLine } from '../invoices/bits';

type Line = SellerOrder['lines'][number];

/** The order's amounts, to change; it starts at what was ordered. */
function useAmounts(o: SellerOrder) {
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(o.lines.map((l) => [l.productId, l.quantity])),
  );
  const of = (l: Line) => qty[l.productId] ?? 0;
  return {
    of,
    set: (l: Line, n: number) => setQty({ ...qty, [l.productId]: n }),
    changed: o.lines.filter((l) => of(l) !== l.quantity).length,
  };
}

/**
 * Checks an order against stock: a quantity may be changed with a reason, then the order is
 * confirmed and the store sees the note.
 */
export function Confirm({ o, onDone }: { o: SellerOrder; onDone: () => void }) {
  const amounts = useAmounts(o);
  const [note, setNote] = useState('');
  const act = useAction();
  const empty = o.lines.every((l) => amounts.of(l) === 0);
  const save = async () => {
    const ok = await act.run(async () => {
      if (amounts.changed)
        await api.put(
          `/orders/${o.id}/lines`,
          {
            lines: o.lines
              .map((l) => ({ productId: l.productId, quantity: amounts.of(l) }))
              .filter((l) => l.quantity > 0),
          },
          { ifMatch: o.version },
        );
      await api.post(`/orders/${o.id}/confirm`, note.trim() ? { note: note.trim() } : {});
      return true;
    });
    if (ok) onDone();
  };
  return (
    <View style={{ gap: 10 }} testID="confirm-order">
      <H2>{t('Check and confirm')}</H2>
      <Muted>{t('Lower an amount if you are short; the store sees your reason.')}</Muted>
      {o.lines.map((l) => (
        <QtyLine
          key={l.productId}
          name={l.productName}
          sub={t('{quantity} asked', { quantity: l.quantity })}
          value={amounts.of(l)}
          onChange={(n) => amounts.set(l, n)}
          testID="confirm-line"
        />
      ))}
      {amounts.changed ? (
        <Field
          label={t('Reason for the store')}
          value={note}
          onChangeText={setNote}
          placeholder={t('e.g. lamb short this week')}
          maxLength={500}
          testID="confirm-note"
        />
      ) : null}
      <ErrorNote error={act.error} />
      <Btn
        label={t('Confirm order')}
        busy={act.busy}
        disabled={empty || (amounts.changed > 0 && !note.trim())}
        onPress={() => void save()}
        testID="confirm-save"
      />
    </View>
  );
}

/** Records what was really delivered, then completes the delivery. The invoice uses it. */
export function Deliver({ o, onDone }: { o: SellerOrder; onDone: () => void }) {
  const amounts = useAmounts(o);
  const act = useAction();
  const save = async () => {
    const ok = await act.run(async () => {
      await completeDelivery(o, amounts.of);
      return true;
    });
    if (ok) onDone();
  };
  return (
    <View style={{ gap: 10 }} testID="deliver-order">
      <H2>{t('Record delivery')}</H2>
      <Muted>{t('Set what was actually delivered. The invoice uses these amounts.')}</Muted>
      {o.lines.map((l) => (
        <QtyLine
          key={l.productId}
          name={l.productName}
          sub={t('ordered {quantity}', { quantity: l.quantity })}
          value={amounts.of(l)}
          onChange={(n) => amounts.set(l, n)}
          testID="deliver-line"
        />
      ))}
      {amounts.changed ? (
        <Txt size={14} w={700} color={C.goldInk} testID="deliver-changed">
          {t('{n} changed from the order', { n: amounts.changed })}
        </Txt>
      ) : null}
      <ErrorNote error={act.error} />
      <Btn
        label={t('Save and complete delivery')}
        busy={act.busy}
        onPress={() => void save()}
        testID="deliver-save"
      />
    </View>
  );
}
