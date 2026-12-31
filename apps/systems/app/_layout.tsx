import { Fraunces_600SemiBold } from '@expo-google-fonts/fraunces';
import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { useFonts } from 'expo-font';
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C, Lock, useLocale } from '@manorg/app-native';
import MARK from '../assets/mark-white.png';
import { look, lookChanged, startLook } from '../src/lib/looks';
import { useSendWaiting } from '../src/lib/outbox';
import { SessionProvider, startLocale, useSession } from '../src/lib/session';
import { useUnreadWatch } from '../src/lib/unread';
import { MessageTaps } from '../src/parts/message-taps';
import { WaitingAnswers } from '../src/parts/waiting-note';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
startLocale(getLocales().map((l) => l.languageCode ?? ''));
startLook();

export default function Root() {
  const [fonts, fontError] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Fraunces_600SemiBold,
  });
  // A missing font never keeps anyone out: the phone's own one is used.
  if (!fonts && !fontError) return null;
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <Screens />
      </SessionProvider>
    </SafeAreaProvider>
  );
}

function Screens() {
  const { ready, me } = useSession();
  const locale = useLocale();
  const [chosen, setChosen] = useState(look().id);
  useEffect(() => lookChanged.on(setChosen), []);
  useUnreadWatch();
  useSendWaiting(Boolean(me));
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.card }} />;
  return (
    <Lock mark={MARK}>
      {/* A new language or look draws every screen again. */}
      <Stack
        key={`${locale} ${chosen}`}
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.paper } }}
      />
      <WaitingAnswers />
      {Platform.OS === 'web' ? null : <MessageTaps />}
    </Lock>
  );
}
