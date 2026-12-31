import { useState } from 'react';
import { Linking, RefreshControl, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  api,
  Btn,
  C,
  Card,
  ChatThread,
  ErrorNote,
  Field,
  good,
  grouped,
  H2,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  Pill,
  prove,
  Row,
  t,
  Txt,
  useAction,
  useLoad,
  when,
  won,
} from '@manorg/app-native';
import { CallClient, ClientPhones } from '../lib/clients';
import { dayText } from '../lib/days';
import { runsIt } from '../lib/menu';
import { useOpen } from '../lib/open';
import { useOrg } from '../lib/session';
import { Avatar, type ClientChat as ChatRow, ClientFacts } from '../parts/checkout/clients';
import {
  type ClientDetails,
  type ClientRow,
  COUPON_KIND,
  phoneText,
  POINT_KIND,
  STATUS,
} from '../shared';

const chatPath = (id: string) => `/app/checkout?tab=clients&sub=messages&client=${id}`;

/** One client of the store: call, write, points, bank names, coupons and purchases. */
export function ClientPage({ id, bottom }: { id: string; bottom: number }) {
  const admin = useOrg().role === 'admin';
  const go = useOpen();
  const list = useLoad<{ clients: ClientRow[] }>('/checkout/clients');
  const state = useLoad<ClientDetails>(`/checkout/clients/${id}`);
  const c = list.data?.clients.find((x) => x.userId === id);
  const again = async () => {
    await Promise.all([state.reload(), list.reload()]);
  };
  return (
    <Page
      bottom={bottom}
      testID="client-page"
      refresh={<RefreshControl refreshing={false} onRefresh={() => void again()} />}
    >
      {c ? (
        <Card>
          <Row gap={12}>
            <Avatar name={c.name} size={52} />
            <View style={{ flex: 1 }}>
              <H2>{c.name}</H2>
              <Muted>{t('joined {date}', { date: dayText(c.joinedAt) })}</Muted>
              {c.left ? <Pill label={t('Left')} /> : null}
            </View>
          </Row>
          <ClientFacts c={c} />
          {c.phone ? (
            <Btn
              kind="ghost"
              label={`📞 ${t('Call {phone}', { phone: phoneText(c.phone) })}`}
              onPress={() => void Linking.openURL(`tel:${c.phone!.replace(/[^\d+]/g, '')}`)}
              testID="call-client"
            />
          ) : null}
          <Btn
            kind="ghost"
            icon="chat"
            label={t('Message {name}', { name: c.name })}
            onPress={() => go(chatPath(id))}
            testID="message-client"
          />
        </Card>
      ) : null}
      <Loaded state={state}>
        {(d) => (
          <>
            <Points admin={admin} id={id} d={d} onChanged={again} />
            <BankNames admin={admin} id={id} names={d.bankNames ?? []} onChanged={again} />
            <Coupons admin={admin} id={id} d={d} onChanged={again} />
            <Muted>{t('{n} purchases', { n: d.purchases.length })}</Muted>
            {d.purchases.length ? (
              <List>
                {d.purchases.slice(0, 20).map((p, i) => (
                  <ListRow key={p.id} first={i === 0}>
                    <View style={{ flex: 1 }}>
                      <Txt size={14} w={600}>
                        #{p.receiptNo} · {when(p.orderedAt)}
                      </Txt>
                      <Muted>{t(STATUS[p.status] ?? p.status)}</Muted>
                    </View>
                    <Txt w={700}>{won(p.total)}</Txt>
                  </ListRow>
                ))}
              </List>
            ) : null}
          </>
        )}
      </Loaded>
    </Page>
  );
}

const Moves = ({
  items,
}: {
  items: { id: string; what: string; at: string; amount: string }[];
}) => (
  <View style={{ gap: 6 }}>
    {items.map((h) => (
      <Row key={h.id} between>
        <Muted style={{ flex: 1 }}>
          {dayText(h.at)} · {h.what}
        </Muted>
        <Txt size={14} w={700}>
          {h.amount}
        </Txt>
      </Row>
    ))}
  </View>
);
const because = (kind: string, reason: string | null) => `${kind}${reason ? ` · ${reason}` : ''}`;

interface Part {
  admin: boolean;
  id: string;
  onChanged: () => Promise<void>;
}

/** Points: an admin adds them, or takes them for a gift or discount at the counter. */
function Points({ admin, id, d, onChanged }: Part & { d: ClientDetails }) {
  const act = useAction();
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const n = Number(amount);
  const ready = n > 0 && Boolean(reason.trim()) && !act.busy;
  const save = (sign: 1 | -1) =>
    act.run(async () => {
      await api.post(`/checkout/clients/${id}/points-adjust`, {
        amount: sign * n,
        reason: reason.trim(),
      });
      good();
      setAmount('');
      setReason('');
      await onChanged();
    });
  return (
    <Card testID="client-points">
      <Row between>
        <Txt w={700}>{t('Points')}</Txt>
        <Txt w={800} size={18} testID="client-points-balance">
          {grouped(d.client.points ?? 0)}
        </Txt>
      </Row>
      {admin ? (
        <>
          <Field
            label={t('Points')}
            value={amount}
            onChangeText={(x) => setAmount(x.replace(/\D/g, '').slice(0, 9))}
            keyboardType="number-pad"
            testID="points-amount"
          />
          <Field
            label={t('Reason')}
            placeholder={t('Reason, e.g. free coffee')}
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            testID="points-reason"
          />
          <Row>
            <Btn
              style={{ flex: 1 }}
              label={t('Use points')}
              disabled={!ready}
              onPress={() => void save(-1)}
              testID="points-use"
            />
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              label={t('Add points')}
              disabled={!ready}
              onPress={() => void save(1)}
              testID="points-add"
            />
          </Row>
        </>
      ) : null}
      <ErrorNote error={act.error} />
      <Moves
        items={(d.pointHistory ?? []).slice(0, 10).map((h) => ({
          id: h.id,
          what: because(t(POINT_KIND[h.kind] ?? h.kind), h.reason),
          at: h.createdAt,
          amount: h.amount > 0 ? `+${grouped(h.amount)}` : grouped(h.amount),
        }))}
      />
    </Card>
  );
}

/** Bank names kept from transfers someone approved; a deposit from one of them is matched alone. */
function BankNames({
  admin,
  id,
  names,
  onChanged,
}: Part & { names: NonNullable<ClientDetails['bankNames']> }) {
  const act = useAction();
  const forget = (nameId: string) =>
    act.run(async () => {
      await api.post(`/checkout/clients/${id}/bank-names/${nameId}/forget`);
      good();
      await onChanged();
    });
  return (
    <Card testID="client-bank-names">
      <Txt w={700}>{t('Bank names we know')}</Txt>
      {names.map((n) => (
        <Row key={n.id} between>
          <View style={{ flex: 1 }}>
            <Txt w={700}>{n.name}</Txt>
            <Muted>
              {n.createdBy
                ? t('saved by {name}, {time}', { name: n.createdBy, time: when(n.createdAt) })
                : when(n.createdAt)}
            </Muted>
          </View>
          {admin ? (
            <Btn
              small
              kind="ghost"
              label={t('Forget')}
              disabled={act.busy}
              onPress={() => void forget(n.id)}
              testID="forget-bank-name"
            />
          ) : null}
        </Row>
      ))}
      {names.length ? null : (
        <Muted>
          {t(
            'None yet. When you approve a transfer whose bank name differs, that name is kept here and matched next time.',
          )}
        </Muted>
      )}
      <ErrorNote error={act.error} />
    </Card>
  );
}

/** Coupon money: an admin adds or takes some with a reason, after the face or finger. */
function Coupons({ admin, id, d, onChanged }: Part & { d: ClientDetails }) {
  const act = useAction();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const n = Number(amount);
  const ready = n > 0 && Boolean(reason.trim()) && !act.busy;
  const save = async (sign: 1 | -1) => {
    if (!(await prove(`${t('Change coupon balance')} · ${won(sign * n)}`))) return;
    await act.run(async () => {
      await api.post(`/checkout/clients/${id}/coupon-adjust`, {
        amount: sign * n,
        reason: reason.trim(),
      });
      good();
      setAmount('');
      setReason('');
      setOpen(false);
      await onChanged();
    });
  };
  return (
    <Card testID="client-coupons">
      <Row between>
        <Txt w={700}>{t('Coupon')}</Txt>
        <Txt w={800} size={18} testID="client-coupon-balance">
          {won(d.client.couponBalance)}
        </Txt>
      </Row>
      {admin && !open ? (
        <LinkBtn
          label={t('Change coupon balance')}
          onPress={() => setOpen(true)}
          testID="coupon-change"
        />
      ) : null}
      {open ? (
        <>
          <Field
            label={t('Amount')}
            value={amount}
            onChangeText={(x) => setAmount(x.replace(/\D/g, '').slice(0, 9))}
            keyboardType="number-pad"
            hint={n ? won(n) : undefined}
            testID="coupon-amount"
          />
          <Field
            label={t('Reason')}
            value={reason}
            onChangeText={setReason}
            maxLength={300}
            testID="coupon-reason"
          />
          <Row>
            <Btn
              style={{ flex: 1 }}
              kind="ghost"
              label={t('Take away')}
              disabled={!ready}
              onPress={() => void save(-1)}
              testID="coupon-take"
            />
            <Btn
              style={{ flex: 1 }}
              label={t('Add')}
              disabled={!ready}
              onPress={() => void save(1)}
              testID="coupon-add"
            />
          </Row>
        </>
      ) : null}
      <ErrorNote error={act.error} />
      <Moves
        items={d.couponHistory.map((h) => ({
          id: h.id,
          what: because(t(COUPON_KIND[h.kind] ?? h.kind), h.reason),
          at: h.at,
          amount: h.amount > 0 ? `+${won(h.amount)}` : won(h.amount),
        }))}
      />
    </Card>
  );
}

/** The conversation with one client. Staff who check transfers answer too. */
export function ClientChat({ id }: { id: string }) {
  const org = useOrg();
  const runs = runsIt(org);
  const inset = useSafeAreaInsets();
  const chats = useLoad<{ items: ChatRow[] }>('/checkout/chats');
  const clients = useLoad<{ clients: ClientRow[] }>(runs ? '/checkout/clients' : null);
  const name =
    chats.data?.items.find((c) => c.userId === id)?.clientName ??
    clients.data?.clients.find((c) => c.userId === id)?.name ??
    '';
  return (
    <ClientPhones runs={runs}>
      <ChatThread
        url={`/checkout/chats/${id}/messages`}
        readUrl={`/checkout/chats/${id}/read`}
        otherName={name}
        empty={t('No messages yet. Write first: the client sees it in their app.')}
        bottom={inset.bottom}
        head={
          <Row
            between
            style={{
              paddingHorizontal: 14,
              paddingVertical: 8,
              backgroundColor: C.card,
              borderBottomWidth: 1,
              borderBottomColor: C.line,
            }}
          >
            <Txt w={700} style={{ flex: 1 }} testID="chat-with">
              {name}
            </Txt>
            <CallClient userId={id} />
          </Row>
        }
      />
    </ClientPhones>
  );
}
