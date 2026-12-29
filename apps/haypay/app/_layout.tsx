import {
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { useFonts } from 'expo-font';
import { getLocales } from 'expo-localization';
import * as Notifications from 'expo-notifications';
import { type Href, Stack, useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Lock } from '../src/parts/lock-screen';
import { SignInSheet } from '../src/parts/guest';
import { useLocale } from '../src/lib/i18n';
import { screenForMessage } from '../src/lib/links';
import { SessionProvider, startLocale, useSession } from '../src/lib/session';
import { useUnreadWatch } from '../src/lib/unread';
import { C } from '../src/ui/theme';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
startLocale(getLocales().map((l) => l.languageCode ?? ''));

export default function Root() {
  const [fonts, fontError] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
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
  const { ready } = useSession();
  const locale = useLocale();
  useUnreadWatch();
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);
  if (!ready) return <View style={{ flex: 1, backgroundColor: C.green }} />;
  return (
    <Lock>
      <StatusBar style="dark" />
      {/* A new language redraws every screen. */}
      <Stack
        key={locale}
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.paper } }}
      />
      {Platform.OS === 'web' ? null : <MessageTaps />}
      <SignInSheet />
    </Lock>
  );
}

/** A tapped message opens the purchase, coupon or chat it is about. */
function MessageTaps() {
  const router = useRouter();
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!last) return;
    const data = last.notification.request.content.data as Record<string, unknown> | undefined;
    void Notifications.clearLastNotificationResponseAsync().catch(() => undefined);
    router.push(screenForMessage(data) as Href);
  }, [last, router]);
  return null;
}
