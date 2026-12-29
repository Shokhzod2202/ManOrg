import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import type { Card as Product, Place } from '../shared';
import { kakaoLinks, naverLinks } from '../shared';
import { good } from '../lib/feedback';
import { won } from '../lib/format';
import { count, LOCALES, t, useLocale } from '../lib/i18n';
import { useSession } from '../lib/session';
import { Btn, LinkBtn, Muted, Pill, Row, Txt } from '../ui/kit';
import { C } from '../ui/theme';

export function Thumb({ url, size = 52 }: { url?: string | null; size?: number }) {
  return (
    <Image
      source={url ? { uri: url } : null}
      style={{ width: size, height: size, borderRadius: 12, backgroundColor: C.greySoft }}
      contentFit="cover"
      transition={120}
    />
  );
}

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
            pressed && { backgroundColor: C.greenSoft },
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

/** Something to paste in the bank app. The tick answers the tap. */
export function CopyRow({
  top,
  text,
  copy,
  sub,
  testID,
}: {
  /** The bank's name, on its own line above the number. */
  top?: string | null;
  text: string;
  copy: string;
  sub?: string | null;
  testID?: string;
}) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);
  const button = (
    <Btn
      small
      kind={done ? 'primary' : 'ghost'}
      icon={done ? 'check' : 'copy'}
      label={done ? t('Copied') : t('Copy')}
      testID={testID}
      onPress={() => {
        void Clipboard.setStringAsync(copy).then(() => {
          good();
          setDone(true);
          timer.current = setTimeout(() => setDone(false), 1800);
        });
      }}
    />
  );
  return (
    <View style={{ backgroundColor: C.greenSoft, borderRadius: 14, padding: 12, gap: 6 }}>
      <Row between>
        <View style={{ flex: 1 }}>
          <Txt w={top ? 700 : 800} size={16}>
            {top || text}
          </Txt>
          {sub ? <Muted>{sub}</Muted> : null}
        </View>
        {button}
      </Row>
      {/* The whole width, so an account number stays on one line to compare with the bank app. */}
      {top ? (
        <Txt w={800} size={18} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {text}
        </Txt>
      ) : null}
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

/** The four languages, each in its own words. */
export function LanguagePicker() {
  const locale = useLocale();
  const { setLanguage } = useSession();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('Language')} testID="language">
      <Row wrap>
        {LOCALES.map((l) => {
          const on = l.id === locale;
          return (
            <Pressable
              key={l.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => setLanguage(l.id)}
              testID={`lang-${l.id}`}
              style={{
                minHeight: 44,
                paddingHorizontal: 14,
                borderRadius: 22,
                justifyContent: 'center',
                backgroundColor: on ? C.green : C.card,
                borderWidth: 1,
                borderColor: on ? C.green : C.line,
              }}
            >
              <Txt w={700} size={14} color={on ? C.white : C.ink}>
                {l.label}
              </Txt>
            </Pressable>
          );
        })}
      </Row>
    </View>
  );
}
