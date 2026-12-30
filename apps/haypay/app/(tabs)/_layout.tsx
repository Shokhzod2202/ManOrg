import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '../../src/parts/tab-bar';

/** The app opens on Scan, wherever a link came in. */
export const unstable_settings = { initialRouteName: 'scan' };

export default function TabsLayout() {
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="stores" />
      <Tabs.Screen name="coupons" />
      <Tabs.Screen name="scan" />
      <Tabs.Screen name="purchases" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
