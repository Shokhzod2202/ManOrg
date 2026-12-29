import { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import {
  api,
  Btn,
  C,
  Card,
  Choice,
  ErrorNote,
  good,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
  won,
} from '@manorg/app-native';
import { dayText } from '../lib/days';
import { useOpen } from '../lib/open';
import {
  addOwn,
  allOffers,
  type ManualOffer,
  type Offer,
  ownPrice,
  type OwnUnit,
  stepOf,
  switchedOwn,
} from '../shared';
import { Amount } from './amount';

interface DraftLine {
  productId: string;
  quantity: number;
  name: string;
  unitPrice: number | null;
  unit?: OwnUnit;
}
interface Drafts {
  items: { supplier: { id: string }; lines: DraftLine[] }[];
}

const boxes = (n: number) => (n === 1 ? t('1 box') : t('{n} boxes', { n }));

/**
 * Order one item: every supplier that sells it, cheapest first, connected and Manual ones. It goes
 * on that supplier's truck, or into an order placed with them that can still change.
 */
export function OfferSheet({
  item,
  suggest,
  onAdded,
  onClose,
}: {
  item: { id: string; name: string } | null;
  /** Items to start at, e.g. the suggestion from Stock. Nothing is added before a tap. */
  suggest?: number;
  onAdded?: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={item !== null} onClose={onClose} testID="scan-order">
      {item ? (
        <>
          <H2>{t('Order {name}', { name: item.name })}</H2>
          <Offers item={item} suggest={suggest} onAdded={onAdded} onClose={onClose} />
          <Btn kind="ghost" label={t('Close')} onPress={onClose} />
        </>
      ) : null}
    </Sheet>
  );
}

function Offers({
  item,
  suggest,
  onAdded,
  onClose,
}: {
  item: { id: string; name: string };
  suggest?: number;
  onAdded?: () => void;
  onClose: () => void;
}) {
  const state = useLoad<{ items: Offer[]; manual?: ManualOffer[] }>(
    `/market/products/${item.id}/offers`,
  );
  return (
    <Loaded
      state={state}
      isEmpty={(d) => !d.items.length && !d.manual?.length}
      empty={t(
        'No supplier sells this item yet. A supplier product with the same barcode shows here, and so does an item on a Manual supplier’s list.',
      )}
    >
      {(d) => {
        const all = allOffers(d, item.name);
        return (
          <>
            {all.length > 1 ? (
              <Muted>{t('{n} suppliers sell it. Cheapest first.', { n: all.length })}</Muted>
            ) : null}
            {all.map((o) => (
              <OfferCard
                key={`${o.supplier.id}:${o.product.id}`}
                offer={o}
                suggest={suggest}
                onReload={() => void state.reload()}
                onChanged={() => {
                  good();
                  onAdded?.();
                  void state.reload();
                }}
                onLeave={onClose}
              />
            ))}
          </>
        );
      }}
    </Loaded>
  );
}

function OfferCard({
  offer: o,
  suggest,
  onChanged,
  onReload,
  onLeave,
}: {
  offer: Offer;
  suggest?: number;
  onChanged: () => void;
  onReload: () => void;
  onLeave: () => void;
}) {
  const open = useOpen();
  const act = useAction();
  const [done, setDone] = useState<{ text: string; truck: boolean } | null>(null);
  const step = stepOf(o);
  const box = o.product.caseQuantity;
  const [by, setBy] = useState<OwnUnit>(o.manual?.unit ?? 'piece');
  const price = o.manual ? ownPrice(o.manual, by) : o.yourPrice;
  const soldInBox = o.manual?.unit === 'box' ? o.manual.unitsPerBox : null;
  const manualBox = by === 'box' ? soldInBox : null;
  const inBoxes = step > 1 || manualBox !== null;
  /** An amount in words; a Manual supplier's is already counted in boxes. */
  const say = (n: number, unit: OwnUnit = by): string => {
    if (soldInBox !== null)
      return unit === 'piece'
        ? t('{n} pcs', { n })
        : soldInBox > 1
          ? `${boxes(n)} · ${n * soldInBox}`
          : boxes(n);
    return box && box > 1 && n % box === 0 ? `${boxes(n / box)} · ${n}` : String(n);
  };
  const max = Math.floor(100_000 / step);
  const start =
    suggest && suggest > 0 ? Math.min(max, Math.ceil(suggest / (manualBox ?? step))) : 1;
  const [units, setUnits] = useState(String(start));
  const n = Number(units);
  const valid = /^\d+$/.test(units) && n >= 1 && n <= max;
  const qty = valid ? n * step : 0;
  const switchTo = (to: OwnUnit) => {
    if (to === by || !soldInBox) return;
    setBy(to);
    setUnits((u) => String(Math.min(max, switchedOwn(Number(u) || 1, to, soldInBox))));
  };
  const onSale =
    o.sale && o.regularPrice != null && o.yourPrice != null && o.yourPrice < o.regularPrice;

  const toTruck = async () => {
    const m = o.manual;
    const ok = await act.run(async () => {
      const drafts = await api.get<Drafts>('/market/order-drafts');
      const lines = drafts.items.find((d) => d.supplier.id === o.supplier.id)?.lines ?? [];
      const had = lines.find((l) => l.productId === o.product.id);
      // Boxes added to pieces, or pieces to boxes, wait on the truck as pieces.
      const sum = m
        ? addOwn(
            had && { quantity: had.quantity, unit: had.unit ?? m.unit },
            { quantity: qty, unit: by },
            m.unitsPerBox,
          )
        : { quantity: (had?.quantity ?? 0) + qty };
      const line: DraftLine = {
        productId: o.product.id,
        name: had?.name ?? o.product.name,
        unitPrice: m && 'unit' in sum ? ownPrice(m, sum.unit) : (had?.unitPrice ?? o.yourPrice),
        ...sum,
      };
      await api.put(`/market/order-drafts/${o.supplier.id}`, {
        lines: had ? lines.map((l) => (l === had ? line : l)) : [...lines, line],
      });
      return true;
    });
    if (!ok) return;
    setDone({
      text: t('Added {q} to the truck for {name}.', { q: say(qty), name: o.supplier.name }),
      truck: true,
    });
    onChanged();
  };

  const toOrder = async (order: Offer['openOrders'][number]) => {
    const m = o.manual;
    if (m) {
      const had = order.lines.find((l) => l.productId === o.product.id);
      const line = {
        productId: o.product.id,
        ...addOwn(
          had && { quantity: had.quantity, unit: had.unit ?? m.unit },
          { quantity: qty, unit: by },
          m.unitsPerBox,
        ),
      };
      const next = had ? order.lines.map((l) => (l === had ? line : l)) : [...order.lines, line];
      const saved = await act.run(async () => {
        await api.patch(
          `/market/custom-supplier-orders/${order.id}`,
          { lines: next.map(({ productId, ...l }) => ({ itemId: productId, ...l })) },
          { ifMatch: order.version ?? 0 },
        );
        return true;
      });
      // Someone else may have changed the order; the next tap then starts from the latest.
      if (!saved) return onReload();
      setDone({
        text: t('Added {q} to order #{n} for {name}.', {
          q: say(qty),
          n: order.number ?? 0,
          name: o.supplier.name,
        }),
        truck: false,
      });
      return onChanged();
    }
    const sum = new Map(order.lines.map((l) => [l.productId, l.quantity]));
    sum.set(o.product.id, (sum.get(o.product.id) ?? 0) + qty);
    const r = await act.run(() =>
      api.post<{ items: { status: string }[] }>(`/orders/${order.id}/change-requests`, {
        lines: [...sum].map(([productId, quantity]) => ({ productId, quantity })),
      }),
    );
    if (!r) return;
    setDone({
      text:
        r.items.length > 0 && r.items.every((i) => i.status === 'accepted')
          ? t('Your order is updated.')
          : t('Sent to {name}. They accept or reject each line, and you get a notice.', {
              name: o.supplier.name,
            }),
      truck: false,
    });
    onChanged();
  };

  return (
    <Card testID="scan-offer">
      <Row gap={10}>
        {o.supplier.logoUrl ? (
          <Image
            source={{ uri: o.supplier.logoUrl }}
            style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: C.greySoft }}
            contentFit="cover"
          />
        ) : (
          <View
            style={{
              width: 40,
              height: 40,
              borderRadius: 12,
              backgroundColor: C.mainSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Txt w={800} color={C.main}>
              {o.supplier.name.slice(0, 1)}
            </Txt>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Txt w={700} testID="scan-offer-supplier">
            {o.supplier.name}
          </Txt>
          <Muted>{o.product.name}</Muted>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt w={800} testID="scan-offer-price">
            {won(price)}
          </Txt>
          {onSale ? (
            <Muted style={{ textDecorationLine: 'line-through' }}>{won(o.regularPrice)}</Muted>
          ) : null}
        </View>
      </Row>
      <Muted>
        {o.manual
          ? [
              t('Manual supplier'),
              soldInBox === null ? t('By the piece') : t('Box of {n}', { n: soldInBox }),
              manualBox !== null && manualBox > 1 && o.manual.pricePerPiece != null
                ? t('{price} a piece', { price: won(o.manual.pricePerPiece) })
                : null,
            ]
              .filter(Boolean)
              .join(' · ')
          : step > 1
            ? t('Sold by the box of {n}', { n: step })
            : t('Price per item')}
        {o.sale?.until ? ` · ${t('Sale until {date}', { date: dayText(o.sale.until) })}` : ''}
      </Muted>
      {o.onTruck ? (
        <Txt size={14}>{t('On the truck: {q}', { q: say(o.onTruck, o.manual?.onTruckUnit) })}</Txt>
      ) : null}
      {o.openOrders
        .filter((p) => p.quantity > 0)
        .map((p) => (
          <Txt size={14} key={p.id}>
            {t('In the order for {date}: {q}', {
              date: dayText(p.deliveryDate),
              q: say(p.quantity, p.unit),
            })}
          </Txt>
        ))}
      {o.product.available ? (
        <>
          {o.manual?.alsoByPiece ? (
            <Choice
              label={t('Order {name} by', { name: o.product.name })}
              value={by}
              onChange={switchTo}
              options={[
                { id: 'box', label: t('Box') },
                { id: 'piece', label: t('Piece') },
              ]}
            />
          ) : null}
          <Row between>
            <Amount
              value={units}
              onChange={setUnits}
              max={max}
              label={inBoxes ? t('Boxes') : t('Quantity')}
              testID="scan-offer-qty-input"
            />
            {price != null ? <Txt w={700}>{won(price * qty)}</Txt> : null}
          </Row>
          {start > 1 && n === start ? (
            <Muted>{t('Suggested from your sales. Change it if you like.')}</Muted>
          ) : null}
          {inBoxes ? <Muted>{valid ? say(qty) : t('Type how many boxes.')}</Muted> : null}
          <Btn
            icon="truckOpen"
            label={t('Add to truck')}
            busy={act.busy}
            disabled={!valid}
            onPress={() => void toTruck()}
            testID="scan-offer-truck"
          />
          {o.openOrders.map((p) => (
            <Btn
              key={p.id}
              kind="ghost"
              label={`${t('Add to the order for {date}', { date: dayText(p.deliveryDate) })}${p.number ? ` (#${p.number})` : ''}`}
              disabled={act.busy || !valid}
              onPress={() => void toOrder(p)}
              testID="scan-offer-order"
            />
          ))}
        </>
      ) : (
        <Pill kind="warn" label={t('Not available now')} />
      )}
      <ErrorNote error={act.error} />
      {done ? (
        <Notice kind="ok" testID="scan-offer-done">
          <Txt size={14} w={600} color={C.ok}>
            {done.text}
          </Txt>
          {done.truck ? (
            <LinkBtn
              label={t('Open the truck')}
              onPress={() => {
                onLeave();
                open('/app/truck');
              }}
            />
          ) : null}
        </Notice>
      ) : null}
    </Card>
  );
}
