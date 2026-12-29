import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { type Coupons, mark, type StorePage, type StoreRow } from '../../src/shared';
import { api } from '../../src/lib/api';
import { day, won } from '../../src/lib/format';
import { t } from '../../src/lib/i18n';
import { useSession } from '../../src/lib/session';
import { useChosenStore } from '../../src/lib/store-choice';
import { useAction, useLoad } from '../../src/lib/use-load';
import { AppBar } from '../../src/parts/app-bar';
import { GuestLocked } from '../../src/parts/guest';
import { CopyRow } from '../../src/parts/pieces';
import { addProof, type Proof, ProofPicker, SenderName } from '../../src/parts/proof';
import { PushOffer } from '../../src/parts/push-card';
import { useTabSpace } from '../../src/parts/tab-bar';
import {
  Btn,
  Card,
  ErrorNote,
  H1,
  H2,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Spinner,
  Txt,
} from '../../src/ui/kit';
import { C } from '../../src/ui/theme';

const KIND: Record<string, string> = {
  top_up: mark('Bought'),
  spend: mark('Spent'),
  refund: mark('Given back'),
  adjust: mark('Changed by the store'),
};
const ORDER: Record<string, string> = {
  pending_payment: mark('Waiting for transfer'),
  approved: mark('Added'),
  rejected: mark('Not received'),
  cancelled: mark('Cancelled'),
};

/** Coupon balances, buying more, and every change. */
export default function CouponsTab() {
  const { me } = useSession();
  const space = useTabSpace();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar />
      <Page bottom={space}>
        <H1>{t('Coupons')}</H1>
        {me ? <Mine /> : <GuestLocked next="/coupons" />}
      </Page>
    </View>
  );
}

function Mine() {
  const state = useLoad<Coupons>('/client/coupons');
  const stores = useLoad<{ stores: StoreRow[] }>('/client/stores');
  const { store: asked } = useLocalSearchParams<{ store?: string }>();
  const last = useChosenStore();
  const [picked, setPicked] = useState<string | null>(null);
  const reload = state.reload;
  useFocusEffect(useCallback(() => void reload(), [reload]));
  const list = stores.data?.stores ?? [];
  const has = (id: string | null | undefined) => list.find((s) => s.id === id)?.id;
  const shop = has(picked) ?? has(asked) ?? has(last) ?? list[0]?.id ?? null;
  return (
    <>
      <Loaded
        state={state}
        isEmpty={(d) => d.balances.length === 0 && d.orders.length === 0}
        empty={t('No coupons yet. Buy one below and spend it in parts.')}
      >
        {(d) => (
          <>
            {d.balances.map((b) => (
              <Card key={b.couponGroupId ?? b.stores[0]?.id} testID="balance">
                <Row between>
                  <Txt w={700} style={{ flex: 1 }}>
                    {b.groupName ?? b.stores[0]?.name}
                  </Txt>
                  <Txt size={24} w={800} color={C.green}>
                    {won(b.balance)}
                  </Txt>
                </Row>
                <Muted>
                  {t('Works in: {stores}', { stores: b.stores.map((s) => s.name).join(', ') })}
                </Muted>
              </Card>
            ))}
            {d.orders
              .filter((o) => o.status === 'pending_payment')
              .map((o) => (
                <Pending key={o.id} order={o} onChange={reload} />
              ))}
          </>
        )}
      </Loaded>
      {shop ? (
        <>
          <H2>{t('Buy coupons')}</H2>
          {list.length > 1 ? (
            <Row wrap>
              {list.map((s) => (
                <Pressable
                  key={s.id}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: s.id === shop }}
                  onPress={() => setPicked(s.id)}
                  style={{
                    minHeight: 44,
                    justifyContent: 'center',
                    paddingHorizontal: 14,
                    borderRadius: 22,
                    borderWidth: 1,
                    borderColor: s.id === shop ? C.green : C.line,
                    backgroundColor: s.id === shop ? C.green : C.card,
                  }}
                >
                  <Txt size={14} w={700} color={s.id === shop ? C.white : C.ink}>
                    {s.name}
                  </Txt>
                </Pressable>
              ))}
            </Row>
          ) : null}
          <Offers key={shop} storeId={shop} onOrdered={reload} />
        </>
      ) : null}
      {state.data?.history.length ? (
        <>
          <H2>{t('History')}</H2>
          <List testID="coupon-history">
            {state.data.history.map((h, i) => (
              <ListRow key={h.id} first={i === 0}>
                <View style={{ flex: 1 }}>
                  <Txt w={700}>{t(KIND[h.kind] ?? h.kind)}</Txt>
                  <Muted>
                    {h.store.name} · {day(h.at)}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </Muted>
                </View>
                <Txt w={800} color={h.amount > 0 ? C.ok : C.ink}>
                  {h.amount > 0 ? '+' : '−'}
                  {won(Math.abs(h.amount))}
                </Txt>
              </ListRow>
            ))}
          </List>
        </>
      ) : null}
      {state.data?.orders.some((o) => o.status !== 'pending_payment') ? (
        <>
          <H2>{t('Coupon orders')}</H2>
          <List>
            {state.data.orders
              .filter((o) => o.status !== 'pending_payment')
              .map((o, i) => (
                <ListRow key={o.id} first={i === 0}>
                  <View style={{ flex: 1 }}>
                    <Txt w={700}>{won(o.value)}</Txt>
                    <Muted>
                      {o.store.name} · {day(o.createdAt)}
                      {o.rejectReason ? ` · ${o.rejectReason}` : ''}
                    </Muted>
                  </View>
                  <Pill label={t(ORDER[o.status] ?? o.status)} />
                </ListRow>
              ))}
          </List>
        </>
      ) : null}
    </>
  );
}

function Offers({ storeId, onOrdered }: { storeId: string; onOrdered: () => Promise<void> }) {
  const page = useLoad<StorePage>(`/client/stores/${storeId}`);
  const act = useAction();
  const order = (offerId: string) =>
    act.run(async () => {
      await api.post(`/client/stores/${storeId}/coupon-orders`, { offerId });
      await onOrdered();
    });
  return (
    <Loaded
      state={page}
      isEmpty={(p) => p.couponOffers.length === 0 || !p.bank}
      empty={t('This store does not sell coupons in the app yet.')}
    >
      {(p) => (
        <>
          {p.couponOffers.map((o) => (
            <Card key={o.id} testID="coupon-offer">
              <Row between>
                <View style={{ flex: 1 }}>
                  <Txt w={800}>{t('Get {value}', { value: won(o.value) })}</Txt>
                  <Muted>
                    {t('for {price}', { price: won(o.price) })}
                    {o.value > o.price
                      ? ` · ${t('{amount} extra', { amount: won(o.value - o.price) })}`
                      : ''}
                  </Muted>
                </View>
                <Btn
                  small
                  label={t('Buy')}
                  disabled={act.busy || page.savedAt !== null}
                  onPress={() => void order(o.id)}
                  testID="buy-coupon"
                />
              </Row>
            </Card>
          ))}
          <ErrorNote error={act.error} />
        </>
      )}
    </Loaded>
  );
}

function Pending({
  order: o,
  onChange,
}: {
  order: Coupons['orders'][number];
  onChange: () => Promise<void>;
}) {
  const page = useLoad<StorePage>(`/client/stores/${o.store.id}`);
  const act = useAction();
  const { me, reloadMe } = useSession();
  const remembered = me?.bankHolderName ?? '';
  const [sender, setSender] = useState(remembered);
  const [proof, setProof] = useState<Proof | null>(null);
  const bank = page.data?.bank;
  const sent = () =>
    act.run(async () => {
      if (!proof) return;
      const form = new FormData();
      form.append('senderName', sender.trim());
      await api.post(`/client/coupon-orders/${o.id}/sent`, addProof(form, proof));
      void reloadMe();
      await onChange();
    });
  const cancel = () =>
    act.run(async () => {
      await api.post(`/client/coupon-orders/${o.id}/cancel`);
      await onChange();
    });
  if (o.sentAt)
    return (
      <>
        <Card testID="coupon-waiting" style={{ alignItems: 'center' }}>
          <ActivityIndicator color={C.green} />
          <Txt w={700} center>
            {t('Waiting for {store} to see your transfer of {amount}', {
              store: o.store.name,
              amount: won(o.price),
            })}
          </Txt>
          <Btn small kind="ghost" label={t('Check again')} onPress={() => void onChange()} />
        </Card>
        <PushOffer />
      </>
    );
  return (
    <Card testID="coupon-pending">
      <H2>
        {t('Send {amount} for a {value} coupon', { amount: won(o.price), value: won(o.value) })}
      </H2>
      {bank ? (
        <>
          <CopyRow
            text={`${bank.bankName ?? ''} ${bank.accountNumber ?? ''}`.trim()}
            copy={`${bank.bankName ?? ''} ${bank.accountNumber ?? ''}`.trim()}
            sub={bank.accountHolder}
          />
          <CopyRow text={won(o.price)} copy={String(o.price)} />
          <SenderName
            value={sender}
            onChange={setSender}
            remembered={remembered}
            disabled={act.busy}
          />
          <ProofPicker
            value={proof}
            onChange={setProof}
            disabled={act.busy}
            hint={t('The store checks it before your coupon is added. Required.')}
          />
        </>
      ) : page.loading ? (
        <Spinner />
      ) : (
        <Notice kind="error">{t('This store does not take transfers yet. Ask staff.')}</Notice>
      )}
      <ErrorNote error={act.error} />
      <Btn
        label={t('I have sent it')}
        busy={act.busy}
        disabled={!bank || !proof || !sender.trim()}
        onPress={() => void sent()}
        testID="coupon-sent"
      />
      <Btn kind="ghost" label={t('Cancel')} disabled={act.busy} onPress={() => void cancel()} />
    </Card>
  );
}
