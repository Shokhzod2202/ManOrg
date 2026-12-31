import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Btn, C, ErrorNote, Field, good, messageOf, Muted, t, Txt } from '@manorg/app-native';
import { submit } from '../lib/outbox';
import {
  amountOf,
  type Move,
  moveBody,
  moveLabel,
  MOVES,
  moveWords,
  type StockRow,
} from '../lib/stock';
import { useOrg } from '../lib/session';
import { ConfirmSheet } from './confirm-sheet';
import { DateField } from './date-field';

/** Stock in, Log Count / Write off, Sold: two by two, as on the website. */
export function MoveButtons({
  move,
  onMove,
}: {
  move: Move | null;
  onMove: (m: Move | null) => void;
}) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }} testID="scan-moves">
      {MOVES.map(([m, label]) => {
        const on = move === m;
        return (
          <Pressable
            key={m}
            testID={`scan-move-${m}`}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onMove(m)}
            style={({ pressed }) => ({
              flexGrow: 1,
              flexBasis: '46%',
              minHeight: 50,
              borderRadius: 14,
              paddingHorizontal: 10,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: on ? C.main : C.card,
              borderWidth: 1,
              borderColor: on ? C.main : C.line,
              opacity: pressed ? 0.75 : 1,
            })}
          >
            <Txt w={700} center color={on ? C.onMain : C.main}>
              {t(label)}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * How many, and for goods coming in until when. What will change is said in plain words before it
 * is saved. Without a signal it waits on the phone and is sent once.
 */
export function MoveForm({
  move,
  item,
  stock,
  units,
  salePrice,
  onSaved,
}: {
  move: Move;
  item: { id: string; name: string };
  stock: StockRow | null;
  units: number;
  /** Printed on a scale label. */
  salePrice?: number;
  onSaved: (text: string, waiting: boolean) => void;
}) {
  const org = useOrg();
  const [quantity, setQuantity] = useState(String(units));
  const [expiresOn, setExpiresOn] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = amountOf(move, quantity);
  const dated = move === 'receive' || move === 'count';
  const input = {
    move,
    productId: item.id,
    quantity: q ?? 0,
    expiresOn: dated ? expiresOn : '',
    unitPrice: salePrice,
  };
  const words = moveWords(input, stock);

  const save = async () => {
    if (q === null || busy) return;
    setBusy(true);
    setError(null);
    const label = t(moveLabel(move));
    const r = await submit({
      ...moveBody(input),
      org: org.organization.id,
      title: `${label}: ${q} × ${item.name}`,
    });
    setBusy(false);
    if (r.kind === 'refused') return setError(messageOf(r.error));
    good();
    setAsking(false);
    const held =
      r.kind === 'done' && (r.result as { status?: string } | undefined)?.status === 'pending';
    onSaved(
      r.kind === 'waiting'
        ? t('{n}: {q} × {name}. No signal: it waits on this phone and is sent by itself.', {
            n: label,
            q,
            name: item.name,
          })
        : held
          ? t('Log Count: {q} × {name}. Waiting for an admin.', { q, name: item.name })
          : t('{n}: {q} × {name}. Saved.', { n: label, q, name: item.name }),
      r.kind === 'waiting',
    );
  };

  return (
    <View style={{ gap: 12 }} testID="scan-move-form">
      <Field
        label={move === 'count' ? t('Counted') : t('Quantity')}
        value={quantity}
        onChangeText={(v) => setQuantity(v.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad"
        selectTextOnFocus
        testID="move-quantity"
      />
      {dated ? (
        <DateField
          label={t('Expiry date (optional)')}
          value={expiresOn}
          onChange={setExpiresOn}
          testID="move-expiry"
        />
      ) : null}
      {move === 'count' && !expiresOn ? (
        <Muted>{t('Sets the total on hand, every batch.')}</Muted>
      ) : null}
      <Btn
        label={t('Save')}
        disabled={q === null}
        onPress={() => {
          setError(null);
          setAsking(true);
        }}
        testID="move-save"
      />
      <ErrorNote error={asking ? null : error} />
      <ConfirmSheet
        open={asking}
        title={t(moveLabel(move))}
        text={t(words.key, words.vars)}
        detail={item.name}
        busy={busy}
        error={error}
        onConfirm={() => void save()}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}
