import { useState } from 'react';
import { View } from 'react-native';
import {
  Btn,
  C,
  Card,
  Empty,
  Field,
  Icon,
  ListRow,
  Loaded,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { useAgain } from '../../lib/again';
import { CallClient } from '../../lib/clients';
import { dayText, recentDay } from '../../lib/days';
import { useOpen } from '../../lib/open';
import { type ClientRow, findClients, initials } from '../../shared';

const AT_ONCE = 40;

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  return (
    <View
      accessible={false}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.mainSoft,
      }}
    >
      <Txt w={700} color={C.main} maxFontSizeMultiplier={1}>
        {initials(name)}
      </Txt>
    </View>
  );
}

const Fact = ({ label, value, color }: { label: string; value: string; color?: string }) => (
  <View style={{ flex: 1 }}>
    <Muted numberOfLines={1}>{label}</Muted>
    <Txt w={700} color={color} numberOfLines={1} adjustsFontSizeToFit>
      {value}
    </Txt>
  </View>
);
/** What a client spent, has on coupons, and when they last came. */
export const ClientFacts = ({ c }: { c: ClientRow }) => (
  <Row style={{ alignItems: 'flex-start' }}>
    <Fact label={t('Spent')} value={won(c.totalSpent)} />
    <Fact
      label={t('Coupon')}
      value={won(c.couponBalance)}
      color={c.couponBalance > 0 ? C.ok : undefined}
    />
    <Fact label={t('Last bought')} value={c.lastPurchaseAt ? recentDay(c.lastPurchaseAt) : '—'} />
  </Row>
);

/** Everyone who joined the store, found by name or phone number. */
export function Clients() {
  const go = useOpen();
  const state = useLoad<{ clients: ClientRow[] }>('/checkout/clients');
  useAgain(state.reload);
  const [q, setQ] = useState('');
  const [upTo, setUpTo] = useState(AT_ONCE);
  return (
    <>
      <Field
        label={t('Search')}
        placeholder={t('Search by name or phone')}
        value={q}
        onChangeText={(x) => {
          setQ(x);
          setUpTo(AT_ONCE);
        }}
        autoCorrect={false}
        returnKeyType="search"
        testID="client-search"
      />
      <Loaded
        state={state}
        isEmpty={(d) => !d.clients.length}
        empty={t('No clients yet. Share your join link or print its QR poster (Setup).')}
      >
        {(d) => {
          const rows = findClients(d.clients, q);
          return (
            <>
              <Muted>
                {d.clients.length === 1 ? t('1 client') : t('{n} clients', { n: d.clients.length })}
              </Muted>
              {rows.length ? null : <Empty>{t('No client matches.')}</Empty>}
              {rows.slice(0, upTo).map((c) => (
                <Card key={c.userId} style={{ padding: 0, gap: 0 }}>
                  <ListRow
                    first
                    testID="client-row"
                    onPress={() => go(`/app/checkout?tab=clients&client=${c.userId}`)}
                  >
                    <Avatar name={c.name} />
                    <View style={{ flex: 1 }}>
                      <Row wrap gap={6}>
                        <Txt w={700}>{c.name}</Txt>
                        {c.left ? <Pill label={t('Left')} /> : null}
                        {c.memberUntil ? <Pill kind="ok" label={t('Membership')} /> : null}
                      </Row>
                      <Muted>{t('joined {date}', { date: dayText(c.joinedAt) })}</Muted>
                    </View>
                    <Icon name="right" size={18} color={C.muted} />
                  </ListRow>
                  <View style={{ paddingHorizontal: 14, paddingBottom: 14, gap: 10 }}>
                    <CallClient userId={c.userId} />
                    <ClientFacts c={c} />
                  </View>
                </Card>
              ))}
              {rows.length > upTo ? (
                <Btn
                  kind="ghost"
                  label={t('Show more')}
                  onPress={() => setUpTo((n) => n + AT_ONCE)}
                />
              ) : null}
            </>
          );
        }}
      </Loaded>
    </>
  );
}

export interface ClientChat {
  userId: string;
  clientName: string;
  unread: number;
  last: { body: string; mine: boolean; createdAt: string };
}
