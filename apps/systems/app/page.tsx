import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, t } from '@manorg/app-native';
import { bare } from '../src/lib/links';
import { menuFor } from '../src/lib/menu';
import { useSession } from '../src/lib/session';
import { pageName } from '../src/lib/pages';
import { pageFor } from '../src/pages';
import { litPath } from '../src/shared';
import { AppBar } from '../src/parts/app-bar';
import { OfficeView } from '../src/parts/office-view';
import { WaitingNote } from '../src/parts/waiting-note';

/** Any page that is not a tab, by its website address, with the way back. */
export default function OnePage() {
  const { path = '/app' } = useLocalSearchParams<{ path?: string }>();
  const { me, org } = useSession();
  const router = useRouter();
  const inset = useSafeAreaInsets();
  const [inside, setInside] = useState<(() => void) | null>(null);
  if (!me || !org) return <Redirect href="/" />;
  const menu = menuFor(org);
  const at = litPath(bare(path));
  const item = [...menu.tabs, ...menu.groups.flatMap((g) => g.items)]
    .filter((i) => at === i.path || at.startsWith(`${i.path}/`))
    // "/app/orders/new" is under Orders, not under Today.
    .sort((a, b) => b.path.length - a.path.length)[0];
  const Body = pageFor(path, org);
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar
        title={
          pageName(path) === 'supplierSettings'
            ? t('Supplier settings')
            : item && item.path !== '/app'
              ? t(item.label)
              : org.organization.name
        }
        onBack={inside ?? (() => (router.canGoBack() ? router.back() : router.replace('/first')))}
      />
      <WaitingNote />
      {Body ? (
        <Body path={path} bottom={inset.bottom + 24} />
      ) : (
        <OfficeView path={path} bottom={inset.bottom} onCanGoBack={(b) => setInside(() => b)} />
      )}
    </View>
  );
}
