import { View } from 'react-native';
import { C } from '@manorg/app-native';
import { menuFor } from '../lib/menu';
import { useOrg } from '../lib/session';
import { pageFor } from '../pages';
import { AppBar } from './app-bar';
import { OfficeView } from './office-view';
import { useTabSpace } from './tab-bar';
import { WaitingNote } from './waiting-note';

/** One place of the tab bar: the app's own page, or the website's until the app has it. */
export function TabPage({ slot }: { slot: number }) {
  const org = useOrg();
  const space = useTabSpace();
  const item = menuFor(org).tabs[slot];
  if (!item) return null;
  const Body = pageFor(item.path, org);
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar />
      <WaitingNote />
      {Body ? (
        <Body path={item.path} bottom={space} inTab />
      ) : (
        <OfficeView path={item.path} bottom={space - 14} />
      )}
    </View>
  );
}
