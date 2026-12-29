import { Image } from 'expo-image';
import LOCKUP from '../../assets/lockup.png';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { t } from '../lib/i18n';
import { Card, IconBtn, Page, Row } from '../ui/kit';
import { C } from '../ui/theme';
import { LanguagePicker } from './pieces';

/** The frame of the sign-in screens: the way back, the logo and the language. */
export function AuthFrame({ children }: { children: ReactNode }) {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper, paddingTop: inset.top }}>
      <Page bottom={inset.bottom + 24}>
        <Row between>
          <IconBtn
            name="back"
            label={t('Back')}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/scan'))}
          />
          <Image
            source={LOCKUP}
            style={{ width: 132, height: 44 }}
            contentFit="contain"
            accessibilityLabel="HayPay"
          />
          <View style={{ width: 44 }} />
        </Row>
        <Card style={{ gap: 14 }}>{children}</Card>
        <LanguagePicker />
      </Page>
    </View>
  );
}

/** Only a screen of this app is opened after signing in. */
export const safeNext = (v: string | undefined): string =>
  v && /^\/(?!\/)[A-Za-z0-9/_?=&-]*$/.test(v) ? v : '/scan';
