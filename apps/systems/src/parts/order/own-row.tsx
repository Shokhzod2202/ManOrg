import { Image } from 'expo-image';
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import { C, Card, Choice, Icon, IconBtn, Muted, t, Txt, won } from '@manorg/app-native';
import { type OwnItem, type OwnUnit, showsBothPrices } from '../../shared';
import { Stepper } from './stepper';

export interface OwnRowActions {
  onQty: (i: OwnItem, n: number) => void;
  onUnit: (i: OwnItem, to: OwnUnit) => void;
  onStar: (i: OwnItem) => void;
  onAccept: (i: OwnItem) => void;
  onPicture: (i: OwnItem) => void;
}

/** One item of a Manual supplier's list, counted in boxes or pieces, with its stepper. */
export const OwnRow = memo(function OwnRow({
  i,
  n,
  unit,
  guess,
  starred,
  act,
}: {
  i: OwnItem;
  n: number;
  /** What `n` counts. */
  unit: OwnUnit;
  /** The usual amount, shown grey until it is accepted. */
  guess?: number;
  starred: boolean;
  act: OwnRowActions;
}) {
  const prices = showsBothPrices(i)
    ? [[t('Price per box:'), i.price] as const, [t('Price per piece:'), i.pricePerPiece] as const]
    : [[t('Price:'), i.price] as const];
  return (
    <Card testID={`item-${i.name}`} style={{ padding: 12 }}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Pressable
          disabled={!i.imageUrl}
          accessibilityRole={i.imageUrl ? 'imagebutton' : undefined}
          accessibilityLabel={
            i.imageUrl ? t('Open the pictures of {name}', { name: i.name }) : undefined
          }
          onPress={() => act.onPicture(i)}
          style={{
            width: 76,
            height: 86,
            borderRadius: 14,
            overflow: 'hidden',
            backgroundColor: C.greySoft,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {i.imageUrl ? (
            <Image
              source={{ uri: i.thumbnailUrl || i.imageUrl }}
              style={{ width: 76, height: 86 }}
              contentFit="cover"
              transition={120}
              recyclingKey={i.id}
            />
          ) : (
            <Icon name="stock" size={26} color={C.muted} />
          )}
        </Pressable>
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            <View style={{ flex: 1, gap: 1 }}>
              <Txt w={700}>{i.name}</Txt>
              {i.ownName !== i.name ? <Muted>{i.ownName}</Muted> : null}
              {i.barcode ? <Muted>{i.barcode}</Muted> : null}
            </View>
            <IconBtn
              name="star"
              filled={starred}
              size={44}
              label={
                starred ? t('Unstar {name}', { name: i.name }) : t('Star {name}', { name: i.name })
              }
              back="transparent"
              color={starred ? C.gold : C.muted}
              onPress={() => act.onStar(i)}
              testID="star"
            />
          </View>
          {i.unit === 'box' ? <Muted>{t('Box: {box}', { box: i.unitsPerBox })}</Muted> : null}
          {prices.map(([label, price]) =>
            price == null ? null : (
              <Txt key={label} size={14}>
                {label} <Txt w={800}>{won(price)}</Txt>
              </Txt>
            ),
          )}
        </View>
      </View>
      {i.alsoByPiece ? (
        <Choice
          label={t('Order {name} by', { name: i.name })}
          value={unit}
          onChange={(u) => act.onUnit(i, u)}
          options={[
            { id: 'box', label: t('Box') },
            { id: 'piece', label: t('Piece') },
          ]}
        />
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          {i.alsoByPiece ? null : (
            <Muted>{i.unit === 'box' ? t('By the box') : t('By the piece')}</Muted>
          )}
        </View>
        <Stepper
          name={i.name}
          label={
            unit === 'box'
              ? t('Boxes of {name}', { name: i.name })
              : t('Quantity of {name}', { name: i.name })
          }
          value={n}
          guess={guess}
          onType={(x) => act.onQty(i, x)}
          onStep={(d) => act.onQty(i, n + d)}
          onYes={() => act.onAccept(i)}
          onNo={() => act.onQty(i, 0)}
          testID="stepper"
        />
      </View>
    </Card>
  );
});
