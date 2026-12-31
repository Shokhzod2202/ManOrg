import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Share, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  ErrorNote,
  Field,
  good,
  H2,
  Line,
  Muted,
  Notice,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  won,
} from '@manorg/app-native';
import { STORE_WEB } from '../../lib/config';
import { seoulDate } from '../../lib/days';
import type { OrderDraft } from '../../lib/order-draft';
import {
  type OwnItem,
  type OwnOrder,
  ownPrice,
  type OwnSupplier,
  type OwnUnit,
  posWarning,
} from '../../shared';
import { DateField } from '../date-field';

export interface OwnLine {
  item: OwnItem;
  quantity: number;
  unit: OwnUnit;
}
/** What the priced lines come to, and how many have no price. */
export function sumOf(lines: OwnLine[]) {
  const prices = lines.map((l) => ownPrice(l.item, l.unit));
  return {
    total: lines.reduce((sum, l, at) => sum + (prices[at] ?? 0) * l.quantity, 0),
    unpriced: prices.filter((p) => p === null).length,
  };
}

/**
 * The order to a Manual supplier before it is placed: the pickup day, the lines, a note. "Order and
 * generate" places it, and the sheet then shows the link to send to the supplier.
 */
export function OwnReview({
  open,
  s,
  draft,
  lines,
  placed,
  onPlaced,
  onClose,
  onInvoice,
}: {
  open: boolean;
  s: OwnSupplier;
  draft: OrderDraft;
  lines: OwnLine[];
  /** The order just placed, shown with its link. */
  placed: OwnOrder | null;
  onPlaced: (o: OwnOrder) => void;
  onClose: () => void;
  onInvoice: (o: OwnOrder) => void;
}) {
  const act = useAction();
  const [note, setNote] = useState('');
  const [emptying, setEmptying] = useState(false);
  const { total, unpriced } = sumOf(lines);
  const close = () => {
    setEmptying(false);
    onClose();
  };
  const place = async () => {
    const o = await act.run(() =>
      api.post<OwnOrder>(`/market/custom-suppliers/${s.id}/orders`, {
        pickupOn: draft.date,
        note: note.trim() || null,
        lines: lines.map((l) => ({ itemId: l.item.id, quantity: l.quantity, unit: l.unit })),
      }),
    );
    if (!o) return;
    good();
    onPlaced(o);
    setNote('');
    await draft.clear('placed');
  };
  return (
    <Sheet
      open={open}
      onClose={() => !act.busy && close()}
      testID="review"
      foot={
        placed ? (
          <Btn
            kind="ghost"
            label={t('See invoice')}
            onPress={() => onInvoice(placed)}
            testID="see-invoice"
          />
        ) : emptying ? null : (
          <>
            <Line
              strong
              left={t('Total of priced items')}
              right={won(total)}
              testID="review-total"
            />
            {unpriced ? (
              <Muted>
                {t('{n} items have no price yet and are not in the total.', { n: unpriced })}
              </Muted>
            ) : null}
            <ErrorNote error={act.error} />
            <Btn
              label={t('Order and generate')}
              busy={act.busy}
              disabled={!lines.length || draft.date < seoulDate()}
              onPress={() => void place()}
              testID="order-and-generate"
            />
          </>
        )
      }
    >
      <Row between>
        <H2>{placed ? t('Order #{n}', { n: placed.number }) : t('Review order')}</H2>
        <Btn small kind="ghost" label={t('Close')} onPress={close} testID="review-close" />
      </Row>
      {placed ? (
        <>
          <Notice kind="ok" testID="order-placed">
            <Txt size={14} w={600} color={C.ok}>
              {t('Order placed. Send this link to {name}.', { name: s.name })}
            </Txt>
          </Notice>
          <OrderLink order={placed} name={s.name} onMade={onPlaced} />
        </>
      ) : emptying ? (
        <>
          <Txt>{t('Take all {n} products out of this order?', { n: lines.length })}</Txt>
          <ErrorNote error={draft.error} />
          <Btn
            kind="danger"
            label={t('Cancel all')}
            busy={draft.busy}
            onPress={() => void draft.clear('discarded').then((ok) => ok && close())}
            testID="cancel-all-yes"
          />
          <Btn kind="ghost" label={t('Keep ordering')} onPress={() => setEmptying(false)} />
        </>
      ) : (
        <>
          <DateField
            label={t('Pickup day')}
            value={draft.date}
            onChange={draft.setDate}
            testID="pickup-day"
          />
          {lines.map(({ item: i, quantity, unit }) => {
            const price = ownPrice(i, unit);
            const warning = posWarning(i.stockStatus);
            return (
              <Row key={i.id} between>
                <View style={{ flex: 1 }}>
                  <Txt w={600}>{i.name}</Txt>
                  <Muted>
                    {unit === 'box'
                      ? t('{n} box ({pieces} pcs)', {
                          n: quantity,
                          pieces: quantity * i.unitsPerBox,
                        })
                      : t('{n} pcs', { n: quantity })}
                    {price === null ? '' : ` · ${quantity} × ${won(price)}`}
                  </Muted>
                  {warning ? (
                    <Txt size={13} w={700} color={C.red} testID="pos-badge">
                      {t(warning, { pos: s.posName ?? '' })}
                    </Txt>
                  ) : null}
                </View>
                <Txt w={700}>{price === null ? '–' : won(price * quantity)}</Txt>
              </Row>
            );
          })}
          <Field
            label={t('Note (optional)')}
            value={note}
            onChangeText={setNote}
            maxLength={500}
            multiline
            testID="order-note"
          />
          <Btn
            small
            kind="ghost"
            label={t('Cancel all')}
            disabled={act.busy}
            style={{ alignSelf: 'flex-start' }}
            onPress={() => setEmptying(true)}
            testID="cancel-all"
          />
        </>
      )}
    </Sheet>
  );
}

/** The order's own page, which the supplier opens without an account: copy it or send it on. */
function OrderLink({
  order,
  name,
  onMade,
}: {
  order: OwnOrder;
  name: string;
  onMade: (o: OwnOrder) => void;
}) {
  const act = useAction();
  const [copied, setCopied] = useState(false);
  if (!order.sharePath)
    return (
      <Card>
        <Btn
          label={t('Make link')}
          busy={act.busy}
          onPress={() =>
            void act.run(async () => {
              const path = `/market/custom-supplier-orders/${order.id}`;
              await api.post(`${path}/share`);
              onMade(await api.get<OwnOrder>(path));
            })
          }
        />
        <ErrorNote error={act.error} />
      </Card>
    );
  const url = `${STORE_WEB}${order.sharePath}`;
  return (
    <Card testID="own-order-share">
      <Txt w={700}>{t('Link for {name}', { name })}</Txt>
      <Muted selectable>{url}</Muted>
      <Row>
        <Btn
          style={{ flex: 1 }}
          kind="ghost"
          label={copied ? t('Copied') : t('Copy')}
          onPress={() =>
            void Clipboard.setStringAsync(url).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1600);
            })
          }
          testID="copy-link"
        />
        <Btn
          style={{ flex: 1 }}
          label={t('Share')}
          onPress={() => void Share.share({ message: url }).catch(() => undefined)}
          testID="share-link"
        />
      </Row>
    </Card>
  );
}
