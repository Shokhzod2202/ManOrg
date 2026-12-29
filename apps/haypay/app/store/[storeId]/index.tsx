import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { StorePage } from '../../../src/shared';
import { dayMonth, grouped, won } from '../../../src/lib/format';
import { t } from '../../../src/lib/i18n';
import { useSession } from '../../../src/lib/session';
import { rememberStore, storePath } from '../../../src/lib/store-choice';
import { useUnread } from '../../../src/lib/unread';
import { useLoad } from '../../../src/lib/use-load';
import { AppBar } from '../../../src/parts/app-bar';
import { askToSignIn } from '../../../src/parts/guest';
import { Directions, ProductGrid } from '../../../src/parts/pieces';
import {
  Badge,
  Btn,
  Card,
  H1,
  H2,
  Line,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Page,
  Row,
  Txt,
} from '../../../src/ui/kit';
import { Icon } from '../../../src/ui/icon';
import { C } from '../../../src/ui/theme';

/** One store: its app-only prices, new products, the client's coupons and points there. */
export default function Store() {
  const { storeId } = useLocalSearchParams<{ storeId: string }>();
  const router = useRouter();
  const { guest } = useSession();
  const unread = useUnread();
  const state = useLoad<StorePage>(storePath(storeId, guest));
  const account = (go: () => void) => () => (guest ? askToSignIn.fire() : go());
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={storeId} />
      <Page bottom={40}>
        <Loaded state={state}>
          {(p) => (
            <>
              <View>
                <H1>{p.store.name}</H1>
                {p.store.address ? <Muted selectable>{p.store.address}</Muted> : null}
              </View>
              <Row>
                <Btn
                  style={{ flex: 1 }}
                  icon="scan"
                  label={t('Shop here')}
                  testID="shop-here"
                  onPress={() => {
                    rememberStore(storeId);
                    router.dismissTo('/scan');
                  }}
                />
                <View>
                  <Btn
                    kind="ghost"
                    icon="chat"
                    label={t('Message')}
                    testID="store-chat"
                    onPress={account(() => router.push(`/store/${storeId}/chat`))}
                  />
                  {unread.of(storeId) ? <Badge n={unread.of(storeId)} /> : null}
                </View>
              </Row>
              {typeof p.store.latitude === 'number' && typeof p.store.longitude === 'number' ? (
                <Directions
                  place={{
                    name: p.store.name,
                    latitude: p.store.latitude,
                    longitude: p.store.longitude,
                    address: p.store.address,
                  }}
                />
              ) : null}
              {guest ? null : (
                <Card>
                  <Line strong left={t('Coupon balance')} right={won(p.coupon.balance)} />
                </Card>
              )}
              {!guest && p.points && (p.points.enabled || p.points.balance !== 0) ? (
                <Points points={p.points} />
              ) : null}
              {p.couponOffers[0] ? (
                <List>
                  <ListRow
                    first
                    onPress={account(() =>
                      router.dismissTo({ pathname: '/coupons', params: { store: storeId } }),
                    )}
                  >
                    <Icon name="tag" color={C.green} />
                    <Txt style={{ flex: 1 }} w={600}>
                      {t('Pay {price}, get {value} to spend', {
                        price: won(p.couponOffers[0].price),
                        value: won(p.couponOffers[0].value),
                      })}
                    </Txt>
                    <Icon name="right" />
                  </ListRow>
                </List>
              ) : null}
              {p.appSales.length ? (
                <>
                  <H2>{t('App-only prices')}</H2>
                  <ProductGrid items={p.appSales} />
                </>
              ) : null}
              {p.newProducts.length ? (
                <>
                  <H2>{t('New in store')}</H2>
                  <ProductGrid items={p.newProducts} />
                </>
              ) : null}
              {!p.appSales.length && !p.newProducts.length ? (
                <Muted>
                  {t(
                    'Scan the barcode of anything you pick up; the price is shown before you pay.',
                  )}
                </Muted>
              ) : null}
            </>
          )}
        </Loaded>
      </Page>
    </View>
  );
}

function Points({ points: x }: { points: NonNullable<StorePage['points']> }) {
  const [open, setOpen] = useState(false);
  return (
    <Card testID="store-points">
      <Line strong left={t('Your points')} right={grouped(x.balance)} />
      <Muted>
        {x.enabled
          ? `${t('You get {rate}% back as points when you pay by transfer here.', { rate: x.rate })} ${t('Ask at the counter to use them.')}`
          : t('This store does not give new points right now. Ask at the counter to use yours.')}
      </Muted>
      {x.history.length ? (
        <LinkBtn label={t('Points history')} onPress={() => setOpen((o) => !o)} />
      ) : null}
      {open
        ? x.history.map((h) => (
            <Line
              key={h.id}
              muted
              left={`${dayMonth(h.createdAt)} · ${
                h.kind === 'earn'
                  ? t('Purchase')
                  : h.kind === 'reverse'
                    ? t('Refund')
                    : (h.reason ?? '')
              }`}
              right={h.amount > 0 ? `+${grouped(h.amount)}` : grouped(h.amount)}
            />
          ))
        : null}
    </Card>
  );
}
