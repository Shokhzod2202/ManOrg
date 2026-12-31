import { useState } from 'react';
import { View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  Field,
  good,
  H2,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  useLoadAll,
} from '@manorg/app-native';
import { dayText, seoulDate } from '../../lib/days';
import { runsIt } from '../../lib/menu';
import { useOrg } from '../../lib/session';
import { correctionLines, type DeliveryRow, type Extra, otherName, type Side } from '../../shared';
import { PickSheet } from '../pick-item';
import { QtyLine } from './bits';

/** Which side of a delivery this organization is: a distributor delivers, a store receives. */
export const useSide = (): Side =>
  useOrg().organization.type === 'contractor' ? 'contractor' : 'provider';

/** A correction waiting: the side that asked sees it waits; the other side decides. */
export function PendingCorrection({ d, onDone }: { d: DeliveryRow; onDone: () => void }) {
  const side = useSide();
  const runs = runsIt(useOrg());
  const act = useAction();
  const p = d.pendingChange;
  if (!p || !d.id) return null;
  const mine = (p.requestedBy ?? 'contractor') === side;
  const other = otherName(d, side);
  const decide = (decision: 'approve' | 'reject') =>
    act.run(async () => {
      await api.post(`/deliveries/${d.id}/change-requests/${p.id}/decision`, { decision });
      good();
      onDone();
    });
  return (
    <View
      testID="pending-correction"
      style={{ gap: 8, backgroundColor: C.goldSoft, borderRadius: 14, padding: 12 }}
    >
      <Txt w={700}>
        {mine
          ? t('Your correction is waiting for {other} to answer.', { other })
          : t('{other} asks to correct this delivery', { other })}
      </Txt>
      {p.reason ? <Txt size={14}>{`“${p.reason}”`}</Txt> : null}
      {p.lines.map((l) => {
        const line = d.lines.find((x) => x.productId === l.productId);
        return (
          <Row key={l.productId} wrap gap={6}>
            <Txt size={14}>
              {line?.productName ?? l.productName ?? t('Item')}: {line?.deliveredQuantity ?? 0} →{' '}
              <Txt size={14} w={800}>
                {l.deliveredQuantity}
              </Txt>
            </Txt>
            {l.added ? <Pill label={t('not ordered')} /> : null}
          </Row>
        );
      })}
      {mine ? null : runs ? (
        <Row>
          <Btn
            style={{ flex: 1 }}
            kind="ghost"
            label={t('Reject')}
            disabled={act.busy}
            onPress={() => void decide('reject')}
            testID="correction-reject"
          />
          <Btn
            style={{ flex: 1 }}
            label={t('Approve')}
            disabled={act.busy}
            onPress={() => void decide('approve')}
            testID="correction-approve"
          />
        </Row>
      ) : (
        <Muted>{t('An admin of your business decides.')}</Muted>
      )}
      <ErrorNote error={act.error} />
    </View>
  );
}

/** Every correction waiting for an answer, from either side, whatever day it is for. */
export function CorrectionsWaiting({ onChanged }: { onChanged: () => void }) {
  const side = useSide();
  // The last 8 weeks and the month ahead; the server answers at most 62 days at a time.
  const state = useLoadAll<{ items: DeliveryRow[] }>(
    [
      [-55, 0],
      [1, 31],
    ].map(
      ([a, b]) => `/deliveries?from=${seoulDate(a)}&to=${seoulDate(b)}&status=change_requested`,
    ),
  );
  const items = (state.data ?? []).flatMap((r) => r.items);
  if (!items.length) return null;
  return (
    <Card testID="corrections-waiting">
      <H2>{t('Delivery corrections')}</H2>
      <Muted>{t('A delivery stays as it is until the other side approves the correction.')}</Muted>
      {items.map((d) => {
        const mine = (d.pendingChange?.requestedBy ?? 'contractor') === side;
        return (
          <View key={d.id} style={{ gap: 6 }}>
            <Row between wrap>
              <Txt w={700}>
                {otherName(d, side)} · {dayText(d.deliveryDate)}
              </Txt>
              <Pill kind={mine ? 'grey' : 'warn'} label={mine ? t('You asked') : t('You decide')} />
            </Row>
            <PendingCorrection
              d={d}
              onDone={() => {
                void state.reload();
                onChanged();
              }}
            />
          </View>
        );
      })}
    </Card>
  );
}

/**
 * Asks the other side to correct a recorded delivery. The quantities start at what was recorded,
 * only the changed ones are sent, and a reason is needed.
 */
export function AskCorrection({ d, onDone }: { d: DeliveryRow; onDone: () => void }) {
  const other = otherName(d, useSide());
  const [qty, setQty] = useState<Record<string, number>>(
    Object.fromEntries(d.lines.map((l) => [l.productId, l.deliveredQuantity])),
  );
  const [extra, setExtra] = useState<Extra[]>([]);
  const [adding, setAdding] = useState(false);
  const [reason, setReason] = useState('');
  const act = useAction();
  const products = useLoad<{ items: { id: string; name: string }[] }>(
    `/deliveries/${d.id}/products`,
  );
  const taken = new Set([...d.lines.map((l) => l.productId), ...extra.map((e) => e.productId)]);
  const addable = (products.data?.items ?? []).filter((p) => !taken.has(p.id));
  const lines = correctionLines(d, qty, extra);
  const send = () =>
    act.run(async () => {
      await api.post(`/deliveries/${d.id}/change-requests`, { lines, reason: reason.trim() });
      good();
      onDone();
    });
  return (
    <View style={{ gap: 10 }} testID="ask-correction">
      <Txt w={700}>{t('Ask {other} to correct this delivery', { other })}</Txt>
      <Muted>{t('Set what really came. Nothing changes until {other} approves.', { other })}</Muted>
      {d.lines.map((l) => (
        <QtyLine
          key={l.productId}
          name={l.productName}
          sub={t('recorded {deliveredQuantity}', { deliveredQuantity: l.deliveredQuantity })}
          value={qty[l.productId] ?? 0}
          onChange={(n) => setQty({ ...qty, [l.productId]: n })}
          testID="correct-line"
        />
      ))}
      {extra.map((e) => (
        <QtyLine
          key={e.productId}
          name={e.name}
          pill={t('not ordered')}
          value={e.qty}
          onChange={(n) =>
            setExtra(extra.map((x) => (x.productId === e.productId ? { ...x, qty: n } : x)))
          }
        />
      ))}
      {addable.length ? (
        <Btn
          small
          kind="ghost"
          icon="plus"
          label={t('Add an item that came')}
          onPress={() => setAdding(true)}
        />
      ) : null}
      <PickSheet
        open={adding}
        title={t('Add an item that came')}
        items={addable}
        onClose={() => setAdding(false)}
        onPick={(p) => {
          setExtra([...extra, { productId: p.id, name: p.name, qty: 1 }]);
          setAdding(false);
        }}
      />
      <Field
        label={t('Why?')}
        value={reason}
        onChangeText={setReason}
        placeholder={t('e.g. 2 boxes came damaged')}
        maxLength={500}
        multiline
        testID="correct-why"
      />
      <ErrorNote error={act.error} />
      <Btn
        label={t('Send to {other}', { other })}
        busy={act.busy}
        disabled={!lines.length || !reason.trim()}
        onPress={() => void send()}
        testID="correct-send"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onDone} />
    </View>
  );
}

/** One recorded delivery with its product ids: the correction waiting on it, or the way to ask. */
export function DeliveryCorrection({
  id,
  date,
  onDone,
}: {
  id: string;
  date: string;
  onDone: () => void;
}) {
  const state = useLoad<{ items: DeliveryRow[] }>(`/deliveries?from=${date}&to=${date}`);
  return (
    <Loaded state={state}>
      {(r) => {
        const d = r.items.find((x) => x.id === id);
        if (!d) return <Muted>{t('This delivery is not recorded yet.')}</Muted>;
        return d.pendingChange ? (
          <PendingCorrection d={d} onDone={onDone} />
        ) : (
          <AskCorrection d={d} onDone={onDone} />
        );
      }}
    </Loaded>
  );
}
