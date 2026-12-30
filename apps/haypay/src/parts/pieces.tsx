import { Image } from 'expo-image';
import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import {
  Btn,
  C,
  count,
  Languages,
  LinkBtn,
  Muted,
  Pill,
  Row,
  t,
  Txt,
  won,
} from '@manorg/app-native';
import type { Card as Product, Place } from '../shared';
import { kakaoLinks, naverLinks } from '../shared';
import { useSession } from '../lib/session';

/** Products two in a row; with `onAdd` a tap puts one in the basket. */
export function ProductGrid({
  items,
  onAdd,
  busy,
  testID,
}: {
  items: Product[];
  onAdd?: (p: Product) => void;
  busy?: boolean;
  testID?: string;
}) {
  return (
    <View testID={testID} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {items.map((p) => (
        <Pressable
          key={p.productId}
          testID={onAdd ? 'menu-item' : undefined}
          disabled={!onAdd || busy}
          onPress={() => onAdd?.(p)}
          accessibilityRole={onAdd ? 'button' : undefined}
          accessibilityLabel={onAdd ? t('Add {name}', { name: p.name }) : undefined}
          style={({ pressed }) => [
            {
              flexGrow: 1,
              flexBasis: '47%',
              maxWidth: '49%',
              backgroundColor: C.card,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: C.line,
              padding: 10,
              gap: 4,
            },
            pressed && { backgroundColor: C.mainSoft },
          ]}
        >
          <Image
            source={p.imageUrl ? { uri: p.imageUrl } : null}
            style={{
              width: '100%',
              aspectRatio: 1.35,
              borderRadius: 12,
              backgroundColor: C.greySoft,
            }}
            contentFit="cover"
            transition={120}
          />
          <Txt w={600} size={14} numberOfLines={2}>
            {p.name}
          </Txt>
          {p.pack ? <Muted numberOfLines={1}>{p.pack}</Muted> : null}
          <Row wrap gap={6}>
            <Txt w={800}>{won(p.price)}</Txt>
            {p.was ? (
              <Muted style={{ textDecorationLine: 'line-through' }}>{won(p.was)}</Muted>
            ) : null}
          </Row>
          {p.priceSource === 'app' ? <Pill kind="ok" label={t('App price')} /> : null}
        </Pressable>
      ))}
    </View>
  );
}

/** Empties the basket after a second tap, so a stray one never does. */
export function CancelAll({
  items,
  onConfirm,
  busy,
}: {
  items: number;
  onConfirm: () => void;
  busy?: boolean;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <LinkBtn
        label={t('Cancel all')}
        color={C.red}
        disabled={busy}
        onPress={() => setAsking(true)}
        testID="cancel-all"
      />
    );
  return (
    <View style={{ gap: 8, alignItems: 'flex-end' }} testID="cancel-all-ask">
      <Txt size={14} w={600}>
        {t('Remove all {items}?', { items: count(items, 'item') })}
      </Txt>
      <Row>
        <Btn small kind="ghost" label={t('Keep')} onPress={() => setAsking(false)} />
        <Btn
          small
          kind="danger"
          label={t('Remove all')}
          busy={busy}
          testID="cancel-all-yes"
          onPress={() => {
            setAsking(false);
            onConfirm();
          }}
        />
      </Row>
    </View>
  );
}

/** Directions in KakaoMap or Naver Map; without the app, its website. */
export function Directions({ place }: { place: Place }) {
  const open = (l: { app: string; web: string }) =>
    void Linking.openURL(l.app).catch(() => Linking.openURL(l.web).catch(() => undefined));
  return (
    <View style={{ gap: 6 }}>
      <Muted>{t('Directions')}</Muted>
      <Row>
        <Btn
          small
          kind="ghost"
          style={{ flex: 1 }}
          label={t('KakaoMap')}
          a11y={t('Directions in {app}', { app: t('KakaoMap') })}
          onPress={() => open(kakaoLinks(place))}
          testID="directions-kakao"
        />
        <Btn
          small
          kind="ghost"
          style={{ flex: 1 }}
          label={t('Naver Map')}
          a11y={t('Directions in {app}', { app: t('Naver Map') })}
          onPress={() => open(naverLinks(place, 'store.haydar.haypay'))}
          testID="directions-naver"
        />
      </Row>
    </View>
  );
}

/** The four languages; the choice is kept on the account. */
export function LanguagePicker() {
  const { setLanguage } = useSession();
  return <Languages onPick={setLanguage} />;
}
