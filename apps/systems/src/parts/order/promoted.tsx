import { Image } from 'expo-image';
import { ScrollView, View } from 'react-native';
import { Btn, C, Card, H2, Icon, Muted, t, Txt, won } from '@manorg/app-native';
import { shownIn, stepped, type Unit } from '../../shared';
import type { CatalogItem } from './product-row';

export interface Promoted {
  id: string;
  title: string;
  note: string | null;
  productIds: string[];
}

/** A supplier's promotion for this store: its products in a row, each added with one tap. */
export function PromotedCard({
  p,
  items,
  qty,
  unitOf,
  onAdd,
}: {
  p: Promoted;
  items: CatalogItem[];
  qty: Record<string, number>;
  unitOf: (i: CatalogItem) => Unit;
  onAdd: (i: CatalogItem, items: number, added: number) => void;
}) {
  return (
    <Card testID="promoted">
      <View>
        <Muted>{t('Promoted for you')}</Muted>
        <H2>{p.title}</H2>
        {p.note ? <Txt size={14}>{p.note}</Txt> : null}
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -16 }}
        contentContainerStyle={{ paddingHorizontal: 16, gap: 10 }}
      >
        {items.map((i) => {
          const unit = unitOf(i);
          const n = qty[i.id] ?? 0;
          return (
            <View key={i.id} style={{ width: 132, gap: 4 }}>
              {i.imageUrl ? (
                <Image
                  source={{ uri: i.thumbnailUrl || i.imageUrl }}
                  style={{
                    width: 132,
                    height: 100,
                    borderRadius: 14,
                    backgroundColor: C.greySoft,
                  }}
                  contentFit="cover"
                />
              ) : (
                <View
                  style={{
                    width: 132,
                    height: 100,
                    borderRadius: 14,
                    backgroundColor: C.greySoft,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Icon name="stock" size={28} color={C.muted} />
                </View>
              )}
              <Txt size={13} w={700} numberOfLines={2} style={{ flexGrow: 1 }}>
                {i.name}
              </Txt>
              <Txt size={13}>
                {i.sale && i.regularPrice != null ? (
                  <Txt size={12} color={C.muted} style={{ textDecorationLine: 'line-through' }}>
                    {won(i.regularPrice)}{' '}
                  </Txt>
                ) : null}
                {i.caseQuantity && i.yourPrice != null && unit === 'box'
                  ? t('{price} a box', { price: won(i.yourPrice * i.caseQuantity) })
                  : won(i.yourPrice)}
              </Txt>
              <Btn
                small
                kind={n ? 'ghost' : 'primary'}
                label={
                  n ? t('{n} added · add more', { n: shownIn(n, unit, i.caseQuantity) }) : t('Add')
                }
                onPress={() => {
                  const next = stepped(n, 1, unit, i.caseQuantity);
                  onAdd(i, next, next - n);
                }}
                testID="promoted-add"
              />
            </View>
          );
        })}
      </ScrollView>
    </Card>
  );
}
