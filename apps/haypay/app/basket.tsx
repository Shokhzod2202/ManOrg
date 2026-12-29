import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { Basket, Line as BasketLine, Purchase, StorePage } from '../src/shared';
import { api } from '../src/lib/api';
import { scans, useWaitingScans } from '../src/lib/basket';
import { grouped, pct, won } from '../src/lib/format';
import { count, t } from '../src/lib/i18n';
import { payParts, suggestedWay, type Way } from '../src/lib/pay';
import { reportUnregistered, unregisteredAnswer } from '../src/lib/report';
import { scanProblem } from '../src/lib/scan-problem';
import { useSession } from '../src/lib/session';
import { barChanged, useChosenStore } from '../src/lib/store-choice';
import { useAction, useLoad } from '../src/lib/use-load';
import { AppBar } from '../src/parts/app-bar';
import { GuestLocked } from '../src/parts/guest';
import { CancelAll, Thumb } from '../src/parts/pieces';
import {
  Btn,
  Card,
  Choice,
  Empty,
  ErrorNote,
  Field,
  H2,
  IconBtn,
  Line,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Row,
  Txt,
} from '../src/ui/kit';
import { C } from '../src/ui/theme';

export default function BasketScreen() {
  const { store } = useLocalSearchParams<{ store?: string }>();
  const chosen = useChosenStore();
  const { me } = useSession();
  const router = useRouter();
  const storeId = store ?? chosen;
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={storeId} />
      <Page bottom={40}>
        {!me ? (
          <GuestLocked next="/basket" />
        ) : storeId ? (
          <Pay storeId={storeId} />
        ) : (
          <Empty>
            <Btn
              label={t('Join or pick a store first')}
              onPress={() => router.replace('/stores')}
            />
          </Empty>
        )}
      </Page>
    </View>
  );
}

function Pay({ storeId }: { storeId: string }) {
  const router = useRouter();
  const base = `/client/stores/${storeId}`;
  const basket = useLoad<{ basket: Basket }>(`${base}/basket`);
  const page = useLoad<StorePage>(base);
  const act = useAction();
  const [changed, setChanged] = useState(false);
  const [way, setWay] = useState<Way | null>(null);
  const [couponText, setCouponText] = useState('');
  const [refused, setRefused] = useState<string | null>(null);
  // While a scan still waits for the connection Pay stays closed: the total is not complete.
  const waiting = useWaitingScans(storeId, (scan, o) => {
    if (o.kind === 'done') put(o.result);
    else if (o.kind === 'refused') {
      const code = 'code' in scan.body ? scan.body.code : undefined;
      setRefused(scanProblem(o.error, scan.name ? { name: scan.name } : null, code));
      if (code && scan.meta && unregisteredAnswer(o.error))
        void reportUnregistered(storeId, code, scan.meta, o.error);
    }
  });
  const put = (b: Basket) => {
    basket.setData({ basket: b });
    barChanged.fire();
  };

  const b = basket.data?.basket;
  const total = b?.total ?? 0;
  const balance = page.data?.coupon.balance ?? 0;
  const bank = page.data?.bank ?? null;
  const chosen = way ?? suggestedWay(total, balance, bank !== null);
  useEffect(() => {
    if (chosen === 'mixed' && couponText === '' && total > 0)
      setCouponText(String(Math.min(balance, total - 1)));
  }, [chosen, couponText, balance, total]);
  const rate = b?.transferDiscount ?? page.data?.transferDiscount ?? 0;
  const parts = payParts({ total, balance, way: chosen, couponText, discountRate: rate });
  const offline = basket.savedAt !== null;
  const problem =
    chosen === 'coupon' && balance < total
      ? t('Your coupon balance here is {balance}. Use coupon and transfer together.', {
          balance: won(balance),
        })
      : page.data && parts.transfer > 0 && !bank
        ? t('This store does not take transfers yet. Ask staff.')
        : offline
          ? t('Paying needs a connection, so the prices and stock are checked first.')
          : null;

  const setQty = (l: BasketLine, quantity: number) =>
    act.run(async () => {
      const path = `${base}/basket/lines/${l.id}`;
      const r = await scans.inOrder(storeId, () =>
        quantity < 1
          ? api.del<{ basket: Basket }>(path)
          : api.patch<{ basket: Basket }>(path, { quantity }),
      );
      put(r.basket);
    });
  const cancelAll = () =>
    act.run(async () => {
      await scans.drop(storeId);
      put((await api.del<{ basket: Basket }>(`${base}/basket/lines`)).basket);
      router.back();
    });
  const pay = () =>
    act.run(async () => {
      setChanged(false);
      const r = await api.post<
        { pricesChanged: true; basket: Basket } | { pricesChanged: false; purchase: Purchase }
      >(`${base}/basket/pay`, { couponAmount: parts.coupon });
      if (r.pricesChanged) {
        put(r.basket);
        setChanged(true);
        return;
      }
      barChanged.fire();
      router.replace(`/purchase/${r.purchase.id}`);
    });

  return (
    <>
      {waiting.length ? (
        <Notice testID="basket-waiting">
          {t(
            'Waiting for the connection to check {items}: {names}. Pay opens once they are added.',
            {
              items: count(waiting.length, 'item'),
              names: waiting
                .map((w) => w.body.name ?? ('code' in w.body.body ? w.body.body.code : t('Item')))
                .join(', '),
            },
          )}
        </Notice>
      ) : null}
      {refused ? <Notice kind="error">{refused}</Notice> : null}
      <Loaded
        state={basket}
        isEmpty={(d) => d.basket.lines.length === 0}
        empty={t('Your basket is empty. Scan an item to start.')}
      >
        {({ basket: bk }) => (
          <>
            {changed ? (
              <Notice kind="error" testID="prices-changed">
                {t('Some prices changed since you scanned. Check the new total, then pay again.')}
              </Notice>
            ) : null}
            <Card testID="basket-lines" style={{ gap: 0, paddingVertical: 6 }}>
              {bk.lines.map((l, i) => (
                <Item
                  key={l.id}
                  line={l}
                  first={i === 0}
                  busy={act.busy || offline}
                  onQty={(q) => void setQty(l, q)}
                />
              ))}
              <View style={{ alignItems: 'flex-end', paddingVertical: 10 }}>
                <CancelAll
                  items={bk.itemCount}
                  onConfirm={() => void cancelAll()}
                  busy={act.busy}
                />
              </View>
            </Card>
            <Card>
              <Row between>
                <H2>{t('Total')}</H2>
                <Txt size={24} w={800} testID="pay-total">
                  {won(bk.total)}
                </Txt>
              </Row>
              <Muted>{t('Coupon balance here: {balance}', { balance: won(balance) })}</Muted>
              <Choice<Way>
                label={t('How to pay')}
                value={chosen}
                onChange={setWay}
                options={[
                  { id: 'transfer', label: t('Transfer') },
                  { id: 'coupon', label: t('Coupon'), disabled: balance === 0 },
                  { id: 'mixed', label: t('Both'), disabled: balance === 0 },
                ]}
              />
              {chosen === 'mixed' ? (
                <Field
                  label={t('From coupon')}
                  keyboardType="number-pad"
                  value={couponText ? grouped(Number(couponText)) : ''}
                  onChangeText={(v) => setCouponText(v.replace(/\D/g, '').slice(0, 9) || '0')}
                  testID="coupon-part"
                />
              ) : null}
              {parts.coupon > 0 ? <Line left={t('Coupon')} right={won(parts.coupon)} /> : null}
              {parts.discount > 0 ? (
                <Line
                  testID="transfer-discount"
                  left={t('Transfer discount {rate}%', { rate: pct(rate) })}
                  right={`−${won(parts.discount)}`}
                />
              ) : null}
              {parts.transfer > 0 ? (
                <Line left={t('Transfer')} right={won(parts.transfer)} />
              ) : null}
              {rate > 0 && chosen !== 'transfer' ? (
                <Muted>
                  {t('Pay by transfer: {rate}% off the part you transfer.', { rate: pct(rate) })}
                </Muted>
              ) : null}
              {problem ? <Notice kind="error">{problem}</Notice> : null}
              <ErrorNote error={act.error} />
              <Btn
                label={t('Pay {amount}', { amount: won(bk.total - parts.discount) })}
                busy={act.busy}
                disabled={problem !== null || !page.data || waiting.length > 0}
                onPress={() => void pay()}
                testID="pay"
              />
              <Muted>
                {t(
                  'Prices are checked again when you pay. Show the pass at the door when you leave.',
                )}
              </Muted>
            </Card>
          </>
        )}
      </Loaded>
    </>
  );
}

function Item({
  line: l,
  first,
  busy,
  onQty,
}: {
  line: BasketLine;
  first: boolean;
  busy: boolean;
  onQty: (q: number) => void;
}) {
  return (
    <View
      testID="basket-line"
      style={{
        flexDirection: 'row',
        gap: 10,
        paddingVertical: 12,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: C.line,
      }}
    >
      <Thumb url={l.imageUrl} />
      <View style={{ flex: 1, gap: 6 }}>
        <Txt w={700}>{l.name}</Txt>
        <Muted>
          {l.scaleLabel
            ? `${t('Weighed')} · ${won(l.unitPrice)}`
            : `${won(l.unitPrice)} × ${l.quantity}`}
        </Muted>
        <Row gap={6}>
          <IconBtn
            name="minus"
            size={40}
            back={C.greenSoft}
            label={t('One less')}
            disabled={busy}
            onPress={() => onQty(l.quantity - 1)}
          />
          <Txt w={800} center style={{ minWidth: 34 }} testID="line-qty">
            {l.scaleLabel ? t('{n} pack', { n: l.quantity }) : l.quantity}
          </Txt>
          {/* A weighed pack is never multiplied: the next one is scanned. */}
          {l.scaleLabel ? null : (
            <IconBtn
              name="plus"
              size={40}
              back={C.greenSoft}
              label={t('One more')}
              disabled={busy || l.quantity >= 999}
              onPress={() => onQty(l.quantity + 1)}
            />
          )}
        </Row>
      </View>
      <View style={{ alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <Txt w={800}>{won(l.lineTotal)}</Txt>
        <LinkBtn label={t('Remove')} disabled={busy} onPress={() => onQty(0)} />
      </View>
    </View>
  );
}
