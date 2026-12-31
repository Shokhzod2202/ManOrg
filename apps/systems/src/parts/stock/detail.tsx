import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Field,
  ErrorNote,
  H2,
  Loaded,
  Muted,
  Notice,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
} from '@manorg/app-native';
import { dayText } from '../../lib/days';
import type { Move, StockRow } from '../../lib/stock';
import { mark } from '../../shared';
import { MoveButtons, MoveForm } from '../move-form';
import { ItemPictures } from '../pictures';
import { FixExpiry } from './fix-expiry';

interface Movement {
  id: string;
  kind: string;
  quantity: number;
  reason?: string | null;
  createdAt: string;
}
const KIND: Record<string, string> = {
  receive: mark('Stock in'),
  sale: mark('Sold'),
  delivery_out: mark('Delivered'),
  adjust: mark('Correction'),
  waste: mark('Thrown away'),
  count: mark('Count'),
  transfer_in: mark('Moved in'),
  transfer_out: mark('Moved out'),
};
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** An opened item: its picture, the stock buttons, its batches and what changed lately. */
export function ItemDetail({
  item,
  runs,
  onDone,
}: {
  item: StockRow;
  runs: boolean;
  onDone: () => void;
}) {
  const moves = useLoad<{ items: Movement[] }>(
    `/market/stock/movements?product_id=${item.productId}&limit=10`,
  );
  const [move, setMove] = useState<Move | null>(null);
  const [done, setDone] = useState<{ text: string; waits: boolean } | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const act = useAction();
  const lots = item.lots.filter((l) => l.quantity !== 0);
  const changed = () => {
    onDone();
    void moves.reload();
  };
  const amount = /^[-+−]?\d{1,6}$/.test(qty.trim()) ? Number(qty.trim().replace('−', '-')) : 0;
  const correct = async () => {
    const ok = await act.run(async () => {
      await api.post('/market/stock/adjust', {
        productId: item.productId,
        quantity: amount,
        reason: reason.trim(),
      });
      return true;
    });
    if (!ok) return;
    setQty('');
    setReason('');
    changed();
  };
  return (
    <View style={{ gap: 12 }} testID="item-detail">
      <ItemPictures productId={item.productId} />
      <MoveButtons
        move={move}
        onMove={(m) => {
          setMove(m === move ? null : m);
          setDone(null);
        }}
      />
      {move ? (
        <MoveForm
          key={move}
          move={move}
          item={{ id: item.productId, name: item.name }}
          stock={item}
          units={1}
          onSaved={(text, waits) => {
            setDone({ text, waits });
            setMove(null);
            changed();
          }}
        />
      ) : null}
      {done ? <Notice kind={done.waits ? 'info' : 'ok'}>{done.text}</Notice> : null}
      {lots.length ? (
        lots.map((l) => (
          <View key={l.id} style={{ gap: 6 }}>
            <Row between>
              <View style={{ flex: 1 }}>
                <Txt w={600}>
                  {l.location.name}
                  {l.lotCode ? ` · ${l.lotCode}` : ''}
                </Txt>
                <Muted>
                  {l.expiresOn
                    ? t('until {expiresOn}', { expiresOn: dayText(l.expiresOn) })
                    : t('No expiry date')}
                </Muted>
              </View>
              <Txt w={800}>{l.quantity}</Txt>
            </Row>
            <FixExpiry lotId={l.id} expiresOn={l.expiresOn} onDone={changed} />
          </View>
        ))
      ) : (
        <Muted>{t('No stock.')}</Muted>
      )}
      <H2 style={{ fontSize: 16 }}>{t('Recent changes')}</H2>
      <Loaded state={moves} isEmpty={(d) => !d.items.length} empty={t('No changes yet.')}>
        {(d) => (
          <View style={{ gap: 6 }}>
            {d.items.map((m) => (
              <Row key={m.id} between>
                <Txt size={14} style={{ flex: 1 }}>
                  {t(KIND[m.kind] ?? m.kind)}
                  <Txt size={13} color={C.muted}>
                    {' · '}
                    {dayText(m.createdAt)}
                    {m.reason ? ` · ${m.reason}` : ''}
                  </Txt>
                </Txt>
                <Txt w={700} size={14}>
                  {signed(m.quantity)}
                </Txt>
              </Row>
            ))}
          </View>
        )}
      </Loaded>
      {runs ? (
        <View style={{ gap: 8 }}>
          <Row style={{ alignItems: 'flex-end' }}>
            <View style={{ width: 96 }}>
              <Field
                label={t('Correction')}
                accessibilityLabel={t('Correction, plus or minus')}
                value={qty}
                onChangeText={setQty}
                placeholder="+/−"
                keyboardType="numbers-and-punctuation"
              />
            </View>
            <View style={{ flex: 1 }}>
              <Field
                label={t('Reason')}
                value={reason}
                onChangeText={setReason}
                placeholder={t('Reason, e.g. damaged')}
                maxLength={200}
              />
            </View>
          </Row>
          <Btn
            small
            kind="ghost"
            label={t('Correct')}
            busy={act.busy}
            disabled={!amount || !reason.trim()}
            onPress={() => void correct()}
          />
          <ErrorNote error={act.error} />
        </View>
      ) : null}
    </View>
  );
}
