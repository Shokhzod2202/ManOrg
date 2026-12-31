import { useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import {
  api,
  Btn,
  C,
  Card,
  count,
  ErrorNote,
  good,
  H2,
  Icon,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
} from '@manorg/app-native';
import { dayText } from '../../lib/days';
import { useOrg } from '../../lib/session';
import { type Change, type ChangeItem, changeOutcome } from '../../shared';
import { ItemLine } from '../invoices/orders';

/**
 * What stores asked to change. More of an item can be accepted by any of the seller's staff;
 * less, and taking an item off, by its admins only.
 */
export function ChangesToDecide({ onChanged }: { onChanged: () => void }) {
  const admin = useOrg().role === 'admin';
  const state = useLoad<{ items: Change[] }>('/order-change-requests?status=open');
  const act = useAction();
  const items = state.data?.items ?? [];
  if (!items.length) return null;
  const decide = async (id: string, yes: boolean) => {
    const ok = await act.run(async () => {
      await api.post(`/order-change-items/${id}/${yes ? 'accept' : 'reject'}`);
      return true;
    });
    if (!ok) return;
    good();
    void state.reload();
    onChanged();
  };
  return (
    <Card testID="changes-waiting">
      <H2>{t('Order changes to decide')}</H2>
      <Muted>{t('A store asked to change an order. Accept or reject each line.')}</Muted>
      {items.map((c) => (
        <View key={c.id} style={{ gap: 8 }}>
          <Txt w={700}>
            {c.contractor.name} · {dayText(c.deliveryDate)}
          </Txt>
          {c.note ? <Muted>{`“${c.note}”`}</Muted> : null}
          {c.items
            .filter((i) => i.status === 'pending')
            .map((i) => (
              <View key={i.id} style={{ gap: 6 }} testID="change-item">
                <ItemLine i={i} />
                {admin || !i.needsAdmin ? (
                  <Row>
                    <Btn
                      kind="ghost"
                      style={{ flex: 1 }}
                      label={t('Reject')}
                      disabled={act.busy}
                      onPress={() => void decide(i.id, false)}
                      testID="change-reject"
                    />
                    <Btn
                      style={{ flex: 1 }}
                      label={t('Accept')}
                      disabled={act.busy}
                      onPress={() => void decide(i.id, true)}
                      testID="change-accept"
                    />
                  </Row>
                ) : (
                  <Pill kind="warn" label={t('Waiting for an admin')} />
                )}
              </View>
            ))}
        </View>
      ))}
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** Every answered change. An admin can still accept a rejected one until the delivery. */
export function SellerChangeHistory({
  onChanged,
  days,
}: {
  onChanged: () => void;
  /** Only changes to orders for these delivery days; null while they are not known yet. */
  days?: string[] | null;
}) {
  const admin = useOrg().role === 'admin';
  const [open, setOpen] = useState(false);
  const state = useLoad<{ items: Change[] }>(
    days === undefined
      ? '/order-change-requests?status=closed'
      : days?.length
        ? `/order-change-requests?status=closed&dates=${days.join(',')}`
        : null,
  );
  const act = useAction();
  const items = state.data?.items ?? [];
  if (!items.length) return null;
  const rejected = items.reduce(
    (n, c) => n + c.items.filter((i) => i.status === 'rejected').length,
    0,
  );
  const acceptNow = (c: Change, i: ChangeItem) =>
    Alert.alert(
      t('Accept {productName}: {fromQuantity} → {toQuantity} for {name} now?', {
        productName: i.productName,
        fromQuantity: i.fromQuantity,
        toQuantity: i.toQuantity,
        name: c.contractor.name,
      }),
      undefined,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Accept now'),
          onPress: () =>
            void act
              .run(async () => {
                await api.post(`/order-change-items/${i.id}/accept-rejected`);
                return true;
              })
              .then((ok) => {
                if (!ok) return;
                good();
                void state.reload();
                onChanged();
              }),
        },
      ],
    );
  return (
    <Card testID="change-history">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center' }}
      >
        <View style={{ flex: 1 }}>
          <Txt w={700}>{t('Order change history')}</Txt>
          <Muted>
            {count(items.length, 'change')}
            {rejected ? ` ${t('· {rejected} rejected', { rejected })}` : ''}
          </Muted>
        </View>
        <Icon name={open ? 'down' : 'right'} size={18} color={C.muted} />
      </Pressable>
      {open
        ? items.map((c) => (
            <View
              key={c.id}
              style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 10 }}
            >
              <Txt w={700}>
                {c.contractor.name} · {dayText(c.deliveryDate)}
              </Txt>
              <Muted>
                {t('asked by')} {c.requestedBy?.name ?? '?'}, {when(c.createdAt)}
                {c.note ? ` · “${c.note}”` : ''}
              </Muted>
              {c.items.map((i) => {
                const [label, tone] = changeOutcome(i);
                return (
                  <View key={i.id} style={{ gap: 4 }}>
                    <Row between>
                      <ItemLine i={i} />
                      <Pill kind={tone} label={t(label)} />
                    </Row>
                    {i.decidedBy && i.decidedAt ? (
                      <Muted>
                        {t('by {name}, {decidedAt}', {
                          name: i.decidedBy.name,
                          decidedAt: when(i.decidedAt),
                        })}
                      </Muted>
                    ) : null}
                    {admin && i.status === 'rejected' ? (
                      <Btn
                        small
                        kind="ghost"
                        label={t('Accept now')}
                        disabled={act.busy}
                        onPress={() => acceptNow(c, i)}
                      />
                    ) : null}
                  </View>
                );
              })}
            </View>
          ))
        : null}
      <ErrorNote error={act.error} />
    </Card>
  );
}
