import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import type { StoreRow } from '../../src/shared';
import { api } from '../../src/lib/api';
import { PRIVACY_URL } from '../../src/lib/config';
import { t } from '../../src/lib/i18n';
import { canLock, lockOn, setLock, unlock } from '../../src/lib/lock';
import { useSession } from '../../src/lib/session';
import { barChanged } from '../../src/lib/store-choice';
import { useAction, useLoad } from '../../src/lib/use-load';
import { AppBar, StoreLogo } from '../../src/parts/app-bar';
import { DeleteAccount } from '../../src/parts/delete-account';
import { AuthButtons } from '../../src/parts/guest';
import { LanguagePicker } from '../../src/parts/pieces';
import { PushRow } from '../../src/parts/push-card';
import { useTabSpace } from '../../src/parts/tab-bar';
import { TelegramCard } from '../../src/parts/telegram';
import {
  Btn,
  Card,
  ErrorNote,
  Field,
  H1,
  H2,
  LinkBtn,
  List,
  ListRow,
  Loaded,
  Muted,
  Notice,
  Page,
  Row,
  Txt,
} from '../../src/ui/kit';
import { C } from '../../src/ui/theme';

export default function Settings() {
  const { me, signOut } = useSession();
  const router = useRouter();
  const space = useTabSpace();
  const out = () => void signOut().then(() => router.replace('/signin'));
  return (
    <View style={{ flex: 1, backgroundColor: C.paper }}>
      <AppBar />
      <Page bottom={space}>
        <H1>{t('Settings')}</H1>
        {me ? <Account /> : null}
        <Card>
          <Txt w={600}>{t('Language')}</Txt>
          <LanguagePicker />
        </Card>
        {me ? (
          <>
            <Card>
              <H2>{t('This phone')}</H2>
              <PushRow />
              <LockRow />
            </Card>
            <TelegramCard />
            <Stores />
            <Btn kind="ghost" label={t('Sign out')} onPress={out} testID="sign-out" />
          </>
        ) : (
          <Card testID="guest-account">
            <H2>{t('Your account')}</H2>
            <Txt>
              {t('Sign in to see every store you joined, your coupons and your transfers.')}
            </Txt>
            <AuthButtons next="/settings" />
          </Card>
        )}
        <View style={{ alignItems: 'center', gap: 10, paddingVertical: 8 }}>
          <LinkBtn
            label={t('Privacy policy')}
            onPress={() => void WebBrowser.openBrowserAsync(PRIVACY_URL).catch(() => undefined)}
          />
          <Muted>HayPay {Constants.expoConfig?.version ?? ''}</Muted>
        </View>
        {me ? <DeleteAccount onDeleted={out} /> : null}
      </Page>
    </View>
  );
}

function Account() {
  const { me, reloadMe } = useSession();
  const [name, setName] = useState(me?.name ?? '');
  const [phone, setPhone] = useState(me?.phone ?? '');
  const [holder, setHolder] = useState(me?.bankHolderName ?? '');
  const [saved, setSaved] = useState(false);
  const act = useAction();
  if (!me) return null;
  const same =
    name.trim() === me.name && phone === me.phone && holder.trim() === (me.bankHolderName ?? '');
  const save = () =>
    act.run(async () => {
      setSaved(false);
      await api.patch('/client/me', { name: name.trim(), phone, bankHolderName: holder.trim() });
      const m = await reloadMe();
      if (m) setPhone(m.phone);
      setSaved(true);
    });
  return (
    <Card>
      <Field
        label={t('Name')}
        value={name}
        onChangeText={setName}
        autoComplete="name"
        error={act.fields.name?.[0]}
      />
      <Field
        label={t('Mobile number')}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        autoComplete="tel"
        error={act.fields.phone?.[0]}
        hint={
          me.phoneVerified ? t('Confirmed') : t('Not confirmed yet (text-message codes come soon).')
        }
      />
      <Field
        label={t('Name on your transfers')}
        value={holder}
        onChangeText={setHolder}
        maxLength={60}
        placeholder={t('e.g. KIM MINJUN')}
        error={act.fields.bankHolderName?.[0]}
        hint={t('As your bank shows it to the store, so staff can match your transfers.')}
      />
      {me.email ? <Field label={t('Email')} value={me.email} editable={false} /> : null}
      <ErrorNote error={act.error} />
      {saved && same ? <Notice kind="ok">{t('Saved.')}</Notice> : null}
      <Btn
        label={t('Save')}
        busy={act.busy}
        disabled={same || !name.trim() || !phone.trim()}
        onPress={() => void save()}
      />
    </Card>
  );
}

function LockRow() {
  const [on, setOn] = useState(lockOn);
  const [can, setCan] = useState<boolean | null>(null);
  useEffect(() => void canLock().then(setCan), []);
  if (can === null || (!can && !on)) return null;
  // Turning it on or off asks the phone first, so nobody else changes it.
  const change = (next: boolean) =>
    void unlock().then((ok) => {
      if (!ok) return;
      setLock(next);
      setOn(next);
    });
  return (
    <Row between>
      <View style={{ flex: 1 }}>
        <Txt w={600}>{t('Lock HayPay')}</Txt>
        <Muted>{t('Opens with your face, finger or phone code after 5 minutes away.')}</Muted>
      </View>
      <Switch
        value={on}
        onValueChange={change}
        accessibilityLabel={t('Lock HayPay')}
        trackColor={{ true: C.green }}
      />
    </Row>
  );
}

function Stores() {
  const stores = useLoad<{ stores: StoreRow[] }>('/client/stores');
  const act = useAction();
  const leave = (s: StoreRow) =>
    Alert.alert(t('Leave {name}? Your purchases and coupons stay.', { name: s.name }), undefined, [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Leave'),
        style: 'destructive',
        onPress: () =>
          void act.run(async () => {
            await api.del(`/client/stores/${s.id}`);
            await stores.reload();
            barChanged.fire();
          }),
      },
    ]);
  return (
    <>
      <H2>{t('Your stores')}</H2>
      <Loaded
        state={stores}
        isEmpty={(d) => d.stores.length === 0}
        empty={t('You have not joined a store yet.')}
      >
        {(d) => (
          <List>
            {d.stores.map((s, i) => (
              <ListRow key={s.id} first={i === 0}>
                <StoreLogo store={s} />
                <Txt w={700} style={{ flex: 1 }}>
                  {s.name}
                </Txt>
                <Btn
                  small
                  kind="ghost"
                  label={t('Leave')}
                  disabled={act.busy}
                  onPress={() => leave(s)}
                />
              </ListRow>
            ))}
          </List>
        )}
      </Loaded>
      <ErrorNote error={act.error} />
    </>
  );
}
