import { Linking, View } from 'react-native';
import { kakaoLinks, type MapPlace, naverLinks } from './halal-places';
import { t } from './i18n';
import { Btn, Muted, Row } from './kit';
import { app } from './setup';

/** Directions in KakaoMap or Naver Map; without the app, its website. */
export function Directions({ place }: { place: MapPlace }) {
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
          onPress={() => open(naverLinks(place, `store.haydar.${app().id}`))}
          testID="directions-naver"
        />
      </Row>
    </View>
  );
}
