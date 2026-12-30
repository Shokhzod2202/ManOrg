import { Image } from 'expo-image';
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { C, Card, Choice, Icon, IconBtn, Muted, Pill, t, Txt, won } from '@manorg/app-native';
import { dayText } from '../../lib/days';
import { orderUnit, type SellUnit, shownIn, stepped, toItems, type Unit } from '../../shared';
import { HalalPill } from '../stock-bits';
import { Stepper } from './stepper';

/** One product of a supplier's catalog (GET /market/suppliers/{id}/catalog). */
export interface CatalogItem {
  id: string;
  name: string;
  productCode: string | null;
  barcodes?: string[];
  packQuantity: number | null;
  packUnit: string | null;
  caseQuantity?: number | null;
  sellUnit?: SellUnit;
  halalStatus: string;
  available: boolean;
  anchorPrice: number | null;
  regularPrice: number | null;
  yourPrice: number | null;
  expiryDate: string | null;
  imageUrl: string | null;
  thumbnailUrl?: string | null;
  moreImageUrls?: string[];
  sale: { salePrice: number; until: string | null } | null;
  starred: boolean;
  type?: { id: string; name: string } | null;
}

export interface RowActions {
  onQty: (i: CatalogItem, items: number) => void;
  onUnit: (i: CatalogItem, to: Unit) => void;
  onStar: (i: CatalogItem) => void;
  onAccept: (i: CatalogItem) => void;
  onPictures: (i: CatalogItem) => void;
}

/**
 * A product as in the suppliers' own price lists: the picture on the left; code, name, weight,
 * price, sale and expiry on the right. What is missing is left out.
 */
export const ProductRow = memo(function ProductRow({
  p,
  items,
  unit,
  guess,
  starred,
  act,
}: {
  p: CatalogItem;
  items: number;
  unit: Unit;
  /** The usual amount in items, shown grey until it is accepted. */
  guess?: number;
  starred: boolean;
  act: RowActions;
}) {
  const allowed = orderUnit(p.caseQuantity, p.sellUnit);
  const weight = p.packQuantity ? `${p.packQuantity} ${p.packUnit ?? ''}`.trim() : null;
  const was = p.sale ? p.regularPrice : p.anchorPrice;
  const struck = was != null && p.yourPrice != null && was > p.yourPrice ? was : null;
  const pictures = p.imageUrl ? 1 + (p.moreImageUrls?.length ?? 0) : 0;
  return (
    <Card testID={`item-${p.name}`} style={{ padding: 12, opacity: p.available ? 1 : 0.65 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable
          disabled={!pictures}
          accessibilityRole={pictures ? 'imagebutton' : undefined}
          accessibilityLabel={
            pictures ? t('Open the pictures of {name}', { name: p.name }) : undefined
          }
          onPress={() => act.onPictures(p)}
          style={{
            width: 92,
            height: 104,
            borderRadius: 14,
            overflow: 'hidden',
            backgroundColor: C.greySoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {p.imageUrl ? (
            <Image
              source={{ uri: p.thumbnailUrl || p.imageUrl }}
              style={{ width: 92, height: 104 }}
              contentFit="cover"
              transition={120}
              recyclingKey={p.id}
            />
          ) : (
            <Icon name="stock" size={28} color={C.muted} />
          )}
          {pictures > 1 ? (
            <View
              style={{
                position: 'absolute',
                right: 5,
                bottom: 5,
                borderRadius: 9,
                paddingHorizontal: 7,
                backgroundColor: 'rgba(16,24,40,.72)',
              }}
            >
              <Txt size={11} w={700} color={C.white}>
                +{pictures - 1}
              </Txt>
            </View>
          ) : null}
        </Pressable>
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <View style={{ flex: 1, gap: 1 }}>
              {p.sale ? <Pill kind="bad" label={t('SALE')} /> : null}
              {p.productCode ? (
                <Muted size={12}>{t('Product code: {code}', { code: p.productCode })}</Muted>
              ) : null}
              <Txt w={700}>{p.name}</Txt>
            </View>
            <IconBtn
              name="star"
              filled={starred}
              size={44}
              label={
                starred ? t('Unstar {name}', { name: p.name }) : t('Star {name}', { name: p.name })
              }
              back="transparent"
              color={starred ? C.gold : C.muted}
              onPress={() => act.onStar(p)}
              testID="star"
            />
          </View>
          {p.type ? <Muted>{p.type.name}</Muted> : null}
          {weight ? <Muted>{t('Weight: {weight}', { weight })}</Muted> : null}
          {p.caseQuantity ? (
            <Muted>
              {t('Box: {box}', {
                box: weight ? `${p.caseQuantity} × ${weight}` : String(p.caseQuantity),
              })}
            </Muted>
          ) : null}
          {p.yourPrice != null ? (
            <Txt size={14}>
              {t('Price:')}{' '}
              {struck != null ? (
                <Txt size={13} color={C.muted} style={{ textDecorationLine: 'line-through' }}>
                  {won(struck)}{' '}
                </Txt>
              ) : null}
              <Txt w={800} color={p.sale ? C.red : C.ink}>
                {won(p.yourPrice)}
              </Txt>
            </Txt>
          ) : null}
          {p.sale?.until ? (
            <Muted>{t('Sale until {date}', { date: dayText(p.sale.until) })}</Muted>
          ) : null}
          {p.expiryDate ? (
            <Muted>{t('Expiry date: {date}', { date: dayText(p.expiryDate) })}</Muted>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 3 }}>
            {p.halalStatus !== 'unknown' ? <HalalPill status={p.halalStatus} /> : null}
            {p.available ? null : <Pill kind="warn" label={t('Unavailable')} />}
          </View>
        </View>
      </View>
      {p.available ? (
        <>
          {allowed === 'both' ? (
            <Choice
              label={t('Order {name} by', { name: p.name })}
              value={unit}
              onChange={(u) => act.onUnit(p, u)}
              options={[
                { id: 'box', label: t('Box') },
                { id: 'item', label: t('Item') },
              ]}
            />
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              {unit === 'box' && p.caseQuantity ? (
                <>
                  {allowed === 'box' ? <Muted>{t('By the box')}</Muted> : null}
                  <Muted>{t('{n} items', { n: p.caseQuantity })}</Muted>
                  {p.yourPrice != null ? (
                    <Txt size={13} w={700}>
                      {t('{price} a box', { price: won(p.yourPrice * p.caseQuantity) })}
                    </Txt>
                  ) : null}
                </>
              ) : null}
            </View>
            <Stepper
              name={p.name}
              label={
                unit === 'box'
                  ? t('Boxes of {name}', { name: p.name })
                  : t('Quantity of {name}', { name: p.name })
              }
              value={shownIn(items, unit, p.caseQuantity)}
              guess={guess === undefined ? undefined : shownIn(guess, unit, p.caseQuantity)}
              onType={(n) => act.onQty(p, toItems(n, unit, p.caseQuantity))}
              onStep={(dir) => act.onQty(p, stepped(items, dir, unit, p.caseQuantity))}
              onYes={() => act.onAccept(p)}
              onNo={() => act.onQty(p, 0)}
              testID="stepper"
            />
          </View>
        </>
      ) : null}
    </Card>
  );
});
