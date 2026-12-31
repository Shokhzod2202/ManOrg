import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { SLOTS } from '../../src/lib/open';
import { useSession } from '../../src/lib/session';
import { TabBar } from '../../src/parts/tab-bar';

/** The app opens on Today, wherever a link came in. */
export const unstable_settings = { initialRouteName: 'first' };

export default function TabsLayout() {
  const { me, org } = useSession();
  if (!me) return <Redirect href="/signin" />;
  if (!org) return <Redirect href="/start" />;
  return (
    <Tabs
      key={org.organization.id}
      tabBar={(p) => <TabBar {...p} />}
      screenOptions={{ headerShown: false }}
    >
      {SLOTS.map((s) => (
        <Tabs.Screen key={s} name={s} />
      ))}
    </Tabs>
  );
}
