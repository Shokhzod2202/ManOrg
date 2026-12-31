import Constants from 'expo-constants';
import { Redirect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Btn,
  C,
  Card,
  DeleteAccount,
  H2,
  Icon,
  Languages,
  LinkBtn,
  List,
  ListRow,
  LockRow,
  Muted,
  Page,
  PushRow,
  t,
  Txt,
} from '@manorg/app-native';
import { PRIVACY_URL } from '../src/lib/config';
import { ArrivalRow } from '../src/parts/arrival-row';
import { look, LOOKS, setLook } from '../src/lib/looks';
import { useOpen } from '../src/lib/open';
import { useSession } from '../src/lib/session';
import { AppBar } from '../src/parts/app-bar';

/** What belongs to this phone first; everything about the account and work is on "All settings". */
export default function Settings() {
  const { me, org, signOut, setLanguage } = useSession();
  const inset = useSafeAreaInsets();
  const open = useOpen();
  if (!me) return <Redirect href="/signin" />;
  const chosen = look().id;
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar title={t('Settings')} />
      <Page bottom={inset.bottom + 24} testID="settings">
        <Card>
          <H2>{me.name}</H2>
          {me.email ? <Muted>{me.email}</Muted> : null}
          {org ? (
            <Btn
              kind="ghost"
              icon="gear"
              label={t('All settings')}
              testID="all-settings"
              onPress={() => open('/app/settings?all=1')}
            />
          ) : null}
        </Card>
        <Card>
          <H2>{t('Language')}</H2>
          <Languages onPick={setLanguage} />
        </Card>
        <H2>{t('Look')}</H2>
        <List testID="looks">
          {LOOKS.map((l, i) => (
            <ListRow
              key={l.id}
              first={i === 0}
              testID={`look-${l.id}`}
              label={t(l.label)}
              onPress={() => setLook(l.id)}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: C.line,
                  backgroundColor: l.colors.paper,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 10,
                    backgroundColor: l.colors.main,
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Txt w={700}>{t(l.label)}</Txt>
                <Muted>{t(l.sub)}</Muted>
              </View>
              {l.id === chosen ? <Icon name="check" color={C.main} /> : null}
            </ListRow>
          ))}
        </List>
        <Card>
          <H2>{t('This phone')}</H2>
          <PushRow />
          <ArrivalRow />
          <LockRow />
        </Card>
        <Btn kind="ghost" label={t('Sign out')} testID="sign-out" onPress={() => void signOut()} />
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          <LinkBtn
            label={t('Privacy policy')}
            onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => undefined)}
          />
          <Muted>HAYDAR SYSTEMS {Constants.expoConfig?.version ?? ''}</Muted>
        </View>
        <DeleteAccount onDeleted={() => void signOut()} />
      </Page>
    </View>
  );
}
