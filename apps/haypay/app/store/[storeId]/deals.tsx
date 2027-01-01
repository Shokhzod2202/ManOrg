import {
  Btn,
  C,
  Empty,
  H1,
  Loaded,
  Muted,
  Page,
  Pill,
  Row,
  t,
  Txt,
  useLoad,
  won,
} from '@manorg/app-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { useSession } from '../../../src/lib/session';
import { rememberStore, storePath } from '../../../src/lib/store-choice';
import { AppBar } from '../../../src/parts/app-bar';
import { Rise, SaleTag } from '../../../src/parts/deal-rotor';
import { dealsOf, type StorePage } from '../../../src/shared';

/** Owner, 2027-01-01: every product at an app-only price, with how much is off. */
export default function Deals() {
  const { storeId } = useLocalSearchParams<{ storeId: string }>();
  const router = useRouter();
  const { guest } = useSession();
  const state = useLoad<StorePage>(storePath(storeId, guest));
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar back storeId={storeId} />
      <Page bottom={40}>
        <Rise
          i={0}
          style={{
            backgroundColor: C.main,
            borderRadius: 22,
            padding: 18,
            gap: 6,
            alignItems: 'flex-start',
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              position: 'absolute',
              right: -50,
              top: -70,
              width: 170,
              height: 170,
              borderRadius: 85,
              backgroundColor: C.gold,
              opacity: 0.35,
            }}
          />
          <SaleTag size={13} label={t('SALE')} />
          <H1 style={{ color: '#fff' }}>{t('App-only prices')}</H1>
          <Txt color="#fff">{t('You get these prices only when you pay with HayPay.')}</Txt>
        </Rise>
        <Loaded state={state}>
          {(p) => {
            const deals = dealsOf(p.appSales);
            if (!deals.length)
              return <Empty>{t('No app-only prices right now. Look again soon.')}</Empty>;
            return (
              <View testID="deals" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {deals.map((d, i) => (
                  <Rise
                    key={d.productId}
                    i={i + 1}
                    style={{
                      flexGrow: 1,
                      flexBasis: '47%',
                      maxWidth: '49%',
                      backgroundColor: C.card,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: C.line,
                      padding: 8,
                      paddingBottom: 12,
                      gap: 4,
                    }}
                  >
                    <View testID="deal-card">
                      <Image
                        source={d.imageUrl ? { uri: d.imageUrl } : null}
                        style={{
                          width: '100%',
                          aspectRatio: 1,
                          borderRadius: 12,
                          backgroundColor: C.greySoft,
                        }}
                        contentFit="cover"
                        transition={120}
                      />
                      <View style={{ position: 'absolute', left: 6, top: 6 }}>
                        <SaleTag size={12} label={`${t('SALE')} −${d.percent}%`} />
                      </View>
                    </View>
                    <Txt w={600} numberOfLines={2}>
                      {d.name}
                    </Txt>
                    {d.pack ? <Muted numberOfLines={1}>{d.pack}</Muted> : null}
                    <Row wrap gap={6}>
                      <Txt size={18} w={800} color={C.main}>
                        {won(d.price)}
                      </Txt>
                      <Muted style={{ textDecorationLine: 'line-through' }}>{won(d.was)}</Muted>
                    </Row>
                    <Pill kind="bad" label={t('You save {amount}', { amount: won(d.save) })} />
                  </Rise>
                ))}
              </View>
            );
          }}
        </Loaded>
        <Btn
          icon="scan"
          label={t('Scan to buy')}
          testID="deals-scan"
          onPress={() => {
            rememberStore(storeId);
            router.dismissTo('/scan');
          }}
        />
      </Page>
    </View>
  );
}
