import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Card, IconBtn, Languages, Page, Row, t, Txt } from '@manorg/app-native';
import MARK_WHITE from '../../assets/mark-white.png';
import MARK from '../../assets/mark.png';
import { useSession } from '../lib/session';

/** The frame of the sign-in screens: the way back, the logo and the language. */
export function AuthFrame({ children, back }: { children: ReactNode; back?: boolean }) {
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const { setLanguage } = useSession();
  return (
    <View style={{ flex: 1, backgroundColor: C.paper, paddingTop: inset.top }}>
      <StatusBar style={C.dark ? 'light' : 'dark'} />
      <Page bottom={inset.bottom + 24} testID="auth">
        <Row between style={{ minHeight: 56 }}>
          {back ? (
            <IconBtn
              name="back"
              label={t('Back')}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            />
          ) : (
            <View style={{ width: 44 }} />
          )}
          <Row>
            <Image
              source={C.dark ? MARK_WHITE : MARK}
              style={{ width: 34, height: 44 }}
              contentFit="contain"
            />
            <Txt size={18} w={800}>
              HAYDAR SYSTEMS
            </Txt>
          </Row>
          <View style={{ width: 44 }} />
        </Row>
        <Card style={{ gap: 14 }}>{children}</Card>
        <Languages onPick={setLanguage} />
      </Page>
    </View>
  );
}
