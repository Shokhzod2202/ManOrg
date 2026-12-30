import { type ComponentRef, type ReactNode, useEffect, useRef, useState } from 'react';
import { RefreshControl, type ScrollViewInstance, Switch, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  Empty,
  ErrorNote,
  everyWhileInFront,
  good,
  H1,
  H2,
  LinkBtn,
  Loaded,
  Muted,
  Notice,
  Page,
  Pill,
  Row,
  Sheet,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import type { Schemas } from '@manorg/contracts';
import { useAgain } from '../lib/again';
import { seoulTime } from '../lib/days';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import { NumberBox } from '../parts/number-box';
import { ingredientBoard, remindFrom } from '../shared';
import type { PageProps } from './props';

type IngOrder = Schemas['IngredientOrder'];

/**
 * A producer's ingredient orders in three steps: to buy, by where it is bought; bought, to check
 * when it arrives; and arrived. Admins buy. Employees use what arrived, so for them that comes
 * first, then what to check in.
 */
export function IngredientOrders({ path, bottom, inTab }: PageProps) {
  const admin = useOrg().role === 'admin';
  const go = useOpen();
  const orders = useLoad<{ items: IngOrder[] }>('/ingredient-orders');
  const { reload } = orders;
  useAgain(reload);
  useEffect(() => everyWhileInFront(60_000, () => void reload()), [reload]);
  const [msg, setMsg] = useState<string | null>(null);
  const [changing, setChanging] = useState<{ o: IngOrder; what: 'price' | 'amount' } | null>(null);
  const [showOlder, setShowOlder] = useState(false);
  const act = useAction();
  const run = (work: () => Promise<unknown>, done: string) => {
    setMsg(null);
    void act.run(async () => {
      await work();
      good();
      setMsg(done);
      setChanging(null);
      await reload();
    });
  };

  // A message or a link from Today opens here, at that order.
  const lit = /#io-([\w-]+)$/.exec(path)?.[1];
  const scroll = useRef<ScrollViewInstance>(null);
  const shown = useRef(false);
  const toLit = (el: ComponentRef<typeof View> | null) => {
    if (!el || shown.current) return;
    shown.current = true;
    setTimeout(
      () => el.measureInWindow((_x, y) => scroll.current?.scrollTo({ y: Math.max(0, y - 220) })),
      250,
    );
  };
  const line = (o: IngOrder, extra: string | null, children?: ReactNode) => (
    <View
      key={o.id}
      ref={o.id === lit ? toLit : undefined}
      testID="ing-order"
      style={{
        gap: 8,
        borderTopWidth: 1,
        borderTopColor: C.line,
        paddingTop: 10,
        ...(o.id === lit
          ? { backgroundColor: C.mainSoft, borderRadius: 12, padding: 10, borderTopWidth: 0 }
          : {}),
      }}
    >
      <View style={{ gap: 2 }}>
        <Txt w={800} size={16}>
          {o.ingredient.name}
        </Txt>
        <Txt w={600} size={14}>
          {[
            count(o.quantity, 'pack'),
            `${o.ingredient.packQuantity} ${o.ingredient.packUnit}`,
            o.packPrice != null ? t('{price}/pack', { price: won(o.packPrice) }) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Txt>
        <Muted>
          {[
            t('Asked by {name}', { name: o.requestedBy?.name ?? t('someone') }),
            when(o.createdAt),
          ].join(' · ')}
        </Muted>
        {o.note ? <Muted>“{o.note}”</Muted> : null}
        {extra ? <Muted color={o.status === 'requested' ? C.red : C.muted}>{extra}</Muted> : null}
      </View>
      {children}
    </View>
  );

  return (
    <Page
      bottom={bottom}
      testID="ingredient-orders"
      scrollRef={scroll}
      refresh={<RefreshControl refreshing={false} onRefresh={() => void reload()} />}
    >
      {inTab ? <H1>{t('Ingredient orders')}</H1> : null}
      <Btn
        kind="ghost"
        icon="plus"
        label={t('Order an ingredient')}
        onPress={() => go('/app/ingredients')}
      />
      {msg ? (
        <Notice kind="ok" testID="done">
          {msg}
        </Notice>
      ) : null}
      {changing ? null : <ErrorNote error={act.error} />}
      <Loaded state={orders}>
        {(d) => {
          const b = ingredientBoard(d.items);
          const older = admin ? b.checked : b.earlier;
          const checkedLine = (o: IngOrder) =>
            line(
              o,
              o.checkedAt
                ? t('Checked by {name}, {date}', {
                    name: o.checkedBy?.name ?? t('someone'),
                    date: when(o.checkedAt),
                  })
                : null,
            );
          const bought = b.bought.length ? (
            <Card key="bought" testID="ing-bought">
              <Row between>
                <H2 style={{ flex: 1 }}>{t('Bought · check when it arrives')}</H2>
                <Pill label={String(b.bought.length)} />
              </Row>
              {b.bought.map((o) =>
                line(
                  o,
                  o.fulfilledAt
                    ? t('Bought by {name}, {when}', {
                        name: o.fulfilledBy?.name ?? t('someone'),
                        when: when(o.fulfilledAt),
                      })
                    : null,
                  <Btn
                    icon="check"
                    label={t('Arrived and checked')}
                    disabled={act.busy}
                    onPress={() =>
                      run(
                        () => api.post(`/ingredient-orders/${o.id}/check`),
                        t('Marked as arrived.'),
                      )
                    }
                    testID="ing-check"
                  />,
                ),
              )}
            </Card>
          ) : null;
          return (
            <>
              {!admin && b.arrived.length ? (
                <Card testID="ing-arrived">
                  <Row between>
                    <H2 style={{ flex: 1 }}>{t('Arrived · ready to use')}</H2>
                    <Pill kind="ok" label={String(b.arrived.length)} />
                  </Row>
                  {b.arrived.map(checkedLine)}
                </Card>
              ) : null}
              {admin ? null : bought}
              {!b.toBuy.length && !b.bought.length ? (
                <Card>
                  <Empty>{t('Nothing to buy or check. New ingredient orders appear here.')}</Empty>
                </Card>
              ) : null}
              {b.toBuy.length ? (
                <Row between>
                  <H2>{t('To buy')}</H2>
                  <Pill kind="bad" label={String(b.toBuy.length)} />
                </Row>
              ) : null}
              {b.shops.map(({ shop, list, cost }) => (
                <Card key={shop} testID="ing-to-buy">
                  <Row between wrap>
                    <Txt w={800} size={16} color={C.main}>
                      {shop || t('No place set')}
                    </Txt>
                    {cost !== null ? (
                      <Muted>{t('about {amount}', { amount: won(cost) })}</Muted>
                    ) : null}
                  </Row>
                  {list.map((o) => {
                    const wait = remindFrom(o);
                    return line(
                      o,
                      o.remindCount > 0 && o.remindedAt
                        ? t('Reminded {n}× · last {when}', {
                            n: o.remindCount,
                            when: when(o.remindedAt),
                          })
                        : null,
                      <>
                        {admin ? (
                          <Btn
                            label={t('Bought')}
                            icon="check"
                            disabled={act.busy}
                            onPress={() =>
                              run(() => api.post(`/ingredient-orders/${o.id}/fulfil`), t('Bought.'))
                            }
                            testID="ing-buy"
                          />
                        ) : null}
                        <Row>
                          {admin ? (
                            <Btn
                              small
                              kind="ghost"
                              style={{ flex: 1 }}
                              label={t('Edit price')}
                              onPress={() => setChanging({ o, what: 'price' })}
                              testID="ing-price"
                            />
                          ) : null}
                          <Btn
                            small
                            kind="ghost"
                            style={{ flex: 1 }}
                            label={t('Change amount')}
                            onPress={() => setChanging({ o, what: 'amount' })}
                            testID="ing-amount"
                          />
                          {admin ? null : (
                            <Btn
                              small
                              kind="ghost"
                              style={{ flex: 1 }}
                              label={
                                wait
                                  ? t('Remind again at {time}', {
                                      time: seoulTime(wait.toISOString()),
                                    })
                                  : t('Remind again')
                              }
                              disabled={act.busy || wait !== null}
                              onPress={() =>
                                run(
                                  () => api.post(`/ingredient-orders/${o.id}/remind`),
                                  t('The admins were reminded.'),
                                )
                              }
                              testID="ing-remind"
                            />
                          )}
                        </Row>
                      </>,
                    );
                  })}
                </Card>
              ))}
              {admin ? bought : null}
              {older.length ? (
                <Card testID="ing-older">
                  <Row between>
                    <H2 style={{ flex: 1 }}>{admin ? t('Arrived') : t('Arrived earlier')}</H2>
                    <LinkBtn
                      label={showOlder ? t('Hide') : t('Show')}
                      onPress={() => setShowOlder(!showOlder)}
                    />
                  </Row>
                  {showOlder || older.some((o) => o.id === lit) ? older.map(checkedLine) : null}
                </Card>
              ) : null}
            </>
          );
        }}
      </Loaded>
      <Sheet open={changing !== null} onClose={() => setChanging(null)} testID="ing-change">
        {changing ? (
          <Change
            key={changing.o.id + changing.what}
            {...changing}
            act={act}
            onCancel={() => setChanging(null)}
            onAmount={(quantity) =>
              run(
                () => api.patch(`/ingredient-orders/${changing.o.id}`, { quantity }),
                t('Amount changed.'),
              )
            }
            onPrice={(packPrice, fromNow) =>
              run(
                () => api.put(`/ingredient-orders/${changing.o.id}/price`, { packPrice, fromNow }),
                t('Price logged.'),
              )
            }
          />
        ) : null}
      </Sheet>
    </Page>
  );
}

/** Another amount, or the price that was paid. */
function Change({
  o,
  what,
  act,
  onCancel,
  onAmount,
  onPrice,
}: {
  o: IngOrder;
  what: 'price' | 'amount';
  act: ReturnType<typeof useAction>;
  onCancel: () => void;
  onAmount: (packs: number) => void;
  onPrice: (won: number, fromNow: boolean) => void;
}) {
  const [packs, setPacks] = useState(o.quantity);
  const [price, setPrice] = useState(o.packPrice ?? 0);
  const [fromNow, setFromNow] = useState(true);
  const amount = what === 'amount';
  return (
    <View style={{ gap: 12 }}>
      <H2>{o.ingredient.name}</H2>
      <Row between>
        <Txt w={600} style={{ flex: 1 }}>
          {amount ? t('Packs') : t('Price per pack (won)')}
        </Txt>
        <NumberBox
          label={amount ? t('Packs') : t('Price per pack (won)')}
          value={amount ? packs : price}
          onChange={amount ? setPacks : setPrice}
          max={amount ? 100_000 : 100_000_000}
          testID="ing-number"
        />
      </Row>
      {amount ? null : (
        <>
          <Muted>{`${count(o.quantity, 'pack')} · ${won(price * o.quantity)}`}</Muted>
          <Row between>
            <Txt style={{ flex: 1 }}>{t('Use this price from now on')}</Txt>
            <Switch
              value={fromNow}
              onValueChange={setFromNow}
              accessibilityLabel={t('Use this price from now on')}
              trackColor={{ true: C.main, false: C.fieldLine }}
            />
          </Row>
        </>
      )}
      <ErrorNote error={act.error} />
      <Btn
        label={t('Save')}
        busy={act.busy}
        disabled={amount ? packs < 1 || packs === o.quantity : price === (o.packPrice ?? 0)}
        onPress={() => (amount ? onAmount(packs) : onPrice(price, fromNow))}
        testID="ing-save"
      />
      <Btn kind="ghost" label={t('Cancel')} onPress={onCancel} />
    </View>
  );
}
